'use strict';

/**
 * issues/462 (Joel, la Diligència, 2026-11-25 … 2026-12-18): a red counter
 * next to the side menu entry, per person, of what she has not seen yet:
 * - Incidències: a new incidence (the office), any change on it (who created
 *   it and the order's owner; the office when a member changes it);
 * - Poblacions i rutes: the office's answer or decision on her request for a
 *   new delivery point;
 * - Factures (members): an invoice issued to her, not the draft;
 * - Despeses / Safata: an inbox invoice assigned to her (Jordi, 2026-12-21);
 * - Tasques: a red dot on the card given to her or commented.
 * Opening the element or changing it clears it, for her only. The office's
 * e-mail on a new incidence is gone (2026-12-18).
 */

const USER = 'plugin::users-permissions.user';
const NOTE = 'api::notification.notification';

/** An in-memory notifications table plus fixed rows for the other types. */
function fakeDb({ users = [], rows = {} } = {}) {
  let next = 1;
  const notes = [];
  const match = (row, where) =>
    Object.entries(where || {}).every(([k, v]) => {
      if (v && typeof v === 'object' && Array.isArray(v.$in)) return v.$in.includes(row[k]);
      return row[k] === v;
    });
  const query = (uid) => {
    if (uid === NOTE) {
      return {
        findOne: async ({ where }) => notes.find((n) => match(n, where)) || null,
        findMany: async ({ where } = {}) => notes.filter((n) => match(n, where)),
        create: async ({ data }) => {
          const row = { id: next++, updatedAt: new Date().toISOString(), ...data };
          notes.push(row);
          return row;
        },
        update: async ({ where, data }) => {
          const row = notes.find((n) => match(n, where));
          Object.assign(row, data);
          return row;
        },
        deleteMany: async ({ where }) => {
          let count = 0;
          for (let i = notes.length - 1; i >= 0; i -= 1) {
            if (match(notes[i], where)) {
              notes.splice(i, 1);
              count += 1;
            }
          }
          return { count };
        },
      };
    }
    if (uid === USER) {
      return {
        findMany: async () => users,
        findOne: async ({ where }) => {
          const u = users.find((x) => x.id === where.id);
          return u ? { ...u, permissions: u.permissions || [] } : null;
        },
      };
    }
    return {
      findOne: async ({ where }) => (rows[uid] || []).find((r) => r.id === where.id) || null,
      findMany: async () => rows[uid] || [],
    };
  };
  return { query, notes };
}

/** createCoreController whose `super.update` is `update` */
function mockCore(update) {
  jest.doMock('@strapi/strapi', () => ({
    factories: {
      createCoreController: (_uid, cfg) => Object.setPrototypeOf(cfg({ strapi: global.strapi }), { update }),
    },
  }));
}

const perms = (...list) => list.map((permission) => ({ permission }));

function setup(opts) {
  jest.resetModules();
  const db = fakeDb(opts);
  global.strapi = {
    log: { error: jest.fn(), warn: () => {}, info: () => {} },
    db: { query: db.query, lifecycles: { subscribe: jest.fn() } },
  };
  return db;
}

afterEach(() => {
  delete global.strapi;
});

