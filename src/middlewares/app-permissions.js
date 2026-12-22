'use strict';

/**
 * Enforces the app permissions on every content-API route (issues/099).
 *
 * Until now the permissions were applied by the front end only (menu entries,
 * screens, "only my orders" filters): any logged-in user could call the API
 * directly and read or change almost everything, including payrolls, salaries,
 * invoices and other members' orders. Attached to every content-API route by
 * `registerAppPermissions` (src/index.js), after Strapi's role check and the
 * route policies, so `ctx.state.user` and `ctx.state.route` are known.
 *
 * 1. The action must be allowed for one of the user's app permissions
 *    (services/app-access-rules.js); `projects` and `admin` reach everything.
 * 2. Without full access, `GET /api/me` leaves out the bank accounts and the
 *    entity's certificates.
 * 3. A member (`orders` only) is limited to her own orders: the ones she owns,
 *    plus the ones delivered to her own contact (her pickup point), on which
 *    she can only mark what was picked up. The only state change she makes is
 *    cancelling a pending order of hers. Incidences follow their order, and
 *    her invoices are the ones addressed to her contact. She can't give an
 *    order or a contact to someone else, and only changes contacts she can see
 *    on «Punts d'entrega».
 * 4. A worker (`hours`, without full access) reads and changes only her own
 *    hours, time counters, workday logs and personal holidays, and reads her
 *    own working periods (daily dedications) without the salary fields.
 * 5. A member's order keeps only what she decides (issues/163): the price,
 *    the discounts, the invoice and the moves of the office are dropped from
 *    what she sends, and the price is computed by the server. A driver
 *    (`orders_delivery` without the office) changes only the operation fields
 *    of an order (state, deposit, pickup, transfer, delivery).
 * 6. A member changes only the address and contact fields of her delivery
 *    points, and of the shared ones only the address and the notes
 *    (issues/164; notes and «Detalls repartidores» since 2026-12-22).
 *    A driver changes a delivery point like the office but for its pickup
 *    discount and its owner (issues/191). Members and the logistics staff
 *    without full access write only the description, the state and the replies
 *    of an incidence: its order and who opened or closed it are the server's
 *    (issues/190).
 * 7. Saved pivot views are read and changed only for the screens the user's
 *    permissions open (issues/166).
 * 8. Every response is cleaned of the salaries, the identity of the people and
 *    the projects' finances, however deep the populate went
 *    (services/response-sanitizer.js, issues/165); members also get only the
 *    contacts they can see on «Punts d'entrega».
 *
 * Public routes (no user) are left to the Public role.
 */
const { errors } = require('@strapi/utils');
const {
  isAllowed,
  isOrdersMember,
  isDriver,
  pivotIdentifiersFor,
  FULL_ACCESS,
  LOGISTICS,
} = require('../services/app-access-rules');
const { rulesFor, sanitizeResponse, modelUidOfAction } = require('../services/response-sanitizer');
const { findOrderRouteRate } = require('../api/order/services/route-price');
const { routeRunsOn, loadRouteClosures, nextRouteDay } = require('../api/order/services/route-days');
const { relationId } = require('../services/relation-input');
const { appPermissionsOf: cachedAppPermissionsOf } = require('../services/app-permissions');
const { forbiddenField, guardSets, filterPaths } = require('../services/query-guard');
const { storedPayments } = require('../services/partial-payments');

const ORDER = 'api::order.order';
const CONTACT = 'api::contact.contact';
const INCIDENCE = 'api::incidence.incidence';
const USER = 'plugin::users-permissions.user';
const ACTIVITY = 'api::activity.activity';
const TIME_COUNTER = 'api::time-counter.time-counter';
const WORKDAY_LOG = 'api::workday-log.workday-log';
const DAILY_DEDICATION = 'api::daily-dedication.daily-dedication';
const FESTIVE = 'api::festive.festive';
const USER_FESTIVE = 'api::user-festive.user-festive';
const RECEIVED_EXPENSE = 'api::received-expense.received-expense';
const PROJECT = 'api::project.project';
const SERIE = 'api::serie.serie';
const PIVOT_VIEW = 'api::pivot-table-view.pivot-table-view';

// What a member may change on an order delivered to her contact but owned by
// another member (PickupPoints: the boxes she picked up; incidences modal).
const PICKUP_POINT_FIELDS = new Set(['lines', 'picked_up', 'incidences', '_tracking_user']);

// The office's fields of an order (issues/163). The member's order form posts
// the whole order, these included, so they are dropped rather than refused.
// The price and the discounts are computed by the server (order lifecycles,
// route-price.js) from what she chose; the deposit is hers («Dipòsits»), but
// always in her name.
const OFFICE_ORDER_FIELDS = [
  'price',
  // set by the server when she is late, unchecked only by the office (issues/315)
  'late_order',
  'late_surcharge',
  'late_pickup',
  'multidelivery_discount',
  'volume_discount',
  'contact_pickup_discount',
  'emitted_invoice',
  'emitted_invoice_datetime',
  'delivery_date',
  'route_date',
  'pickup_date',
  'pickup_user',
  'transfer',
  'transfer_start_date',
  'transfer_start_user',
  'transfer_end_date',
  'transfer_end_user',
  'transfer_pickup_origin',
  'transfer_pickup_destination',
  'transfer_route',
  'transfer_route_date',
  'manual_transfer_route',
  'last_mile',
  'is_collection_order',
  'collection_order',
  'collection_orders',
  'deposit_user',
];

// What the price of an order depends on: when one of them changes, the price
// is computed again.
const PRICE_INPUTS = [
  'kilograms',
  'lines',
  'route_rate',
  'route',
  'pickup',
  'delivery_type',
  'collection_point',
];

// What a member still changes on her order once the office has processed it:
// the boxes picked up, the incidences, the deposit and cancelling.
const MEMBER_LATE_FIELDS = new Set([...PICKUP_POINT_FIELDS, 'status', 'deposit_date']);

// What a driver changes on an order (Operacions, Transferències, Dipòsits, the
// state of the Comandes list and the incidences).
const DRIVER_ORDER_FIELDS = new Set([
  'status',
  'delivery_date',
  'deposit_date',
  'deposit_user',
  'pickup_date',
  'pickup_user',
  'transfer_start_date',
  'transfer_start_user',
  'transfer_end_date',
  'transfer_end_user',
  'picked_up',
  'incidences',
  '_tracking_user',
]);

// A move and the user it is recorded with: always whoever makes it.
const MOVES = {
  deposit_date: 'deposit_user',
  pickup_date: 'pickup_user',
  transfer_start_date: 'transfer_start_user',
  transfer_end_date: 'transfer_end_user',
};

// What a member changes on her own delivery points (ContactsUserForm), and on
// the shared ones: the address and the notes (issues/164, 2026-12-22). Discounts, partner data and the office's flags stay with
// the office.
const SHARED_CONTACT_FIELDS = [
  'address',
  'city',
  'postcode',
  'country',
  'state',
  'phone',
  'contact_person',
  'contact_phone',
  'email',
  'time_slot_1_ini',
  'time_slot_1_end',
  'time_slot_2_ini',
  'time_slot_2_end',
  // the notes and «Detalls repartidores», on shared points too (La Dotzena, 2026-12-22)
  'notes',
  'notes_delivery',
  // the alternative point, where the boxes go when the point is closed (issues/352)
  'alt_name',
  'alt_address',
  'alt_schedule',
  'alt_phone',
];
const MEMBER_CONTACT_FIELDS = [
  ...SHARED_CONTACT_FIELDS,
  'name',
  'trade_name',
  'nif',
  'website',
  'legal_form',
  'sector',
  'owner',
  'users_permissions_user',
];
// a new point from the order form is tagged as a delivery point
const MEMBER_NEW_CONTACT_FIELDS = [...MEMBER_CONTACT_FIELDS, 'contact_types'];

// What a worker gets of the contacts (the Dedicació pivot loads the list).
const CONTACT_NAME_FIELDS = ['id', 'documentId', 'name', 'trade_name'];

// What a member or the logistics staff write on an incidence (issues/190): the
// incidence stays on its order, and who opened and closed it is recorded by
// the server (order-incidences.js on create, scopeIncidenceUpdate here).
// and its category (issues/431)
const INCIDENCE_FIELDS = ['description', 'state', 'incidence_response', 'category'];

// A member deletes an incidence of her order while it is open and less than a
// day old, like the Incidències screen lets her.
const INCIDENCE_DELETE_HOURS = 24;

// Left out of `GET /api/me` for users without full access.
const ME_PRIVATE_FIELDS = [
  'bank_account_payroll',
  'bank_account_ss',
  'bank_account_irpf',
  'bank_account_default',
  'bank_account_vat',
  'google_credentials',
  'face_certificate',
  // the entity's calendar URL (a read token) and its Social Security employer
  // code: the admin form only (issues/401)
  'ical',
  'ccc',
];

const forbidden = () => new errors.ForbiddenError('No tens permís per fer aquesta acció');

/** `api::order.order.table`, `plugin::users-permissions.user.me`, … */
function actionOf(route) {
  if (!route || typeof route.handler !== 'string') return null;
  const { handler, info = {} } = route;
  if (handler.startsWith('api::') || handler.startsWith('plugin::')) return handler;
  if (info.apiName) return `api::${info.apiName}.${handler}`;
  if (info.pluginName) return `plugin::${info.pluginName}.${handler}`;
  return null;
}

// kept in the read cache per user (services/app-permissions.js, issues/307)
const appPermissionsOf = (strapi, userId) => cachedAppPermissionsOf(userId, strapi);

const idOf = (value) => (value && typeof value === 'object' ? value.id : value);

/** The ids of the member's own contacts (the contact linked to her user). */
async function memberContactIds(strapi, userId) {
  const contacts = await strapi.db.query(CONTACT).findMany({
    where: { users_permissions_user: { id: userId } },
    select: ['id'],
  });
  return contacts.map((c) => c.id);
}

// `$in` with an empty list would be dropped on the way through the query
// string, and the filter with it: -1 matches no row instead.
const idList = (ids) => (ids.length ? ids : [-1]);

/**
 * Adds `clause` (v3 `_where` syntax) to the request's filters, ANDed with
 * whatever the caller asked for. It goes both into `_where` (read by
 * adaptQuery / adaptCtxQuery) and, when the caller sent v5 `filters`, into
 * those too, so whichever of the two the controller ends up using is narrowed.
 */
function narrowQuery(ctx, clause, v5Clause) {
  const query = { ...(ctx.query || {}) };
  query._where = { _and: [clause, ...(query._where !== undefined ? [query._where] : [])] };
  if (query.filters !== undefined) query.filters = { $and: [v5Clause, query.filters] };
  ctx.query = query;
  // Assigning ctx.query re-serialises it and qs parses it back with a limit on
  // the number of parameters: past it, the last ones (the scope) were cut off
  // silently (issues/386). Refuse rather than answer unscoped.
  const kept = ctx.query && ctx.query._where && ctx.query._where._and;
  if (!Array.isArray(kept) || !sameClause(kept[0], clause)) throw forbidden();
  if (query.filters !== undefined) {
    const keptFilters = ctx.query.filters && ctx.query.filters.$and;
    if (!Array.isArray(keptFilters) || !sameClause(keptFilters[0], v5Clause)) throw forbidden();
  }
}

/** Whether `kept` (read back from the query string) is `clause`: qs turns every value into a string. */
function sameClause(kept, clause) {
  const plain = (value) => {
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, plain(value[key])]));
    }
    return value === null || value === undefined ? value : String(value);
  };
  return JSON.stringify(plain(kept)) === JSON.stringify(plain(clause));
}

