'use strict';

/**
 * Informes › Informe econòmic (issues/465), Beta: the rows of «Ingressos i
 * despeses» (projects/economic-detail) added up per project, year, month and
 * type, only the forecast and the executed figures. The screen filters and
 * groups them.
 */

const FIELDS = [
  'income_esti',
  'income_real',
  'expense_esti',
  'expense_esti_vat',
  'expense_real',
  'expense_real_vat',
  'total_estimated_hours_price',
  'total_real_hours_price',
];
const PERIODIFICATION = 'Periodificació';

/**
 * @param rows economic-detail rows
 * @param wanted Set of project ids
 * @returns rows { id, year, month, row_type, periodification?, ...the FIELDS that are not 0 }
 */
function reportRows(rows, wanted) {
  const groups = new Map();
  for (const r of rows) {
    if (!wanted.has(r.id)) continue;
    const periodification = r.phase === PERIODIFICATION && r.subphase === PERIODIFICATION && r.row_type === PERIODIFICATION;
    const key = JSON.stringify([r.id, r.year, r.month, r.row_type, periodification]);
    let g = groups.get(key);
    for (const f of FIELDS) {
      const v = parseFloat(r[f]) || 0;
      if (!v) continue;
      if (!g) {
        g = { id: r.id, year: r.year, month: r.month, row_type: r.row_type };
        if (periodification) g.periodification = true;
        groups.set(key, g);
      }
      g[f] = (g[f] || 0) + v;
    }
  }
  return [...groups.values()];
}

/** The whole cost of the payrolls (net + IRPF + SS + other) per year, as Previsió econòmica adds it. */
function payrollsByYear(payrolls) {
  const byYear = {};
  for (const p of payrolls || []) {
    if (!p.year || !p.year.year) continue;
    const y = String(p.year.year);
    byYear[y] =
      (byYear[y] || 0) +
      ['net_base', 'irpf_base', 'ss_base', 'other_base'].reduce((sum, f) => sum + (Number(p[f]) || 0), 0);
  }
  return byYear;
}

module.exports = { reportRows, payrollsByYear };
