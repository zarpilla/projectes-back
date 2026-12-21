'use strict';

/**
 * issues/511 (2026-12-21): expenses (received invoices and other expenses,
 * diets included) can be deleted unless that would put VAT/IRPF out of step:
 * paid (or with partial payments, or validated in Tresoreria), VAT or IRPF
 * settled, in a filed VAT return, or «Modificable» off. A document of zero
 * moves no money, so «paid» doesn't stop it. Deleting drops the expense's
 * «Assignar document» rows and marks its projects dirty (before, beforeDelete
 * read the row without its projects and marked none).
 */

const EXPENSE = 'api::received-expense.received-expense';
const INVOICE = 'api::received-invoice.received-invoice';

let rows;
let validations;
let vatReturns;
let projectDocuments;
let deletedProjectDocuments;
let dirty;

function load(uid) {
  jest.resetModules();
  dirty = [];
  jest.doMock('../src/api/project/services/totalsRefreshScheduler', () => ({
    scheduleFromEntityProjects: async (e) => {
      if (!e) return;
      if (e.project) dirty.push(e.project.id || e.project);
      (e.projects || []).forEach((p) => dirty.push(p.id));
    },
    scheduleFromPhaseRows: async (uid, where, extra = []) => {
      dirty.push(...extra);
      dirty.push(`phase:${JSON.stringify(where)}`);
    },
  }));
  global.strapi = {
    db: {
      query: (q) => ({
        findOne: async ({ where }) => (rows[q] || []).find((r) => r.id === where.id) || null,
        count: async ({ where }) => validations.filter((v) => v.entity_type === where.entity_type && v.entity_id === where.entity_id).length,
        findMany: async ({ where } = {}) => {
          if (q === 'api::vat-return.vat-return') return vatReturns;
          if (q === 'api::project-document.project-document') {
            const [field, id] = Object.entries(where)[0];
            return projectDocuments.filter((d) => d[field] === id);
          }
          return [];
        },
        delete: async ({ where }) => deletedProjectDocuments.push(where.id),
      }),
    },
  };
  const file = uid === INVOICE ? 'received-invoice/content-types/received-invoice' : 'received-expense/content-types/received-expense';
  return require(`../src/api/${file}/lifecycles.js`);
}

const del = (lc, id) => lc.beforeDelete({ params: { where: { id } } });

beforeEach(() => {
  validations = [];
  vatReturns = [];
  projectDocuments = [];
  deletedProjectDocuments = [];
  rows = {
    [EXPENSE]: [
      { id: 1, total: 40, total_vat: 0, total_irpf: 0, paid: false, projects: [{ id: 7 }] },
      { id: 2, total: 0, total_vat: 0, total_irpf: 0, paid: true, paid_date: '2026-03-01' },
      { id: 3, total: 40, paid: true, paid_date: '2026-03-01' },
      { id: 4, total: 40, partial_payments: [{ id: 'a', date: '2026-03-01', amount: 10 }] },
      { id: 5, total: 121, total_vat: 21, vat_paid_date: '2026-04-20' },
      { id: 6, total: 85, total_irpf: -15, irpf_paid_date: '2026-04-20' },
      { id: 8, total: 40, updatable: false },
      { id: 9, total: 0, total_vat: 0, total_irpf: 0, updatable: false },
    ],
    [INVOICE]: [{ id: 21, total: 121, total_vat: 21, project: { id: 3 } }],
  };
});

afterEach(() => {
  delete global.strapi;
});

describe('deleting an expense (issues/511)', () => {
  it('deletes an unpaid expense without VAT/IRPF settled, and marks its projects dirty', async () => {
    projectDocuments = [{ id: 50, received_expense: 1, project: { id: 9 } }];
    const lc = load(EXPENSE);
    await expect(del(lc, 1)).resolves.toBeUndefined();
    expect(deletedProjectDocuments).toEqual([50]);
    expect(dirty).toEqual(expect.arrayContaining([7, 9, 'phase:{"expense":1}']));
  });

  it('deletes a diet left at zero even if it was marked paid', async () => {
    await expect(del(load(EXPENSE), 2)).resolves.toBeUndefined();
  });

  it.each([
    [3, 'està pagada o té pagaments'],
    [4, 'està pagada o té pagaments'],
    [5, "té l'IVA saldat"],
    [6, "té l'IRPF saldat"],
    [8, 'té «Modificable» desactivat'],
    [9, 'té «Modificable» desactivat'],
  ])('refuses expense %i: %s', async (id, reason) => {
    await expect(del(load(EXPENSE), id)).rejects.toThrow(reason);
    expect(deletedProjectDocuments).toEqual([]);
  });

  it('refuses one validated in Tresoreria / bank reconciliation', async () => {
    validations = [{ entity_type: 'received-expenses', entity_id: 1 }];
    await expect(del(load(EXPENSE), 1)).rejects.toThrow('validada');
  });

  it('refuses a received invoice that is in a filed VAT return, naming it', async () => {
    vatReturns = [
      { id: 1, model: '303', year: 2026, period: 1, documents: { 'received-invoices:21:21:c': { kind: 'received-invoices', id: 21 } } },
      { id: 2, model: '303', year: 2026, period: 2, documents: { 'received-expenses:21:21:c': { kind: 'received-expenses', id: 21 } } },
    ];
    await expect(del(load(INVOICE), 21)).rejects.toThrow("és en un model d'IVA presentat (model 303 1T 2026)");
  });

  it('deletes a received invoice that is in no filed return', async () => {
    vatReturns = [{ id: 1, model: '303', year: 2026, period: 1, documents: JSON.stringify({ x: { kind: 'received-invoices', id: 99 } }) }];
    await expect(del(load(INVOICE), 21)).resolves.toBeUndefined();
    expect(dirty).toEqual(expect.arrayContaining([3, 'phase:{"invoice":21}']));
  });
});
