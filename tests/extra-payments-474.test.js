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

// review of issues/474: the extras always took the 6 months before their
// month, so with July and December July counted twice and January never, and
// the same month twice gave one extra a year for 14 salaries in the cost
describe('the months an extra accrues over (review of issues/474)', () => {
  beforeEach(() => jest.resetModules());
  const year = (payments, from = '2026-01-01', to = '2026-12-31') => ({ from, to, hours: 8, monthly_salary: 2000, payments });

  it('from the month after the other extra up to its own', () => {
    const { accrualMonths } = require('../src/services/payments');
    expect(accrualMonths(6, [6, 12])).toBe(6);
    expect(accrualMonths(12, [6, 12])).toBe(6);
    expect(accrualMonths(7, [7, 12])).toBe(7);
    expect(accrualMonths(12, [7, 12])).toBe(5);
    expect(accrualMonths(3, [3, 9])).toBe(6);
  });

  it('July and December: January counts for July, July only once', () => {
    const { extraPay } = require('../src/services/payroll-salary');
    // 14 payments only in January: the July extra has its share of January
    const january = [year(14, '2026-01-01', '2026-01-31')];
    expect(extraPay(2026, 7, january, [7, 12])).toBeCloseTo((2000 * 31) / 212, 6);
    expect(extraPay(2026, 12, january, [7, 12])).toBe(0);
    // from 1 July: the July extra has July, December the rest; one salary in all
    const fromJuly = [year(14, '2026-07-01')];
    const july = extraPay(2026, 7, fromJuly, [7, 12]);
    const december = extraPay(2026, 12, fromJuly, [7, 12]);
    expect(july).toBeCloseTo((2000 * 31) / 212, 6);
    expect(december).toBeCloseTo(2000, 6);
    // a whole year on 14: two salaries, whatever the months
    expect(extraPay(2026, 7, [year(14)], [7, 12]) + extraPay(2026, 12, [year(14)], [7, 12])).toBeCloseTo(4000, 6);
  });

  it('the same month twice is June and December', () => {
    const { paymentsSettings } = require('../src/services/payments');
    expect(paymentsSettings({ options: { payments_mode: 'fourteen', extra_pay_month_1: 6, extra_pay_month_2: 6 } }).months).toEqual([6, 12]);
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

  function setup(existing = [], options = { payments_mode: 'fourteen' }, from = '2026-01-01') {
    const created = [];
    global.strapi = {
      db: {
        query: (uid) => ({
          findMany: async () => {
            if (uid === 'api::month.month') return Array.from({ length: 12 }, (_, i) => ({ id: i + 1, month: i + 1 }));
            if (uid === 'api::year.year') return [{ id: 7, year: 2026 }];
            if (uid === 'plugin::users-permissions.user') return [{ id: 1, username: 'anna' }];
            if (uid === 'api::daily-dedication.daily-dedication') {
              return [{ id: 11, from, to: '2026-12-31', hours: 8, monthly_salary: 2000, pct_irpf: 10, quota: 300, payments: 14 }];
            }
            if (uid === 'api::payroll.payroll') return existing;
            return [];
          },
          findOne: async () => (uid === 'api::me.me' ? { options } : null),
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

  it('July and December: each extra over the months since the other one (review of issues/474)', async () => {
    const { controller, created } = setup([], { payments_mode: 'fourteen', extra_pay_month_1: 7, extra_pay_month_2: 12 }, '2026-07-01');
    await controller.createAll({ query: { year: '2026' } });
    const extras = created.filter((p) => p.extra);
    expect(extras.map((p) => p.month)).toEqual([7, 12]);
    // July: 31 of the 212 days January–July; December: all of August–December
    expect(extras[0].total_base).toBe(Math.round(((2000 * 31) / 212) * 100) / 100);
    expect(extras[1].total_base).toBe(2000);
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

// review of issues/474: «Crea» on the month and «Crear bestretes» each looked
// for the extra before saving it, so both at once could make two
describe('one extra payment a person and month', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => {
    delete global.strapi;
  });

  const lifecyclesWith = (existing) => {
    const findOne = jest.fn(async () => existing);
    global.strapi = { db: { query: () => ({ findOne }) } };
    jest.doMock('../src/services/me-settings', () => ({ getMe: async () => ({}) }));
    return { lifecycles: require('../src/api/payroll/content-types/payroll/lifecycles'), findOne };
  };
  const extra = { extra: true, users_permissions_user: 1, year: { id: 7 }, month: 6, net_base: 1800 };

  it('refuses a second extra of the same month', async () => {
    const { lifecycles, findOne } = lifecyclesWith({ id: 91 });
    await expect(lifecycles.beforeCreate({ params: { data: { ...extra } } })).rejects.toMatchObject({
      name: 'ApplicationError',
      message: "Ja hi ha la paga extra d'aquest mes",
    });
    expect(findOne.mock.calls[0][0].where).toEqual({
      extra: true,
      users_permissions_user: { id: 1 },
      year: { id: 7 },
      month: { id: 6 },
    });
  });

  it('lets the first one through, and the monthly advances as before', async () => {
    const { lifecycles } = lifecyclesWith(null);
    await expect(lifecycles.beforeCreate({ params: { data: { ...extra } } })).resolves.toBeUndefined();
    const again = lifecyclesWith({ id: 90 });
    await expect(
      again.lifecycles.beforeCreate({ params: { data: { ...extra, extra: false } } }),
    ).resolves.toBeUndefined();
    expect(again.findOne).not.toHaveBeenCalled();
  });

  it('«Crear bestretes» counts an extra made meanwhile as existing', async () => {
    const { ApplicationError } = require('@strapi/utils').errors;
    global.strapi = {
      db: {
        query: (uid) => ({
          findMany: async () => {
            if (uid === 'api::month.month') return Array.from({ length: 12 }, (_, i) => ({ id: i + 1, month: i + 1 }));
            if (uid === 'api::year.year') return [{ id: 7, year: 2026 }];
            if (uid === 'plugin::users-permissions.user') return [{ id: 1, username: 'anna' }];
            if (uid === 'api::daily-dedication.daily-dedication') {
              return [{ id: 11, from: '2026-01-01', to: '2026-12-31', hours: 8, monthly_salary: 2000, quota: 300, payments: 14 }];
            }
            return [];
          },
          findOne: async () => (uid === 'api::me.me' ? { options: { payments_mode: 'fourteen' } } : null),
          create: async ({ data }) => {
            if (data.extra && data.month === 6) throw new ApplicationError("Ja hi ha la paga extra d'aquest mes");
            return { id: 1, ...data, year: { id: data.year }, month: { id: data.month } };
          },
        }),
      },
    };
    jest.doMock('@strapi/strapi', () => ({
      factories: { createCoreController: (uid, fn) => fn({ strapi: global.strapi }) },
    }));
    const controller = require('../src/api/payroll/controllers/payroll');
    const { userPayrollsInfo } = await controller.createAll({ query: { year: '2026' } });
    expect(userPayrollsInfo[0]).toMatchObject({ created: 12, extraCreated: 1, extraExisting: 1 });
  });
});
