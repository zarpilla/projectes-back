'use strict';
/* global strapi */

/**
 * payroll controller (v5). Ported from v3 api/payroll/controllers/payroll.js.
 * Custom endpoint: createAll — bulk monthly payroll generation per user/year.
 *
 * Data-access migration: strapi.query -> strapi.db.query; duplicate-prevention
 * re-query logic preserved verbatim.
 */
const moment = require('moment');
const { createCoreController } = require('@strapi/strapi').factories;
const { expenseList, PAYROLL } = require('../../../services/expense-lists');
const { adaptCtxQuery } = require('../../../services/query-adapter');
const { monthSalary, extraPay, salaryPeriodOn } = require('../../../services/payroll-salary');
const { loadPaymentsSettings, periodPayments } = require('../../../services/payments');
const { flexiblePayroll } = require('../../../services/flexible-pay');

// The advance of a month (or its extra payment, issues/474) as Bestretes
// «Crea» saves it. An extra payment carries no fixed SS quota (it's monthly).
function payrollData({ year, m, monthId, yearId, userId, total, dedication, emitted, extra = false }) {
  const nextMonthEnd = moment(`${year}-${m}-01`, 'YYYY-MM-DD').add(1, 'month').endOf('month').format('YYYY-MM-DD');
  const fixedQuota = extra ? 0 : dedication.quota;
  const payroll = {
    month: monthId,
    year: yearId,
    users_permissions_user: userId,
    extra,
    total_base: total,
    total: total,
    total_irpf: 0,
    total_vat: 0,
    paid: false,
    emitted,
    net_base: 0,
    net_date: emitted,
    ss_base: dedication.pct_quota ? (total * dedication.pct_quota) / 100 : fixedQuota,
    ss_date: nextMonthEnd, // mes següent vençut
    irpf_base: dedication.pct_irpf ? (total * dedication.pct_irpf) / 100 : 0,
    irpf_date: moment(`${year}-${m}-01`, 'YYYY-MM-DD').endOf('quarter').add(20, 'day').format('YYYY-MM-DD'),
    other_base: dedication.pct_other ? (total * dedication.pct_other) / 100 : 0,
    other_date: nextMonthEnd,
  };
  // «Retribució flexible» (issues/480): its part pays less IRPF; an ordinary
  // period's advance stays as it was
  const flexible = flexiblePayroll(total, dedication);
  if (flexible) Object.assign(payroll, flexible);
  payroll.net_base = parseFloat(payroll.total) - parseFloat(payroll.irpf_base) - parseFloat(payroll.other_base);
  payroll.total = parseFloat(payroll.total) + parseFloat(payroll.ss_base || 0);
  return payroll;
}

// a monthly advance (not an extra payment; rows saved before have no flag)
const isMonthly = (p) => !p.extra;

// A relation field may come back as a populated object { id }, a raw id, or null.
// Normalize to a comparable string.
const idOf = (value) => {
  if (value == null) return null;
  if (typeof value === 'object') return value.id != null ? String(value.id) : null;
  return String(value);
};