describe('the notifications service', () => {
  it('one row per person and element, never for whoever made the change', async () => {
    const db = setup();
    const n = require('../src/services/notifications');
    await n.notify('incidence', 5, [1, 2, 2, 3], { actor: 3, event: 'created', text: 'a' });
    await n.notify('incidence', 5, [1], { actor: 2, event: 'reply', text: 'b' });
    expect(db.notes.map((r) => [r.recipient, r.item, r.event])).toEqual([
      [1, 5, 'reply'],
      [2, 5, 'created'],
    ]);
    expect(await n.counts(1)).toEqual({ incidence: 1, point_request: 0, invoice: 0, inbox: 0, task: 0 });
  });

  it('clears one person, or everybody', async () => {
    const db = setup();
    const n = require('../src/services/notifications');
    await n.notify('task', 7, [1, 2]);
    await n.notify('task', 8, [1]);
    await n.clear('task', 7, 1);
    expect((await n.counts(1)).task).toBe(1);
    expect((await n.counts(2)).task).toBe(1);
    await n.clear('task', [7, 8]);
    expect(db.notes).toEqual([]);
  });

  it('refuses unknown kinds and bad ids without writing', async () => {
    const db = setup();
    const n = require('../src/services/notifications');
    expect(await n.notify('nope', 1, [1])).toBe(0);
    expect(await n.notify('task', 'x', [1])).toBe(0);
    expect(await n.clear('task', [1], 'nobody')).toBe(0);
    expect(db.notes).toEqual([]);
  });

  it('a deleted element, a reviewed inbox item or an archived task leaves every counter', async () => {
    const db = setup();
    const n = require('../src/services/notifications');
    await n.notify('incidence', 1, [5]);
    await n.notify('inbox', 2, [5]);
    await n.notify('task', 3, [5]);
    await n.notify('inbox', 4, [5]);
    await n.settled({ action: 'afterDelete', model: { uid: 'api::incidence.incidence' }, result: { id: 1 } });
    await n.settled({ action: 'afterUpdate', model: { uid: 'api::invoice-inbox.invoice-inbox' }, result: { id: 2, state: 'done' } });
    await n.settled({ action: 'afterUpdate', model: { uid: 'api::task.task' }, result: { id: 3, archived: true } });
    await n.settled({ action: 'afterUpdate', model: { uid: 'api::invoice-inbox.invoice-inbox' }, result: { id: 4, state: 'pending' } });
    expect(db.notes.map((r) => [r.kind, r.item])).toEqual([['inbox', 4]]);
  });

  it('the office: active users with orders_admin', async () => {
    setup({
      users: [
        { id: 1, permissions: perms('orders_admin') },
        { id: 2, permissions: perms('orders') },
        { id: 3, blocked: true, permissions: perms('orders_admin') },
        { id: 4, permissions: perms('projects', 'orders_admin') },
      ],
    });
    const n = require('../src/services/notifications');
    expect(await n.usersWithPermission('orders_admin')).toEqual([1, 4]);
  });
});

describe('GET/POST /notifications (her own only)', () => {
  const load = () => {
    jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (_uid, cfg) => cfg() } }));
    return require('../src/api/notification/controllers/notification');
  };

  it('counts, lists and marks as read her own rows', async () => {
    const db = setup();
    const n = require('../src/services/notifications');
    await n.notify('incidence', 5, [1, 2], { text: 'Comanda #3: trencat' });
    await n.notify('incidence', 6, [1]);
    const ctrl = load();
    const ctx = (body = {}, query = {}) => ({
      state: { user: { id: 1 } },
      query,
      request: { body },
      badRequest: (m) => ({ error: m }),
      unauthorized: () => 'unauthorized',
    });
    expect((await ctrl.counts(ctx())).incidence).toBe(2);
    expect((await ctrl.mine(ctx({}, { kind: 'incidence' }))).map((r) => r.item).sort()).toEqual([5, 6]);
    expect(await ctrl.mine(ctx({}, { kind: 'bad' }))).toEqual({ error: 'Tipus de notificació desconegut' });
    expect(await ctrl.markRead(ctx({ kind: 'incidence', ids: [5] }))).toEqual({ cleared: 1 });
    expect((await ctrl.counts(ctx())).incidence).toBe(1);
    // the other person's row stays
    expect(db.notes.filter((r) => r.recipient === 2)).toHaveLength(1);
    expect(await ctrl.counts({ state: {}, unauthorized: () => 'unauthorized' })).toBe('unauthorized');
  });

  it('any logged-in user may call them', () => {
    jest.resetModules();
    const { isAllowed } = require('../src/services/app-access-rules');
    for (const action of ['counts', 'mine', 'markRead']) {
      for (const p of [['orders'], ['orders_delivery'], ['hours'], []]) {
        expect(isAllowed(`api::notification.notification.${action}`, p)).toBe(true);
      }
    }
  });
});