// Users without full access: a request with more parameters than any screen
// sends is refused (issues/386: ~1,000 junk parameters pushed the scope out).
const MAX_QUERY_PARAMS = 300;

function refuseTooManyParams(ctx) {
  const raw = ctx.querystring || '';
  if (raw && raw.split('&').length > MAX_QUERY_PARAMS) {
    throw new errors.ValidationError('Massa paràmetres a la consulta');
  }
}

function ordersClause(userId, contactIds) {
  return {
    v3: { _or: [{ 'owner.id': userId }, { 'contact.id_in': idList(contactIds) }] },
    v5: { $or: [{ owner: { id: userId } }, { contact: { id: { $in: idList(contactIds) } } }] },
  };
}

/** The row a core `/:id` route addresses (v3-compat resolved the numeric id). */
function addressedRow(ctx) {
  const numericId = ctx.state && ctx.state.v3 && ctx.state.v3.numericId;
  if (numericId !== undefined && numericId !== null) return { id: numericId };
  const id = ctx.params && ctx.params.id;
  if (id === undefined) return null;
  return /^\d+$/.test(String(id)) ? { id: Number(id) } : { documentId: id };
}

const payloadOf = (ctx) => {
  const body = ctx.request.body;
  if (!body || typeof body !== 'object') return {};
  return body.data && typeof body.data === 'object' ? body.data : body;
};

/** 'owner' when she owns the order, 'pickup' when it goes to her contact, else null. */
function orderAccess(order, userId, contactIds) {
  if (!order) return null;
  if (idOf(order.owner) === userId) return 'owner';
  if (contactIds.includes(idOf(order.contact))) return 'pickup';
  return null;
}

async function loadOrder(strapi, where) {
  return strapi.db
    .query(ORDER)
    .findOne({
      where,
      populate: {
        owner: { select: ['id'] },
        contact: { select: ['id'] },
        collection_point: { select: ['id'] },
      },
    });
}

/**
 * A member changes the state of her own orders only to cancel a pending one
 * (the order form's «Anul·la la comanda»); sending the status unchanged is
 * fine (the form saves it). Processed, delivered, invoiced or cancelled orders
 * are the office's: no going back to Pendent (issues/144).
 */
function memberMayChangeStatus(current, requested) {
  if (requested === undefined || requested === null || requested === current) return true;
  return current === 'pending' && requested === 'cancelled';
}

const omit = (payload, fields) => {
  for (const field of fields) delete payload[field];
};

const pick = (payload, fields) => {
  for (const key of Object.keys(payload)) if (!fields.includes(key)) delete payload[key];
};

/** Each move sent is recorded in the name of `userId` (or cleared with its date). */
function ownMoves(payload, userId) {
  for (const [date, user] of Object.entries(MOVES)) {
    if (date in payload) payload[user] = payload[date] ? userId : null;
    else delete payload[user];
  }
}

// The relations a regular order's rate depends on (route-price.js findOrderRouteRate).
const RATE_INPUTS = ['route', 'delivery_type', 'pickup', 'collection_point'];

/**
 * The rate of a member's order is the server's, whatever rate she sends: any
 * rate id was priced, another route's cheaper one, the normal rate of a
 * refrigerated order, an empty one at 0 € (issues/186). `order` is the stored
 * row on update; the CSV import reads the rate as `{ id }`.
 */
async function memberRouteRate(strapi, payload, userId, { order, csv }) {
  let stored = {};
  if (order && order.id) {
    stored =
      (await strapi.db.query(ORDER).findOne({
        where: { id: order.id },
        populate: Object.fromEntries(RATE_INPUTS.map((field) => [field, { select: ['id'] }])),
      })) || {};
    if (stored.is_collection_order) return;
  }
  const effective = { id: order && order.id };
  for (const field of RATE_INPUTS) effective[field] = field in payload ? payload[field] : stored[field];
  const rate = await findOrderRouteRate(effective, userId, strapi);
  payload.route_rate = rate ? (csv ? { id: rate.id } : rate.id) : null;
}

const ORDER_WRITES = new Set([`${ORDER}.create`, `${ORDER}.update`, `${ORDER}.createCSV`]);
const ORDER_CREATES = new Set([`${ORDER}.create`, `${ORDER}.createCSV`]);

// The most boxes an order or one of its lines may have (issues/397): the labels
// PDF makes a page per box in one synchronous loop, and `units: 2000000000`
// on her own order let a member hang the tenant. Real orders: 34 boxes at most,
// lines 99.
const MAX_BOXES = 1000;

/**
 * A new order brings no incidences (issues/403): `incidences: [<id>]` on create
 * took another member's incidence to her new order (update only touches the
 * order's own, issues/390). The order form adds incidences once the order exists.
 */
function dropCreateIncidences(ctx, action) {
  if (ORDER_CREATES.has(action)) delete payloadOf(ctx).incidences;
}

/** Refuses an order write with more than MAX_BOXES boxes, on the order or on a line. */
function refuseTooManyBoxes(ctx, action) {
  if (!ORDER_WRITES.has(action)) return;
  const payload = payloadOf(ctx);
  const tooMany = (value) => value !== undefined && value !== null && value !== '' && !(Number(value) <= MAX_BOXES);
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  if (tooMany(payload.units) || lines.some((line) => line && tooMany(line.units))) {
    throw new errors.ValidationError(`Una comanda no pot tenir més de ${MAX_BOXES} caixes`);
  }
}

/**
 * Every order is created pending, whoever creates it (the user's decision,
 * 2026-10-19, issues/186): the office's state sent on create skipped the rate
 * check, and the CSV import sends `CSV`. The collection orders the server
 * generates don't come through here (order lifecycles).
 */
function createdPending(ctx, action) {
  const payload = action === `${ORDER}.createCSV` ? ctx.request.body || {} : payloadOf(ctx);
  payload.status = 'pending';
}

/**
 * The office's orders get the server's rate too (the user's decision,
 * 2026-10-19), whoever writes them from the app: most office users also have
 * `projects` or `admin`, so this runs before the full-access shortcut. On a
 * regular pending order whose rate inputs are sent, a rate other than the one
 * the order form would pick is replaced, and its price left for the server to
 * compute (route-price.js fillMissingPrice); with the right rate the price
 * sent stays. A special rate can still be set in the Strapi admin panel.
 */
async function officeRouteRate(strapi, ctx, action) {
  const csv = action === `${ORDER}.createCSV`;
  const payload = csv ? ctx.request.body || {} : payloadOf(ctx);
  let stored = {};
  if (action === `${ORDER}.update`) {
    if (!PRICE_INPUTS.some((field) => field in payload)) return;
    const where = addressedRow(ctx);
    if (!where) return;
    stored = await strapi.db.query(ORDER).findOne({
      where,
      populate: Object.fromEntries(
        [...RATE_INPUTS, 'owner', 'route_rate'].map((field) => [field, { select: ['id'] }]),
      ),
    });
    if (!stored) return;
  }
  if (payload.is_collection_order || stored.is_collection_order) return;
  // a new order is always pending (createdPending); an update is checked when
  // the order is or becomes pending: the state changed in the same write
  // skipped it (review 5)
  if (stored.id && ![stored.status, payload.status].includes('pending')) return;
  const effective = { id: stored.id };
  for (const field of RATE_INPUTS) effective[field] = field in payload ? payload[field] : stored[field];
  const owner = 'owner' in payload ? payload.owner : stored.owner;
  const rate = await findOrderRouteRate(effective, owner, strapi);
  const sent = relationId('route_rate' in payload ? payload.route_rate : stored.route_rate);
  if ((sent === undefined ? null : sent) === (rate ? rate.id : null)) return;
  payload.route_rate = rate ? (csv ? { id: rate.id } : rate.id) : null;
  payload.price = null;
}

/** Whether `sent` names the stored relation `current` (an id or a documentId). */
const sameRelation = (sent, current) =>
  Boolean(current) && (sent === current.id || (current.documentId && sent === current.documentId));

/*
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ DECIDED — DO NOT NARROW (the user, 2026-10-19, said more than once,      │
 * │ issues/187): members (`orders`) SEE EVERY DELIVERY POINT, as on master.  │
 * │ A delivery point is a contact with an owner, any member's, her own       │
 * │ contact included. She lists them (`contacts/for-orders`), opens them     │
 * │ (`GET /contacts/:id`) and sends orders to them. What stays limited is    │
 * │ EDITING: only hers and the shared ones (issues/164/165), and the rest of │
 * │ the directory (the entity's clients, contacts without owner).            │
 * │ Reviews: don't report «a member reads another member's point» as a leak. │
 * └──────────────────────────────────────────────────────────────────────────┘
 */
const isDeliveryPoint = (contact) => Boolean(contact && contact.owner);

/**
 * The delivery point of a member's order must be a delivery point (see the
 * decision above) or a contact she sees, and the collection point one of hers
 * (issues/187). A new point (the CSV import's contact without id) is created
 * as hers, and the points her order already has stay (the form sends them
 * back): the office may have chosen them.
 */
async function checkMemberOrderContacts(strapi, payload, userId, order = null) {
  const contactId = relationId(payload.contact);
  if (contactId !== undefined && !sameRelation(contactId, order && order.contact)) {
    const where = typeof contactId === 'number' ? { id: contactId } : { documentId: contactId };
    // any delivery point is hers to send to, another member's own contact too
    const point = await strapi.db
      .query(CONTACT)
      .findOne({ where, select: ['id'], populate: { owner: { select: ['id'] } } });
    if (!isDeliveryPoint(point)) await loadVisibleContact(strapi, where, userId);
  }
  const pointId = relationId(payload.collection_point);
  if (pointId !== undefined && !sameRelation(pointId, order && order.collection_point)) {
    const own = await strapi.db.query(CONTACT).findMany({
      where: { users_permissions_user: { id: userId } },
      select: ['id'],
      populate: { collection_points: { select: ['id', 'documentId'] } },
    });
    const points = own.flatMap((c) => c.collection_points || []);
    if (!points.some((p) => p.id === pointId || p.documentId === pointId)) {
      await loadVisibleContact(
        strapi,
        typeof pointId === 'number' ? { id: pointId } : { documentId: pointId },
        userId,
      );
    }
  }
}

/**
 * What a member sends for her order, without the office's fields (issues/163).
 * The pickup discount is the one of the delivery point, and the rate and price
 * are left for the server to compute (route-price.js, the form's choice and
 * tiers) when the order is new or one of its inputs changes; the discounts are
 * the lifecycles'.
 */
async function memberOrderPayload(
  strapi,
  payload,
  userId,
  { creating, order = null, csv = false, permissions = [] },
) {
  const depositSent = 'deposit_date' in payload;
  // a driver who is a member too sees every point already
  if (!permissions.includes('orders_delivery')) {
    await checkMemberOrderContacts(strapi, payload, userId, order);
  }
  omit(payload, OFFICE_ORDER_FIELDS);
  if (depositSent) payload.deposit_user = payload.deposit_date ? userId : null;
  const contactId = idOf(payload.contact);
  if (contactId !== undefined && contactId !== null) {
    const contact = await strapi.db
      .query(CONTACT)
      .findOne({ where: { id: contactId }, select: ['id', 'pickup_discount'] });
    payload.contact_pickup_discount = (contact && contact.pickup_discount) || 0;
  }
  // a collection order's price is the aggregate of its orders (route-price.js)
  const collection = Boolean(order && order.is_collection_order);
  // once the office has the order its price is the office's (issues/403)
  const pending = !order || order.status === 'pending';
  if (creating || (!collection && pending && PRICE_INPUTS.some((field) => field in payload))) {
    payload.price = null;
    await memberRouteRate(strapi, payload, userId, { order, csv });
  }
  return payload;
}

