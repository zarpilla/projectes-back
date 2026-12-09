'use strict';

const { round2 } = require('./balances');
const { irpfLink } = require('./payroll-groups');

/**
 * Grouped «IRPF Factura» lines in Tresoreria (issues/485): it showed one line
 * per invoice or expense with IRPF, and the detail is already on the IRPF
 * page. As the payroll IRPF (issues/347), the lines of one model 111
 * declaration become one: same quarter of the document, payment date, bank
 * account and paid state. The amount is their sum and the concept links to
 * that quarter of the IRPF page. A group of one keeps its document's line.
 *
 * Each row carries `irpf_quarter` ("2026-3", from the document's date) while
 * it is built; it is dropped from the answer. A grouped line keeps a project
 * only when all its documents are of the same one, and carries
 * `project_amounts` ({ project id: amount }) so that the browser's project
 * filter (issues/416) still takes the part of the chosen projects.
 */
const dateKey = (row) => (row.date && row.date.isValid && row.date.isValid() ? row.date.format('YYYY-MM-DD') : '');

const groupKey = (row) => [row.irpf_quarter || '', dateKey(row), row.bank_account || '', row.paid ? 1 : 0].join('|');

const unique = (list) => [...new Set(list)];

function groupedConcept(quarter, count) {
  const [year, q] = String(quarter).split('-');
  return `IRPF factures ${year} T${q} (${count} factures)`;
}

function groupInvoiceIrpfRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    // a document without date can't be put in a declaration: it stays alone
    const key = row.irpf_quarter ? groupKey(row) : `alone|${groups.size}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const out = [];
  for (const members of groups.values()) {
    if (members.length === 1) {
      const { irpf_quarter, ...row } = members[0];
      out.push(row);
      continue;
    }
    const first = members[0];
    const projects = unique(members.map((m) => m.project_id || 0));
    const project_amounts = {};
    for (const m of members) {
      const id = m.project_id || 0;
      project_amounts[id] = round2((project_amounts[id] || 0) + (m.total_amount || 0));
    }
    const keys = members.map((m) => m.validation_key).filter(Boolean);
    const [year, quarter] = first.irpf_quarter.split('-');
    out.push({
      project_name: projects.length === 1 ? first.project_name : '',
      project_id: projects.length === 1 ? first.project_id : 0,
      project_amounts,
      type: first.type,
      concept: groupedConcept(first.irpf_quarter, members.length),
      total_amount: round2(members.reduce((sum, m) => sum + (m.total_amount || 0), 0)),
      date: first.date,
      date_error: members.some((m) => m.date_error),
      paid: first.paid,
      contact: unique(members.map((m) => m.contact).filter((c) => c && c !== '-')).join(', '),
      to: irpfLink(`${year}-${String(quarter * 3).padStart(2, '0')}`),
      bank_account: first.bank_account,
      irpf_count: members.length,
      validation_key: keys[0] || null,
      validation_keys: keys,
      is_validated: members.every((m) => m.is_validated),
    });
  }
  return out;
}

// "2026-3" for a document of 2026-08-14, '' without date
const irpfQuarterOf = (emitted) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(emitted || ''));
  return m ? `${m[1]}-${Math.ceil(Number(m[2]) / 3)}` : '';
};

module.exports = { groupInvoiceIrpfRows, irpfQuarterOf };
