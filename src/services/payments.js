'use strict';
/* global strapi */

/**
 * 12 or 14 payments a year (issues/474). Configuració general › «Persones i
 * dietes» › «Pagues»: 12 (prorated, as before), 14, or chosen on each jornada
 * period of Persones (mixed); and the months of the two extra payments (June
 * and December). Each period keeps its `payments` (none: 12), as it keeps its
 * full-time hours (issues/475).
 *
 * With 14, the base salary of the period is each of the 14 payments: the
 * monthly advances don't change and two extra advances are added
 * (payroll-salary.js extraPay). Its cost per hour counts 14 salaries a year.
 */
const MODES = ['twelve', 'fourteen', 'mixed'];
const DEFAULT_MONTHS = [6, 12];

const monthOrNull = (v) => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 12 ? Number(v) : null);

// { mode, months } from me.options
function paymentsSettings(me) {
  const options = (me && me.options) || {};
  const mode = MODES.includes(options.payments_mode) ? options.payments_mode : 'twelve';
  const months = [
    monthOrNull(options.extra_pay_month_1) || DEFAULT_MONTHS[0],
    monthOrNull(options.extra_pay_month_2) || DEFAULT_MONTHS[1],
  ];
  // the same month twice would be one extra a year while the cost per hour
  // counts 14 salaries: June and December (review of issues/474)
  if (months[0] === months[1]) return { mode, months: [...DEFAULT_MONTHS] };
  return { mode, months: months.sort((a, b) => a - b) };
}

// The months an extra payment accrues over: from the month after the other
// extra one up to its own (June and December: 6 and 6; July and December: Jan–Jul
// for July, Aug–Dec for December). The two extras cover the 12 months once,
// whatever the months (they were always the 6 months before, so July and
// December counted July twice and January never; review of issues/474).
function accrualMonths(month, months = DEFAULT_MONTHS) {
  const list = [...new Set((months || []).map(Number))].sort((a, b) => a - b);
  const i = list.indexOf(Number(month));
  if (list.length < 2 || i < 0) return 6;
  const previous = list[(i - 1 + list.length) % list.length];
  return (Number(month) - previous + 12) % 12 || 12;
}

async function loadPaymentsSettings() {
  const me = await strapi.db.query('api::me.me').findOne({ populate: { options: true } });
  return paymentsSettings(me);
}

// a period's payments a year: 14 or 12 (those saved before: 12)
const periodPayments = (period) => (Number(period && period.payments) === 14 ? 14 : 12);

// A new period without payments takes those of the mode: 14 with «14 pagues»,
// else 12 (mixed: 12 until one picks 14). An update leaves them alone.
async function fillPayments(data, isCreate) {
  if (!isCreate || Number(data.payments) === 12 || Number(data.payments) === 14) return data;
  const { mode } = await loadPaymentsSettings();
  data.payments = mode === 'fourteen' ? 14 : 12;
  return data;
}

module.exports = { paymentsSettings, loadPaymentsSettings, periodPayments, fillPayments, accrualMonths, DEFAULT_MONTHS };