/** A member's own order: the order form, the Comandes list, Dipòsits. */
const ROUTE = 'api::route.route';
const DAY_NAMES = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];
const dayText = (ymd) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return `${DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}/${m}/${y}`;
};

/**
 * A member's order goes on a day its route runs and isn't closed, on an active
 * route (issues/394): the server only checked "from tomorrow", while the
 * integrations API (diligencia-test) checks this; the order form's date picker
 * offers the same days. The office keeps its hand free for special cases.
 */
async function refuseOffRouteDay(strapi, routeRef, date) {
  const routeId = relationId(routeRef);
  const day = date ? String(date).split('T')[0] : null;
  if (!routeId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const where = /^\d+$/.test(String(routeId)) ? { id: Number(routeId) } : { documentId: String(routeId) };
  const route = await strapi.db.query(ROUTE).findOne({ where });
  if (!route) return;
  if (route.active === false) throw new errors.ValidationError(`La ruta ${route.name} no està activa`);
  const closures = await loadRouteClosures(day, day);
  if (routeRunsOn(route, day, closures)) return;
  const closed = closures.some((c) => !idOf(c.route) || idOf(c.route) === route.id);
  const next = await nextRouteDay(route, { after: day });
  throw new errors.ValidationError(
    `${closed ? `La ruta ${route.name} està tancada el` : `La ruta ${route.name} no surt el`} ${dayText(day)}` +
      (next ? `: el proper dia és el ${dayText(next)}` : ''),
  );
}

async function memberOwnOrderUpdate(strapi, order, payload, userId, permissions = []) {
  // her order stays hers: clearing the owner would leave it nobody's (issues/377)
  if (payload.owner === null) delete payload.owner;
  if (payload.owner !== undefined && idOf(payload.owner) !== userId) throw forbidden();
  if (!memberMayChangeStatus(order.status, payload.status)) throw forbidden();
  // once the office has the order, the form is read-only for her
  if (order.status !== 'pending') {
    pick(payload, [...MEMBER_LATE_FIELDS]);
    await ownLateLines(strapi, order, payload);
  }
  // the collection order of her farm-pickup orders, while pending, like her
  // other orders (the user's rule, 2026-10-19, as on master, issues/217): she
  // changes its route or cancels it; its delivery type stays (the form
  // disables it) and its rate is the server's, not hers to send
  if (order.is_collection_order) omit(payload, ['delivery_type', 'route_rate']);
  await memberOrderPayload(strapi, payload, userId, { creating: false, order, permissions });
  // a new day or route: one the route runs on (issues/394)
  const dateSent = payload.estimated_delivery_date;
  const routeSent = payload.route;
  if (dateSent !== undefined || routeSent !== undefined) {
    const stored = await strapi.db
      .query(ORDER)
      .findOne({ where: { id: order.id }, select: ['id', 'estimated_delivery_date'], populate: { route: { select: ['id'] } } });
    const date = dateSent !== undefined ? dateSent : stored && stored.estimated_delivery_date;
    const route = routeSent !== undefined ? routeSent : stored && stored.route;
    const sameDate = !dateSent || (stored && String(dateSent).split('T')[0] === String(stored.estimated_delivery_date || '').split('T')[0]);
    const sameRoute = routeSent === undefined || (stored && String(relationId(routeSent)) === String(idOf(stored.route)));
    if (!(sameDate && sameRoute)) await refuseOffRouteDay(strapi, route, date);
  }
}

// ---------------------------------------------------------------------------
// Member scopes: action -> (ctx, next, { strapi, userId }) handler
// ---------------------------------------------------------------------------

async function scopeOrderList(ctx, next, { strapi, userId }) {
  const { v3, v5 } = ordersClause(userId, await memberContactIds(strapi, userId));
  narrowQuery(ctx, v3, v5);
  return next();
}

/**
 * The figures of the Comandes list (totals, count, status tabs) over her own
 * orders only: the screen always asks for `owner = her`, and the orders she
 * reaches as pickup point gave their price through `orders/totals?_where[id]=…`
 * (issues/396).
 */
async function scopeOwnOrderFigures(ctx, next, { userId }) {
  narrowQuery(ctx, { 'owner.id': userId }, { owner: { id: userId } });
  return next();
}

/** The ids of the orders a member owns: an order of hers keeps its money when its owner isn't in the answer (issues/396). */
async function ownOrderIds(strapi, userId) {
  const rows = await strapi.db.query(ORDER).findMany({ where: { owner: { id: userId } }, select: ['id'] });
  return new Set(rows.map((r) => r.id));
}

/**
 * The lines a pickup point sends (issues/377): she ticks what was picked up,
 * nothing else. Each line sent is matched with a stored one (by id, or by
 * position when the line has no id) and only its `picked_up` is taken: the
 * units, kilograms, name and NIF stay the stored ones, and no line is added or
 * removed. An invoiced or cancelled order is the office's.
 */
async function pickupPointLines(strapi, order, payload) {
  if (['invoiced', 'cancelled'].includes(order.status)) throw forbidden();
  if (!('lines' in payload)) return;
  const sent = payload.lines;
  if (!Array.isArray(sent)) throw forbidden();
  const row = await strapi.db.query(ORDER).findOne({ where: { id: order.id }, populate: { lines: true } });
  const stored = (row && row.lines) || [];
  if (sent.length !== stored.length) throw forbidden();
  payload.lines = stored.map((line, index) => {
    const match = sent.find((s) => s && s.id !== undefined && s.id === line.id) ||
      (sent[index] && sent[index].id === undefined ? sent[index] : null);
    if (!match) throw forbidden();
    const { id, units, kilograms, name, nif } = line;
    return { id, units, kilograms, name, nif, picked_up: Boolean(match.picked_up) };
  });
}

/**
 * Her own order once the office has it (issues/403): of the lines she sends
 * only `picked_up` counts, as for a pickup point; the boxes, names and NIFs
 * stay the stored ones and none is added or removed. Unlike the pickup path it
 * never refuses (the form posts the whole order): an invoiced or cancelled
 * order just keeps its lines.
 */
async function ownLateLines(strapi, order, payload) {
  if (!('lines' in payload)) return;
  const sent = Array.isArray(payload.lines) ? payload.lines : [];
  if (['invoiced', 'cancelled'].includes(order.status)) {
    delete payload.lines;
    return;
  }
  const row = await strapi.db.query(ORDER).findOne({ where: { id: order.id }, populate: { lines: true } });
  const stored = (row && row.lines) || [];
  payload.lines = stored.map((line, index) => {
    const match =
      sent.find((s) => s && s.id !== undefined && s.id === line.id) ||
      (sent[index] && sent[index].id === undefined ? sent[index] : null);
    const { id, units, kilograms, name, nif } = line;
    return { id, units, kilograms, name, nif, picked_up: match ? Boolean(match.picked_up) : Boolean(line.picked_up) };
  });
}

async function scopeOrderRow(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const order = await loadOrder(strapi, where);
  if (!order) return next(); // let the controller answer its 404
  const access = orderAccess(order, userId, await memberContactIds(strapi, userId));
  if (!access) throw forbidden();
  if (ctx.method === 'PUT') {
    const payload = payloadOf(ctx);
    if (access === 'pickup') {
      if (Object.keys(payload).some((key) => !PICKUP_POINT_FIELDS.has(key))) throw forbidden();
      await pickupPointLines(strapi, order, payload);
    } else {
      await memberOwnOrderUpdate(strapi, order, payload, userId);
    }
  }
  return next();
}

async function scopeOrderCreate(ctx, next, { strapi, userId, permissions }) {
  const payload = payloadOf(ctx);
  if (payload.owner !== undefined && payload.owner !== null && idOf(payload.owner) !== userId)
    throw forbidden();
  payload.owner = userId;
  // a new order is the office's to process (issues/163)
  payload.status = 'pending';
  await memberOrderPayload(strapi, payload, userId, { creating: true, permissions });
  await refuseOffRouteDay(strapi, payload.route, payload.estimated_delivery_date);
  return next();
}

async function scopeOrderCsv(ctx, next, { strapi, userId, permissions }) {
  const body = ctx.request.body || {};
  if (body.owner !== undefined && body.owner !== null && idOf(body.owner) !== userId) throw forbidden();
  // a new point (a contact without id): the office's fields of a contact stay out too
  if (body.contact && typeof body.contact === 'object' && body.contact.id === undefined) {
    memberNewContact(body.contact, userId);
    await keepDeliveryPointTypes(strapi, body.contact);
  }
  await memberOrderPayload(strapi, body, userId, { creating: true, csv: true, permissions });
  await refuseOffRouteDay(strapi, body.route, body.estimated_delivery_date);
  // createCSV reads `owner.id`, and gives the same owner to a contact it creates
  body.owner = { id: userId };
  return next();
}

async function scopeOrderPdf(ctx, next, { strapi, userId }) {
  const sent = (ctx.request.body && ctx.request.body.orders) || [];
  if (!Array.isArray(sent)) throw forbidden();
  const ids = sent.map(Number);
  // the ids checked are the ids printed: `"8972abc"` is NaN here but MySQL reads 8972 (issues/401)
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) throw new errors.ValidationError('Comandes no vàlides');
  ctx.request.body.orders = ids;
  if (ids.length) {
    const contactIds = await memberContactIds(strapi, userId);
    const orders = await strapi.db.query(ORDER).findMany({
      where: { id: { $in: ids } },
      populate: { owner: { select: ['id'] }, contact: { select: ['id'] } },
    });
    if (orders.some((order) => !orderAccess(order, userId, contactIds))) throw forbidden();
  }
  return next();
}

/**
 * «Rutes i dies» counts the orders of every member per route and day, from
 * `orders/table` with no owner filter. The member keeps those counts, but the
 * rows of other members' orders come down to what is counted.
 */
async function scopeOrderTable(ctx, next, { strapi, userId }) {
  const contactIds = await memberContactIds(strapi, userId);
  // Only the counts of «Rutes i dies» (a date range, nothing else) see other
  // members' orders. Any other filter or sort would answer questions about
  // their rows (issues/372: `_where[price_gt]=30` on another member's order),
  // so the list is narrowed to her own orders, as the Comandes list needs.
  if (!isRouteDaysQuery(ctx.query)) {
    const { v3, v5 } = ordersClause(userId, contactIds);
    narrowQuery(ctx, v3, v5);
  }
  await next();
  if (!Array.isArray(ctx.body)) return;
  ctx.body = ctx.body.map((order) =>
    orderAccess(order, userId, contactIds)
      ? order
      : {
          id: order.id,
          status: order.status,
          estimated_delivery_date: order.estimated_delivery_date,
          route: order.route ? { id: idOf(order.route) } : null,
        },
  );
}

const ROUTE_DAYS_PARAMS = new Set(['_where', '_limit', '_start']);
const ROUTE_DAYS_WHERE = new Set(['estimated_delivery_date_gte', 'estimated_delivery_date_lte']);

/** `orders/table?_where[estimated_delivery_date_gte]=…&_where[…_lte]=…&_limit=-1` (RouteDays.vue). */
function isRouteDaysQuery(query = {}) {
  const keys = Object.keys(query);
  if (!keys.every((key) => ROUTE_DAYS_PARAMS.has(key))) return false;
  const where = query._where;
  if (!where || typeof where !== 'object' || Array.isArray(where)) return false;
  const whereKeys = Object.keys(where);
  return (
    whereKeys.length > 0 &&
    whereKeys.every((key) => ROUTE_DAYS_WHERE.has(key) && typeof where[key] === 'string')
  );
}

