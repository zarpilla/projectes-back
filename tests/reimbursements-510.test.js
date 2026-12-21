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
    applyPaidByUser(data, { paid_by_user: { id: 7 } });
    expect(data).toMatchObject({ reimbursed_date: null, reimbursed_in_payroll: false, reimbursed_bank_account: null });
    const other = { paid: false };
    applyPaidByUser(other);
    expect(other).toEqual({ paid: false });
  });
});

// Review of issues/510: every save of a diet from its form sends an empty
// «Pagat per», which wiped the reimbursement Reemborsaments had marked on it
// («dins de la nòmina» lost, «Torna'ls a pendents» refused it).
describe('saving a diet keeps its reimbursement (issues/510)', () => {
  beforeEach(() => jest.resetModules());

  it('an empty «Pagat per» on a document that never had one clears nothing', () => {
    const { applyPaidByUser } = require('../src/api/treasury/services/reimbursements');
    for (const empty of [null, { set: [] }, { disconnect: [], connect: [] }]) {
      const data = { paid_by_user: empty, comments: 'x' };
      applyPaidByUser(data, { id: 4, paid_by_user: null, reimbursed_date: '2026-03-31', reimbursed_in_payroll: true });
      expect(data).toEqual({ paid_by_user: empty, comments: 'x' });
    }
  });

  it('the update lifecycle reads who paid it before deciding', async () => {
    const findOne = jest.fn(async () => ({ id: 4, updatable: true, paid_by_user: null }));
    global.strapi = { db: { query: () => ({ findOne }) }, log: { info() {}, warn() {}, error() {}, debug() {} } };
    jest.doMock('../src/api/project/services/totalsRefreshScheduler', () => ({ scheduleFromEntityProjects() {}, scheduleFromPhaseRows() {} }));
    const { createDocumentLifecycles } = require('../src/services/document-lifecycle');
    const life = createDocumentLifecycles({ uid: RE, entity: 'received-expense', hasLines: false, skipTotalsOnInternal: true, withPaidByUser: true });
    const data = { paid_by_user: null, _internal: true };
    await life.beforeUpdate({ params: { where: { id: 4 }, data } });
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ populate: { paid_by_user: { select: ['id'] } } }));
    expect(data).not.toHaveProperty('reimbursed_date');
    delete global.strapi;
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

  it('refuses a future day; skips a document reimbursed before she paid it', async () => {
    memoryStrapi(tables);
    await expect(
      svc.markReimbursed({ date: '2999-01-01', documents: [{ kind: 'received-invoices', id: 1 }] }),
    ).rejects.toThrow('no pot ser futura');
    const out = await svc.markReimbursed({ date: '2026-03-01', documents: [{ kind: 'received-invoices', id: 1 }] });
    expect(out).toMatchObject({ count: 0, skipped: [{ kind: 'received-invoices', id: 1 }] });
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

  it('does not unmark one validated in Tresoreria: that is undone there', async () => {
    memoryStrapi(tables);
    const query = global.strapi.db.query;
    global.strapi.db.query = (uid) =>
      uid === 'api::treasury-validation.treasury-validation' ? { findOne: async () => ({ id: 1 }) } : query(uid);
    const out = await svc.unmarkReimbursed({ documents: [{ kind: 'received-invoices', id: 2 }] });
    expect(out).toMatchObject({ count: 0, skipped: [{ kind: 'received-invoices', id: 2, reason: 'validated' }] });
    expect(tables[RI][1].reimbursed_date).toBe('2026-04-30');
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

describe('«dins de la nòmina» on the day the bestretes are paid (issues/510)', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  // review of issues/510: March's bestretes paid on 2 April; a reimbursement
  // marked that day went with April's
  it('joins the bestretes paid that day, of whatever month', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA, reimbursed_date: day(4, 2), reimbursed_in_payroll: true })],
      'api::payroll.payroll': [
        { id: 5, paid: true, paid_date: day(4, 2), net_date: day(4, 2), net_base: 1000, year: { year }, month: { month: 3 }, users_permissions_user: PERE },
        { id: 6, paid: false, net_date: day(4, 30), net_base: 900, year: { year }, month: { month: 4 }, users_permissions_user: PERE },
      ],
    });
    const march = treasury.find((r) => r.concept && r.concept.startsWith(`Nòmines ${year}-03`));
    expect(march).toMatchObject({ total_amount: -1121, reimbursement_count: 1 });
    expect(treasury.find((r) => r.total_amount === -900)).toBeTruthy();
  });

  it('alone, when there are no bestretes, it says what it is', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA, reimbursed_date: day(4, 2), reimbursed_in_payroll: true })],
    });
    expect(treasury.find((r) => r.total_amount === -121)).toMatchObject({
      type: 'Nòmina pagada',
      concept: 'Reemborsament a anna amb la nòmina: F1 · Proveïdora',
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

// Decided on issues/510 (2026-12-21): validating a pending reimbursement line in
// Tresoreria, or accepting it in «Conciliació», reimburses its documents, as a
// pending document is paid (issues/415); unvalidating it makes them pending again.
describe('validating a pending reimbursement line (issues/510)', () => {
  let tables;
  let created;
  beforeEach(() => {
    jest.resetModules();
    tables = {
      [RI]: [
        { id: 1, code: 'F1', total: 100, paid: true, paid_date: '2026-03-04', paid_by_user: ANNA },
        { id: 2, code: 'F2', total: 50, paid: true, paid_date: '2026-03-10', paid_by_user: ANNA, reimbursed_date: '2026-03-31' },
      ],
      [RE]: [{ id: 3, code: 'T3', total: 12.3, paid: true, paid_date: '2026-03-20', paid_by_user: ANNA, document_type: { id: 2 } }],
      'api::bank-account.bank-account': [{ id: 9, name: 'Caixa' }],
    };
    memoryStrapi(tables);
    created = [];
    const query = global.strapi.db.query;
    global.strapi.db.query = (uid) =>
      uid === 'api::treasury-validation.treasury-validation'
        ? { create: async ({ data }) => created.push(data) }
        : query(uid);
  });
  afterEach(() => delete global.strapi);

  const settle = () => require('../src/api/treasury-validation/services/settle');
  const docs = [{ kind: 'received-invoices', id: 1 }, { kind: 'received-expenses', id: 3 }];

  it('reimburses every document of the line on that day and validates each one', async () => {
    const out = await settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'received-invoices.1', documents: docs, date: '2026-04-02', userId: 5, today: '2026-04-30' });
    expect(out.validation_keys).toEqual(['received-invoices:1:reimbursement', 'received-expenses:3:reimbursement']);
    expect(tables[RI][0].reimbursed_date).toBe('2026-04-02');
    expect(tables[RE][0].reimbursed_date).toBe('2026-04-02');
    expect(created).toEqual([
      expect.objectContaining({ entity_type: 'received-invoices', entity_id: 1, sub_type: 'reimbursement', validated_by: 5, settlement: { reimbursement: true, date: '2026-04-02' } }),
      expect.objectContaining({ entity_type: 'received-expenses', entity_id: 3, sub_type: 'reimbursement' }),
    ]);
  });

  it('from a bank movement: on its account, only the whole amount', async () => {
    const { links } = memoryStrapi(tables);
    const query = global.strapi.db.query;
    global.strapi.db.query = (uid) => (uid === 'api::treasury-validation.treasury-validation' ? { create: async () => {} } : query(uid));
    await expect(
      settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'x', documents: docs, date: '2026-04-02', amount: -50, today: '2026-04-30' }),
    ).rejects.toThrow('no es pot pagar en part');
    await settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'x', documents: docs, date: '2026-04-02', amount: -112.3, bankMovementId: 4, bankAccountId: 9, today: '2026-04-30' });
    expect(links.filter((l) => l.op === 'insert').map((l) => [l.table, l.doc_id, l.target_id])).toEqual([
      [`${RI}_reimbursed_bank_account_lnk`, 1, 9],
      [`${RE}_reimbursed_bank_account_lnk`, 3, 9],
    ]);
  });

  it('all or nothing: a document already reimbursed, or a future day, refuses the line', async () => {
    await expect(
      settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'x', documents: [...docs, { kind: 'received-invoices', id: 2 }], date: '2026-04-02', today: '2026-04-30' }),
    ).rejects.toThrow(settle().SettleError);
    expect(tables[RI][0].reimbursed_date).toBeUndefined();
    await expect(
      settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'x', documents: docs, date: '2026-05-02', today: '2026-04-30' }),
    ).rejects.toThrow('no pot ser futura');
  });

  it('unvalidating puts it back pending; one changed since then keeps the change', async () => {
    await settle().settleDocument({ entity_type: 'reimbursement', entity_id: 'x', documents: docs, date: '2026-04-02', today: '2026-04-30' });
    expect(await settle().unsettle({ entity_type: 'received-invoices', entity_id: 1, sub_type: 'reimbursement', settlement: created[0].settlement })).toBe(true);
    expect(tables[RI][0].reimbursed_date).toBeNull();
    // the invoice itself stays paid: it was paid by her
    expect(tables[RI][0].paid).toBe(true);
    tables[RE][0].reimbursed_date = '2026-04-03';
    expect(await settle().unsettle({ entity_type: 'received-expenses', entity_id: 3, sub_type: 'reimbursement', settlement: created[1].settlement })).toBe(false);
    expect(tables[RE][0].reimbursed_date).toBe('2026-04-03');
  });
});

describe('Tresoreria and Conciliació offer the pending line to settle (issues/510)', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  it('the pending line carries its documents; a reimbursed one does not', async () => {
    const { treasury } = await forecast({
      [RI]: [doc(1, { paid_by_user: ANNA }), doc(2, { paid_by_user: PERE, reimbursed_date: day(4, 5) })],
      [RE]: [doc(3, { paid_by_user: ANNA, total: 10, total_vat: 0, document_type: { id: 2, name: 'Tiquet' } })],
    });
    const anna = treasury.find((r) => r.contact === 'anna');
    expect(anna.settle).toEqual({
      kind: 'reimbursement',
      id: 'received-invoices.1',
      documents: [{ kind: 'received-invoices', id: 1 }, { kind: 'received-expenses', id: 3 }],
    });
    expect(treasury.find((r) => r.contact === 'pere').settle).toBeUndefined();
    const { candidatesFromForecast } = require('../src/api/bank-movement/services/matching');
    const candidates = candidatesFromForecast(treasury.map((r) => ({ ...r, datef: r.datef })));
    expect(candidates.find((c) => c.settle && c.settle.kind === 'reimbursement')).toMatchObject({ amount: -131, pending: true });
  });
});
