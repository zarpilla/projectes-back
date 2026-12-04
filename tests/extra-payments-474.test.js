'use strict';

/**
 * issues/474 (2026-12-03, Eduxarxa): some cooperatives pay 14 payments, not
 * 12. Configuració general › «Pagues»: 12, 14 or chosen per jornada period
 * (mixed), and the months of the two extra payments (June, December). A
 * 14-payment period keeps its monthly advances and gets two extra ones, each
 * accrued over the 6 months ending in its month. This guards:
 * - the settings and the payments a new period takes;
 * - the amount of an extra payment (whole, partial, none);
 * - the cost per hour with 14 salaries a year;
 * - «Crear bestretes» (payrolls/create-all) creating the extras once, apart
 *   from the month's advance.
 */

afterEach(() => {
  delete global.strapi;
});

describe('settings (payments.js)', () => {
  beforeEach(() => jest.resetModules());

  it('12 by default, June and December', () => {
    const { paymentsSettings, periodPayments } = require('../src/services/payments');
    expect(paymentsSettings(null)).toEqual({ mode: 'twelve', months: [6, 12] });
    expect(paymentsSettings({ options: { payments_mode: 'mixed', extra_pay_month_1: 12, extra_pay_month_2: 7 } })).toEqual({
      mode: 'mixed',
      months: [7, 12],
    });
    expect(periodPayments({})).toBe(12);
    expect(periodPayments({ payments: 14 })).toBe(14);
  });

  it('a new period takes 14 with «14 pagues», else 12; an update keeps them', async () => {
    let me = { options: { payments_mode: 'fourteen' } };
    global.strapi = { db: { query: () => ({ findOne: async () => me }) } };
    const { fillPayments } = require('../src/services/payments');
    expect((await fillPayments({}, true)).payments).toBe(14);
    expect((await fillPayments({ payments: 12 }, true)).payments).toBe(12);
    me = { options: { payments_mode: 'mixed' } };
    expect((await fillPayments({}, true)).payments).toBe(12);
    expect(await fillPayments({ hours: 7 }, false)).toEqual({ hours: 7 });
  });
});

describe('the amount of an extra payment (payroll-salary.js)', () => {
  beforeEach(() => jest.resetModules());
  const year = (payments, from = '2026-01-01', to = '2026-12-31') => ({ from, to, hours: 8, monthly_salary: 2000, payments });

  it('a whole semester on 14 payments: one monthly salary', () => {
    const { extraPay } = require('../src/services/payroll-salary');
    expect(extraPay(2026, 6, [year(14)])).toBeCloseTo(2000, 6);
    expect(extraPay(2026, 12, [year(14)])).toBeCloseTo(2000, 6);
  });

  it('none on 12 payments, part when it starts mid-semester', () => {
    const { extraPay } = require('../src/services/payroll-salary');
    expect(extraPay(2026, 6, [year(12)])).toBe(0);
    expect(extraPay(2026, 6, [year(null)])).toBe(0);
    // from 1 April: 91 of the 181 days of January–June
    expect(extraPay(2026, 6, [year(14, '2026-04-01')])).toBeCloseTo((2000 * 91) / 181, 6);
  });

  it('a part-time period accrues its share of the salary', () => {
    const { extraPay } = require('../src/services/payroll-salary');
    expect(extraPay(2026, 12, [{ ...year(14), hours: 4 }])).toBeCloseTo(1000, 6);
  });
});

describe('cost per hour with 14 payments (dedication-cost.js)', () => {
  beforeEach(() => jest.resetModules());

  it('counts 14 salaries (and their SS %), the fixed quota 12 times', () => {
    const { costByHourOf } = require('../src/services/dedication-cost');
    expect(costByHourOf({ monthly_salary: 2000, quota: 300 }, 1760, 8)).toBe(15.68);
    expect(costByHourOf({ monthly_salary: 2000, quota: 300, payments: 14 }, 1760, 8)).toBe(17.95);
    // 30 % SS on each of the 14 payments
    expect(costByHourOf({ monthly_salary: 2000, pct_quota: 30, payments: 14 }, 1760, 8)).toBe(20.68);
  });
});

describe('«Crear bestretes» with 14 payments', () => {
  beforeEach(() => jest.resetModules());

  function setup(existing = []) {
    const created = [];
    global.strapi = {
      db: {
        query: (uid) => ({
          findMany: async () => {
            if (uid === 'api::month.month') return Array.from({ length: 12 }, (_, i) => ({ id: i + 1, month: i + 1 }));
            if (uid === 'api::year.year') return [{ id: 7, year: 2026 }];
            if (uid === 'plugin::users-permissions.user') return [{ id: 1, username: 'anna' }];
            if (uid === 'api::daily-dedication.daily-dedication') {
              return [{ id: 11, from: '2026-01-01', to: '2026-12-31', hours: 8, monthly_salary: 2000, pct_irpf: 10, quota: 300, payments: 14 }];
            }
            if (uid === 'api::payroll.payroll') return existing;
            return [];
          },
          findOne: async () => (uid === 'api::me.me' ? { options: { payments_mode: 'fourteen' } } : null),
          create: async ({ data }) => {
            created.push(data);
            return { id: created.length, ...data, year: { id: data.year }, month: { id: data.month } };
          },
        }),
      },
    };
    jest.doMock('@strapi/strapi', () => ({
      factories: { createCoreController: (uid, fn) => fn({ strapi: global.strapi }) },
    }));
    return { controller: require('../src/api/payroll/controllers/payroll'), created };
  }

  it('creates the 12 advances and the June and December extras', async () => {
    const { controller, created } = setup();
    const { userPayrollsInfo } = await controller.createAll({ query: { year: '2026' } });
    expect(userPayrollsInfo[0]).toMatchObject({ created: 12, extraCreated: 2 });
    const extras = created.filter((p) => p.extra);
    expect(extras.map((p) => p.month)).toEqual([6, 12]);
    expect(extras[0]).toMatchObject({ total_base: 2000, irpf_base: 200, ss_base: 0, emitted: '2026-06-30', net_base: 1800 });
    // the month's advance keeps its fixed quota
    expect(created.find((p) => !p.extra && p.month === 6).ss_base).toBe(300);
  });

  it("a monthly advance already there doesn't stop the extra, nor the other way round; none twice", async () => {
    const june = { id: 90, year: { id: 7 }, month: { id: 6 }, extra: null };
    const decExtra = { id: 91, year: { id: 7 }, month: { id: 12 }, extra: true };
    const { controller, created } = setup([june, decExtra]);
    const { userPayrollsInfo } = await controller.createAll({ query: { year: '2026' } });
    expect(userPayrollsInfo[0]).toMatchObject({ created: 11, existing: 1, extraCreated: 1, extraExisting: 1 });
    expect(created.filter((p) => p.extra).map((p) => p.month)).toEqual([6]);
    expect(created.some((p) => !p.extra && p.month === 12)).toBe(true);
  });
});
