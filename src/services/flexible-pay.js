'use strict';

/**
 * Retribució flexible (issues/480). A jornada period of Persones is
 * «Retribució ordinària» (every period saved before, and the default) or
 * «Retribució flexible»: an amount a month of the base salary that is exempt
 * from IRPF in full or in part (`pct_flexible_exempt`). It doesn't reduce the
 * gross salary nor the SS base, only the income IRPF is withheld on:
 *
 *   IRPF = (base − flexible) × % IRPF + flexible × (100 − % exempt) % × % IRPF
 *
 * The cost per hour doesn't change (IRPF is the worker's, not a cost).
 *
 * The flexible amount is a month's, as the base salary, and isn't scaled by
 * the hours of the jornada (it's what the person gets). A year is 12 of them,
 * spread over all the period's payments: 12 each × 12, or × 12 / 14 each of
 * the 14 with extra payments (issues/474). Each advance keeps its own
 * `flexible_base` («Base de retribució flexible» in Bestretes), editable.
 *
 * The front does the same in src/domain/flexiblePay.js: keep both in step.
 */
const { periodPayments } = require('./payments');

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (v) => Math.round(v * 100) / 100;

const isFlexible = (dedication) =>
  !!dedication && dedication.remuneration === 'flexible' && num(dedication.flexible_amount) > 0;

// the flexible amount of each of the period's payments (0 when ordinary)
function flexibleBase(dedication) {
  if (!isFlexible(dedication)) return 0;
  return round2((num(dedication.flexible_amount) * 12) / periodPayments(dedication));
}

// The IRPF of an advance of base `total`. Without a flexible part it is
// total × % IRPF / 100, as it always was; the flexible part is at most the base.
function payrollIrpf(total, pctIrpf, flexible = 0, pctExempt = 0) {
  if (!num(pctIrpf)) return 0;
  const flex = Math.min(Math.max(num(flexible), 0), Math.max(num(total), 0));
  if (!flex) return (total * pctIrpf) / 100;
  const exempt = Math.min(Math.max(num(pctExempt), 0), 100);
  return ((num(total) - flex) * num(pctIrpf) + (flex * (100 - exempt) * num(pctIrpf)) / 100) / 100;
}

// what payrollData adds to an advance of `total` for a flexible period: its
// base (capped at the advance) and IRPF; nothing for an ordinary one
function flexiblePayroll(total, dedication) {
  const base = flexibleBase(dedication);
  if (!base) return null;
  const flexible = round2(Math.min(base, Math.max(num(total), 0)));
  return {
    flexible_base: flexible,
    irpf_base: payrollIrpf(total, dedication.pct_irpf, flexible, dedication.pct_flexible_exempt),
  };
}

module.exports = { isFlexible, flexibleBase, payrollIrpf, flexiblePayroll };