describe('incidences', () => {
  const users = [
    { id: 1, permissions: perms('orders_admin') },
    { id: 2, permissions: perms('orders_admin') },
    { id: 7, permissions: perms('orders') },
    { id: 8, permissions: perms('orders') },
  ];
  const incidence = (extra = {}) => ({
    id: 40,
    state: 'open',
    description: 'Caixa trencada',
    order: { id: 300, owner: { id: 7 } },
    created_user: { id: 7 },
    incidence_response: [],
    ...extra,
  });

  it('a member opens one: the whole office hears about it, not her', async () => {
    const db = setup({ users, rows: { 'api::incidence.incidence': [incidence()] } });
    const { notifyIncidence } = require('../src/api/incidence/utils/notify');
    await notifyIncidence(40, 'created');
    expect(db.notes.map((r) => r.recipient).sort()).toEqual([1, 2]);
    expect(db.notes[0]).toMatchObject({ kind: 'incidence', item: 40, event: 'created', text: 'Comanda #300: Caixa trencada' });
  });

  it('the office opens one on a member order: the owner and the rest of the office', async () => {
    const db = setup({ users, rows: { 'api::incidence.incidence': [incidence({ created_user: { id: 1 } })] } });
    const { notifyIncidence } = require('../src/api/incidence/utils/notify');
    await notifyIncidence(40, 'created');
    expect(db.notes.map((r) => r.recipient).sort()).toEqual([2, 7]);
  });

  it('the office replies or changes the state: only the creator and the owner hear about it, and it is seen by the whole office', async () => {
    // review of 2026-12-21: B and C kept the incidence A had handled (closed too),
    // so the office's counters only ever grew
    const replied = incidence({ order: { id: 300, owner: { id: 8 } }, incidence_response: [{ text: 'Ho mirem', user: { id: 1 } }] });
    const db = setup({ users, rows: { 'api::incidence.incidence': [replied] } });
    const n = require('../src/services/notifications');
    await n.notify('incidence', 40, [1, 2], { actor: 7 });
    await n.notify('incidence', 41, [2], { actor: 7 });
    const { notifyIncidence } = require('../src/api/incidence/utils/notify');
    await notifyIncidence(40, 'updated', { actorId: 1, replyCountBefore: 0, stateBefore: 'open' });
    expect(db.notes.filter((r) => r.item === 40).map((r) => r.recipient).sort()).toEqual([7, 8]);
    // another incidence of the office stays
    expect(db.notes.filter((r) => r.item === 41).map((r) => r.recipient)).toEqual([2]);
    expect(db.notes.find((r) => r.recipient === 7)).toMatchObject({ event: 'reply', text: 'Comanda #300: Ho mirem' });
  });

  it('a state change says the new state', async () => {
    const db = setup({ users, rows: { 'api::incidence.incidence': [incidence({ state: 'closed' })] } });
    const { notifyIncidence } = require('../src/api/incidence/utils/notify');
    await notifyIncidence(40, 'updated', { actorId: 2, replyCountBefore: 0, stateBefore: 'open' });
    expect(db.notes.map((r) => [r.recipient, r.event, r.text])).toEqual([[7, 'state', 'Comanda #300: Tancada']]);
  });

  it('a member replies: the office hears about it', async () => {
    const replied = incidence({ incidence_response: [{ text: 'Encara no', user: { id: 7 } }] });
    const db = setup({ users, rows: { 'api::incidence.incidence': [replied] } });
    const { notifyIncidence } = require('../src/api/incidence/utils/notify');
    await notifyIncidence(40, 'updated', { actorId: 7, replyCountBefore: 0 });
    expect(db.notes.map((r) => r.recipient).sort()).toEqual([1, 2]);
  });
});

