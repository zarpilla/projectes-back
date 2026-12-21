'use strict';

/**
 * issues/510 (2026-12-21): a member or worker pays a received invoice or
 * expense of the cooperative out of her own pocket, and the cooperative pays
 * it back to her once a month or whenever. «Pagat per» on the document; the
 * «Reemborsaments» tab of Tresoreria lists what is owed to each person (her
 * diets too) and marks it reimbursed, on a date and account or «dins de la
 * nòmina». Tresoreria shows one «Reemborsament a <persona>» line per person
 * and date, pending on the last day of the month she paid.
 */

const moment = require('moment');
const { treasuryDb } = require('./helpers/treasury-db');

const RI = 'api::received-invoice.received-invoice';
const RE = 'api::received-expense.received-expense';
const DIET = 4;
const ANNA = { id: 7, username: 'anna' };
const PERE = { id: 8, username: 'pere' };

describe('«Pagat per» on save (issues/510)', () => {
  beforeEach(() => jest.resetModules());
  const { applyPaidByUser } = require('../src/api/treasury/services/reimbursements');

  it('is paid on the day she paid it, without partial payments', () => {
    const data = { paid_by_user: { set: [{ id: 7 }] }, paid: false, paid_date: '2026-03-04', partial_payments: [{ id: 'a', date: '2026-03-01', amount: 5 }] };
    applyPaidByUser(data);
    expect(data).toMatchObject({ paid: true, paid_date: '2026-03-04', partial_payments: [] });
  });

  it('without a payment date, on its emission date', () => {
    const data = { paid_by_user: 7, emitted: '2026-03-02' };
    applyPaidByUser(data);
    expect(data).toMatchObject({ paid: true, paid_date: '2026-03-02' });
    const update = { paid_by_user: 7 };
    applyPaidByUser(update, { paid_date: null, emitted: '2026-02-10' });
    expect(update.paid_date).toBe('2026-02-10');
  });

  it('taking it off forgets the reimbursement; a save without it changes nothing', () => {
    const data = { paid_by_user: { set: [] }, reimbursed_date: '2026-03-31' };
    applyPaidByUser(data);
    expect(data).toMatchObject({ reimbursed_date: null, reimbursed_in_payroll: false, reimbursed_bank_account: null });
    const other = { paid: false };
    applyPaidByUser(other);
    expect(other).toEqual({ paid: false });
  });
});

describe('what is owed to people (issues/510)', () => {
  const { reimbursementOf } = require('../src/api/treasury/services/reimbursements');

  it('a document paid by a person, until reimbursed', () => {
    const row = reimbursementOf(
      { id: 1, code: 'F1', total: 60.5, paid: true, paid_date: '2026-03-04', emitted: '2026-03-01', paid_by_user: ANNA, contact: { name: 'Renfe' }, lines: [{ concept: 'Bitllet' }] },
      'received-invoices',
    );
    expect(row).toMatchObject({ user: { id: 7, name: 'anna' }, diet: false, amount: 60.5, paid_on: '2026-03-04', reimbursed: false, contact: 'Renfe', concept: 'Bitllet' });
  });

  it('her diet: owed to the user of its contact until paid', () => {
    const diet = { id: 2, total: 20, paid: false, emitted: '2026-03-10', document_type: { id: DIET }, contact: { name: 'Pere', users_permissions_user: PERE } };
    expect(reimbursementOf(diet, 'received-expenses')).toMatchObject({ user: { id: 8 }, diet: true, amount: 20, reimbursed: false });
    expect(reimbursementOf({ ...diet, paid: true, paid_date: '2026-04-01' }, 'received-expenses')).toMatchObject({ reimbursed: true, reimbursed_date: '2026-04-01' });
    // paid in part: what is left
    expect(reimbursementOf({ ...diet, partial_payments: [{ id: 'a', date: '2026-03-20', amount: 5 }] }, 'received-expenses')).toMatchObject({ amount: 15, partial: true });
  });

  it('nobody is owed an ordinary document, nor another type addressed to a person', () => {
    expect(reimbursementOf({ id: 3, total: 10, contact: { name: 'X' } }, 'received-invoices')).toBeNull();
    expect(
      reimbursementOf({ id: 4, total: 10, document_type: { id: 1 }, contact: { users_permissions_user: PERE } }, 'received-expenses'),
    ).toBeNull();
  });
});

