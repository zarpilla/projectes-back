'use strict';

/**
 * issues/496 (Joel, la Diligència, 2026-12-21): the red number next to
 * «Incidències» counts the incidences «Oberta»: a member's own (her orders or
 * created by her), the office all of them; plus those with a novelty she
 * hasn't seen (issues/462), each once.
 */

const INCIDENCE = 'api::incidence.incidence';
const CONTACT = 'api::contact.contact';
const NOTE = 'api::notification.notification';

function setup({ permissions, incidences = [], contacts = [], notes = [] }) {
  jest.resetModules();
  jest.doMock('../src/services/app-permissions', () => ({ appPermissionsOf: async () => permissions }));
  const calls = [];
  const has = (inc, userId, contactIds, clause) => {
    if (clause.order && clause.order.owner) return inc.owner === userId;
    if (clause.created_user) return inc.created_user === userId;
    if (clause.order && clause.order.contact) return contactIds.includes(inc.contact);
    return false;
  };
  global.strapi = {
    log: { error: jest.fn() },
    db: {
      query: (uid) => ({
        findMany: async ({ where }) => {
          calls.push({ uid, where });
          if (uid === NOTE)
            return notes.filter((n) => n.recipient === where.recipient && (!where.kind || n.kind === where.kind));
          if (uid === CONTACT) return contacts.filter((c) => c.user === where.users_permissions_user.id);
          if (uid === INCIDENCE) {
            const contactIds = (where.$or || [])
              .map((c) => c.order && c.order.contact && c.order.contact.id.$in)
              .filter(Boolean)
              .flat();
            const userId = where.$or && where.$or[0].order.owner.id;
            return incidences
              .filter((i) => i.state === where.state)
              .filter((i) => !where.$or || where.$or.some((c) => has(i, userId, contactIds, c)));
          }
          return [];
        },
      }),
    },
  };
  jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (_uid, cfg) => cfg({}) } }));
  const ctrl = require('../src/api/notification/controllers/notification');
  const n = { counts: (userId) => ctrl.counts({ state: { user: { id: userId } } }) };
  return { n, calls };
}

const INCIDENCES = [
  { id: 1, state: 'open', owner: 7 },
  { id: 2, state: 'open', owner: 8, created_user: 7 },
  { id: 3, state: 'open', owner: 9, contact: 50 },
  { id: 4, state: 'open', owner: 9 },
  { id: 5, state: 'wip', owner: 7 },
  { id: 6, state: 'closed', owner: 7 },
];

describe('issues/496 — «Incidències» counts the open ones', () => {
  afterEach(() => {
    delete global.strapi;
    jest.dontMock('../src/services/app-permissions');
    jest.dontMock('@strapi/strapi');
  });

  it('the office: every open incidence', async () => {
    const { n } = setup({ permissions: ['orders_admin'], incidences: INCIDENCES });
    expect((await n.counts(1)).incidence).toBe(4);
  });

  it('a member: the open ones of her orders, her contact or created by her', async () => {
    const { n } = setup({ permissions: ['orders'], incidences: INCIDENCES, contacts: [{ id: 50, user: 7 }] });
    expect((await n.counts(7)).incidence).toBe(3);
  });

  it('a member without a contact: no contact clause, no other member’s incidences', async () => {
    const { n, calls } = setup({ permissions: ['orders'], incidences: INCIDENCES });
    expect((await n.counts(7)).incidence).toBe(2);
    const q = calls.find((c) => c.uid === INCIDENCE);
    expect(q.where.$or).toHaveLength(2);
  });

  it('a novelty on an incidence «En procés» still counts; an open one with a novelty counts once', async () => {
    const notes = [
      { recipient: 7, kind: 'incidence', item: 5 },
      { recipient: 7, kind: 'incidence', item: 1 },
    ];
    const { n } = setup({ permissions: ['orders'], incidences: INCIDENCES, notes });
    expect((await n.counts(7)).incidence).toBe(3);
  });

  it('who cannot see the incidences: none', async () => {
    const { n, calls } = setup({ permissions: ['hours'], incidences: INCIDENCES });
    expect((await n.counts(1)).incidence).toBe(0);
    expect(calls.some((c) => c.uid === INCIDENCE)).toBe(false);
  });
});