async function scopeIncidenceList(ctx, next, { strapi, userId }) {
  const contactIds = idList(await memberContactIds(strapi, userId));
  narrowQuery(
    ctx,
    { _or: [{ 'order.owner.id': userId }, { 'order.contact.id_in': contactIds }] },
    { $or: [{ order: { owner: { id: userId } } }, { order: { contact: { id: { $in: contactIds } } } }] },
  );
  return next();
}

async function scopeIncidenceRow(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const incidence = await strapi.db
    .query(INCIDENCE)
    .findOne({ where, populate: { order: { select: ['id'] } } });
  if (!incidence) return next();
  const order = incidence.order ? await loadOrder(strapi, { id: incidence.order.id }) : null;
  const access = orderAccess(order, userId, await memberContactIds(strapi, userId));
  if (!access) throw forbidden();
  if (ctx.method === 'DELETE' && !memberMayDeleteIncidence(incidence, access)) throw forbidden();
  if (ctx.method === 'PUT') incidencePayload(payloadOf(ctx), incidence, userId);
  return next();
}

/**
 * What an incidence update keeps (issues/190): a member moved the incidence of
 * her order onto another member's order, and set who opened and closed it.
 * Closing it is recorded now in the name of whoever closes it, and reopening it
 * clears that.
 */
function incidencePayload(payload, incidence, userId) {
  pick(payload, INCIDENCE_FIELDS);
  // the replies go as the list the screen has (the controller keeps the stored
  // ones and appends the new); anything else would replace them (issues/390)
  if (payload.incidence_response !== undefined && !Array.isArray(payload.incidence_response)) throw forbidden();
  const { state } = payload;
  if (state === undefined || state === null || state === incidence.state) return payload;
  if (state === 'closed') {
    payload.closed_date = new Date();
    payload.closed_user = userId;
  } else if (incidence.state === 'closed') {
    payload.closed_date = null;
    payload.closed_user = null;
  }
  return payload;
}

/** The logistics staff without full access: any incidence, only its own fields. */
async function scopeIncidenceUpdate(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const incidence = await strapi.db.query(INCIDENCE).findOne({ where, select: ['id', 'state'] });
  if (incidence) incidencePayload(payloadOf(ctx), incidence, userId);
  return next();
}

/** Her order's incidence, still open, less than a day old (IncidencesTable's canDelete). */
function memberMayDeleteIncidence(incidence, access) {
  if (access !== 'owner' || incidence.state === 'closed') return false;
  const created = Date.parse(incidence.createdAt || incidence.created_at);
  return Number.isFinite(created) && Date.now() - created < INCIDENCE_DELETE_HOURS * 3600 * 1000;
}

/**
 * Invoices addressed to the member's own contact («Factures»), drafts
 * included: she sees what «Facturar» prepared before the office issues it
 * (issues/450; issues/155 had hidden them).
 */
async function scopeInvoiceList(ctx, next, { strapi, userId }) {
  const contactIds = idList(await memberContactIds(strapi, userId));
  narrowQuery(ctx, { 'contact.id_in': contactIds }, { contact: { id: { $in: contactIds } } });
  return next();
}

/**
 * A member's new point keeps only her fields, and is linked to no user but
 * her: linked to another member, it became that member's own contact (her
 * order form, `?socies=1`, the invoicing contact; issues/218).
 */
function memberNewContact(contact, userId) {
  pick(contact, MEMBER_NEW_CONTACT_FIELDS);
  const user = contact.users_permissions_user;
  if (user !== undefined && user !== null && idOf(user) !== userId) delete contact.users_permissions_user;
  return contact;
}

const CONTACT_TYPE = 'api::contact-type.contact-type';
const typeName = (name) =>
  String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
const DELIVERY_POINT_TYPES = new Set(['puntdentrega', 'puntsdentrega']);

/**
 * A member's new point is tagged only as a delivery point: «Sòcia» put it in
 * the energy community's partners list (issues/394), «Clienta» among the
 * entity's clients. Other types are dropped.
 */
async function keepDeliveryPointTypes(strapi, contact) {
  if (!contact || contact.contact_types === undefined) return;
  const ids = [].concat(contact.contact_types || []).map((t) => Number(idOf(t))).filter(Number.isInteger);
  if (!ids.length) {
    delete contact.contact_types;
    return;
  }
  const types = await strapi.db.query(CONTACT_TYPE).findMany({ where: { id: { $in: ids } }, select: ['id', 'name'] });
  const kept = types.filter((t) => DELIVERY_POINT_TYPES.has(typeName(t.name))).map((t) => t.id);
  if (kept.length) contact.contact_types = kept;
  else delete contact.contact_types;
}

async function scopeContactCreate(ctx, next, { strapi, userId }) {
  const payload = payloadOf(ctx);
  if (payload.owner !== undefined && payload.owner !== null && idOf(payload.owner) !== userId)
    throw forbidden();
  memberNewContact(payload, userId);
  await keepDeliveryPointTypes(strapi, payload);
  payload.owner = userId;
  return next();
}

/**
 * The contacts a member sees on «Punts d'entrega» (issues/165), as v3 and v5
 * clauses: hers (owner or her own contact) and the shared ones. The ones her
 * orders went to counted too, so picking any delivery point for an order made
 * it readable in full and editable (issues/187, review 5).
 */
function memberContactsClauses(userId) {
  return {
    v3: {
      _or: [
        { 'owner.id': userId },
        { 'users_permissions_user.id': userId },
        { 'multiowner_eq': true },
        { 'multidelivery_eq': true },
      ],
    },
    v5: {
      $or: [
        { owner: { id: userId } },
        { users_permissions_user: { id: userId } },
        { multiowner: true },
        { multidelivery: true },
      ],
    },
  };
}

async function scopeContactList(ctx, next, { userId }) {
  const { v3, v5 } = memberContactsClauses(userId);
  narrowQuery(ctx, v3, v5);
  return next();
}

/**
 * `contacts/for-orders` (Comandes, the order form) gave a member the whole
 * directory, the entity's clients included (issues/187). She gets the delivery
 * points (contacts with an owner), every member's, as on master: the order form
 * lets her send an order to any point (DECIDED, see isDeliveryPoint); and
 * of the `?socies=1` list (her collection points) only her own contact.
 */
async function scopeContactsForOrders(ctx, next, { userId }) {
  const query = { ...(ctx.query || {}) };
  const socies = ['1', 'true'].includes(String(query.socies));
  if (!socies) ctx.query = { ...query, owned: '1' };
  await next();
  if (socies && Array.isArray(ctx.body)) {
    ctx.body = ctx.body.filter((c) => idOf(c.users_permissions_user) === userId);
  }
}

async function loadVisibleContact(strapi, where, userId) {
  const contact = await strapi.db.query(CONTACT).findOne({
    where,
    populate: { owner: { select: ['id'] }, users_permissions_user: { select: ['id'] } },
  });
  if (!contact) return { contact: null };
  const own = idOf(contact.owner) === userId || idOf(contact.users_permissions_user) === userId;
  // an order to the point doesn't make it hers (issues/187)
  const visible = own || contact.multiowner === true || contact.multidelivery === true;
  if (!visible) throw forbidden();
  return { contact, own };
}

/** She opens every delivery point (the decision above), and the contacts she sees. */
async function scopeContactRow(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const point = await strapi.db
    .query(CONTACT)
    .findOne({ where, select: ['id'], populate: { owner: { select: ['id'] } } });
  if (!isDeliveryPoint(point)) await loadVisibleContact(strapi, where, userId);
  return next();
}

/**
 * The contacts a member can open on «Punts d'entrega»: hers (owner or her own
 * contact) and the shared ones. Hers she edits but for the office's fields;
 * the shared ones, only their address (issues/164).
 */
async function scopeContactUpdate(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const { contact, own } = await loadVisibleContact(strapi, where, userId);
  if (!contact) return next();
  const payload = payloadOf(ctx);
  pick(payload, own ? MEMBER_CONTACT_FIELDS : SHARED_CONTACT_FIELDS);
  // the form sends her as the owner; anyone else would hand the contact over
  if (
    payload.owner !== undefined &&
    payload.owner !== null &&
    ![userId, idOf(contact.owner)].includes(idOf(payload.owner))
  ) {
    throw forbidden();
  }
  if (
    payload.users_permissions_user !== undefined &&
    idOf(payload.users_permissions_user) !== idOf(contact.users_permissions_user)
  ) {
    throw forbidden();
  }
  return next();
}

async function scopeOrdersImport(ctx, next, { userId }) {
  const payload = payloadOf(ctx);
  payload.users_permissions_user = userId;
  return next();
}

// ---------------------------------------------------------------------------
// Uploads (issues/373). The upload action also replaces a file
// (`POST /upload?id=<file>` with a file) or renames it (without one), whoever
// owns it: a member overwrote the entity's logo. Users without full access only
// add new files: unattached (the energy partners' documents, linked on save)
// or for their own orders import (the CSV of «Importa CSV»). No SVG for them:
// it is served from the app's own domain and can carry scripts; the logos are
// uploaded by full-access users.
// ---------------------------------------------------------------------------

const ORDERS_IMPORT = 'api::orders-import.orders-import';
const UPLOAD_TARGETS = {
  [ORDERS_IMPORT]: { field: 'file', owner: 'users_permissions_user' },
  // the receipts of her own diet, not paid yet nor locked (issues/476)
  'api::received-expense.received-expense': { field: 'documents', diet: true },
};

function uploadedFiles(ctx) {
  const files = ctx.request && ctx.request.files && ctx.request.files.files;
  if (!files) return [];
  return Array.isArray(files) ? files : [files];
}

function isSvg(file) {
  const type = String(file.mimetype || file.type || '').toLowerCase();
  const name = String(file.originalFilename || file.name || '').toLowerCase();
  return type.includes('svg') || name.endsWith('.svg') || name.endsWith('.svgz');
}

async function scopeUpload(ctx, next, { strapi, userId }) {
  if (ctx.query && ctx.query.id !== undefined) throw forbidden();
  const body = (ctx.request && ctx.request.body) || {};
  const { ref, refId, field } = body;
  if (ref !== undefined || refId !== undefined || field !== undefined) {
    const target = typeof ref === 'string' ? UPLOAD_TARGETS[ref] : null;
    if (!target || field !== target.field || !/^\d+$/.test(String(refId))) throw forbidden();
    if (target.diet) {
      const diet = await ownDiet(strapi, { params: { id: String(refId) }, state: {} }, userId);
      if (!diet || isClosedDiet(diet)) throw forbidden();
    } else {
      const row = await strapi.db.query(ref).findOne({
        where: { id: Number(refId) },
        populate: { [target.owner]: { select: ['id'] } },
      });
      if (!row || idOf(row[target.owner]) !== userId) throw forbidden();
    }
  }
  if (uploadedFiles(ctx).some(isSvg)) {
    throw new errors.ValidationError('No es poden pujar imatges SVG');
  }
  return next();
}

// ---------------------------------------------------------------------------
// Linking files (issues/387). Upload ids are sequential and /uploads is public:
// `POST /orders-imports {"file": <any id>}` answered with that file's URL, so a
// member could list every document of the entity. Users without full access
// link only files that are not linked to anything yet (the ones they have just
// uploaded) or already were on that record; the orders import gets its file
// through the upload itself (ref/refId, scopeUpload).
// ---------------------------------------------------------------------------

const FILE_LINKS = 'files_related_mph';

/** The ids among `ids` that are linked to some record. */
async function linkedFileIds(strapi, ids) {
  if (!ids.length) return new Set();
  const rows = await strapi.db.connection(FILE_LINKS).whereIn('file_id', ids).select('file_id');
  return new Set(rows.map((row) => Number(row.file_id)));
}