module.exports = createCoreController('api::payroll.payroll', ({ strapi }) => ({
  // v3 query-param compatibility (P9): translate _limit/_start/_sort/_q/_where
  // and flat field operators to native v5 params before core handling.
  // v5-native queries pass through untouched.
  async find(ctx) {
    adaptCtxQuery(ctx);
    return super.find(ctx);
  },

  /**
   * GET /api/payrolls/list — Despeses' list: the same filters as find,
   * only what the screen shows and exports, from the read cache (issues/325).
   */
  async list(ctx) {
    return expenseList(PAYROLL, ctx.query);
  },

  /**
   * POST /api/payrolls/create-all?year=YYYY
   * Creates payrolls for every visible, not blocked user with a daily-dedication
   * of more than 0 h covering each month's last day.
   */
  async createAll(ctx) {
    const year = ctx.query.year;

    const months = await strapi.db.query('api::month.month').findMany({});
    const years = await strapi.db.query('api::year.year').findMany({});
    const users = await strapi.db.query('plugin::users-permissions.user').findMany({});
    // the holidays split a month where the period changes, as in Bestretes (issues/290)
    const yearFestives = await strapi.db.query('api::festive.festive').findMany({
      where: { date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } },
      populate: { users_permissions_user: true },
    });

    const userPayrollsInfo = [];
    // the extra payments of 14-payment periods (issues/474)
    const { months: extraMonths } = await loadPaymentsSettings();

    for (const user of users) {
      // a hidden (Ocult) or blocked person is not in Persones: no advances
      if (user.hidden || user.blocked) continue;

      const userPayrollsCreated = [];
      const userPayrollsExist = [];
      // months left without an advance and why, for the summary's warning
      const skipped = [];

      const dedications = await strapi.db
        .query('api::daily-dedication.daily-dedication')
        .findMany({ where: { users_permissions_user: user.id } });

      // Populate year/month so the existence check always has {id} objects.
      const userPayrolls = await strapi.db.query('api::payroll.payroll').findMany({
        where: { users_permissions_user: user.id },
        populate: { year: true, month: true, users_permissions_user: true },
      });

      const festives = (yearFestives || []).filter(
        (f) => !f.users_permissions_user || idOf(f.users_permissions_user) === String(user.id),
      );

      if (dedications && dedications.length) {
        for (let m = 1; m <= 12; m++) {
          const emitted = moment(`${year}-${m}-01`, 'YYYY-MM-DD').endOf('month').format('YYYY-MM-DD');

          const dedication = dedications.find((dd) => emitted >= dd.from && emitted <= dd.to);
          if (!dedication) {
            skipped.push({ month: m, reason: 'no-period' });
            continue;
          }
          // a period of 0 h is «sense jornada activa»: nothing to pay
          if (!(Number(dedication.hours) > 0)) {
            skipped.push({ month: m, reason: 'zero-hours' });
            continue;
          }

          const month = months.find((mo) => mo.month == m);
          const y = years.find((ye) => ye.year == year);
          if (!month || !y) {
            skipped.push({ month: m, reason: 'no-calendar' });
            continue;
          }

          const yearId = String(y.id);
          const monthId = String(month.id);

          const payrollExist = userPayrolls.find(
            (up) => isMonthly(up) && idOf(up.year) === yearId && idOf(up.month) === monthId,
          );

          if (!payrollExist) {
            // Defense in depth: re-query right before insert (concurrent-run guard).
            const justCreated = await strapi.db.query('api::payroll.payroll').findOne({
              where: {
                users_permissions_user: user.id,
                year: y.id,
                month: month.id,
                $or: [{ extra: false }, { extra: { $null: true } }],
              },
            });
            if (justCreated) {
              userPayrollsExist.push(justCreated);
              continue;
            }

            // the same amount as Bestretes «Crea»: weekly hours / 40 of each
            // working day's period salary, so a weekly distribution pays its
            // share of a full week and a month where the period changes is
            // split by days (it took the month-end period's hours / 8,
            // issues/290). Rounded to cents as the front posts it.
            const total = Number(monthSalary(year, m, dedications, festives).toFixed(2));

            const payroll = payrollData({ year, m, monthId: month.id, yearId: y.id, userId: user.id, total, dedication, emitted });

            const payrollDb = await strapi.db.query('api::payroll.payroll').create({
              data: { ...payroll, publishedAt: new Date() },
            });

            // Keep the snapshot in sync for later iterations in this run.
            userPayrolls.push(payrollDb);
            userPayrollsCreated.push(payrollDb);
          } else {
            userPayrollsExist.push(payrollExist);
          }
        }

        // the extra payments: one per extra month with something accrued on
        // 14-payment periods, besides the month's advance (issues/474)
        const extras = { created: 0, existing: 0 };
        if (dedications.some((d) => periodPayments(d) === 14)) {
          const y = years.find((ye) => ye.year == year);
          for (const m of extraMonths) {
            const month = months.find((mo) => mo.month == m);
            if (!month || !y) continue;
            const total = Math.round(extraPay(year, m, dedications, extraMonths) * 100) / 100;
            if (!(total > 0)) continue;
            const exists = userPayrolls.find(
              (up) => up.extra && idOf(up.year) === String(y.id) && idOf(up.month) === String(month.id),
            );
            if (exists) {
              extras.existing += 1;
              continue;
            }
            const emitted = moment(`${year}-${m}-01`, 'YYYY-MM-DD').endOf('month').format('YYYY-MM-DD');
            // its rates: the period of the month's end, else the last 14-payment one
            const dedication =
              salaryPeriodOn(emitted, dedications) ||
              [...dedications].filter((d) => periodPayments(d) === 14).sort((a, b) => (a.to < b.to ? 1 : -1))[0];
            const payroll = payrollData({
              year, m, monthId: month.id, yearId: y.id, userId: user.id, total, dedication, emitted, extra: true,
            });
            let payrollDb;
            try {
              payrollDb = await strapi.db.query('api::payroll.payroll').create({
                data: { ...payroll, publishedAt: new Date() },
              });
            } catch (e) {
              // made meanwhile by «Crea» on the month (payroll lifecycles)
              if (e && e.name === 'ApplicationError') {
                extras.existing += 1;
                continue;
              }
              throw e;
            }
            userPayrolls.push(payrollDb);
            extras.created += 1;
          }
        }

        userPayrollsInfo.push({
          user: user.id,
          username: user.username,
          created: userPayrollsCreated.length,
          existing: userPayrollsExist.length,
          skipped,
          extraCreated: extras.created,
          extraExisting: extras.existing,
        });
      }
    }

    return { userPayrollsInfo };
  },
}));
