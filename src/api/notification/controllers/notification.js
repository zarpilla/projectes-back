'use strict';

/**
 * notification controller (issues/462): the logged-in person's own
 * notifications only.
 *
 * - GET  /notifications/counts       → { incidence, point_request, invoice, inbox, task }
 * - GET  /notifications/mine?kind=   → [{ kind, item, event, text, actor, updatedAt }]
 * - POST /notifications/read { kind, ids } → she has seen these elements
 */
const { createCoreController } = require('@strapi/strapi').factories;
const notifications = require('../../../services/notifications');

module.exports = createCoreController('api::notification.notification', () => ({
  async counts(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    return notifications.counts(user.id);
  },

  async mine(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const kind = ctx.query && ctx.query.kind ? String(ctx.query.kind) : null;
    if (kind && !notifications.KINDS.includes(kind)) return ctx.badRequest('Tipus de notificació desconegut');
    return notifications.mine(user.id, kind);
  },

  async markRead(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body || {};
    const payload = body.data && typeof body.data === 'object' ? body.data : body;
    const kind = String(payload.kind || '');
    if (!notifications.KINDS.includes(kind)) return ctx.badRequest('Tipus de notificació desconegut');
    const list = Array.isArray(payload.ids) ? payload.ids : [payload.id];
    const cleared = await notifications.clear(kind, list, user.id);
    return { cleared };
  },
}));
