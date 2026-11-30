'use strict';

/**
 * issues/465: Informes › Informe econòmic (Beta). The economic-detail rows
 * added up per project, year, month and type, and the payrolls per year.
 */

const { reportRows, payrollsByYear } = require('../src/api/project/services/economic-report');

const base = { id: 1, year: '2026', month: '03', phase: 'F', subphase: 'x', row_type: 'Serveis' };

describe('reportRows', () => {
  it('adds the forecast and executed figures up, leaving out the zeros and the originals', () => {
    const rows = reportRows(
      [
        { ...base, income_esti: 100, income_real: 0, income_orig: 9 },
        { ...base, subphase: 'y', income_esti: 50, income_real: 30 },
        { ...base, year: '2027', expense_esti: -10, expense_esti_vat: -1 },
        { ...base, month: '04', income_orig: 7, income_esti: 0 },
        { ...base, id: 2, income_esti: 1 },
      ],
      new Set([1]),
    );
    expect(rows).toEqual([
      { id: 1, year: '2026', month: '03', row_type: 'Serveis', income_esti: 150, income_real: 30 },
      { id: 1, year: '2027', month: '03', row_type: 'Serveis', expense_esti: -10, expense_esti_vat: -1 },
    ]);
  });

  it('marks the periodification apart, not a type of the same name', () => {
    const name = 'Periodificació';
    const rows = reportRows(
      [
        { ...base, row_type: name, income_esti: 5 },
        { ...base, phase: name, subphase: name, row_type: name, income_esti: 70, income_real: 60 },
      ],
      new Set([1]),
    );
    expect(rows.map((r) => [!!r.periodification, r.income_esti])).toEqual([[false, 5], [true, 70]]);
  });
});

describe('payrollsByYear', () => {
  it('the whole cost, by the payroll year', () => {
    expect(
      payrollsByYear([
        { year: { year: 2026 }, net_base: 100, irpf_base: 10, ss_base: 30, other_base: null },
        { year: { year: 2026 }, net_base: 100 },
        { year: null, net_base: 999 },
      ]),
    ).toEqual({ 2026: 240 });
  });
});

describe('GET projects/economic-report', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.doMock('../src/services/read-cache', () => ({ getReadCache: () => ({ get: async (key, loader) => loader() }) }));
    jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (uid, build) => (args) => build(args) } }));
    jest.doMock('../src/api/project/services/economic-detail-activities', () => ({
      loadActivitiesByProjectMonth: async () => new Map([[1, [{ projectId: 1, year: 2026, month: 1, hours: 10, cost: 200 }]]]),
    }));
    const line = (amount, date, extra) => ({ concept: 'l', quantity: 1, amount, date, ...extra });
    const project = (id, extra) => ({
      id,
      name: `P${id}`,
      project_state: { id: 1, name: 'Actiu' },
      project_phases: [{ name: 'F', incomes: [line(1000, '2026-02-01', { paid: true, invoice: { emitted: '2026-03-01' } })], expenses: [] }],
      ...extra,
    });
    const rows = {
      'api::project.project': [project(1), project(2, { trashed: true }), project(3, { is_mother: true })],
      'api::payroll.payroll': [{ year: { year: 2026 }, net_base: 50 }],
    };
    global.strapi = {
      db: { query: (uid) => ({ findMany: async () => rows[uid] || [] }) },
      documents: () => ({ findFirst: async () => ({ options: {} }) }),
    };
  });
  afterEach(() => {
    delete global.strapi;
  });

  it('no mothers or trashed projects; incomes planned, collected and hours', async () => {
    const controller = require('../src/api/project/controllers/project')({ strapi: global.strapi });
    const body = await controller.findEconomicReport({ query: {} });
    expect(body.projects.map((p) => p.id)).toEqual([1]);
    expect(body.payrolls_by_year).toEqual({ 2026: 50 });
    expect(new Set(body.rows.map((r) => r.id))).toEqual(new Set([1]));
    const sum = (f) => body.rows.reduce((a, r) => a + (r[f] || 0), 0);
    expect([sum('income_esti'), sum('income_real'), sum('total_real_hours_price')]).toEqual([1000, 1000, -200]);
  });
});