describe('the new incidence e-mail no longer goes to the office (2026-12-18)', () => {
  function loadLifecycle(fullIncidence) {
    jest.resetModules();
    const sent = [];
    global.strapi = {
      log: { error: () => {} },
      config: { get: () => 'noreply@example.org' },
      db: {
        query: (uid) => ({
          findOne: async () => (uid === 'api::incidence.incidence' ? fullIncidence : null),
          findMany: async () => [],
          create: async ({ data }) => data,
          update: async () => null,
          deleteMany: async () => ({ count: 0 }),
        }),
        inTransaction: () => false,
      },
      plugin: () => ({ service: () => ({ send: async (mail) => sent.push(mail) }) }),
    };
    jest.doMock('../src/services/me-settings', () => ({
      getMe: async () => ({ name: 'La Diligència', contact_form_email: 'oficina@example.org' }),
      getFrontUrl: async () => 'https://x/',
    }));
    jest.doMock('../src/services/after-commit', () => (task) => task());
    const lifecycle = require('../src/api/incidence/content-types/incidence/lifecycles');
    return { lifecycle, sent };
  }
  const flush = () => new Promise((r) => setTimeout(r, 10));

  it('a member opens one on her own order: no e-mail at all', async () => {
    const { lifecycle, sent } = loadLifecycle({
      id: 1,
      state: 'open',
      order: { id: 3, owner: { id: 7, email: 'socia@example.org' } },
      created_user: { id: 7 },
      incidence_response: [],
    });
    await lifecycle.afterCreate({ result: { id: 1 } });
    await flush();
    expect(sent).toEqual([]);
  });

  it('the office opens one on a member order: the member is mailed, not the office', async () => {
    const { lifecycle, sent } = loadLifecycle({
      id: 1,
      state: 'open',
      order: { id: 3, owner: { id: 7, email: 'socia@example.org' } },
      created_user: { id: 1 },
      incidence_response: [],
    });
    await lifecycle.afterCreate({ result: { id: 1 } });
    await flush();
    expect(sent.map((m) => m.to)).toEqual([['socia@example.org']]);
  });
});

describe('delivery point requests', () => {
  function load(stored) {
    const db = setup({ rows: { 'api::delivery-point-request.delivery-point-request': [stored] } });
    const updates = [];
    global.strapi.service = () => ({ sendDecisionEmail: async () => {} });
    mockCore(async (ctx) => updates.push(ctx.request.body) && { data: {} });
    const ctrl = require('../src/api/delivery-point-request/controllers/delivery-point-request');
    return { ctrl, db, updates };
  }
  const ctx = (data) => ({ params: { id: '9' }, state: { user: { id: 1 } }, request: { body: { data } } });
  const request = { id: 9, trade_name: 'Fleca', city: 'Vic', user: { id: 7 }, status: null, answer: null };

  it('a decision or an answer reaches the member', async () => {
    const { ctrl, db } = load(request);
    await ctrl.update(ctx({ status: 'approved' }));
    expect(db.notes).toEqual([
      expect.objectContaining({ recipient: 7, kind: 'point_request', item: 9, event: 'state', text: 'Fleca, Vic: Aprovada' }),
    ]);
  });

  it('archiving it is the office\'s own: nothing', async () => {
    const { ctrl, db } = load(request);
    await ctrl.update(ctx({ archived: true }));
    expect(db.notes).toEqual([]);
  });
});

describe('member invoices', () => {
  const load = (users) => {
    const db = setup({
      users,
      rows: { 'api::contact.contact': [{ id: 20, users_permissions_user: { id: 7 } }] },
    });
    const { notifyInvoiceIssued } = require('../src/api/emitted-invoice/utils/notify-member');
    return { db, notifyInvoiceIssued };
  };

  it('the issued invoice reaches the member linked to the contact', async () => {
    const { db, notifyInvoiceIssued } = load([{ id: 7, permissions: perms('orders') }]);
    await notifyInvoiceIssued({ id: 55, code: 'F-2026-0012', total: 121, contact: { id: 20 }, user_real: { id: 1 } });
    expect(db.notes).toEqual([expect.objectContaining({ recipient: 7, kind: 'invoice', item: 55, event: 'issued' })]);
    expect(db.notes[0].text).toMatch(/^Factura F-2026-0012 · 121,00/);
  });

  it('a contact linked to someone who is not a member: nothing', async () => {
    const { db, notifyInvoiceIssued } = load([{ id: 7, permissions: perms('projects') }]);
    await notifyInvoiceIssued({ id: 55, contact: 20 });
    expect(db.notes).toEqual([]);
  });

  it('the lifecycle tells only on draft → real', () => {
    const fs = require('fs');
    const src = fs.readFileSync(require.resolve('../src/api/emitted-invoice/content-types/emitted-invoice/lifecycles.js'), 'utf8');
    expect(src).toMatch(/if \(issued && invoice\) await notifyInvoiceIssued\(invoice\);/);
  });
});

