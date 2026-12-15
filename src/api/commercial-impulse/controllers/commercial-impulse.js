'use strict';
/* global strapi */

/**
 * «Impuls comercialització» (issues/489, Joel, la Diligència).
 *
 * - GET  /commercial-impulse/settings: the period and the recurrence
 *   thresholds; the office also gets every member's access and filters, a
 *   member only her own.
 * - PUT  /commercial-impulse/settings: the office (orders_admin, admins) sets
 *   them. Only the keys sent change; `members` replaces the members' settings.
 * - GET  /commercial-impulse/points: the points visited in the period. The
 *   office and the drivers get them all (`?member=<id>` applies that member's
 *   filters, to check what she sees); a member only the ones her filters let
 *   through, and nothing while the office hasn't given her access (403, with
 *   the message the page shows).
 *
 * The filters are applied here, not in the page: what a member downloads is
 * what she may see. This list doesn't touch who may read or use a delivery
 * point anywhere else (AGENTS.md, issues/187).
 */

const { appPermissionsOf } = require('../../../services/app-permissions');
const {
  normalizeSettings,
  memberFilters,
  filtersMatch,
  impulsePoints,
  dayOf,
} = require('../services/impulse-points');
const { DISABLED_MESSAGE, settingsView, settingsChanges } = require('../services/impulse-settings');

const UID = 'api::commercial-impulse.commercial-impulse';
const OFFICE = ['admin', 'projects', 'orders_admin'];
const STAFF = [...OFFICE, 'orders_delivery'];

async function loadRow() {
  return strapi.db.query(UID).findOne({});
}

const payloadOf = (ctx) => {
  const body = ctx.request.body || {};
  return body.data && typeof body.data === 'object' ? body.data : body;
};

async function roleOf(ctx) {
  const permissions = await appPermissionsOf(ctx.state.user.id);
  return {
    office: OFFICE.some((p) => permissions.includes(p)),
    staff: STAFF.some((p) => permissions.includes(p)),
  };
}

module.exports = {
  async settings(ctx) {
    const { office } = await roleOf(ctx);
    const settings = normalizeSettings(await loadRow());
    return settingsView(settings, { office, userId: ctx.state.user.id });
  },

  async updateSettings(ctx) {
    const { office } = await roleOf(ctx);
    if (!office) return ctx.forbidden('Només la coordinació pot canviar aquesta configuració.');
    const { changes, error } = settingsChanges(payloadOf(ctx));
    if (error) return ctx.badRequest(error);
    const row = await loadRow();
    const before = normalizeSettings(row);
    const next = { ...before, ...changes };
    if (next.fortnightly_pct > next.weekly_pct) {
      return ctx.badRequest('El llindar de «Quinzenal» no pot ser més alt que el de «Setmanal».');
    }
    const data = {
      weeks: next.weeks,
      weekly_pct: next.weekly_pct,
      fortnightly_pct: next.fortnightly_pct,
      members: next.members,
    };
    if (row) await strapi.db.query(UID).update({ where: { id: row.id }, data });
    else await strapi.db.query(UID).create({ data });
    return settingsView(normalizeSettings(data), { office: true });
  },

  async points(ctx) {
    const { staff } = await roleOf(ctx);
    const settings = normalizeSettings(await loadRow());
    const today = dayOf(new Date());
    let filters = null;
    if (!staff) {
      filters = memberFilters(settings.members[String(ctx.state.user.id)]);
      if (!filters.enabled) return ctx.forbidden(DISABLED_MESSAGE);
    } else if (ctx.query && ctx.query.member) {
      filters = memberFilters(settings.members[String(ctx.query.member)]);
    }
    const all = await impulsePoints(strapi, settings, today);
    const points = filters ? all.filter((p) => filtersMatch(p, filters)) : all;
    return {
      weeks: settings.weeks,
      today,
      points,
    };
  },
};