async function scopeOrdersImportFile(ctx) {
  const payload = payloadOf(ctx);
  delete payload.file;
}

async function scopePartnerDocuments(ctx, { strapi }) {
  const body = ctx.request.body;
  const payload = body && typeof body === 'object' ? (body.data && typeof body.data === 'object' ? body.data : body) : null;
  if (!payload || payload.documents === undefined) return;
  if (!Array.isArray(payload.documents)) throw forbidden();
  const ids = payload.documents.map((d) => Number(idOf(d)));
  if (ids.some((id) => !Number.isInteger(id))) throw forbidden();
  let current = new Set();
  const key = ctx.params && ctx.params.id;
  if (key !== undefined) {
    const where = /^\d+$/.test(String(key)) ? { id: Number(key) } : { documentId: key };
    const partner = await strapi.db.query(CONTACT).findOne({ where, populate: { documents: { select: ['id'] } } });
    current = new Set(((partner && partner.documents) || []).map((d) => d.id));
  }
  const added = ids.filter((id) => !current.has(id));
  const linked = await linkedFileIds(strapi, added);
  if (linked.size) throw forbidden();
}

// ---------------------------------------------------------------------------
// Logistics staff without full access and contacts (issues/392). Drivers and
// the office change delivery points (contacts with an owner, the 2026-10-19
// decision), not the entity's clients or the energy community's members: a
// driver changed a client's e-mail, where its invoices are sent.
// ---------------------------------------------------------------------------

async function isDeliveryPointRef(strapi, ref) {
  if (ref === undefined || ref === null || ref === '') return false;
  const where = /^\d+$/.test(String(ref)) ? { id: Number(ref) } : { documentId: String(ref) };
  const contact = await strapi.db.query(CONTACT).findOne({ where, select: ['id'], populate: { owner: { select: ['id'] } } });
  if (!contact) return true; // the controller answers its 404
  if (contact.owner) return true;
  // Points migrated from v3 keep an owner link to a user that no longer exists
  // (79 on La Diligència): the link, not the user, makes it a delivery point.
  const joinTable = ownerJoinTable(strapi);
  if (!joinTable) return false;
  const link = await strapi.db.connection(joinTable.name).where(joinTable.joinColumn.name, contact.id).first();
  return Boolean(link);
}

function ownerJoinTable(strapi) {
  try {
    const attribute = strapi.db.metadata.get(CONTACT).attributes.owner;
    return attribute && attribute.joinTable ? attribute.joinTable : null;
  } catch {
    return null;
  }
}

async function scopeStaffContacts(ctx, { strapi }) {
  if (ctx.state.route && String(ctx.state.route.handler).endsWith('unify')) {
    const { sourceContactId, targetContactId } = ctx.request.body || {};
    for (const ref of [sourceContactId, targetContactId]) {
      if (ref !== undefined && !(await isDeliveryPointRef(strapi, ref))) throw forbidden();
    }
    return;
  }
  const where = addressedRow(ctx);
  if (!where) return;
  const ref = where.id !== undefined ? where.id : where.documentId;
  if (!(await isDeliveryPointRef(strapi, ref))) throw forbidden();
}

const STAFF_CONTACT_SCOPES = {
  [`${CONTACT}.update`]: scopeStaffContacts,
  [`${CONTACT}.delete`]: scopeStaffContacts,
  [`${CONTACT}.unify`]: scopeStaffContacts,
};

// for every user without full access, whatever her other scopes
const FILE_LINK_SCOPES = {
  'api::orders-import.orders-import.create': scopeOrdersImportFile,
  'api::orders-import.orders-import.update': scopeOrdersImportFile,
  'api::energy.energy.createPartner': scopePartnerDocuments,
  'api::energy.energy.updatePartner': scopePartnerDocuments,
};

// ---------------------------------------------------------------------------
// Driver scopes (issues/163): `orders_delivery` without the office. She makes
// the moves of any order; the orders themselves are the office's, or the
// member's when she is one too.
// ---------------------------------------------------------------------------

const asMember = (scope) =>
  async function scopeDriverAsMember(ctx, next, deps) {
    if (!deps.permissions.includes('orders')) throw forbidden();
    return scope(ctx, next, deps);
  };

async function scopeDriverOrderUpdate(ctx, next, { strapi, userId, permissions }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const order = await loadOrder(strapi, where);
  if (!order) return next();
  const payload = payloadOf(ctx);
  // her own pending order, when she is a member too
  if (permissions.includes('orders') && idOf(order.owner) === userId && order.status === 'pending') {
    await memberOwnOrderUpdate(strapi, order, payload, userId, permissions);
    return next();
  }
  if (Object.keys(payload).some((key) => !DRIVER_ORDER_FIELDS.has(key))) throw forbidden();
  const { status } = payload;
  if (status !== undefined && status !== null && status !== order.status) {
    // invoicing is the office's, and so is what has been invoiced
    if (status === 'invoiced' || order.status === 'invoiced') throw forbidden();
  }
  ownMoves(payload, userId);
  return next();
}

/**
 * A driver changes a delivery point like the office (the user's decision,
 * 2026-10-19, issues/191), but not its pickup discount, which feeds the price
 * of its orders, nor its owner: she could make any point hers. The point form
 * sends both with the rest, so the discount is dropped and the owner refused
 * only when it changes.
 */
async function scopeDriverContactUpdate(ctx, next, { strapi }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const payload = payloadOf(ctx);
  delete payload.pickup_discount;
  // the partners' money: she doesn't read it, so a form she saves can't clear it (issues/399)
  omit(payload, DRIVER_HIDDEN_CONTACT_FIELDS);
  // nor the user the point belongs to (issues/377): its orders and invoices
  // would show up in that member's scope
  const relations = ['owner', 'users_permissions_user'].filter((field) => field in payload);
  if (relations.length) {
    const contact = await strapi.db.query(CONTACT).findOne({
      where,
      select: ['id'],
      populate: Object.fromEntries(relations.map((field) => [field, { select: ['id', 'documentId'] }])),
    });
    for (const field of relations) {
      const sent = relationId(payload[field]);
      const current = contact && contact[field];
      const same = current ? [current.id, current.documentId].includes(sent) : sent === undefined;
      if (contact && !same) throw forbidden();
    }
  }
  return next();
}

/** A new point a driver makes starts without pickup discount (issues/191). */
async function scopeDriverContactCreate(ctx, next) {
  const payload = payloadOf(ctx);
  delete payload.pickup_discount;
  omit(payload, DRIVER_HIDDEN_CONTACT_FIELDS);
  // the member a pickup point belongs to is the office's to set, as on update
  // (issues/377): the user's decision, 2026-11-01 (issues/403). The form sends 0 for none.
  const member = relationId(payload.users_permissions_user);
  if (member !== undefined && member !== null && member !== 0 && member !== '0' && member !== '') throw forbidden();
  return next();
}

// What a driver doesn't read of a contact (response-sanitizer PARTNER_MONEY), nor write
const DRIVER_HIDDEN_CONTACT_FIELDS = ['partner_amount', 'partner_amount_date', 'capital_contributions', 'followup_date'];

/**
 * A member's «Factures» filter lists the projects by name (issues/383): she got
 * every project's description, client and leader too. A member who also
 * enters hours keeps the whole row (hours entry, Jornada diària).
 */
const PROJECT_BASIC_FIELDS = ['id', 'documentId', 'name'];

async function scopeProjectBasic(ctx, next, { permissions }) {
  await next();
  if (permissions.includes('hours')) return;
  const narrow = (rows) =>
    Array.isArray(rows)
      ? rows.map((row) => Object.fromEntries(PROJECT_BASIC_FIELDS.filter((f) => row && f in row).map((f) => [f, row[f]])))
      : rows;
  if (Array.isArray(ctx.body)) ctx.body = narrow(ctx.body);
  else if (ctx.body && Array.isArray(ctx.body.data)) ctx.body.data = narrow(ctx.body.data);
}

// ---------------------------------------------------------------------------
// Saved pivot views (issues/166): only the ones of her screens.
// ---------------------------------------------------------------------------

async function scopePivotViewList(ctx, next, { permissions }) {
  const identifiers = idList(pivotIdentifiersFor(permissions));
  narrowQuery(ctx, { 'identifier_in': identifiers }, { identifier: { $in: identifiers } });
  return next();
}

