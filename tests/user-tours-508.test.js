'use strict';

/**
 * issues/508 — the guided tour of Hores is shown once per person: the tours
 * seen are kept on the user (`tours`, private), read and marked only through
 * GET/PUT /api/users/me/tours, for any logged-in user.
 */

const path = require('path');

const EXTENSION = path.join(__dirname, '..', 'src', 'extensions', 'users-permissions', 'strapi-server.js');

function stubStrapi(rows) {
  const update = jest.fn(async ({ where, data }) => {
    rows[where.id] = { ...rows[where.id], ...data };
    return rows[where.id];
  });
  global.strapi = {
    db: {
      query: jest.fn(() => ({
        findOne: jest.fn(async ({ where }) => rows[where.id] || null),
        update,
      })),
    },
  };
  return { update };
}

const ctxAs = (user, body) => ({ state: { user }, request: { body } });

describe('users/me/tours (issues/508)', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('takes a tour key and refuses anything else', () => {
    const { parseKey } = require('../src/services/user-tours');
    expect(parseKey({ key: 'hores-2026' })).toBe('hores-2026');
    expect(parseKey({ data: { key: 'hores' } })).toBe('hores');
    for (const bad of [null, {}, { key: '' }, { key: 'Hores' }, { key: 'a b' }, { key: '-x' }, { key: 'x'.repeat(41) }, { key: 3 }]) {
      expect(() => parseKey(bad)).toThrow(expect.objectContaining({ name: 'ValidationError' }));
    }
  });

  it('marks a tour seen once, on the caller only, keeping the first date', async () => {
    const rows = { 5: { id: 5, tours: null }, 6: { id: 6, tours: { other: '2026-01-01T00:00:00.000Z' } } };
    const { update } = stubStrapi(rows);
    const { controllers } = require('../src/services/user-tours');

    const read = ctxAs({ id: 5 });
    await controllers.tours(read);
    expect(read.body).toEqual({ tours: {} });

    const write = ctxAs({ id: 5 }, { key: 'hores-2026' });
    await controllers.updateTours(write);
    expect(Object.keys(write.body.tours)).toEqual(['hores-2026']);
    const first = write.body.tours['hores-2026'];
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].where).toEqual({ id: 5 });

    // again: nothing written, the first date stays
    const again = ctxAs({ id: 5 }, { key: 'hores-2026' });
    await controllers.updateTours(again);
    expect(again.body.tours['hores-2026']).toBe(first);
    expect(update).toHaveBeenCalledTimes(1);
    expect(rows[6].tours).toEqual({ other: '2026-01-01T00:00:00.000Z' });
  });

  it('refuses requests without a user, a bad key, and more than 50 tours', async () => {
    const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`t${i}`, '2026-01-01T00:00:00.000Z']));
    const { update } = stubStrapi({ 5: { id: 5, tours: many } });
    const { controllers, cleanTours } = require('../src/services/user-tours');
    await expect(controllers.tours(ctxAs(undefined))).rejects.toMatchObject({ name: 'UnauthorizedError' });
    await expect(controllers.updateTours(ctxAs({ id: 5 }, { key: 'BAD' }))).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(controllers.updateTours(ctxAs({ id: 5 }, { key: 'one-more' }))).rejects.toMatchObject({ name: 'ValidationError' });
    expect(update).not.toHaveBeenCalled();
    // a stored value that isn't a map of keys reads as none
    expect(cleanTours(['x'])).toEqual({});
    expect(cleanTours({ ok: '2026', 'NO': '2026', bad: 3 })).toEqual({ ok: '2026' });
  });

  it('is mounted on the users-permissions plugin, before /users/:id', () => {
    stubStrapi({});
    let routes = [{ method: 'GET', path: '/users/:id', handler: 'user.findOne' }];
    const contentApi = () => ({ type: 'content-api', routes });
    Object.defineProperty(contentApi, 'routes', { get: () => routes, set: (next) => { routes = next; } });
    const plugin = { controllers: { user: { create: jest.fn(), update: jest.fn() } }, routes: { 'content-api': contentApi } };
    const p = require(EXTENSION)(plugin);
    expect(typeof p.controllers.user.tours).toBe('function');
    expect(typeof p.controllers.user.updateTours).toBe('function');
    const list = routes.map((r) => `${r.method} ${r.path}`);
    expect(list).toContain('GET /users/me/tours');
    expect(list).toContain('PUT /users/me/tours');
    expect(list.indexOf('PUT /users/me/tours')).toBeLessThan(list.indexOf('GET /users/:id'));
  });

  it('is open to every logged-in user, and the field is private', () => {
    const { isAllowed } = require('../src/services/app-access-rules');
    for (const action of ['tours', 'updateTours']) {
      for (const permissions of [[], ['hours'], ['orders'], ['projects']]) {
        expect(isAllowed(`plugin::users-permissions.user.${action}`, permissions)).toBe(true);
      }
    }
    const schema = require('../src/extensions/users-permissions/content-types/user/schema.json');
    expect(schema.attributes.tours).toEqual({ type: 'json', private: true });
  });
});