describe('inbox invoices assigned to a person', () => {
  function load(stored, users = [{ id: 4, permissions: perms('projects') }, { id: 5, blocked: true }, { id: 6, permissions: perms('orders') }]) {
    const db = setup({ users, rows: { 'api::invoice-inbox.invoice-inbox': [stored] } });
    mockCore(async () => ({ data: {} }));
    const ctrl = require('../src/api/invoice-inbox/controllers/invoice-inbox');
    return { ctrl, db };
  }
  const ctx = (data) => ({
    params: { id: '3' },
    state: { user: { id: 1 } },
    request: { body: data },
    badRequest: (m) => ({ error: m }),
  });
  const item = { id: 3, state: 'pending', subject: 'Factura llum', from_email: 'a@b.cat', assigned_user_id: null };

  it('assigning it tells her; reassigning it moves the notification', async () => {
    const { ctrl, db } = load(item);
    await ctrl.update(ctx({ assigned_user_id: 4 }));
    expect(db.notes).toEqual([
      expect.objectContaining({ recipient: 4, kind: 'inbox', item: 3, event: 'assigned', text: 'Factura llum · a@b.cat' }),
    ]);
  });

  it('refuses a blocked or unknown person', async () => {
    const { ctrl, db } = load(item);
    expect(await ctrl.update(ctx({ assigned_user_id: 5 }))).toEqual({ error: 'Persona desconeguda' });
    expect(await ctrl.update(ctx({ assigned_user_id: 'x' }))).toEqual({ error: 'Persona desconeguda' });
    expect(db.notes).toEqual([]);
  });

  it('refuses someone who cannot open the Safata (a member): she could never clear it', async () => {
    const { ctrl, db } = load(item);
    expect(await ctrl.update(ctx({ assigned_user_id: 6 }))).toEqual({ error: 'Aquesta persona no pot revisar la safata de factures' });
    expect(db.notes).toEqual([]);
  });

  it('taking it away clears it', async () => {
    const { ctrl, db } = load({ ...item, assigned_user_id: 4 });
    const n = require('../src/services/notifications');
    await n.notify('inbox', 3, [4]);
    await ctrl.update(ctx({ assigned_user_id: null }));
    expect(db.notes).toEqual([]);
  });
});

describe('tasks: the red dot on the card', () => {
  it('a comment reaches the people on the task and the mentioned, not its author', async () => {
    const db = setup({
      rows: {
        'api::task-comment.task-comment': [{ id: 70, text: 'Ho fas tu?', mentions: [{ id: 9 }], task: { id: 12 } }],
        'api::task.task': [{ id: 12, name: 'Inventari', users_permissions_users: [{ id: 3 }, { id: 4 }] }],
      },
    });
    jest.doMock('../src/api/task/services/notify', () => ({ notifyMentioned: async () => {} }));
    mockCore(async () => ({}));
    jest.doMock('@strapi/strapi', () => ({
      factories: {
        createCoreController: (_uid, cfg) => Object.setPrototypeOf(cfg({ strapi: global.strapi }), { create: async () => ({ data: { id: 70 } }) }),
      },
    }));
    const n = require('../src/services/notifications');
    await n.notify('task', 12, [3], { event: 'assigned' });
    const ctrl = require('../src/api/task-comment/controllers/task-comment');
    await ctrl.create({ state: { user: { id: 3 } }, request: { body: { data: { text: 'Ho fas tu?' } } } });
    expect(db.notes.map((r) => [r.recipient, r.event]).sort()).toEqual([
      [4, 'comment'],
      [9, 'mention'],
    ]);
    expect(db.notes[0].text).toBe('Inventari: Ho fas tu?');
  });
});

