'use strict';

/**
 * issues/464: the table under a project's planning Gantt, hours and cost per
 * person and year of the rows in the form (saved or not). It must add up to
 * the Resum's «Cost de les hores», so it uses the totals' engine.
 */

const { planningSummary, MAX_ROWS } = require('../src/api/project/services/planning-summary');
const { calculateEstimatedTotals } = require('../src/api/project/services/projectFinancials');

const dedications = [
  { from: '2026-01-01', to: '2026-06-30', costByHour: 20, users_permissions_user: { id: 5 } },
  { from: '2026-07-01', to: '2027-12-31', costByHour: 22, users_permissions_user: { id: 5 } },
  { from: '2026-01-01', to: '2026-12-31', costByHour: 18, users_permissions_user: { id: 6 } },
];
const festives = [{ date: '2026-01-06', users_permissions_user: null }];
const row = (user, from, to, quantity, quantity_type = 'total') => ({ user, from, to, quantity, quantity_type });
const cell = (cells, user, year) => cells.find((c) => c.user === user && c.year === year);

describe('planningSummary (issues/464)', () => {
  it('per person and year, at the jornada of each day', async () => {
    const cells = await planningSummary([row(5, '2026-03-02', '2026-03-13', 100), row(5, '2027-03-01', '2027-03-12', 10), row(6, '2026-03-02', '2026-03-13', 5)], dedications, festives);
    expect(cells).toHaveLength(3);
    expect(cell(cells, 5, '2026').cost).toBeCloseTo(2000, 6);
    expect(cell(cells, 5, '2026').hours).toBeCloseTo(100, 6);
    expect(cell(cells, 5, '2027').cost).toBeCloseTo(220, 6);
    expect(cell(cells, 6, '2026').cost).toBeCloseTo(90, 6);
  });

  it('adds up to the project totals, crossing years, jornades and festives', async () => {
    const rows = [row(5, '2026-01-01', '2027-06-30', 333), row(5, '2026-05-01', '2026-08-31', 6, 'week'), row(6, '2026-01-01', '2026-03-31', 20, 'month')];
    const cells = await planningSummary(rows, dedications, festives);
    const totals = await calculateEstimatedTotals(
      { id: 1, name: 'P' },
      [{ incomes: [{ estimated_hours: rows.map((r) => ({ ...r, users_permissions_user: { id: r.user } })) }] }],
      dedications, festives, false, { lean: true, pure: true },
    );
    const sum = (k) => cells.reduce((a, c) => a + c[k], 0);
    expect(sum('hours')).toBeCloseTo(totals.total_estimated_hours, 6);
    expect(sum('cost')).toBeCloseTo(totals.total_estimated_hours_price, 6);
  });

  it('by fiscal year when the entity has one', async () => {
    const cells = await planningSummary([row(5, '2027-02-01', '2027-02-05', 10)], dedications, festives, 9);
    expect(cells.map((c) => c.year)).toEqual(['2026']);
  });

  it('a person without a jornada: hours at no cost', async () => {
    const [c] = await planningSummary([row(9, '2026-03-02', '2026-03-06', 10)], dedications, festives);
    expect(c.hours).toBeCloseTo(10, 6);
    expect(c.cost).toBe(0);
  });

  it('leaves out what it cannot read', async () => {
    expect(await planningSummary(null, dedications, festives)).toEqual([]);
    expect(await planningSummary([null, row(0, '2026-03-02', '2026-03-06', 1), row(5, null, '2026-03-06', 1), row(5, '2026-03-02', '2926-03-06', 1), row(5, '2026-03-02', '2026-03-06', 'x')], dedications, festives)).toEqual([]);
    expect(MAX_ROWS).toBeGreaterThan(500);
  });
});
