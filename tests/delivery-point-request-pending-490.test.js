'use strict';

/**
 * issues/490 (Joel, la Diligència, 2026-12-15): the office must not overlook
 * a «Consulta i autorització nou punt d'entrega». A red counter next to the
 * menu entry counts the requests nobody approved or rejected yet, each one
 * once, archived or not, for everyone who decides them; it goes down when a
 * request is decided. A member gets 0.
 */

function load({ permissions = {}, rows = [] } = {}) {
  jest.resetModules();
  let lastWhere = null;
  global.strapi = {
    log: { warn: () => {}, info: () => {}, error: () => {} },
    db: {
      query: (uid) => ({
        findOne: async ({ where }) => {
          if (uid === 'plugin::users-permissions.user') {
            return { id: where.id, permissions: (permissions[where.id] || []).map((permission) => ({ permission })) };
          }
          return null;
        },
        // a tiny evaluator of the PENDING filter over the rows
        count: async ({ where }) => {
          lastWhere = where;
          return rows.filter((r) => where.$or.some((c) => (c.answered.$eq === false ? r.answered === false : r.answered == null))).length;
        },
      }),
    },
  };
  jest.doMock('@strapi/strapi', () => ({
    factories: { createCoreController: (_uid, cfg) => cfg({ strapi: global.strapi }) },
  }));
  const ctrl = require('../src/api/delivery-point-request/controllers/delivery-point-request');
  return { ctrl, where: () => lastWhere };
}

const ctx = (userId) => ({ state: { user: { id: userId } }, query: {} });

afterEach(() => { delete global.strapi; });

describe('pending delivery point requests (issues/490)', () => {
  const rows = [
    { id: 1, answered: false },
    { id: 2, answered: null }, // saved before the column had a default
    { id: 3, answered: false, archived: true }, // archived but not decided: still counts
    { id: 4, answered: true, status: 'approved' },
    { id: 5, answered: true, status: 'rejected' },
    { id: 6, answered: true, status: null }, // «Resposta» before 357, seguiment
  ];
  const permissions = { 1: ['orders_admin', 'projects'], 2: ['admin'], 5: ['orders'], 7: ['orders_delivery'] };

  it('the office counts each request not yet approved or rejected', async () => {
    const { ctrl, where } = load({ permissions, rows });
    expect(await ctrl.pending(ctx(1))).toEqual({ count: 3 });
    expect(await ctrl.pending(ctx(2))).toEqual({ count: 3 });
    expect(JSON.stringify(where())).not.toContain('archived');
  });

  it('a member or a driver gets 0', async () => {
    const { ctrl } = load({ permissions, rows });
    expect(await ctrl.pending(ctx(5))).toEqual({ count: 0 });
    expect(await ctrl.pending(ctx(7))).toEqual({ count: 0 });
  });

  it('deciding one takes it off the count', async () => {
    const decided = rows.map((r) => (r.id === 1 ? { ...r, answered: true, status: 'approved' } : r));
    const { ctrl } = load({ permissions, rows: decided });
    expect(await ctrl.pending(ctx(1))).toEqual({ count: 2 });
  });

  it('the office calls it; a member is refused by the app permissions', () => {
    jest.resetModules();
    const { isAllowed } = require('../src/services/app-access-rules');
    const action = 'api::delivery-point-request.delivery-point-request.pending';
    expect(isAllowed(action, ['orders_admin'])).toBe(true);
    expect(isAllowed(action, ['admin'])).toBe(true);
    expect(isAllowed(action, ['orders'])).toBe(false);
  });
});