// a strapi stub with tables in memory, for the list and the mark / unmark
function memoryStrapi(tables) {
  const updates = [];
  const links = [];
  const linkTable = (uid, field) => ({ name: `${uid}_${field}_lnk`, joinColumn: { name: 'doc_id' }, inverseJoinColumn: { name: 'target_id' } });
  const connection = (table) => {
    const q = {
      where(w) {
        q.w = w;
        return q;
      },
      async update(values) {
        updates.push({ table, id: q.w.id, values });
        const row = (tables[table] || []).find((r) => r.id === q.w.id);
        if (row) Object.assign(row, values);
        return 1;
      },
      async del() {
        links.push({ table, op: 'del', ...q.w });
        return 1;
      },
      async insert(row) {
        links.push({ table, op: 'insert', ...row });
        return [1];
      },
    };
    return q;
  };
  global.strapi = {
    db: {
      connection,
      metadata: {
        get: (uid) => ({
          tableName: uid,
          attributes: { bank_account: { joinTable: linkTable(uid, 'bank_account') }, reimbursed_bank_account: { joinTable: linkTable(uid, 'reimbursed_bank_account') } },
        }),
      },
      query: (uid) => ({
        findMany: async () => tables[uid] || [],
        findOne: async ({ where }) => (tables[uid] || []).find((r) => r.id === where.id) || null,
      }),
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
  };
  return { updates, links };
}

describe('«Reemborsaments»: list, mark and unmark (issues/510)', () => {
  let svc;
  let tables;
  beforeEach(() => {
    jest.resetModules();
    tables = {
      [RI]: [
        { id: 1, code: 'F1', total: 100, paid: true, paid_date: '2026-03-04', paid_by_user: ANNA },
        { id: 2, code: 'F2', total: 50, paid: true, paid_date: '2026-04-02', paid_by_user: PERE, reimbursed_date: '2026-04-30' },
      ],
      [RE]: [
        { id: 3, code: 'T3', total: 12.3, paid: true, paid_date: '2026-03-20', paid_by_user: ANNA, document_type: { id: 2 } },
        { id: 4, code: 'D4', total: 20, paid: false, emitted: '2026-03-15', document_type: { id: DIET }, contact: { name: 'Anna', users_permissions_user: ANNA } },
      ],
      'api::bank-account.bank-account': [{ id: 9, name: 'Caixa' }],
    };
    svc = require('../src/api/treasury/services/reimbursements');
  });
  afterEach(() => delete global.strapi);

  it('lists the pending ones by default, per person, her diet included', async () => {
    memoryStrapi(tables);
    const rows = await svc.listReimbursements({});
    expect(rows.map((r) => `${r.kind}:${r.id}`)).toEqual(['received-invoices:1', 'received-expenses:4', 'received-expenses:3']);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(132.3);
  });

  it('filters by state, person and when she paid', async () => {
    memoryStrapi(tables);
    expect((await svc.listReimbursements({ state: 'reimbursed' })).map((r) => r.id)).toEqual([2]);
    expect((await svc.listReimbursements({ state: 'all', user: '8' })).map((r) => r.id)).toEqual([2]);
    expect((await svc.listReimbursements({ from: '2026-03-16', to: '2026-03-31' })).map((r) => r.id)).toEqual([3]);
  });

  it('marks them reimbursed on a date and account; a diet is paid then', async () => {
    const { updates, links } = memoryStrapi(tables);
    const out = await svc.markReimbursed({
      date: '2026-03-31',
      bank_account: 9,
      documents: [
        { kind: 'received-invoices', id: 1 },
        { kind: 'received-expenses', id: 4 },
        { kind: 'received-invoices', id: 2 }, // already reimbursed
        { kind: 'received-invoices', id: 99 }, // doesn't exist
      ],
    });
    expect(out).toMatchObject({ count: 2, total: 120 });
    expect(out.skipped).toEqual([{ kind: 'received-invoices', id: 2 }, { kind: 'received-invoices', id: 99 }]);
    expect(updates).toEqual([
      { table: RI, id: 1, values: { reimbursed_date: '2026-03-31', reimbursed_in_payroll: false } },
      { table: RE, id: 4, values: { paid: true, paid_date: '2026-03-31', reimbursed_date: '2026-03-31', reimbursed_in_payroll: false } },
    ]);
    expect(links.filter((l) => l.op === 'insert')).toEqual([
      { table: `${RI}_reimbursed_bank_account_lnk`, op: 'insert', doc_id: 1, target_id: 9 },
      { table: `${RE}_bank_account_lnk`, op: 'insert', doc_id: 4, target_id: 9 },
    ]);
  });

  it('«dins de la nòmina»: no account of its own', async () => {
    const { updates, links } = memoryStrapi(tables);
    await svc.markReimbursed({ date: '2026-03-31', bank_account: 9, in_payroll: true, documents: [{ kind: 'received-invoices', id: 1 }] });
    expect(updates[0].values).toEqual({ reimbursed_date: '2026-03-31', reimbursed_in_payroll: true });
    expect(links.filter((l) => l.op === 'insert')).toEqual([]);
  });

  it('refuses a bad date, no documents or an unknown account', async () => {
    memoryStrapi(tables);
    await expect(svc.markReimbursed({ date: '31/03/2026', documents: [{ kind: 'received-invoices', id: 1 }] })).rejects.toThrow(svc.ReimbursementError);
    await expect(svc.markReimbursed({ date: '2026-03-31', documents: [] })).rejects.toThrow(svc.ReimbursementError);
    await expect(
      svc.markReimbursed({ date: '2026-03-31', bank_account: 5, documents: [{ kind: 'received-invoices', id: 1 }] }),
    ).rejects.toThrow('El compte bancari no existeix.');
  });

  it('unmarks: pending again; a diet paid from its own form is left alone', async () => {
    tables[RE][1].paid = true;
    tables[RE][1].paid_date = '2026-03-20';
    const { updates } = memoryStrapi(tables);
    const out = await svc.unmarkReimbursed({ documents: [{ kind: 'received-invoices', id: 2 }, { kind: 'received-expenses', id: 4 }] });
    expect(out.unmarked).toEqual([{ kind: 'received-invoices', id: 2 }]);
    expect(out.skipped).toEqual([{ kind: 'received-expenses', id: 4 }]);
    expect(updates).toEqual([{ table: RI, id: 2, values: { reimbursed_date: null, reimbursed_in_payroll: false } }]);
  });
});

// --- Tresoreria -------------------------------------------------------------

jest.mock('../src/services/me-settings', () => ({
  getMe: async () => ({
    bank_account_default: { id: 1, name: 'Banc' },
    bank_account_payroll: { id: 2, name: 'Nòmines' },
    options: {},
  }),
}));

const year = moment().year();
const day = (m, d) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const doc = (id, fields) => ({
  id,
  code: `F${id}`,
  emitted: day(3, 1),
  paybefore: null,
  paid: true,
  paid_date: day(3, 4),
  total_base: 100,
  total: 121,
  total_vat: 21,
  total_irpf: 0,
  projects: [],
  contact: { name: 'Proveïdora' },
  ...fields,
});

async function forecast(rows) {
  global.strapi = {
    db: {
      ...treasuryDb(),
      query: (uid) => ({ findMany: async () => rows[uid] || [], findOne: async () => null, count: async () => 0 }),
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

describe('Tresoreria: reimbursements instead of the documents (issues/510)', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  const ymd = (d) => d.replace(/-/g, '');

  it('pending: one line for her, on the last day of the month she paid; the document does not leave the bank', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA })],
      [RE]: [doc(2, { paid_by_user: ANNA, paid_date: day(3, 20), total: 10, total_vat: 0, document_type: { id: 2, name: 'Tiquet' } })],
    });
    expect(treasury.filter((r) => /^(Factura|Despesa)/.test(r.type))).toEqual([]);
    const lines = treasury.filter((r) => r.type.startsWith('Reemborsament'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      type: 'Reemborsament pendent',
      concept: 'Reemborsament a anna (2 documents)',
      contact: 'anna',
      total_amount: -131,
      paid: false,
      bank_account: 'Banc',
      datef: ymd(day(3, 31)),
      to: '/tresoreria?pestanya=reemborsaments&persona=7',
      validation_keys: ['received-invoices:1:reimbursement', 'received-expenses:2:reimbursement'],
    });
  });

  it('reimbursed: on its day and account, one line per person', async () => {
    const { treasury } = await forecast({
      [RI]: [
        doc(1, { paid_by_user: ANNA, reimbursed_date: day(4, 5), reimbursed_bank_account: { id: 9, name: 'Caixa' } }),
        doc(2, { paid_by_user: PERE, reimbursed_date: day(4, 5), reimbursed_bank_account: { id: 9, name: 'Caixa' } }),
      ],
    });
    const lines = treasury.filter((r) => r.type.startsWith('Reemborsament'));
    expect(lines.map((l) => [l.type, l.contact, l.bank_account, l.datef, l.total_amount])).toEqual([
      ['Reemborsament pagat', 'anna', 'Caixa', ymd(day(4, 5)), -121],
      ['Reemborsament pagat', 'pere', 'Caixa', ymd(day(4, 5)), -121],
    ]);
    expect(lines[0].concept).toBe('Reemborsament a anna: F1 · Proveïdora');
  });

  it('«dins de la nòmina»: with that month\'s bestretes, a diet too', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA, reimbursed_date: day(4, 30), reimbursed_in_payroll: true })],
      [RE]: [
        doc(3, {
          paid: true,
          paid_date: day(4, 30),
          reimbursed_date: day(4, 30),
          reimbursed_in_payroll: true,
          total: 20,
          total_vat: 0,
          document_type: { id: DIET, name: 'Dieta' },
          contact: { name: 'Pere' },
        }),
      ],
      'api::payroll.payroll': [
        {
          id: 5,
          paid: true,
          paid_date: day(4, 30),
          net_date: day(4, 30),
          net_base: 1000,
          year: { year },
          month: { month: 4 },
          users_permissions_user: PERE,
        },
      ],
    });
    expect(treasury.filter((r) => /^(Reemborsament|Factura|Despesa)/.test(r.type))).toEqual([]);
    const net = treasury.filter((r) => r.type === 'Nòmina pagada');
    expect(net).toHaveLength(1);
    expect(net[0]).toMatchObject({
      concept: `Nòmines ${year}-04 (1 persones + 2 reemborsaments)`,
      total_amount: -1141,
      bank_account: 'Nòmines',
      payroll_count: 1,
      reimbursement_count: 2,
    });
  });
});

