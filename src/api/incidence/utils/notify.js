'use strict';
/* global strapi */

/**
 * Who hears about an incidence in the app (issues/462, Joel): the red counter
 * next to «Incidències».
 *
 * - A new incidence: the office (every active `orders_admin` user), the person
 *   who created it and the order's owner, except whoever created it.
 * - Any change (a reply, a new state, the description…): the person who
 *   created it and the order's owner; the office too when the change comes
 *   from outside the office (a member's reply). Never whoever made it.
 *
 * Whoever changes it has seen it: her own notification goes; when she is
 * from the office, the whole office's go (they share the incidence queue).
 */
const { notify, clear, usersWithPermission, toId } = require('../../../services/notifications');

const INCIDENCE = 'api::incidence.incidence';
const STATE_LABELS = { open: 'Oberta', wip: 'En procés', closed: 'Tancada' };

/** event and text of the notification, from what changed */
function describe(incidence, action, { replyCountBefore, stateBefore } = {}) {
  const orderId = incidence.order && incidence.order.id;
  const prefix = orderId ? `Comanda #${orderId}: ` : '';
  const replies = incidence.incidence_response || [];
  if (action === 'created') return { event: 'created', text: `${prefix}${incidence.description || 'incidència nova'}` };
  if (typeof replyCountBefore === 'number' && replies.length > replyCountBefore) {
    return { event: 'reply', text: `${prefix}${replies[replies.length - 1].text || 'resposta nova'}` };
  }
  if (stateBefore !== undefined && stateBefore !== incidence.state) {
    return { event: 'state', text: `${prefix}${STATE_LABELS[incidence.state] || incidence.state}` };
  }
  return { event: 'updated', text: `${prefix}${incidence.description || 'incidència actualitzada'}` };
}

/**
 * @param {number} incidenceId
 * @param {'created'|'updated'} action
 * @param {{ actorId?: number|null, replyCountBefore?: number, stateBefore?: string }} options
 */
async function notifyIncidence(incidenceId, action, { actorId = null, replyCountBefore, stateBefore } = {}) {
  const incidence = await strapi.db.query(INCIDENCE).findOne({
    where: { id: incidenceId },
    populate: {
      order: { select: ['id'], populate: { owner: { select: ['id'] } } },
      created_user: { select: ['id'] },
      incidence_response: { populate: { user: { select: ['id'] } } },
    },
  });
  if (!incidence) return 0;
  const replies = incidence.incidence_response || [];
  const lastReply = replies[replies.length - 1];
  const replyAdded = typeof replyCountBefore === 'number' && replies.length > replyCountBefore;
  // a reply is signed by the server (issues/164): its author made the change
  const actor =
    toId(actorId) ||
    (replyAdded && lastReply ? toId(lastReply.user) : null) ||
    (action === 'created' ? toId(incidence.created_user) : null);

  const office = await usersWithPermission('orders_admin');
  const byOffice = !!actor && office.includes(actor);
  // the office handles it together: once one of them answers or changes it,
  // what it had pending on it is seen for all of them (review of issues/462:
  // the office's counters only ever grew); the creator and the owner hear
  // about this change below
  if (byOffice && action !== 'created') await clear('incidence', incidence.id, office);
  const people = [toId(incidence.created_user), incidence.order ? toId(incidence.order.owner) : null];
  if (action === 'created' || !byOffice) people.push(...office);

  const written = await notify('incidence', incidence.id, people, {
    actor,
    ...describe(incidence, action, { replyCountBefore, stateBefore }),
  });
  if (actor && action !== 'created') await clear('incidence', incidence.id, actor);
  return written;
}

module.exports = { notifyIncidence, describe };