async function scopePivotViewRow(ctx, next, { strapi, permissions, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const identifiers = pivotIdentifiersFor(permissions);
  const view = await strapi.db.query(PIVOT_VIEW).findOne({ where, select: ['id', 'identifier', 'owner_user'] });
  if (!view) return next();
  if (!identifiers.includes(view.identifier)) throw forbidden();
  // the views others saved are read-only for her (issues/394): workers and the
  // office overwrote or deleted the ones the admins use
  if (ctx.method !== 'GET' && view.owner_user !== userId) throw forbidden();
  const payload = payloadOf(ctx);
  if (ctx.method === 'PUT' && payload.identifier !== undefined && !identifiers.includes(payload.identifier)) {
    throw forbidden();
  }
  return next();
}

async function scopePivotViewCreate(ctx, next, { permissions }) {
  if (!pivotIdentifiersFor(permissions).includes(payloadOf(ctx).identifier)) throw forbidden();
  return next();
}

/**
 * The contact list (`contacts/basic`): members see the contacts of «Punts
 * d'entrega»; a worker, who only loads it with the Dedicació pivot, gets their
 * names (issues/165).
 */
async function scopeContactBasic(ctx, next, deps) {
  const { permissions } = deps;
  if (isOrdersMember(permissions)) return scopeContactList(ctx, next, deps);
  if (permissions.some((p) => LOGISTICS.includes(p))) return next();
  await next();
  if (Array.isArray(ctx.body)) {
    ctx.body = ctx.body.map((contact) =>
      Object.fromEntries(CONTACT_NAME_FIELDS.filter((f) => f in contact).map((f) => [f, contact[f]])),
    );
  }
}

// ---------------------------------------------------------------------------
// Own rows (hours): action -> (ctx, next, { strapi, userId }) handler, for every
// user without full access. The rows belong to `users_permissions_user`.
// ---------------------------------------------------------------------------

const ownClause = (userId) => ({
  v3: { 'users_permissions_user.id': userId },
  v5: { users_permissions_user: { id: userId } },
});

async function scopeOwnList(ctx, next, { userId }) {
  const { v3, v5 } = ownClause(userId);
  narrowQuery(ctx, v3, v5);
  return next();
}

/** The payload may only name her as the person (or leave it out). */
function checkOwnPayload(ctx, userId) {
  const payload = payloadOf(ctx);
  const user = payload.users_permissions_user;
  // null on her own row made it everybody's: a personal holiday became a
  // holiday for every worker (issues/389)
  if (user === null && ctx.method !== 'POST') throw forbidden();
  if (user !== undefined && user !== null && idOf(user) !== userId) throw forbidden();
  return payload;
}

// What the server computes on her hours, never what she sends (issues/389): a
// worker stored cost_by_hour 999 and it went into the projects' real cost.
const ACTIVITY_SERVER_FIELDS = ['cost_by_hour', 'invoice_hours_price', 'invoiced'];

/**
 * The relations she sets on her own rows point to rows she may use: a
 * workday log linked to someone else's activity showed that activity (hours,
 * project, person) when she read her logs (issues/389).
 */
async function checkOwnRelations(ctx, uid, strapi, userId) {
  const payload = payloadOf(ctx);
  if (uid === ACTIVITY) for (const field of ACTIVITY_SERVER_FIELDS) delete payload[field];
  if (uid === WORKDAY_LOG && payload.activity !== undefined && payload.activity !== null) {
    if (typeof payload.activity === 'object' && !('id' in payload.activity) && !('documentId' in payload.activity)) {
      throw forbidden();
    }
    const ref = idOf(payload.activity);
    const where = /^\d+$/.test(String(ref)) ? { id: Number(ref) } : { documentId: ref };
    const activity = await strapi.db
      .query(ACTIVITY)
      .findOne({ where, populate: { users_permissions_user: { select: ['id'] } } });
    if (!activity || idOf(activity.users_permissions_user) !== userId) throw forbidden();
  }
}

/**
 * The holidays: the ones for everyone and her own. The personal holidays of
 * the others (vacances, festiu local…) came with the person to every user
 * (`festives?populate[users_permissions_user]`, issues/188); the hours screens
 * only use the shared ones and her own.
 */
const sharedOrOwnClause = (userId) => ({
  v3: { _or: [{ 'users_permissions_user.id_null': true }, { 'users_permissions_user.id': userId }] },
  v5: { $or: [{ users_permissions_user: { id: { $null: true } } }, { users_permissions_user: { id: userId } }] },
});

async function scopeFestiveList(ctx, next, { userId }) {
  const { v3, v5 } = sharedOrOwnClause(userId);
  narrowQuery(ctx, v3, v5);
  return next();
}

async function scopeFestiveRow(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const row = await strapi.db
    .query(FESTIVE)
    .findOne({ where, populate: { users_permissions_user: { select: ['id'] } } });
  if (row && row.users_permissions_user && idOf(row.users_permissions_user) !== userId) throw forbidden();
  return next();
}

const scopeOwnCreateOf = (uid) =>
  async function scopeOwnCreate(ctx, next, { strapi, userId }) {
    checkOwnPayload(ctx, userId).users_permissions_user = userId;
    await checkOwnRelations(ctx, uid, strapi, userId);
    return next();
  };

const scopeOwnRow = (uid) =>
  async function scopeOwn(ctx, next, { strapi, userId }) {
    const where = addressedRow(ctx);
    if (!where) throw forbidden();
    const row = await strapi.db
      .query(uid)
      .findOne({ where, populate: { users_permissions_user: { select: ['id'] } } });
    if (!row) return next();
    if (idOf(row.users_permissions_user) !== userId) throw forbidden();
    if (ctx.method === 'PUT') {
      checkOwnPayload(ctx, userId);
      await checkOwnRelations(ctx, uid, strapi, userId);
    }
    return next();
  };

/** «Mou les hores» moves only her own hours. */
async function scopeActivityMove(ctx, next, { userId }) {
  const body = ctx.request.body || {};
  if (body.user !== undefined && body.user !== null && idOf(body.user) !== userId) throw forbidden();
  body.user = userId;
  ctx.request.body = body;
  return next();
}

async function scopeActivityImportCalendar(ctx, next, { userId }) {
  if (Number(ctx.params && ctx.params.id) !== userId) throw forbidden();
  return next();
}

/**
 * Informes › Dedicació (`projects/phases-both?activities=true`) gave a worker
 * everyone's logged hours (date, hours, description, person) while her own
 * hours screens show only hers (issues/099). The user's decision (2026-10-19,
 * issues/188): there too, only her own activities.
 */
/**
 * The multidelivery check of a member's own order or import (issues/401): the
 * owner is her. `ownerId` of someone else told that member's multidelivery flag
 * and volume tier.
 */
async function scopeMemberMultidelivery(ctx, next, { userId }) {
  const body = ctx.request.body;
  if (body && typeof body === 'object') body.ownerId = userId;
  return next();
}

async function scopeOwnActivitiesOfProjects(ctx, next, { userId }) {
  await next();
  const projects = Array.isArray(ctx.body) ? ctx.body : [];
  for (const project of projects) {
    if (project && Array.isArray(project.activities)) {
      project.activities = project.activities.filter((a) => idOf(a && a.users_permissions_user) === userId);
    }
    // her planned hours too, not everyone's (issues/401)
    if (project && Array.isArray(project.planned_hours)) {
      project.planned_hours = project.planned_hours.filter((h) => h && idOf(h.user) === userId);
    }
  }
}

/**
 * Informes › Dedicació real and Previsió dedicació (issues/476): the Gantt of
 * every person, cut to her own row, cells and Excel rows. The read cache keeps
 * the whole Gantt (it runs inside this middleware), so it is cut after it.
 */
async function scopeOwnGantt(ctx, next, { userId }) {
  await next();
  const body = ctx.body;
  if (!body || typeof body !== 'object') return;
  const mine = (id) => Number(id) === userId;
  if (Array.isArray(body.leaders)) body.leaders = body.leaders.filter((l) => l && mine(l.id));
  if (body.cells && typeof body.cells === 'object') {
    body.cells = Object.fromEntries(Object.entries(body.cells).filter(([id]) => mine(id)));
  }
  if (Array.isArray(body.dedications)) body.dedications = body.dedications.filter((d) => d && mine(d.user_id));
}

/** The maximum days of each holiday type (Hores anuals): the ones of everyone and hers (issues/476). */
async function scopeUserFestiveRow(ctx, next, { strapi, userId }) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const row = await strapi.db
    .query(USER_FESTIVE)
    .findOne({ where, populate: { users_permissions_user: { select: ['id'] } } });
  if (row && row.users_permissions_user && idOf(row.users_permissions_user) !== userId) throw forbidden();
  return next();
}

// ---------------------------------------------------------------------------
// Her own diets (issues/476): a worker (`hours`) enters her diets in Despeses.
// A diet is a received expense of the «Dieta» document type (id 4, as the
// front's «Nova dieta») addressed to her contact, the one linked to her user.
// She reads only those, and on what she saves the server sets the type, her
// contact and the IRPF of each line (her own %, which she doesn't read: salary
// fields, response-sanitizer); what the office decides (payment, numbering
// flags, internal notes, bank) is dropped. A diet paid, even in part, or
// locked by the office («Modificable» off) is the office's. Its projects are
// those the form offers (state «Admet documents», not a mother), and a new
// diet goes in the series of its year (review of issues/476).
// ---------------------------------------------------------------------------

const DIET_DOCUMENT_TYPE = 4;
const DIET_OFFICE_FIELDS = [
  // the totals come from the lines (document-lifecycle): a PUT without lines
  // kept the ones she sent, IRPF included (review of issues/476)
  'total',
  'total_base',
  'total_vat',
  'total_irpf',
  'paid',
  'paid_date',
  'partial_payments',
  'sent',
  'sent_date',
  'code',
  'number',
  'updatable',
  'updatable_admin',
  'vat_paid_date',
  'irpf_paid_date',
  'deductible_vat_pct',
  'comments_internal',
  'bank_account',
  'payment_method',
  'contact_info',
  'document_concept',
  // who paid it and her reimbursement are the office's (issues/510)
  'paid_by_user',
  'reimbursed_date',
  'reimbursed_bank_account',
  'reimbursed_in_payroll',
];
// the line of a diet that pays IRPF: «Dieta amb IRPF», «<concepte> - amb IRPF» (ModalBoxDiet)
const DIET_IRPF_LINE = /amb\s+IRPF/i;

async function scopeOwnDietList(ctx, next, { strapi, userId }) {
  const contactIds = idList(await memberContactIds(strapi, userId));
  narrowQuery(
    ctx,
    { 'contact.id_in': contactIds, 'document_type.id': DIET_DOCUMENT_TYPE },
    { contact: { id: { $in: contactIds } }, document_type: { id: DIET_DOCUMENT_TYPE } },
  );
  return next();
}

async function ownDiet(strapi, ctx, userId) {
  const where = addressedRow(ctx);
  if (!where) throw forbidden();
  const row = await strapi.db.query(RECEIVED_EXPENSE).findOne({
    where,
    select: ['id', 'paid', 'paid_date', 'partial_payments', 'updatable'],
    populate: {
      contact: { select: ['id'] },
      document_type: { select: ['id'] },
      documents: { select: ['id'] },
      project: { select: ['id'] },
      projects: { select: ['id'] },
    },
  });
  if (!row) return null;
  const contactIds = await memberContactIds(strapi, userId);
  if (idOf(row.document_type) !== DIET_DOCUMENT_TYPE || !contactIds.includes(idOf(row.contact))) throw forbidden();
  return row;
}

/** Her IRPF % on `date`, from her working period (daily dedication). */
async function irpfOn(strapi, userId, date) {
  const day = String(date || new Date().toISOString()).slice(0, 10);
  const periods = await strapi.db.query(DAILY_DEDICATION).findMany({
    where: { users_permissions_user: { id: userId }, from: { $lte: day }, to: { $gte: day } },
    select: ['id', 'pct_irpf'],
  });
  const period = periods.find((p) => p && p.pct_irpf);
  return period ? Number(period.pct_irpf) || 0 : 0;
}

/** The projects she names on her diet: new ones only if the form offers them. */
async function checkDietProjects(strapi, payload, current) {
  const asked = [];
  if (payload.projects !== undefined && payload.projects !== null) {
    if (!Array.isArray(payload.projects)) throw forbidden();
    asked.push(...payload.projects.map((p) => Number(idOf(p))));
  }
  if (payload.project !== undefined && payload.project !== null) asked.push(Number(idOf(payload.project)));
  if (asked.some((id) => !Number.isInteger(id))) throw forbidden();
  const kept = new Set(
    [...((current && current.projects) || []), current && current.project].filter(Boolean).map((p) => idOf(p)),
  );
  const added = [...new Set(asked.filter((id) => !kept.has(id)))];
  if (!added.length) return;
  const rows = await strapi.db.query(PROJECT).findMany({
    where: { id: { $in: added } },
    select: ['id', 'is_mother'],
    populate: { project_state: { select: ['id', 'can_assign_documents'] } },
  });
  const open = new Set(
    rows.filter((p) => !p.is_mother && p.project_state && p.project_state.can_assign_documents).map((p) => p.id),
  );
  if (added.some((id) => !open.has(id))) {
    throw new errors.ValidationError('La dieta només pot anar a projectes que admetin documents');
  }
}

/** The series of a new diet: the one of its year; without it, the one she chose if it isn't a rectificative one. */
async function dietSerial(strapi, payload) {
  const year = String(payload.emitted || new Date().toISOString()).slice(0, 4);
  const series = await strapi.db.query(SERIE).findMany({ select: ['id', 'name', 'rectificative'] });
  const usable = series.filter((s) => !s.rectificative);
  const ofYear = usable.find((s) => String(s.name || '').trim() === year);
  const asked = usable.find((s) => s.id === Number(idOf(payload.serial)));
  const serial = ofYear || asked;
  if (!serial) {
    throw new errors.ValidationError(`No hi ha cap sèrie de ${year}: demana a l'oficina que la creï`);
  }
  payload.serial = serial.id;
}

async function checkDietPayload(ctx, strapi, userId, current) {
  const payload = payloadOf(ctx);
  for (const field of DIET_OFFICE_FIELDS) delete payload[field];
  // a change keeps its series: with `serial` and no `code` (dropped above) the
  // lifecycle numbered the diet again on every save (review of issues/476)
  if (current) delete payload.serial;
  else await dietSerial(strapi, payload);
  await checkDietProjects(strapi, payload, current);
  payload.document_type = DIET_DOCUMENT_TYPE;
  const contactIds = await memberContactIds(strapi, userId);
  if (!contactIds.length) {
    throw new errors.ValidationError(
      "La teva usuària no està vinculada a cap contacte: demana a l'oficina que el vinculi per poder crear dietes",
    );
  }
  const asked = payload.contact !== undefined && payload.contact !== null ? Number(idOf(payload.contact)) : null;
  payload.contact = contactIds.includes(asked) ? asked : contactIds[0];
  // only files she has just uploaded, or that were already on this diet (as issues/387)
  if (payload.documents !== undefined) {
    if (!Array.isArray(payload.documents)) throw forbidden();
    const ids = payload.documents.map((d) => Number(idOf(d)));
    if (ids.some((id) => !Number.isInteger(id))) throw forbidden();
    const own = new Set(((current && current.documents) || []).map((d) => d.id));
    const added = ids.filter((id) => !own.has(id));
    if ((await linkedFileIds(strapi, added)).size) throw forbidden();
  }
  if (Array.isArray(payload.lines)) {
    const irpf = await irpfOn(strapi, userId, payload.emitted);
    payload.lines = payload.lines.map((line) =>
      line && typeof line === 'object' ? { ...line, irpf: DIET_IRPF_LINE.test(String(line.concept || '')) ? irpf : 0 } : line,
    );
  }
}