describe('«dins de la nòmina» with bestretes not paid yet (issues/510)', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  // found on a copy of a tenant: its bestretes were «Nòmina esperada», and the
  // reimbursement stayed on a line of its own
  it('joins its month\'s bestretes whatever their state and day, and takes them', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA, reimbursed_date: day(4, 5), reimbursed_in_payroll: true })],
      'api::payroll.payroll': [
        { id: 5, paid: false, net_date: day(4, 30), net_base: 1000, year: { year }, month: { month: 4 }, users_permissions_user: PERE },
      ],
    });
    const net = treasury.filter((r) => r.concept && r.concept.startsWith(`Nòmines ${year}-04`));
    expect(net).toHaveLength(1);
    expect(net[0]).toMatchObject({
      type: 'Nòmina esperada',
      paid: false,
      datef: day(4, 30).replace(/-/g, ''),
      total_amount: -1121,
      concept: `Nòmines ${year}-04 (1 persones + 1 reemborsament)`,
    });
  });
});

describe('«Reemborsaments» routes (issues/510)', () => {
  it('are mounted and granted to the authenticated role (a 403 on the first local try)', () => {
    const { routes } = require('../src/api/treasury/routes/01-custom-treasury.js');
    for (const [method, path, handler] of [
      ['GET', '/treasuries/reimbursements', 'treasury.reimbursements'],
      ['POST', '/treasuries/reimbursements/mark', 'treasury.reimbursementsMark'],
      ['POST', '/treasuries/reimbursements/unmark', 'treasury.reimbursementsUnmark'],
    ]) {
      expect(routes).toContainEqual(expect.objectContaining({ method, path, handler }));
    }
    const source = require('fs').readFileSync(require.resolve('../src/services/bootstrap-permissions.js'), 'utf8');
    expect(source).toMatch(/'reimbursements', 'reimbursementsMark', 'reimbursementsUnmark'/);
  });
});
