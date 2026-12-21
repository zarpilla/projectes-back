'use strict';
/* global strapi */

/**
 * The guided tours each person has already seen (issues/508): the first time
 * they open a screen that has one (Hores, after issues/492), the front shows
 * it, and marks it seen here so it doesn't come back in another browser.
 * Kept on their own user (`tours`, a private field: { "<tour key>": ISO date })
 * and read and written only through GET/PUT /api/users/me/tours, like Inici
 * (services/user-home.js).
 */
const { errors } = require('@strapi/utils');

const USER = 'plugin::users-permissions.user';
const KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_TOURS = 50;

/** The key a PUT marks as seen; throws a ValidationError when it isn't one. */
function parseKey(body) {
  const data = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body;
  const key = data && data.key;
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw new errors.ValidationError('key is a tour name: lowercase letters, digits and dashes');
  }
  return key;
}

/** A stored value cleaned up: only well-formed keys, at most MAX_TOURS. */
function cleanTours(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, at] of Object.entries(value)) {
    if (KEY.test(key) && typeof at === 'string') out[key] = at;
  }
  return out;
}

async function readTours(userId) {
  const user = await strapi.db.query(USER).findOne({ where: { id: userId }, select: ['id', 'tours'] });
  return cleanTours(user && user.tours);
}

/** Marks `key` seen (the first date stays); returns every tour seen. */
async function markSeen(userId, key, now = new Date()) {
  const tours = await readTours(userId);
  if (tours[key]) return tours;
  if (Object.keys(tours).length >= MAX_TOURS) throw new errors.ValidationError(`at most ${MAX_TOURS} tours`);
  const next = { ...tours, [key]: now.toISOString() };
  await strapi.db.query(USER).update({ where: { id: userId }, data: { tours: next } });
  return next;
}

const controllers = {
  async tours(ctx) {
    const user = ctx.state && ctx.state.user;
    if (!user) throw new errors.UnauthorizedError();
    ctx.body = { tours: await readTours(user.id) };
  },
  async updateTours(ctx) {
    const user = ctx.state && ctx.state.user;
    if (!user) throw new errors.UnauthorizedError();
    const key = parseKey(ctx.request && ctx.request.body);
    ctx.body = { tours: await markSeen(user.id, key) };
  },
};

const routes = [
  { method: 'GET', path: '/users/me/tours', handler: 'user.tours', config: { prefix: '' } },
  { method: 'PUT', path: '/users/me/tours', handler: 'user.updateTours', config: { prefix: '' } },
];

module.exports = { parseKey, cleanTours, readTours, markSeen, controllers, routes };