// paid, even in part (issues/412), or locked by the office: hers only to read
const isClosedDiet = (row) =>
  Boolean(row && (row.paid || row.paid_date || storedPayments(row).length || row.updatable === false));

async function scopeOwnDietRow(ctx, next, { strapi, userId }) {
  const row = await ownDiet(strapi, ctx, userId);
  if (!row) return next();
  if (ctx.method !== 'GET' && isClosedDiet(row)) throw forbidden();
  if (ctx.method === 'PUT') await checkDietPayload(ctx, strapi, userId, row);
  return next();
}

async function scopeOwnDietCreate(ctx, next, { strapi, userId }) {
  await checkDietPayload(ctx, strapi, userId, null);
  return next();
}

const OWN_SCOPES = {
  'api::project.project.findWithPhasesBoth': scopeOwnActivitiesOfProjects,
  'api::project.project.findDedications': scopeOwnGantt,
  'api::project.project.findRealDedications': scopeOwnGantt,
  [`${ACTIVITY}.totalByDay`]: scopeOwnList,
  [`${USER_FESTIVE}.find`]: scopeFestiveList,
  [`${USER_FESTIVE}.findOne`]: scopeUserFestiveRow,
  [`${RECEIVED_EXPENSE}.find`]: scopeOwnDietList,
  [`${RECEIVED_EXPENSE}.list`]: scopeOwnDietList,
  [`${RECEIVED_EXPENSE}.findOne`]: scopeOwnDietRow,
  [`${RECEIVED_EXPENSE}.create`]: scopeOwnDietCreate,
  [`${RECEIVED_EXPENSE}.update`]: scopeOwnDietRow,
  [`${RECEIVED_EXPENSE}.delete`]: scopeOwnDietRow,
  [`${ACTIVITY}.find`]: scopeOwnList,
  [`${ACTIVITY}.getForCalendar`]: scopeOwnList,
  [`${ACTIVITY}.findOne`]: scopeOwnRow(ACTIVITY),
  [`${ACTIVITY}.create`]: scopeOwnCreateOf(ACTIVITY),
  [`${ACTIVITY}.update`]: scopeOwnRow(ACTIVITY),
  [`${ACTIVITY}.delete`]: scopeOwnRow(ACTIVITY),
  [`${ACTIVITY}.move`]: scopeActivityMove,
  [`${ACTIVITY}.importCalendar`]: scopeActivityImportCalendar,
  [`${TIME_COUNTER}.find`]: scopeOwnList,
  [`${TIME_COUNTER}.findOne`]: scopeOwnRow(TIME_COUNTER),
  [`${TIME_COUNTER}.create`]: scopeOwnCreateOf(TIME_COUNTER),
  [`${TIME_COUNTER}.update`]: scopeOwnRow(TIME_COUNTER),
  [`${TIME_COUNTER}.delete`]: scopeOwnRow(TIME_COUNTER),
  [`${WORKDAY_LOG}.find`]: scopeOwnList,
  [`${WORKDAY_LOG}.findOne`]: scopeOwnRow(WORKDAY_LOG),
  [`${WORKDAY_LOG}.create`]: scopeOwnCreateOf(WORKDAY_LOG),
  [`${WORKDAY_LOG}.update`]: scopeOwnRow(WORKDAY_LOG),
  [`${WORKDAY_LOG}.delete`]: scopeOwnRow(WORKDAY_LOG),
  // without the salary fields: the response sanitizer drops them
  [`${DAILY_DEDICATION}.find`]: scopeOwnList,
  [`${DAILY_DEDICATION}.findOne`]: scopeOwnRow(DAILY_DEDICATION),
  // the holidays for everyone stay readable (calendars); the festive controller
  // already keeps their changes to admins (issues/140)
  [`${FESTIVE}.find`]: scopeFestiveList,
  [`${FESTIVE}.findOne`]: scopeFestiveRow,
  [`${FESTIVE}.create`]: scopeOwnCreateOf(FESTIVE),
  [`${FESTIVE}.update`]: scopeOwnRow(FESTIVE),
  [`${FESTIVE}.delete`]: scopeOwnRow(FESTIVE),
};

const MEMBER_SCOPES = {
  'api::project.project.findWithBasicInfo': scopeProjectBasic,
  [`${ORDER}.find`]: scopeOrderList,
  [`${ORDER}.findOne`]: scopeOrderRow,
  [`${ORDER}.update`]: scopeOrderRow,
  [`${ORDER}.create`]: scopeOrderCreate,
  [`${ORDER}.createCSV`]: scopeOrderCsv,
  [`${ORDER}.pdfmultiple`]: scopeOrderPdf,
  [`${ORDER}.checkMultidelivery`]: scopeMemberMultidelivery,
  [`${ORDER}.table`]: scopeOrderTable,
  // the figures over the member's own orders, like the list (issues/177)
  // (only those she owns, not the ones she reaches as pickup point, issues/396)
  [`${ORDER}.totals`]: scopeOwnOrderFigures,
  // the list's total and status tabs over her own orders, like find (issues/319)
  [`${ORDER}.tableCount`]: scopeOwnOrderFigures,
  [`${ORDER}.tableStatusCounts`]: scopeOwnOrderFigures,
  [`${INCIDENCE}.find`]: scopeIncidenceList,
  [`${INCIDENCE}.findOne`]: scopeIncidenceRow,
  [`${INCIDENCE}.update`]: scopeIncidenceRow,
  [`${INCIDENCE}.delete`]: scopeIncidenceRow,
  'api::emitted-invoice.emitted-invoice.findBasic': scopeInvoiceList,
  'api::received-income.received-income.findBasic': scopeInvoiceList,
  [`${CONTACT}.find`]: scopeContactList,
  [`${CONTACT}.findOne`]: scopeContactRow,
  [`${CONTACT}.create`]: scopeContactCreate,
  [`${CONTACT}.update`]: scopeContactUpdate,
  [`${CONTACT}.forOrders`]: scopeContactsForOrders,
  'api::orders-import.orders-import.create': scopeOrdersImport,
};

const DRIVER_SCOPES = {
  [`${ORDER}.update`]: scopeDriverOrderUpdate,
  [`${CONTACT}.update`]: scopeDriverContactUpdate,
  [`${CONTACT}.create`]: scopeDriverContactCreate,
  [`${ORDER}.create`]: asMember(scopeOrderCreate),
  [`${ORDER}.createCSV`]: asMember(scopeOrderCsv),
  'api::orders-import.orders-import.create': asMember(scopeOrdersImport),
};

/**
 * «Factures» asks which documents are assigned to a budget line with
 * `_limit=-1` only. Any other filter (an amount, the invoice's contact) made it
 * a yes/no oracle on the entity's budget lines (issues/391): they are dropped.
 * A member gets the marker for her own invoices only, like her «Factures»
 * list (issues/408): the whole entity's document ids are not hers to count.
 */
async function scopeAssignedIncomes(ctx, next, { strapi, userId, permissions }) {
  const { _limit } = ctx.query || {};
  ctx.query = _limit !== undefined ? { _limit } : {};
  if (isOrdersMember(permissions)) {
    const contactIds = idList(await memberContactIds(strapi, userId));
    narrowQuery(
      ctx,
      { 'invoice.contact.id_in': contactIds },
      { invoice: { contact: { id: { $in: contactIds } } } },
    );
  }
  return next();
}

// for every user without full access
/**
 * A member's «Factures» for someone with `orders` who isn't counted as a member
 * (a driver who is a member too, issues/401): her own invoices, as for members.
 * The office reads them all.
 */
const ownInvoicesUnlessOffice = (scope) => (ctx, next, opts) =>
  opts.permissions.includes('orders_admin') ? next() : scope(ctx, next, opts);

/**
 * «Informe de comandes» (issues/471): the office reads every member's orders
 * and filters one with `owner.id`; anyone else (a member, a driver who is a
 * member too) reads only the orders she owns, whatever `owner.id` she sends.
 */
const ownReportUnlessOffice = (ctx, next, opts) =>
  opts.permissions.includes('orders_admin') ? next() : scopeOwnOrderFigures(ctx, next, opts);

const GENERAL_SCOPES = {
  [`${ORDER}.infoAll`]: ownReportUnlessOffice,
  'api::emitted-invoice.emitted-invoice.findBasic': ownInvoicesUnlessOffice(scopeInvoiceList),
  'api::received-income.received-income.findBasic': ownInvoicesUnlessOffice(scopeInvoiceList),
  'api::phase-income.phase-income.findAssigned': scopeAssignedIncomes,
  [`${PIVOT_VIEW}.find`]: scopePivotViewList,
  [`${PIVOT_VIEW}.findOne`]: scopePivotViewRow,
  [`${PIVOT_VIEW}.update`]: scopePivotViewRow,
  [`${PIVOT_VIEW}.delete`]: scopePivotViewRow,
  [`${PIVOT_VIEW}.create`]: scopePivotViewCreate,
  [`${CONTACT}.basic`]: scopeContactBasic,
  [`${INCIDENCE}.update`]: scopeIncidenceUpdate,
  'plugin::upload.content-api.upload': scopeUpload,
};

// the user's own data: nothing to clean. `users/me` is not one of them: it
// populates like `/users` (her own periods' salary fields, issues/220) and
// goes through the sanitizer, where her own row keeps her calendar and identity.
const OWN_DATA_ACTIONS = new Set([
  'api::me.me.find',
  // her own notifications (issues/462)
  'api::notification.notification.counts',
  'api::notification.notification.mine',
  'api::notification.notification.markRead',
  'plugin::users-permissions.user.home',
  'plugin::users-permissions.user.updateHome',
  // the guided tours seen: her own (issues/508)
  'plugin::users-permissions.user.tours',
  'plugin::users-permissions.user.updateTours',
  // the default warehouse: its controller checks who asks (issues/361)
  'plugin::users-permissions.user.defaultPickup',
  'plugin::users-permissions.user.updateDefaultPickup',
  'plugin::users-permissions.user.defaultPickups',
  // figures over her own orders, or about herself (scoped above), not order
  // rows: read as orders, their `price` / discounts were dropped (issues/396)
  `${ORDER}.totals`,
  // the report's rows: flat figures naming the owner, over her own orders when
  // she isn't the office (ownReportUnlessOffice); read as orders they lost their price
  `${ORDER}.infoAll`,
  `${ORDER}.tableCount`,
  `${ORDER}.tableStatusCounts`,
  `${ORDER}.checkMultidelivery`,
  `${ORDER}.collectionPointRoutes`,
  `${ORDER}.pdfmultiple`,
]);

// Flags the server sets on the data it writes itself; never from a request
// (issues/375): `_internal: true` skipped the price of a member's CSV order.
const SERVER_ONLY_KEYS = ['_internal', '_previousOrderData', '_incidencesToProcess'];

