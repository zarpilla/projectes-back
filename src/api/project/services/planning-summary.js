'use strict';

const { calculateEstimatedTotals } = require('./projectFinancials');
const { fiscalYearOf } = require('../../../services/fiscal-year');

const DAY = /^\d{4}-\d{2}-\d{2}/;
const TYPES = ['week', 'month'];
// more rows than any project has, and few enough to compute per keystroke
const MAX_ROWS = 2000;

/** The rows of the form, as the engine reads a planned hours line; bad ones are left out. */
function cleanRows(rows) {
  return (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS).flatMap((r) => {
    const user = Number(r && r.user);
    const quantity = Number(r && r.quantity);
    if (!(user > 0) || !Number.isFinite(quantity) || !DAY.test(r.from) || !DAY.test(r.to)) return [];
    const from = String(r.from).substring(0, 10);
    const to = String(r.to).substring(0, 10);
    // a range of centuries is a typing mistake: it would be walked day by day
    if (Math.abs(Number(to.substring(0, 4)) - Number(from.substring(0, 4))) > 50) return [];
    return [
      {
        from,
        to,
        quantity,
        quantity_type: TYPES.includes(r.quantity_type) ? r.quantity_type : 'total',
        users_permissions_user: { id: user },
      },
    ];
  });
}

/**
 * The planned hours of a project per person and year, with their cost
 * (issues/464): the table under the planning Gantt. The rows come from the
 * form, saved or not; the engine is the project totals' (calculateEstimatedTotals,
 * each working day at the jornada that covers it), and the years are the
 * Resum's (fiscal years), so once saved they add up to «Cost de les hores».
 *
 * @returns [{ user, year, hours, cost }]
 */
async function planningSummary(rows, dailyDedications, festives, startMonth = 1) {
  const hours = cleanRows(rows);
  if (!hours.length) return [];
  const { totalsByDay } = await calculateEstimatedTotals(
    { id: 0, name: '' },
    [{ incomes: [{ estimated_hours: hours }] }],
    dailyDedications,
    festives,
    false,
    { lean: true, pure: true },
  );
  const cells = new Map();
  for (const t of totalsByDay) {
    const year = fiscalYearOf(t.day, startMonth);
    const key = `${t.userId}.${year}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { user: t.userId, year, hours: 0, cost: 0 };
      cells.set(key, cell);
    }
    cell.hours += t.q;
    cell.cost += t.q * t.costByHour;
  }
  return [...cells.values()];
}

module.exports = { planningSummary, MAX_ROWS };
