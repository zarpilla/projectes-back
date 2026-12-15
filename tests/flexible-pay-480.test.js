'use strict';

/**
 * issues/480 (2026-12-03, demo-sccl): «Retribució flexible» in Persones and
 * Bestretes. A part of the base salary exempt from IRPF in full or in part:
 * the SS and the gross stay, only the IRPF base goes down.
 *   IRPF = (base − flexible) × % IRPF + flexible × (100 − % exempt) % × % IRPF
 * «Retribució ordinària» (and every period saved before) stays exactly as it
 * was (user, 2026-12-15).
 */

const { flexibleBase, payrollIrpf, flexiblePayroll, isFlexible } = require('../src/services/flexible-pay');

describe('flexible-pay.js', () => {
  it('ordinary or no amount: nothing flexible, IRPF as before', () => {
    expect(isFlexible({})).toBe(false);
    expect(isFlexible({ remuneration: 'ordinaria', flexible_amount: 200 })).toBe(false);
    expect(isFlexible({ remuneration: 'flexible', flexible_amount: 0 })).toBe(false);
    expect(flexiblePayroll(2000, { pct_irpf: 15 })).toBeNull();
    expect(flexiblePayroll(2000, { remuneration: 'ordinaria', flexible_amount: 300, pct_irpf: 15 })).toBeNull();
    // the same float as total × pct / 100
    expect(payrollIrpf(1234.56, 15)).toBe((1234.56 * 15) / 100);
    expect(payrollIrpf(1234.56, '15.00')).toBe((1234.56 * '15.00') / 100);
    expect(payrollIrpf(1000, 0, 200, 100)).toBe(0);
  });

  it('the ticket\'s rule', () => {
    // 2.000 €, 300 € flexible, 100 % exempt, 15 %: 1.700 × 15 % = 255
    expect(payrollIrpf(2000, 15, 300, 100)).toBeCloseTo(255, 10);
    // 40 % exempt: 255 + 300 × 60 % × 15 % = 255 + 27 = 282
    expect(payrollIrpf(2000, 15, 300, 40)).toBeCloseTo(282, 10);
    // 0 % exempt: as ordinary
    expect(payrollIrpf(2000, 15, 300, 0)).toBeCloseTo(300, 10);
    // the flexible part is at most the base; the exempt % between 0 and 100
    expect(payrollIrpf(200, 15, 300, 100)).toBe(0);
    expect(payrollIrpf(2000, 15, 300, 150)).toBeCloseTo(255, 10);
  });

  it('a year of flexible amounts over the period\'s payments', () => {
    expect(flexibleBase({ remuneration: 'flexible', flexible_amount: 140 })).toBe(140);
    expect(flexibleBase({ remuneration: 'flexible', flexible_amount: 140, payments: 14 })).toBe(120);
    expect(flexiblePayroll(2000, { remuneration: 'flexible', flexible_amount: 140, payments: 14, pct_irpf: 10, pct_flexible_exempt: 100 }))
      .toEqual({ flexible_base: 120, irpf_base: expect.closeTo(188, 10) });
    // an advance smaller than the flexible amount
    expect(flexiblePayroll(100, { remuneration: 'flexible', flexible_amount: 140, pct_irpf: 10, pct_flexible_exempt: 100 }))
      .toEqual({ flexible_base: 100, irpf_base: 0 });
  });
});

describe('payrolls/create-all with a flexible period', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  function setup(periods) {
    const created = [];
    global.strapi = {
      db: {
        query: (uid) => ({
          findMany: async () => {
            if (uid === 'api::month.month') return Array.from({ length: 12 }, (_, i) => ({ id: i + 1, month: i + 1 }));
            if (uid === 'api::year.year') return [{ id: 7, year: 2026 }];
            if (uid === 'plugin::users-permissions.user') return [{ id: 5, username: 'prova' }];
            if (uid === 'api::daily-dedication.daily-dedication') return periods;
            return [];
          },
          findOne: async () => null,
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

  it('flexible: lower IRPF and net up, SS and total unchanged; ordinary: no flexible_base', async () => {
    const { controller, created } = setup([
      { id: 1, from: '2026-01-01', to: '2026-06-30', hours: 8, monthly_salary: 2000, pct_quota: 30, pct_irpf: 15 },
      {
        id: 2, from: '2026-07-01', to: '2026-12-31', hours: 8, monthly_salary: 2000, pct_quota: 30, pct_irpf: 15,
        remuneration: 'flexible', flexible_amount: 300, pct_flexible_exempt: 100,
      },
    ]);
    await controller.createAll({ query: { year: '2026' } });
    const march = created.find((p) => p.month === 3);
    expect(march).not.toHaveProperty('flexible_base');
    expect(march.irpf_base).toBe(300);
    const september = created.find((p) => p.month === 9);
    expect(september.flexible_base).toBe(300);
    expect(september.irpf_base).toBeCloseTo(255, 6);
    expect(september.ss_base).toBe(march.ss_base);
    expect(september.total).toBe(march.total);
    expect(september.net_base).toBeCloseTo(1745, 6);
  });
});