// Fields of a type that only the server writes, whoever sends the request:
// the path of the drawn PDF, which the invoice e-mail reads from disk
// (issues/385). The front sends back the value it got; it is dropped.
const SERVER_ONLY_FIELDS = {
  'api::emitted-invoice.emitted-invoice': ['pdf'],
  'api::quote.quote': ['pdf'],
};

// ---------------------------------------------------------------------------
// Mail volume (issues/394): each «Contacta» message and each new incidence
// sends a mail to the office. Users without full access get a cap per hour.
// ---------------------------------------------------------------------------
// pointRequest: «Consulta i autorització nou punt d'entrega» (issues/357)
const MAIL_LIMITS = { contact: 10, incidence: 30, pointRequest: 10 };
const HOUR = 60 * 60 * 1000;
const sentMails = new Map();

function countMails(kind, userId, n, now = Date.now()) {
  if (!n) return;
  const key = `${kind}:${userId}`;
  const recent = (sentMails.get(key) || []).filter((t) => now - t < HOUR);
  if (recent.length + n > MAIL_LIMITS[kind]) {
    sentMails.set(key, recent);
    throw new errors.RateLimitError("Massa missatges en poca estona: torna-ho a provar d'aquí a una estona");
  }
  for (let i = 0; i < n; i++) recent.push(now);
  sentMails.set(key, recent);
}

function limitMails(ctx, action, userId) {
  if (action === 'api::form-submission.form-submission.create') countMails('contact', userId, 1);
  if (action === 'api::delivery-point-request.delivery-point-request.create') countMails('pointRequest', userId, 1);
  if (action === `${ORDER}.create` || action === `${ORDER}.update`) {
    const incidences = payloadOf(ctx).incidences;
    if (Array.isArray(incidences)) {
      countMails('incidence', userId, incidences.filter((i) => i && typeof i === 'object' && i.id === undefined).length);
    }
  }
}

/** Who saved a pivot view is the server's to say (issues/394). */
function stampPivotViewOwner(ctx, action, user) {
  if (!action || !action.startsWith(`${PIVOT_VIEW}.`) || !['POST', 'PUT'].includes(ctx.method)) return;
  const payload = payloadOf(ctx);
  delete payload.owner_user;
  if (action === `${PIVOT_VIEW}.create` && user) payload.owner_user = user.id;
}

function dropServerOnlyFields(ctx, action) {
  const uid = action && action.slice(0, action.lastIndexOf('.'));
  const fields = SERVER_ONLY_FIELDS[uid];
  if (!fields || !['POST', 'PUT', 'PATCH'].includes(ctx.method)) return;
  const body = ctx.request && ctx.request.body;
  for (const target of [body, body && body.data]) {
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      for (const field of fields) delete target[field];
    }
  }
}

/**
 * Drops the server-only flags from the request body at any depth (a CSV order
 * carries its new contact nested), and records every change in the name of
 * whoever makes it: `_tracking_user` was taken as sent, so a change could be
 * signed with someone else's name in the order's history.
 */
function cleanServerFlags(ctx, user) {
  const body = ctx.request && ctx.request.body;
  const visit = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 10) return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, depth + 1);
      return;
    }
    for (const key of SERVER_ONLY_KEYS) delete node[key];
    if ('_tracking_user' in node) node._tracking_user = user || null;
    for (const value of Object.values(node)) visit(value, depth + 1);
  };
  visit(body, 0);
}

/**
 * A filter or sort on a field the user can't read is refused (issues/384):
 * whether rows come back would tell its value (services/query-guard.js).
 */
function refuseForbiddenFilters(ctx, names) {
  const field = forbiddenField(ctx.query || {}, names);
  if (field) throw new errors.ValidationError(`No es pot filtrar ni ordenar per «${field}»`);
}

// ---------------------------------------------------------------------------
// Filters that answer questions about hidden data (issues/391).
// ---------------------------------------------------------------------------

// What a member may filter or sort users by: what she sees of them.
const MEMBER_USER_FIELDS = new Set(['id', 'documentId', 'username', 'fullname', 'display_name']);

/**
 * A member sees only the names of the other users, but could filter them by
 * e-mail (character by character), permissions or discounts, directly or
 * through a relation (`contacts?_where[owner.email_contains]=…`). Every filter
 * and sort path is followed along the schema from the route's model; on a user
 * only the fields she sees are allowed.
 */
function refuseHiddenUserFilters(strapi, rootUid, ctx) {
  if (!rootUid) return;
  for (const path of filterPaths(ctx.query || {})) {
    let model = strapi.contentTypes && strapi.contentTypes[rootUid];
    let uid = rootUid;
    for (const segment of path) {
      if (uid === USER && !MEMBER_USER_FIELDS.has(segment)) {
        throw new errors.ValidationError(`No es pot filtrar ni ordenar per «${segment}»`);
      }
      const attribute = model && model.attributes && model.attributes[segment];
      if (!attribute) break;
      if (attribute.type === 'relation' && attribute.target) {
        uid = attribute.target;
        model = strapi.contentTypes[uid];
      } else if (attribute.type === 'component') {
        uid = attribute.component;
        model = strapi.components && strapi.components[uid];
      } else break;
    }
  }
}

// The fields `_q` searches for users without full access: what they see.
// db.query's own `_q` searched every text and number column, a project's
// internal notes and amounts included (issues/391).
// Members get only the projects' names (projects/basic, issues/383); workers
// and the logistics staff also their description and purpose.
const SEARCH_FIELDS = {
  'api::project.project': ['name', 'description', 'purpose', 'grantable_reference'],
  'api::contact.contact': ['name', 'trade_name', 'nif', 'city', 'contact_person', 'email', 'contact_email', 'phone'],
  // a worker's own diets (issues/476): not the office's internal notes
  'api::received-expense.received-expense': ['code', 'comments', 'contact_invoice_number'],
};
const MEMBER_SEARCH_FIELDS = { ...SEARCH_FIELDS, 'api::project.project': ['name'] };

function narrowSearch(ctx, rootUid, member) {
  const q = ctx.query && ctx.query._q;
  const fields = (member ? MEMBER_SEARCH_FIELDS : SEARCH_FIELDS)[rootUid];
  if (q === undefined || !fields) return;
  const { _q, ...rest } = ctx.query;
  ctx.query = rest;
  const term = String(q).trim();
  if (!term) return;
  narrowQuery(
    ctx,
    { _or: fields.map((field) => ({ [`${field}_contains`]: term })) },
    { $or: fields.map((field) => ({ [field]: { $containsi: term } })) },
  );
}

const RELATION_OPERATIONS = ['connect', 'disconnect', 'set'];

/**
 * The scopes check relations sent as an id or `{ id }`, the way the app sends
 * them. Strapi 5 also takes `{ connect: [...] }`, `{ disconnect: [...] }` and
 * `{ set: [...] }`, which slipped past them (issues/377): `{ owner: { connect:
 * [50] } }` on her own order was let through. The front end never sends that
 * form, so without full access it is refused on every relation of the model.
 */
function refuseRelationOperations(strapi, action, ctx) {
  if (!['POST', 'PUT'].includes(ctx.method)) return;
  const uid = modelUidOfAction(action);
  const model = uid && strapi.contentTypes && strapi.contentTypes[uid];
  if (!model || !model.attributes) return;
  const payload = payloadOf(ctx);
  for (const [field, value] of Object.entries(payload)) {
    const attribute = model.attributes[field];
    if (!attribute || attribute.type !== 'relation') continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (RELATION_OPERATIONS.some((op) => op in value)) throw forbidden();
    }
    // A to-many relation given as one row (`{"incidences": {"id": 1}}` or a bare
    // id) is a `set` too: a member moved another member's incidence onto her
    // order (issues/390). The screens send lists (the order form's inline
    // incidences) or nothing.
    if (TO_MANY.has(attribute.relation) && value !== null && value !== undefined && !Array.isArray(value)) {
      throw forbidden();
    }
  }
}

const TO_MANY = new Set(['oneToMany', 'manyToMany', 'manyWay', 'morphToMany', 'morphMany']);

function stripMe(body) {
  const me =
    body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body;
  if (!me || typeof me !== 'object') return;
  for (const field of ME_PRIVATE_FIELDS) delete me[field];
}

module.exports = (config, { strapi }) =>
  async function appPermissions(ctx, next) {
    const user = ctx.state && ctx.state.user;
    const action = actionOf(ctx.state && ctx.state.route);
    const sets = guardSets(strapi);
    cleanServerFlags(ctx, user);
    dropServerOnlyFields(ctx, action);
    stampPivotViewOwner(ctx, action, user);
    if (!user || !action) {
      refuseForbiddenFilters(ctx, sets.everybody);
      return next();
    }

    const permissions = await appPermissionsOf(strapi, user.id);
    if (!isAllowed(action, permissions)) throw forbidden();
    const full = permissions.some((p) => FULL_ACCESS.includes(p));
    if (!full) refuseTooManyParams(ctx);
    refuseForbiddenFilters(ctx, full ? sets.everybody : sets.limited);
    if (ORDER_CREATES.has(action)) createdPending(ctx, action);
    // a member's rate is set by her scope (memberRouteRate)
    if (ORDER_WRITES.has(action) && !isOrdersMember(permissions)) await officeRouteRate(strapi, ctx, action);
    if (full) return next();
    limitMails(ctx, action, user.id);
    refuseTooManyBoxes(ctx, action);
    dropCreateIncidences(ctx, action);
    refuseRelationOperations(strapi, action, ctx);
    if (isOrdersMember(permissions)) refuseHiddenUserFilters(strapi, modelUidOfAction(action), ctx);
    narrowSearch(ctx, modelUidOfAction(action), isOrdersMember(permissions));

    if (action === 'api::me.me.find') {
      await next();
      stripMe(ctx.body);
      return;
    }
    if (FILE_LINK_SCOPES[action]) await FILE_LINK_SCOPES[action](ctx, { strapi, userId: user.id });
    const member = isOrdersMember(permissions);
    if (!member && STAFF_CONTACT_SCOPES[action]) await STAFF_CONTACT_SCOPES[action](ctx, { strapi });
    const scope =
      OWN_SCOPES[action] ||
      (member && MEMBER_SCOPES[action]) ||
      (isDriver(permissions) && DRIVER_SCOPES[action]) ||
      GENERAL_SCOPES[action];
    if (scope) await scope(ctx, next, { strapi, userId: user.id, permissions });
    else await next();
    if (!OWN_DATA_ACTIONS.has(action)) {
      const body = ctx.body;
      const sanitizable = body && typeof body === 'object' && !Buffer.isBuffer(body) && typeof body.pipe !== 'function';
      const ownOrders = member && sanitizable ? await ownOrderIds(strapi, user.id) : null;
      sanitizeResponse(
        strapi,
        modelUidOfAction(action),
        ctx.body,
        rulesFor({ member, selfId: user.id, permissions, ownOrders }),
      );
    }
  };

module.exports.actionOf = actionOf;
module.exports.MAX_BOXES = MAX_BOXES;
module.exports.MEMBER_SCOPES = MEMBER_SCOPES;
module.exports.OWN_SCOPES = OWN_SCOPES;
module.exports.stripMe = stripMe;
module.exports.DRIVER_SCOPES = DRIVER_SCOPES;
module.exports.GENERAL_SCOPES = GENERAL_SCOPES;
// the member's rules, for the integrations API (api/integration), which writes
// in her name without going through these routes
module.exports.memberRules = {
  forbidden,
  memberOrderPayload,
  memberOwnOrderUpdate,
  memberNewContact,
  loadVisibleContact,
  MEMBER_CONTACT_FIELDS,
  SHARED_CONTACT_FIELDS,
};
module.exports._sentMails = sentMails;
