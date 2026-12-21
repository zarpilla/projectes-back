'use strict';
/* global strapi */

/**
 * Notifications (issues/462, Joel, la Diligència): the red counter next to a
 * side menu entry, per person. A row is something one person has not seen
 * yet: an incidence somebody else created or changed, the office's answer to
 * her delivery point request, a new invoice issued to her, an inbox invoice
 * assigned to her, a task given to her or a comment on it.
 *
 * One row per person and element: a second change on the same element updates
 * the row (the count is of elements, not of changes). The row is deleted when
 * she opens the element, or changes it (a change made from a list counts as
 * having seen it), so the table only holds what is pending.
 *
 * Writing a notification never fails the save that caused it: errors are only
 * logged.
 */

const UID = 'api::notification.notification';
const USER = 'plugin::users-permissions.user';
const KINDS = ['incidence', 'point_request', 'invoice', 'inbox', 'task'];

const idOf = (value) => (value && typeof value === 'object' ? value.id : value);
const toId = (value) => {
  const n = Number(idOf(value));
  return Number.isInteger(n) && n > 0 ? n : null;
};
const ids = (list) => [...new Set((list || []).map(toId).filter(Boolean))];
const short = (text, max = 250) => {
  if (text === undefined || text === null) return null;
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * Tell these people about a change on an element, except whoever made it.
 * @param {string} kind one of KINDS
 * @param {number} item the element's id
 * @param {Array<number|object>} recipients user ids (or users)
 * @param {{ actor?: number|object, event?: string, text?: string }} what
 */
async function notify(kind, item, recipients, { actor = null, event = null, text = null } = {}) {
  const itemId = toId(item);
  if (!KINDS.includes(kind) || !itemId) return 0;
  const actorId = toId(actor);
  const people = ids(recipients).filter((id) => id !== actorId);
  let written = 0;
  for (const recipient of people) {
    try {
      const data = { event: short(event, 40), text: short(text), actor: actorId };
      const existing = await strapi.db.query(UID).findOne({ where: { recipient, kind, item: itemId }, select: ['id'] });
      if (existing) await strapi.db.query(UID).update({ where: { id: existing.id }, data });
      else await strapi.db.query(UID).create({ data: { ...data, recipient, kind, item: itemId } });
      written += 1;
    } catch (error) {
      strapi.log.error(`[notifications] ${kind} ${itemId} for user ${recipient}: ${error.message}`);
    }
  }
  return written;
}

/**
 * The element is seen: by one person (`user`), by several (an array of ids),
 * or by everybody when the element is gone or settled (user null).
 */
async function clear(kind, items, user = null) {
  const itemIds = ids(Array.isArray(items) ? items : [items]);
  if (!KINDS.includes(kind) || !itemIds.length) return 0;
  const where = { kind, item: { $in: itemIds } };
  if (user !== null && user !== undefined) {
    const userIds = ids(Array.isArray(user) ? user : [user]);
    if (!userIds.length) return 0;
    where.recipient = userIds.length === 1 ? userIds[0] : { $in: userIds };
  }
  try {
    const res = await strapi.db.query(UID).deleteMany({ where });
    return (res && res.count) || 0;
  } catch (error) {
    strapi.log.error(`[notifications] clearing ${kind} ${itemIds.join(',')}: ${error.message}`);
    return 0;
  }
}

/** How many elements of each kind wait for this person: { incidence: 2, ... }. */
async function counts(user) {
  const userId = toId(user);
  const out = Object.fromEntries(KINDS.map((k) => [k, 0]));
  if (!userId) return out;
  const rows = await strapi.db.query(UID).findMany({ where: { recipient: userId }, select: ['kind', 'item'] });
  const seen = new Set();
  for (const row of rows || []) {
    const key = `${row.kind}:${row.item}`;
    if (!KINDS.includes(row.kind) || seen.has(key)) continue;
    seen.add(key);
    out[row.kind] += 1;
  }
  return out;
}

/** This person's notifications of one kind (or all), newest first. */
async function mine(user, kind = null) {
  const userId = toId(user);
  if (!userId) return [];
  const where = { recipient: userId };
  if (kind) {
    if (!KINDS.includes(kind)) return [];
    where.kind = kind;
  }
  const rows = await strapi.db.query(UID).findMany({
    where,
    select: ['id', 'kind', 'item', 'event', 'text', 'actor', 'updatedAt'],
    orderBy: { updatedAt: 'desc' },
  });
  return (rows || []).map(({ id, kind: k, item, event, text, actor, updatedAt }) => ({
    id,
    kind: k,
    item,
    event,
    text,
    actor,
    updatedAt,
  }));
}

/**
 * The active users that hold one of these app permissions (e.g. the
 * logistics office, `orders_admin`).
 */
async function usersWithPermission(permissions) {
  const wanted = Array.isArray(permissions) ? permissions : [permissions];
  // filtered in SQL: a logistics tenant has hundreds of member users (review of issues/462)
  const users = await strapi.db.query(USER).findMany({
    where: { permissions: { permission: { $in: wanted } } },
    select: ['id', 'blocked'],
    populate: { permissions: true },
  });
  return (users || [])
    .filter((u) => !u.blocked && (u.permissions || []).some((p) => p && wanted.includes(p.permission)))
    .map((u) => u.id);
}

// the content type behind each kind
const MODEL_KINDS = {
  'api::incidence.incidence': 'incidence',
  'api::delivery-point-request.delivery-point-request': 'point_request',
  'api::emitted-invoice.emitted-invoice': 'invoice',
  'api::invoice-inbox.invoice-inbox': 'inbox',
  'api::task.task': 'task',
};

/**
 * What can no longer be seen goes from everybody's counter: a deleted
 * element, an inbox item already reviewed or discarded, an archived task.
 */
async function settled(event) {
  const kind = MODEL_KINDS[event.model && event.model.uid];
  const row = event.result;
  if (!kind || !row || !row.id) return;
  if (event.action === 'afterDelete') return clear(kind, row.id);
  if (kind === 'inbox' && row.state && row.state !== 'pending') return clear(kind, row.id);
  if (kind === 'task' && row.archived === true) return clear(kind, row.id);
  return undefined;
}

function registerNotificationCleanup() {
  strapi.db.lifecycles.subscribe({
    models: Object.keys(MODEL_KINDS),
    afterDelete: settled,
    afterUpdate: settled,
  });
}

module.exports = {
  KINDS,
  MODEL_KINDS,
  notify,
  clear,
  counts,
  mine,
  usersWithPermission,
  toId,
  settled,
  registerNotificationCleanup,
};
