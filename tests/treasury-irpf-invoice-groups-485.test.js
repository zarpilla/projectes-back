'use strict';

/**
 * issues/485 (2026-12-05, Resilience): Tresoreria listed the IRPF of every
 * invoice and expense on its own line; the detail is already on the IRPF page.
 * As with the payroll IRPF (issues/347), the lines of one model 111
 * declaration (document quarter, payment date, bank account, paid state)
 * become one line, linked to that quarter of the IRPF page, and the totals do
 * not change.
 */

const moment = require('moment');
const { treasuryDb } = require('./helpers/treasury-db');
const { groupInvoiceIrpfRows, irpfQuarterOf } = require('../src/api/treasury/services/irpf-invoice-groups');

jest.mock('../src/services/me-settings', () => ({
  getMe: async () => ({ bank_account_default: { id: 1, name: 'Banc' }, options: {} }),
}));

const row = (id, extra = {}) => ({
  project_name: 'P1',
  project_id: 1,
  type: 'IRPF Factura',
  concept: `F${id}`,
  total_amount: -10,
  date: moment('2026-10-20'),
  date_error: false,
  paid: false,
  contact: `Proveïdora ${id}`,
  to: `/document/${id}/received-invoices`,
  bank_account: 'Banc',
  validation_key: `received-invoices:${id}:irpf`,
  is_validated: false,
  irpf_quarter: '2026-3',
  ...extra,
});

describe('grouping the invoice IRPF lines (issues/485)', () => {
  it('the quarter of a document', () => {
    expect(irpfQuarterOf('2026-08-14')).toBe('2026-3');
    expect(irpfQuarterOf('2026-12-31')).toBe('2026-4');
    expect(irpfQuarterOf(null)).toBe('');
  });

  it('makes one line per declaration, linked to its quarter of the IRPF page', () => {
    const out = groupInvoiceIrpfRows([
      row(1),
      row(2, { total_amount: -5.25, project_id: 2, project_name: 'P2', contact: '-' }),
      row(3, { project_id: 2, project_name: 'P2', is_validated: true }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      type: 'IRPF Factura',
      concept: 'IRPF factures 2026 T3 (3 factures)',
      total_amount: -25.25,
      to: '/irpf?any=2026&trimestre=3',
      project_id: 0,
      project_name: '',
      project_amounts: { 1: -10, 2: -15.25 },
      contact: 'Proveïdora 1, Proveïdora 3',
      irpf_count: 3,
      validation_keys: ['received-invoices:1:irpf', 'received-invoices:2:irpf', 'received-invoices:3:irpf'],
      is_validated: false,
    });
    expect(out[0]).not.toHaveProperty('irpf_quarter');
  });

  it('keeps the project when all the documents are of the same one', () => {
    const [line] = groupInvoiceIrpfRows([row(1), row(2)]);
    expect(line).toMatchObject({ project_id: 1, project_name: 'P1', project_amounts: { 1: -20 } });
  });

  it('separates quarters, payment dates, paid state and documents without date', () => {
    const out = groupInvoiceIrpfRows([
      row(1),
      row(2, { irpf_quarter: '2026-2' }),
      row(3, { paid: true }),
      row(4, { date: moment('2026-10-21') }),
      row(5, { irpf_quarter: '' }),
      row(6, { irpf_quarter: '' }),
      row(7),
    ]);
    expect(out).toHaveLength(6);
    // a group of one keeps its document's line
    const alone = out.find((r) => r.concept === 'F2');
    expect(alone).toMatchObject({ to: '/document/2/received-invoices', total_amount: -10 });
    expect(alone).not.toHaveProperty('irpf_quarter');
  });
});

describe('Tresoreria forecast (issues/485)', () => {
  const doc = (id, emitted, extra = {}) => ({
    id,
    code: `D${id}`,
    emitted,
    paid: true,
    paid_date: emitted,
    total_base: 100,
    total: 85,
    total_vat: 0,
    total_irpf: 15,
    irpf_paid_date: null,
    projects: [],
    ...extra,
  });
  const year = moment().year();
  const q = `${year}-01-15`;

  async function forecast() {
    jest.resetModules();
    global.strapi = {
      db: {
        ...treasuryDb(),
        query: (uid) => ({
          findMany: async () =>
            ({
              'api::received-invoice.received-invoice': [doc(1, q), doc(2, `${year}-02-10`, { total_irpf: 7.5 })],
              'api::received-expense.received-expense': [doc(3, `${year}-03-31`, { document_type: { name: 'Tiquet' } })],
            })[uid] || [],
          findOne: async () => null,
          count: async () => 0,
        }),
      },
      log: { info() {}, warn() {}, error() {}, debug() {} },
    };
    jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (uid, build) => build } }));
    const controller = require('../src/api/treasury/controllers/treasury.js');
    const ctx = {
      query: { _limit: '-1', year: String(year), periodification: 'no', project_likelihoods: 'null' },
      state: { user: { id: 20 } },
      send(body) {
        this.body = body;
      },
    };
    ctx.request = { query: ctx.query };
    const actions = typeof controller === 'function' ? controller({ strapi: global.strapi }) : controller;
    return (await actions.forecast(ctx)) || ctx.body;
  }

  afterEach(() => {
    delete global.strapi;
  });

  it('shows the IRPF of the first quarter\'s invoices and expenses as one line, same total', async () => {
    const { treasury } = await forecast();
    const irpf = treasury.filter((r) => r.type === 'IRPF Factura');
    expect(irpf).toHaveLength(1);
    expect(irpf[0]).toMatchObject({
      total_amount: -37.5,
      to: `/irpf?any=${year}&trimestre=1`,
      concept: `IRPF factures ${year} T1 (3 factures)`,
      irpf_count: 3,
    });
    expect(irpf[0].validation_keys.sort()).toEqual(
      ['received-expenses:3:irpf', 'received-invoices:1:irpf', 'received-invoices:2:irpf'].sort(),
    );
  });
});