describe('review of 2026-12-21', () => {
  it('the incidence lifecycle takes the author from the request, not from the shared bridge', async () => {
    jest.resetModules();
    const calls = [];
    global.strapi = {
      log: { error: () => {} },
      requestContext: { get: () => ({ state: { user: { id: 7 } } }) },
      db: { query: () => ({ findOne: async () => null }), inTransaction: () => false },
    };
    jest.doMock('../src/services/after-commit', () => (task) => task());
    jest.doMock('../src/api/incidence/utils/notify', () => ({
      notifyIncidence: async (...args) => calls.push(args),
    }));
    jest.doMock('../src/services/me-settings', () => ({ getMe: async () => null, getFrontUrl: async () => '' }));
    const updater = require('../src/api/incidence/utils/updater');
    const lifecycle = require('../src/api/incidence/content-types/incidence/lifecycles');
    // a concurrent write left someone else in the bridge
    updater.setCurrentUserId(1);
    await lifecycle.afterUpdate({ result: { id: 40 }, state: { replyCount: 0, stateBefore: 'open' } });
    expect(calls[0]).toEqual([40, 'updated', { actorId: 7, replyCountBefore: 0, stateBefore: 'open' }]);
    // and the bridge never leaks to the next update
    expect(updater.consumeCurrentUserId()).toBe(null);
  });

  it('the office is read in SQL by its permission, and blocked users are left out', async () => {
    setup();
    const seen = [];
    const base = global.strapi.db.query;
    global.strapi.db.query = (uid) =>
      uid === USER
        ? { findMany: async (args) => (seen.push(args), [{ id: 1, permissions: perms('orders_admin') }, { id: 2, blocked: true, permissions: perms('orders_admin') }]) }
        : base(uid);
    const n = require('../src/services/notifications');
    expect(await n.usersWithPermission('orders_admin')).toEqual([1]);
    expect(seen[0].where).toEqual({ permissions: { permission: { $in: ['orders_admin'] } } });
  });

  it('the order form does not rewrite an incidence it did not change (no mail, no notification)', async () => {
    jest.resetModules();
    const updates = [];
    global.strapi = {
      db: {
        query: () => ({
          findMany: async () => [{ id: 9, description: 'Caixa', state: 'open', category: { id: 3 } }],
          update: async (args) => updates.push(args),
          create: async ({ data }) => ({ id: 99, ...data }),
        }),
      },
    };
    const { processIncidences } = require('../src/api/order/services/order-incidences');
    await processIncidences(5, [{ id: 9, description: 'Caixa', state: 'open', category: 3 }], { id: 1 });
    expect(updates).toEqual([]);
    await processIncidences(5, [{ id: 9, description: 'Caixa', state: 'closed', category: { id: 3 } }], { id: 1 });
    expect(updates).toHaveLength(1);
    expect(updates[0].data).toMatchObject({ state: 'closed', closed_user: 1 });
  });

  describe('a task given to someone', () => {
    function load(before, after) {
      const db = setup({ users: [] });
      const reads = [before, after];
      const baseQuery = global.strapi.db.query;
      global.strapi.db.query = (uid) =>
        uid === 'api::task.task' ? { findOne: async () => reads.shift() } : baseQuery(uid);
      jest.doMock('../src/api/task/services/notify', () => ({
        ...jest.requireActual('../src/api/task/services/notify'),
        notifyAssigned: async () => {},
        dropAssigned: async () => {},
      }));
      mockCore(async () => ({ data: {} }));
      const ctrl = require('../src/api/task/controllers/task');
      return { ctrl, db };
    }
    const task = (people, extra = {}) => ({ id: 12, name: 'Inventari', archived: false, users_permissions_users: people.map((id) => ({ id, email: `${id}@x` })), ...extra });
    const ctx = (user) => ({ params: { id: 'doc12' }, query: {}, state: { user: { id: user } } });

    it('reaches the people added by someone else, not who saved it; who leaves it loses it', async () => {
      const { ctrl, db } = load(task([3, 4]), task([3, 5, 6]));
      const n = require('../src/services/notifications');
      await n.notify('task', 12, [4, 3], { event: 'comment' });
      await ctrl.update(ctx(6));
      expect(db.notes.map((r) => [r.recipient, r.event]).sort()).toEqual([
        [3, 'comment'],
        [5, 'assigned'],
      ]);
    });

    it('saving it is having seen it', async () => {
      const { ctrl, db } = load(task([3]), task([3]));
      const n = require('../src/services/notifications');
      await n.notify('task', 12, [3], { event: 'comment' });
      await ctrl.update(ctx(3));
      expect(db.notes).toEqual([]);
    });
  });
});
