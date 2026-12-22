'use strict';
/* global strapi */ // strapi is injected by the framework at runtime.

/**
 * order controller (v5). Ported from v3 api/orders/controllers/orders.js (956 LOC).
 * Custom endpoints: table, infoAll, createCSV, invoice, pdfmultiple,
 * checkMultidelivery, collectionPointRoutes. Core create/update overridden to
 * enforce next-day cutoff + tracking user.
 *
 * Data-access migration: strapi.query -> strapi.db.query / Document Service;
 * strapi.connections.default.raw -> rawExecute (parameter-bound);
 * strapi.services.x -> strapi.service('api::x.x'); sanitizeEntity removed.
 */
const fs = require('fs');
const { resolvePdfLogo } = require('../../../services/pdf-logo');
const { randomToken } = require('../../../services/pdf-names');
const moment = require('moment');
const { toQueryDay } = require('../../../services/date-fields');
const sharp = require('sharp');
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const MicroInvoiceOrder = require('../../../../utils/microinvoice-order');
const { createCoreController } = require('@strapi/strapi').factories;
const {
  applyFinalPrice,
  applyFinalPriceToAll,
  orderDiscountedPrice,
} = require('../services/final-price');
const { adaptQuery, adaptCtxQuery, dbLimit } = require('../../../services/query-adapter');
const { statsDateRange } = require('../../../services/stats-date-range');
const { getMe, frontUrlOf } = require('../../../services/me-settings');
const { numericId } = require('../../../middlewares/v3-compat');
const { processIncidences } = require('../services/order-incidences');
const { depositRefusal, transferRefusal } = require('../services/deposit-guard');
const { timeSlotText, loadText, alternativePointText, slipPointNotes } = require('../services/slip-text');
const { addContactSnapshot } = require('../services/contact-snapshot');
const changeLog = require('../../../services/change-log');
const { orderTotals, TOTALS_SELECT } = require('../services/order-totals');
const { currentOrderVolumeDiscount } = require('../services/volume-discount');
const { relationId } = require('../../../services/relation-input');
const { pointRouteRefusal, pointRoutesOf } = require('../../../services/point-routes');
const {
  closingOf,
  isAfternoonPickupCutoff,
  isClosedDelivery,
  isClosedPickup,
  isLateDelivery,
  isLatePickup,
  lateRules,
} = require('../../../services/late-order');
const { openLateIncidence } = require('../services/late-incidence');
const { categoryRefusal } = require('../../incidence/utils/category');
const { pickupOrderRefusal, newOrderPickupRefusal } = require('../services/collection-group');
const { createOrderInvoices, invoicingProject } = require('../services/order-invoices');

// Whitelist of relations needed by OrdersTable.vue (omits emitted_invoice: ~96% of payload).
// collection_point and route_rate: the quick edit picks the rate with them; an
// order picked up at a farm through a collection point looked like a farm
// pickup without one and got no rate (issues/151)
const TABLE_POPULATE = ['route', 'owner', 'contact', 'pickup', 'delivery_type', 'contact_legal_form', 'route_rate'];
// emitted_invoice by id only: the quick edit doesn't reprice an order still on
// an invoice (issues/287)
// What «Facturar» reads of an order: the fields of invoicedPrice and its totals (issues/317)
const FOR_INVOICING_SELECT = [
  'id',
  'status',
  'estimated_delivery_date',
  'route_date',
  'price',
  'volume_discount',
  'late_order',
  'late_surcharge',
  'multidelivery_discount',
  'contact_pickup_discount',
  'units',
  'kilograms',
];
// incidences by id and state: the «Senyals» icon, red while one is open
const TABLE_POPULATE_SELECT = {
  collection_point: { select: ['id'] },
  emitted_invoice: { select: ['id'] },
  incidences: { select: ['id', 'state'] },
};

// The states the orders list has a tab for (issues/324)
const TAB_STATUSES = ['pending', 'processed', 'delivered', 'invoiced', 'cancelled'];

// The permissions that skip the delivery date rules: the logistics office and
// the entity's staff.
const DATE_RULES_EXEMPT = ['orders_admin', 'projects', 'admin'];

const orderPayloadOf = (body) =>
  body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body || {};

async function exemptFromDateRules(user) {
  if (!user) return false;
  const row = await strapi.db
    .query('plugin::users-permissions.user')
    .findOne({ where: { id: user.id }, populate: { permissions: true } });
  return Boolean(
    row &&
    Array.isArray(row.permissions) &&
    row.permissions.some((p) => DATE_RULES_EXEMPT.includes(p.permission)),
  );
}

async function ordersOptions() {
  try {
    const meSettings = await getMe();
    return (meSettings && meSettings.orders_options) || {};
  } catch {
    return {};
  }
}

/**
 * The holidays for everyone (Festius without a person) of the coming weeks,
 * YYYY-MM-DD: they are no working day, so the limits of the day after one
 * fall on the working day before it (issues/363).
 */
async function holidaysAhead() {
  try {
    const from = moment().subtract(1, 'month').format('YYYY-MM-DD');
    const to = moment().add(3, 'months').format('YYYY-MM-DD');
    const rows = await strapi.db.query('api::festive.festive').findMany({
      where: { date: { $gte: from, $lte: to } },
      select: ['id', 'date'],
      populate: { users_permissions_user: { select: ['id'] } },
    });
    return (rows || []).filter((f) => f && f.date && !f.users_permissions_user).map((f) => String(f.date).slice(0, 10));
  } catch {
    return [];
  }
}

/** The tenant's late rules, with the holidays (services/late-order). */
async function currentLateRules() {
  const [options, holidays] = await Promise.all([ordersOptions(), holidaysAhead()]);
  return lateRules(options, undefined, { holidays });
}

/** The numeric id of the order core create answered (it may answer the documentId only). */
async function createdOrderId(response) {
  const data = response && response.data;
  if (!data) return null;
  if (typeof data.id === 'number') return data.id;
  if (!data.documentId) return null;
  const row = await strapi.db
    .query('api::order.order')
    .findOne({ where: { documentId: data.documentId }, select: ['id'] });
  return row ? row.id : null;
}

const dayText = (value) => moment(toQueryDay(value), 'YYYY-MM-DD').locale('ca').format('dddd D/M');

/**
 * Why a member can't deliver an order on `date`, or null when she can: not
 * today nor in the past. Tomorrow past the cutoff hour
 * (me.orders_options.next_day_limit_hour) was refused too; it is now accepted
 * and marked late with a surcharge (lateFlags, issues/315). The office and the
 * entity's staff are exempt.
 *
 * It read only the unwrapped (v3) body and ran only on create: what the front
 * sends (`{ data }`), a date change and the CSV import skipped it, and orders
 * for today or the past went through (issues/168).
 */
async function deliveryDateRefusal(date, user) {
  if (!date) return null;
  if (!moment(date).isValid()) return null;
  // the tenant's days, not the server's UTC ones (issues/346)
  const day = toQueryDay(date);
  const today = toQueryDay(new Date());
  if (day > today) {
    // past the route's closing hour of the working day before (issues/363):
    // the form offers the next date a route of the town runs instead
    const rules = await currentLateRules();
    if (!isClosedDelivery(date, new Date(), rules)) return null;
    if (await exemptFromDateRules(user)) return null;
    const closing = closingOf(date, rules);
    return (
      `No es pot crear la comanda: la ruta ja és tancada per a ${dayText(date)}. ` +
      `Les comandes s'hi han d'informar abans de les ${rules.routeClosingHour} h de ${closing.locale('ca').format('dddd D/M')}.`
    );
  }
  if (await exemptFromDateRules(user)) return null;
  return "No es pot crear la comanda: la data d'entrega ha de ser a partir de demà.";
}

/**
 * Whether the member already has a pending collection order (-R) for the
 * point, route and day: the one a new pickup joins (order lifecycles
 * processCollectionOrder groups by owner, point, route and pickup day).
 */
async function hasPendingCollectionOrder({ ownerId, pointId, routeId, day }) {
  if (!ownerId || !pointId || !routeId) return false;
  const rows = await strapi.db.query('api::order.order').findMany({
    where: { is_collection_order: true, owner: ownerId, contact: pointId, route: routeId, status: 'pending' },
    select: ['id', 'collection_pickup_date', 'estimated_delivery_date'],
  });
  return (rows || []).some((co) => toQueryDay(co.collection_pickup_date || co.estimated_delivery_date) === day);
}

/**
 * Why a member can't save the farm pickup of an order, or null: a morning
 * pickup closes as the deliveries do, at the closing hour of the working day
 * before (issues/363). An afternoon one, on its own day from
 * «Hora límit de les recollides de tarda» (10 h), can only join a collection
 * order already pending for that point, route and day: none is created any
 * more. Only a new or moved pickup (date or route) is judged.
 */
async function pickupDateRefusal(payload, user, stored = null) {
  if (!payload || !('collection_pickup_date' in payload) || !payload.collection_pickup_date) return null;
  const pickupDate = payload.collection_pickup_date;
  const routeId = relationId(payload.collection_pickup_route ?? (stored && stored.collection_pickup_route));
  const storedRouteId = stored ? relationId(stored.collection_pickup_route) : undefined;
  const sameDay = stored && stored.collection_pickup_date && toQueryDay(stored.collection_pickup_date) === toQueryDay(pickupDate);
  const routeMoved = typeof routeId === 'number' && typeof storedRouteId === 'number' && routeId !== storedRouteId;
  if (sameDay && !routeMoved) return null;
  const rules = await currentLateRules();
  const afternoon = await pickupIsAfternoon(routeId);
  if (afternoon && isAfternoonPickupCutoff(pickupDate, new Date(), rules)) {
    if (await exemptFromDateRules(user)) return null;
    const joins = await hasPendingCollectionOrder({
      ownerId: relationId(payload.owner ?? (stored && stored.owner)) ?? (user && user.id),
      pointId: relationId(payload.collection_point ?? (stored && stored.collection_point)),
      routeId,
      day: toQueryDay(pickupDate),
    });
    if (joins) return null;
    return (
      `No es pot desar la comanda: avui ja no es poden demanar recollides noves a la ruta de tarda ` +
      `a partir de les ${rules.pickupSameDayLimitHour} h. Només es pot afegir a una recollida que ja hi tinguis per avui.`
    );
  }
  if (!isClosedPickup(pickupDate, new Date(), rules, { afternoon })) return null;
  if (await exemptFromDateRules(user)) return null;
  return (
    `No es pot desar la comanda: la recollida de ${dayText(pickupDate)} ja és tancada. ` +
    `Les recollides s'han d'informar abans de les ${rules.routeClosingHour} h del dia laborable anterior.`
  );
}

const numericRelation = (value) => {
  const id = relationId(value);
  return typeof id === 'number' ? id : null;
};

/**
 * Why a member can't send an order on its route, or null (issues/351): the
 * route has to be one of the delivery point's (its town's, less the ones the
 * office cancelled there, plus the extraordinary ones), and a farm pickup's
 * route one of the collection point's. The office and the staff put any
 * route. On an update only a changed route, point or date is judged: the form
 * sends them with every save, and an order keeps the route it already had.
 */
async function routeRefusal(payload, user, stored = null) {
  if (!payload) return null;
  const pick = (key) => (key in payload ? payload[key] : stored ? stored[key] : undefined);
  const checks = [
    { point: 'contact', route: 'route', field: 'ruta' },
    { point: 'collection_point', route: 'collection_pickup_route', field: 'ruta de recollida' },
  ];
  const changed = (check) => {
    if (!stored) return true;
    const sameDay = toQueryDay(pick('estimated_delivery_date')) === toQueryDay(stored.estimated_delivery_date);
    return (
      numericRelation(pick(check.point)) !== numericRelation(stored[check.point]) ||
      numericRelation(pick(check.route)) !== numericRelation(stored[check.route]) ||
      (check.route === 'route' && !sameDay)
    );
  };
  const pending = checks.filter(
    (c) => numericRelation(pick(c.point)) && numericRelation(pick(c.route)) && changed(c),
  );
  if (!pending.length) return null;
  if (await exemptFromDateRules(user)) return null;
  for (const check of pending) {
    const refusal = await pointRouteRefusal({
      contactId: numericRelation(pick(check.point)),
      routeId: numericRelation(pick(check.route)),
      date: check.route === 'route' ? pick('estimated_delivery_date') : pick('collection_pickup_date'),
      field: check.field,
    });
    if (refusal) return refusal;
  }
  return null;
}

/** The fields routeRefusal compares with on an update. */
const storedForRoutes = (id) =>
  strapi.db.query('api::order.order').findOne({
    where: { id },
    select: ['id', 'estimated_delivery_date', 'collection_pickup_date', 'is_collection_order'],
    populate: {
      contact: { select: ['id'] },
      route: { select: ['id'] },
      collection_point: { select: ['id'] },
      collection_pickup_route: { select: ['id'] },
    },
  });

/**
 * Whether the farm pickup of an order is on an afternoon route: «Ruta de
 * tarda» on the route (issues/346). It used to be guessed from the route's
 * or the town's time slot, which no route had.
 */
async function pickupIsAfternoon(routeId) {
  if (typeof routeId !== 'number') return false;
  const route = await strapi.db
    .query('api::route.route')
    .findOne({ where: { id: routeId }, select: ['id', 'afternoon'] });
  return Boolean(route && route.afternoon);
}

/**
 * The late flags of an order a member saves (issues/315): `late_order` and its
 * surcharge when the delivery is entered past its deadline (the next-day
 * limit of the working day before it, services/late-order),
 * `late_pickup` when the farm pickup is too close. On an update only a moved
 * date is judged again. The staff are exempt on a change: they set
 * «Recàrrec per incidència» by hand; a new order of theirs past the limit
 * (even past the route's closing, which only they can still enter) is late
 * with the surcharge too (issues/363).
 *
 * Answers what became late, `{ lateOrder, latePickup, payload, rules }`, for
 * the incidence to open once the order is saved (openLateIncidence), or null.
 */
async function applyLateFlags(payload, user, stored = null) {
  const now = new Date();
  if (await exemptFromDateRules(user)) {
    if (stored || !payload.estimated_delivery_date) return null;
    const rules = await currentLateRules();
    if (!isLateDelivery(payload.estimated_delivery_date, now, rules)) return null;
    payload.late_order = true;
    if (!Number(payload.late_surcharge)) payload.late_surcharge = rules.lateSurcharge;
    return { lateOrder: true, latePickup: false, payload, rules, now };
  }
  const rules = await currentLateRules();
  // the tenant's days: the form sends local midnight, the day before in UTC (issues/346)
  const sameDay = (a, b) => Boolean(a && b) && toQueryDay(a) === toQueryDay(b);
  const became = { lateOrder: false, latePickup: false, payload, rules, now };

  const deliveryDate = payload.estimated_delivery_date;
  if (deliveryDate && !(stored && sameDay(stored.estimated_delivery_date, deliveryDate))) {
    const late = isLateDelivery(deliveryDate, now, rules);
    payload.late_order = late;
    payload.late_surcharge = late ? rules.lateSurcharge : 0;
    became.lateOrder = late;
  }

  if ('collection_pickup_date' in payload) {
    const pickupDate = payload.collection_pickup_date;
    if (!pickupDate) {
      payload.late_pickup = false;
    } else {
      const routeId = relationId(payload.collection_pickup_route ?? (stored && stored.collection_pickup_route));
      // a route changed to or from a «Ruta de tarda» is judged again too (issues/346)
      // (ids only: a documentId sent for the same route is no move)
      const storedRouteId = stored ? relationId(stored.collection_pickup_route) : undefined;
      const routeMoved = typeof routeId === 'number' && typeof storedRouteId === 'number' && routeId !== storedRouteId;
      if (!(stored && sameDay(stored.collection_pickup_date, pickupDate) && !routeMoved)) {
        const afternoon = await pickupIsAfternoon(routeId);
        payload.late_pickup = isLatePickup(pickupDate, now, rules, { afternoon });
        became.latePickup = payload.late_pickup;
      }
    }
  }
  return became.lateOrder || became.latePickup ? became : null;
}

/**
 * «Recàrrec per incidència» in the office's hands (issues/315): unchecked, the
 * order is no longer late and pays no surcharge; checked, it pays the
 * tenant's surcharge unless it already has one.
 */
async function applySurchargeSwitch(payload, stored) {
  if (!('late_order' in payload)) return;
  if (!payload.late_order) {
    payload.late_order = false;
    payload.late_surcharge = 0;
    return;
  }
  payload.late_order = true;
  const current = 'late_surcharge' in payload ? payload.late_surcharge : stored && stored.late_surcharge;
  if (!Number(current)) payload.late_surcharge = (await currentLateRules()).lateSurcharge;
}

// A relation the request names: an id, a documentId, an `{ id }` /
// `{ documentId }` object or a non-empty `connect` / `set`.
function relationGiven(value) {
  if (value === null || value === undefined || value === '') return false;
  if (Array.isArray(value)) return value.some(relationGiven);
  if (typeof value === 'object') {
    if ('connect' in value || 'set' in value) return relationGiven(value.connect ?? value.set);
    return relationGiven(value.id) || relationGiven(value.documentId);
  }
  return true;
}

/**
 * Why a new order can't be created, or null: it needs a route, a delivery
 * point and an estimated delivery date. `POST /orders {"data":{}}` and
 * `POST /orders/csv {}` created empty pending orders, which showed in the
 * office's Pendents and skipped the cutoff (issues/210). `contactGiven` lets
 * the CSV import pass a new delivery point by its data.
 */
function missingOrderFields(order, { contactGiven } = {}) {
  if (!relationGiven(order.route)) return "No es pot crear la comanda: falta la ruta.";
  if (!(contactGiven ?? relationGiven(order.contact))) return "No es pot crear la comanda: falta el punt d'entrega.";
  const date = order.estimated_delivery_date;
  if (!date || !moment(date).isValid()) return "No es pot crear la comanda: falta la data prevista d'entrega.";
  return null;
}

// A non-empty array of order ids, or null (issues/210).
function orderIdsOf(body) {
  const ids = body && body.orders;
  return Array.isArray(ids) && ids.length > 0 && ids.every((id) => id !== null && id !== undefined && id !== '')
    ? ids
    : null;
}

// finalPrice in SQL, the same formula as orderDiscountedPrice (services/final-price.js)
// (with the late surcharge, issues/315)
const FINAL_PRICE_SQL =
  'CAST(ROUND(ROUND((COALESCE(price, 0) - COALESCE(volume_discount, 0)) * ' +
  '(1 + CASE WHEN late_order THEN COALESCE(late_surcharge, 0) ELSE 0 END / 100), 2) * ' +
  '(1 - (COALESCE(multidelivery_discount, 0) + COALESCE(contact_pickup_discount, 0)) / 100), 2) AS DECIMAL(14, 2))';

/**
 * `_where[final_price_contains]`: the orders list's Preu column filter, on the
 * price the column shows (after discounts), with a decimal comma or point.
 * It filtered `price_contains`, the rate's price before discounts, and a
 * comma matched nothing (issues/276). finalPrice is not stored, so the
 * matching ids are found in SQL and the filter becomes `id_in`.
 */
async function adaptFinalPriceFilter(query) {
  for (const where of finalPriceWheres(query && query._where)) await adaptFinalPriceWhere(where);
}

/**
 * The `_where` objects carrying the Preu filter: the top level, or inside the
 * `_and` the members' scope wraps the list's filters in (app-permissions
 * narrowQuery). There it was never translated, and a member's count or totals
 * with the Preu filter answered 400 (issues/319).
 */
function finalPriceWheres(where) {
  if (!where || typeof where !== 'object') return [];
  const own = 'final_price_contains' in where ? [where] : [];
  const and = where._and && typeof where._and === 'object' ? Object.values(where._and) : [];
  return own.concat(...and.map(finalPriceWheres));
}

async function adaptFinalPriceWhere(where) {
  let typed = String(where.final_price_contains ?? '').replace(/\s|€/g, '');
  // «1.234,56»: the points group thousands when there is a comma
  if (typed.includes(',')) typed = typed.replace(/\./g, '').replace(',', '.');
  delete where.final_price_contains;
  if (!typed) return;
  const pattern = `%${typed.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await strapi.db.connection('orders').select('id').whereRaw(`${FINAL_PRICE_SQL} LIKE ?`, [pattern]);
  // no match: an id no order has, so the list comes back empty
  where.id_in = rows.length ? rows.map((r) => r.id) : [0];
}

// Pages and labels of the labels PDF: one per box, in a synchronous loop. Capped
// so a huge count can't hang the server (issues/397; writes refuse more than
// 1,000 boxes for users without full access, real orders have a few dozen).
const MAX_LABEL_BOXES = 1000;
const boxesOf = (units) => Math.min(Math.max(0, Math.floor(Number(units)) || 0), MAX_LABEL_BOXES);

module.exports = createCoreController('api::order.order', ({ strapi }) => ({
  /**
   * find override — ports the v3 afterFind hook (removed in v5): computes the
   * finalPrice field on every order (multidelivery + pickup discounts, volume).
   */
  async find(ctx) {
    await adaptFinalPriceFilter(ctx.query);
    adaptCtxQuery(ctx);
    const response = await super.find(ctx);
    const rows = response?.data;
    if (Array.isArray(rows)) {
      for (const entry of rows) {
        const attrs = entry?.attributes || entry;
        if (attrs) applyFinalPrice(attrs);
      }
    }
    return response;
  },

  /**
   * findOne override — same finalPrice computation for single-order reads.
   */
  async findOne(ctx) {
    const response = await super.findOne(ctx);
    const attrs = response?.data?.attributes || response?.data;
    if (attrs) applyFinalPrice(attrs);
    return response;
  },

  /**
   * GET /api/orders/table
   * Lightweight list with restricted populate (drops emitted_invoice).
   */
  async table(ctx) {
    await adaptFinalPriceFilter(ctx.query);
    const opts = adaptQuery(ctx.query);
    // id breaks the ties (several orders of one delivery point, same route…):
    // without it MySQL may order equal rows differently on each page, and an
    // order shows on two pages and is missing from the other (issues/445)
    const sort = opts.sort ? [...opts.sort] : [];
    if (!sort.some((s) => s && Object.prototype.hasOwnProperty.call(s, 'id'))) {
      // the direction of the first sort, nested for a relation ({ owner: { fullname: 'desc' } })
      let dir = sort[0];
      while (dir && typeof dir === 'object') dir = Object.values(dir)[0];
      sort.push({ id: typeof dir === 'string' ? dir : 'asc' });
    }
    const entities = await strapi.db.query('api::order.order').findMany({
      where: opts.filters || {},
      populate: TABLE_POPULATE.reduce(
        (acc, p) => {
          acc[p] = true;
          return acc;
        },
        { ...TABLE_POPULATE_SELECT },
      ),
      limit: dbLimit(opts),
      offset: opts.pagination?.start,
      orderBy: sort,
    });
    // The orders list reads this endpoint, and its Preu column renders
    // `finalPrice`. v3 got it from an afterFind hook that ran on every query;
    // without this the column showed "?" on every row.
    return applyFinalPriceToAll(entities);
  },

  /**
   * GET /api/orders/table/count — how many orders /orders/table gives for the
   * same filters: the orders list's total and the counts of its status tabs.
   * They read `orders/count`, emulated as a one-row core find with populate=*
   * (seven per load of the list, ~2,700 in three days on diligencia, median
   * 1.5 s, up to 12 s), which held up the requests after them (issues/319).
   * Same filters as /orders/table, the Preu filter included (the core find
   * ignored it for the office and refused it for a member).
   */
  async tableCount(ctx) {
    await adaptFinalPriceFilter(ctx.query);
    const opts = adaptQuery(ctx.query);
    return strapi.db.query('api::order.order').count({ where: opts.filters || {} });
  },

  /**
   * GET /api/orders/table/status-counts — the numbers of the orders list's
   * status tabs in one request: every order matching the filters (`all`) and
   * those of each state, as the seven `orders/count` did (issues/319, 324).
   * The caller leaves its own status filter out, as it did for the tabs.
   */
  async tableStatusCounts(ctx) {
    await adaptFinalPriceFilter(ctx.query);
    const filters = adaptQuery(ctx.query).filters || {};
    const orders = strapi.db.query('api::order.order');
    const [all, ...byStatus] = await Promise.all([
      orders.count({ where: filters }),
      ...TAB_STATUSES.map((status) => orders.count({ where: { $and: [filters, { status }] } })),
    ]);
    return TAB_STATUSES.reduce((counts, status, i) => ({ ...counts, [status]: byStatus[i] }), { all });
  },

  /**
   * GET /api/orders/for-invoicing — the delivered orders «Facturar» groups by
   * member and month: their amounts, the member and the invoice they are still
   * linked to, nothing else. It read `orders?populate=*` (1.3 s for 661 orders
   * locally, 8–10 s on the VPS), which held up every request after it, like the
   * invoice opened next (issues/317).
   */
  async forInvoicing() {
    return strapi.db.query('api::order.order').findMany({
      where: { status: 'delivered' },
      select: FOR_INVOICING_SELECT,
      populate: {
        owner: { select: ['id', 'username', 'fullname'] },
        emitted_invoice: { select: ['id', 'state', 'code'] },
      },
      orderBy: [{ route_date: 'desc' }, { id: 'desc' }],
    });
  },

  /**
   * GET /api/orders/totals — the figures above the orders list over every
   * order matching the same filters as /orders/table, not one page (issues/177).
   */
  async totals(ctx) {
    await adaptFinalPriceFilter(ctx.query);
    const opts = adaptQuery(ctx.query);
    const rows = await strapi.db.query('api::order.order').findMany({
      where: opts.filters || {},
      select: TOTALS_SELECT,
      populate: { pickup: { select: ['id', 'pickup'] } },
    });
    return orderTotals(rows);
  },

  /**
   * GET /api/orders/infoall
   * Aggregated order info (counts, prices, routes) filtered by year/month.
   */
  async infoAll(ctx) {
    const { year, month, _group, ...query } = ctx.query;
    const range = statsDateRange(year, month);
    if (range) {
      query.estimated_delivery_date_gte = range.from;
      query.estimated_delivery_date_lte = range.to;
    }

    const opts = adaptQuery(query);
    // the period of an order, and whether it is in the asked year / month
    const dateOf = (o) => o.estimated_delivery_date || o.delivery_date || o.route_date;
    const inPeriod = (date) =>
      (!year || moment(date).format('YYYY') === String(year)) &&
      (!month || parseInt(moment(date).format('MM')) === parseInt(month));

    // _group=route: only the number of orders per route (the incidences report's
    // rate per 100 orders), without loading every order with its relations
    if (_group === 'route') {
      const light = await strapi.db.query('api::order.order').findMany({
        where: opts.filters || {},
        select: ['id', 'status', 'estimated_delivery_date', 'delivery_date', 'route_date'],
        populate: { route: { select: ['id', 'short_name', 'name'] } },
      });
      const counts = new Map();
      for (const o of light) {
        if (o.status === 'cancelled' || !inPeriod(dateOf(o))) continue;
        const route = o.route ? o.route.short_name || o.route.name : '-';
        counts.set(route, (counts.get(route) || 0) + 1);
      }
      return [...counts.entries()].map(([route, count]) => ({ route, count }));
    }

    const orders = await strapi.db.query('api::order.order').findMany({
      where: opts.filters || {},
      populate: {
        owner: true,
        contact: true,
        route: true,
        route_rate: true,
        pickup: true,
        delivery_type: true,
      },
      limit: dbLimit(opts),
      offset: opts.pagination?.start,
      orderBy: opts.sort,
    });

    const ordersInfo = orders
      .filter((o) => o.status !== 'cancelled')
      .map((o) => {
        const date = dateOf(o);
        return {
          id: o.id,
          count: 1,
          owner: o.owner ? o.owner.fullname || o.owner.username : '-',
          contact_id: o.contact ? o.contact.id : '-',
          contact: o.contact ? o.contact.name : '-',
          city: o.contact_city || '-',
          units: o.units || 0,
          kilograms: o.kilograms || 0,
          created_at: o.createdAt,
          route: o.route ? o.route.short_name || o.route?.name : '-',
          refrigerated: o.refrigerated,
          fragile: o.fragile,
          route_rate: o.route_rate ? o.route_rate.name : '-',
          // the invoice's amount (issues/145)
          price: orderDiscountedPrice(o),
          pickup: o.pickup ? o.pickup.name : '-',
          delivery_type: o.delivery_type ? o.delivery_type.name : '-',
          status: o.status,
          lastmile: o.last_mile ? 'Sí' : 'No',
          date,
          month: moment(date).format('MM'),
          year: moment(date).format('YYYY'),
          multidelivery: o.multidelivery_discount ? 'Sí' : 'No',
          pickup_discount: o.contact_pickup_discount ? 'Sí' : 'No',
        };
      });

    return ordersInfo.filter((o) => inPeriod(o.date));
  },

  /**
   * POST /api/orders/csv
   * Bulk order creation from CSV import with contact resolution.
   */
  async createCSV(ctx) {
    const body = ctx.request.body && typeof ctx.request.body === 'object' ? ctx.request.body : {};
    const csvContact = body.contact;
    const missing = missingOrderFields(body, {
      contactGiven:
        relationGiven(csvContact) ||
        Boolean(
          csvContact &&
          typeof csvContact === 'object' &&
          String(csvContact.trade_name || csvContact.name || '').trim(),
        ),
    });
    if (missing) return ctx.badRequest(missing);
    const refusal = await deliveryDateRefusal(ctx.request.body?.estimated_delivery_date, ctx.state.user);
    if (refusal) return ctx.badRequest(refusal);
    const pickupRefusal = await pickupDateRefusal(ctx.request.body, ctx.state.user);
    if (pickupRefusal) return ctx.badRequest(pickupRefusal);
    const order = { ...ctx.request.body };
    delete order.id;
    order.pickup = order.pickup?.id;
    order.delivery_type = order.delivery_type?.id;
    order.owner = order.owner?.id;
    order.route = order.route?.id;
    order.route_rate = order.route_rate?.id;
    order.status = 'pending';
    order.comments = order.notes;
    const late = await applyLateFlags(order, ctx.state.user);

    if (order.contact && order.contact.id) {
      order.contact = order.contact.id;
    } else if (order.contact) {
      // a delivery point needs a trade name (issues/215): the file's name stands in
      if (!order.contact.trade_name || !String(order.contact.trade_name).trim()) {
        order.contact.trade_name = order.contact.name;
      }
      for (const f of ['time_slot_1_ini', 'time_slot_1_end', 'time_slot_2_ini', 'time_slot_2_end']) {
        if (!order.contact[f]) order.contact[f] = null;
      }
      if (!order.contact.contact_nif) {
        order.contact.owner = order.owner;
        const created = await strapi.service('api::contact.contact').create({
          data: { ...order.contact, publishedAt: new Date() },
        });
        order.contact = created.id;
      } else {
        order.contact.contact_nif = order.contact.contact_nif.trim();
        const found = await strapi.db.query('api::contact.contact').findMany({
          where: { owner: order.owner, nif: order.contact.nif },
          limit: 1,
        });
        if (found.length > 0) {
          order.contact = found[0].id;
        } else {
          order.contact.owner = order.owner;
          const created = await strapi.service('api::contact.contact').create({
            data: { ...order.contact, publishedAt: new Date() },
          });
          order.contact = created.id;
        }
      }
    }
    for (const f of [
      'contact_time_slot_1_ini',
      'contact_time_slot_1_end',
      'contact_time_slot_2_ini',
      'contact_time_slot_2_end',
    ]) {
      if (!order[f]) order[f] = null;
    }

    const created = await strapi.service('api::order.order').create({
      data: { ...order, publishedAt: new Date() },
    });
    await openLateIncidence(created && created.id, late, ctx.state.user);
    return created;
  },

  /**
   * POST /api/orders/invoice
   * Generates invoices for multiple orders grouped by owner, bulk-updates order
   * status via raw SQL (lifecycle bypass), and pushes income lines to project phases.
   *
   * Serialised through invoiceRunInFlight: a run that overlaps a previous run
   * on the same orders reads them before the first run has stamped them
   * 'invoiced', and would create a duplicate draft invoice for orders that
   * are already invoiced.
   */
  async invoice(ctx) {
    if (!orderIdsOf(ctx.request.body)) return ctx.badRequest('Cal indicar les comandes a facturar.');
    if (invoiceRunInFlight) {
      return ctx.send(
        {
          done: false,
          message: 'Ja hi ha una facturació en curs. Espera que acabi i torna-ho a provar.',
        },
        409,
      );
    }
    invoiceRunInFlight = true;
    try {
      return await invoiceRun(ctx);
    } finally {
      invoiceRunInFlight = false;
    }
  },

  /**
   * POST /api/orders/pdf
   * Generates a merged PDF of multiple order documents (QR codes, logos, box labels).
   */
  async pdfmultiple(ctx) {
    const orderIds = orderIdsOf(ctx.request.body);
    if (!orderIds) return ctx.badRequest('Cal indicar les comandes.');
    const ordersEntities = await strapi.db.query('api::order.order').findMany({
      where: { id: { $in: orderIds } },
      // lines (component) and the transfer pickups feed the box labels and the
      // route chain below; v5 returns none of them without an explicit populate.
      populate: {
        owner: true,
        // the sector: a private customer's phone goes to the NOTES (issues/352)
        contact: { populate: { sector: true } },
        route: true,
        pickup: true,
        contact_legal_form: true,
        lines: true,
        transfer_pickup_origin: true,
        transfer_pickup_destination: true,
      },
    });

    const me = await getMe();
    const frontUrl = frontUrlOf(me, await strapi.documents('api::config.config').findFirst());

    const qrWidth = 96;
    const logoWidth = 100;
    // null when there is no logo or its file is missing: the PDF is drawn without it
    const logo = await resolvePdfLogo(me, { sharp, log: strapi.log });

    const urls = [];
    for (const order of ordersEntities) {
      const qrCodeImage = await QRCode.toDataURL(`${frontUrl}comanda/veure/${order.id}`);
      const contacts = await strapi.db.query('api::contact.contact').findMany({
        where: { users_permissions_user: order.owner?.id },
      });
      if (contacts.length === 0) {
        return ctx.send(
          {
            done: false,
            message: `ERROR. L'usuària ${order.owner?.username} no te cap contacte associat.`,
          },
          500,
        );
      }
      const provider = contacts[0];

      // as big as the delivery date below (issues/432)
      const invoiceHeader = [{ label: 'COMANDA', value: order.id.toString().padStart(4, '0'), fontSize: 20 }];

      let more = order.contact?.notes
        ? order.contact.notes + '\n'
        : order.contact_notes
          ? order.contact_notes + '\n'
          : '';
      more += order.contact_legal_form?.name ? order.contact_legal_form.name + ' - ' : '';
      if (order.fragile) more += 'Fràgil - ';
      // «De 9:30 a 13:30», not «De 9.5h a 13.5h» (issues/298)
      if (order.contact_time_slot_1_ini && order.contact_time_slot_1_end) {
        more += `${timeSlotText(order.contact_time_slot_1_ini, order.contact_time_slot_1_end)} - `;
      }
      if (order.contact_time_slot_2_ini && order.contact_time_slot_2_end) {
        more += timeSlotText(order.contact_time_slot_2_ini, order.contact_time_slot_2_end);
      }
      if (more.endsWith(' - ')) more = more.substring(0, more.length - 3);
      for (const line of slipPointNotes(order)) more += '\n' + line;
      order.comments = more + '\n' + (order.comments || '');
      // under the address, smaller, with a flag (issues/352)
      const alternative = alternativePointText(order.contact);

      const legal = [];
      const parts = [];
      if (order.lines?.length > 0) {
        legal.push({ value: 'RECOLLIDA:', color: 'primary', weight: 'bold' });
        for (const line of order.lines) {
          if (line.units > 0) {
            for (let i = 0; i < boxesOf(line.units); i++) {
              parts.push({
                value: `CAIXA ${i + 1}/${line.units} - ${line.name} - ${line.nif}`,
                color: 'secondary',
              });
            }
          }
        }
      }

      // Movement chain
      const movements = [];
      if (order.pickup) {
        const a = order.pickup.alias || order.pickup.name;
        if (a) movements.push(a);
      }
      if (order.transfer_pickup_origin) {
        const a = order.transfer_pickup_origin.alias || order.transfer_pickup_origin.name;
        if (a && movements[movements.length - 1] !== a) movements.push(a);
      }
      if (order.transfer_pickup_destination) {
        const a = order.transfer_pickup_destination.alias || order.transfer_pickup_destination.name;
        if (a && movements[movements.length - 1] !== a) movements.push(a);
      }
      if (order.route) {
        const rn = order.route.short_name || order.route.name;
        if (rn) movements.push(rn);
      }
      const transferPickupText = movements.length > 1 ? movements.join(' -> ') : null;
      const isTransfer = order.transfer_pickup_origin || order.transfer_pickup_destination;
      const routeLabel = isTransfer ? 'RUTA (TRANSFER)' : 'RUTA';

      const ratio = me.logo?.width ? me.logo.width / logoWidth : 1;
      const myInvoice = new MicroInvoiceOrder({
        style: {
          header: {
            image: logo
              ? { path: logo, width: logoWidth, height: me.logo?.height ? me.logo.height / ratio : 100 }
              : null,
            qr: { path: qrCodeImage, width: qrWidth, height: qrWidth },
          },
        },
        data: {
          pages: boxesOf(order.units),
          invoice: {
            name: 'COMANDA',
            header: [...invoiceHeader],
            currency: '€',
            customer: [
              { label: '', value: [order.estimated_delivery_date], fontSize: 20 },
              { label: '', value: [order.contact?.trade_name], fontSize: 28 },
              {
                label: '',
                value: [
                  order.contact?.address,
                  `${order.contact?.postcode || ''} ${order.contact?.city || ''}`,
                ],
                fontSize: 18,
              },
              ...(alternative ? [{ label: '', value: [alternative], fontSize: 11, flag: true }] : []),
              {
                label: '',
                value: [
                  `${loadText(order)}${order.refrigerated ? ' - Refrigerada' : ''}`,
                ],
                fontSize: 16,
              },
            ],
            seller: [{ label: 'EMISSORA', value: [me.name, me.phone, me.email].filter(Boolean) }],
            provider: [{ label: 'PROVEÏDORA', value: [provider.name] }],
            transfer: transferPickupText ? [{ label: routeLabel, value: [transferPickupText] }] : null,
            notes: [{ label: 'NOTES', value: order.comments }],
            detalls: [],
            legal,
            details: { parts },
            // «Peu de les comandes» (Configuració general), under the issuer line
            footer: me.order_footer,
            // a late order prints a warning triangle (issues/315, 346)
            late: order.late_order === true,
          },
        },
      });

      if (!fs.existsSync('./public/uploads/orders')) {
        fs.mkdirSync('./public/uploads/orders', { recursive: true });
      }
      // random names: /uploads is public (issues/374)
      const docName = `./public/uploads/orders/${order.id}-H${randomToken()}.pdf`;
      await myInvoice.generate(docName);
      urls.push(docName);
    }

    // Merged in-process: pdf-merge shelled out to pdftk, which the Docker image
    // does not have (issues/036).
    const merged = await PDFDocument.create();
    for (const url of urls) {
      const doc = await PDFDocument.load(fs.readFileSync(url));
      const pages = await merged.copyPages(doc, doc.getPageIndices());
      for (const page of pages) merged.addPage(page);
    }
    const mergedPdf = await merged.save();
    // `orders-<id>.pdf` let anyone download any delivery note by its id (issues/374)
    const mergedPdfPath = `./public/uploads/orders/orders-${randomToken()}.pdf`;
    fs.writeFileSync(mergedPdfPath, mergedPdf);
    // each order's own file was only the input of the merge
    for (const url of urls) fs.rmSync(url, { force: true });
    return { urls: mergedPdfPath.substring('./public'.length) };
  },

  /**
   * POST /api/orders/check-multidelivery
   * Returns the multidelivery discount if other orders exist for the same contact+date,
   * and, given the route, the volume discount the lifecycle will store (the form
   * previews it, issues/227); absent when the lifecycle keeps the stored one.
   */
  async checkMultidelivery(ctx) {
    const { id, date, contactId, ownerId, routeId, status } = ctx.request.body || {};
    // the other rows of a CSV import not saved yet: to the same point that day,
    // and on the same route for the same member; once saved they make the
    // multidelivery and volume discounts the preview has to show (issues/298)
    const count = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);
    const pendingSameContact = count((ctx.request.body || {}).pendingSameContact);
    const pendingSameRoute = count((ctx.request.body || {}).pendingSameRoute);
    if (!date || !moment(date).isValid() || !relationGiven(contactId)) {
      return ctx.badRequest("Cal indicar el punt d'entrega i la data.");
    }
    const owner = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { id: ownerId } });
    const ownerFactor = owner?.multidelivery_discount === false ? 0 : 1;
    const me = await getMe();

    const ordersOfDateAndContact = await strapi.db.query('api::order.order').findMany({
      where: {
        estimated_delivery_date: toQueryDay(date),
        contact: contactId,
      },
    });

    // a cancelled order never counts, for a new order either: the preview
    // promised a discount the save then dropped (issues/235)
    const others = ordersOfDateAndContact.filter(
      (o) => (!id || String(o.id) !== String(id)) && o.status !== 'cancelled' && !o.is_collection_order,
    );
    // a pickup order (-R) neither gets the discount nor gives it (issues/438)
    const self = id ? ordersOfDateAndContact.find((o) => String(o.id) === String(id)) : null;
    const isCollectionOrder = !!(self && self.is_collection_order);

    const volumeDiscount = await currentOrderVolumeDiscount(
      id,
      {
        route: routeId,
        owner: ownerId,
        estimated_delivery_date: date,
        status: status || 'pending',
      },
      pendingSameRoute,
    );

    return {
      multidelivery_discount:
        !isCollectionOrder && others.length + pendingSameContact > 0 ? ownerFactor * (me.orders_options?.multidelivery_discount || 0) : 0,
      ...(volumeDiscount === undefined ? {} : { volume_discount: volumeDiscount }),
    };
  },

  /**
   * GET /api/orders/collection-point-routes
   * The routes a farm pickup at a collection point can go on: the point's
   * routes (its town's, less the cancelled ones, plus the extraordinary ones,
   * the main one first, issues/351), active.
   */
  async collectionPointRoutes(ctx) {
    const { collection_point } = ctx.query;
    if (!collection_point) {
      return ctx.badRequest('collection_point parameter is required');
    }
    try {
      const cpContact = await strapi.db
        .query('api::contact.contact')
        .findOne({ where: { id: collection_point }, select: ['id', 'city'] });
      if (!cpContact) return [];
      const { routes } = await pointRoutesOf(cpContact);
      if (!routes.length) return [];
      const ids = routes.map((r) => r.route.id);
      const full = await strapi.db.query('api::route.route').findMany({ where: { id: { $in: ids }, active: true } });
      const byId = new Map((full || []).map((r) => [r.id, r]));
      // the town's time slot of each route, to tell a morning pickup from an
      // afternoon one (issues/314, 315); an extraordinary route's own one
      const cities = cpContact.city
        ? await strapi.db.query('api::city.city').findMany({ where: { name: cpContact.city }, select: ['id'] })
        : [];
      const links = cities.length
        ? await strapi.db.query('api::city-route.city-route').findMany({
            where: { city: { id: { $in: cities.map((c) => c.id) } } },
            populate: { route: { select: ['id'] } },
          })
        : [];
      return routes
        .filter((r) => byId.has(r.route.id))
        .map(({ route, extra, main, row }) => {
          const full = byId.get(route.id);
          const town = links.find((cr) => cr.route && cr.route.id === route.id);
          const own = extra && row && row.time_from;
          return {
            ...full,
            point_extra: extra,
            point_main: main,
            pickup_time_from: own || (town && town.time_from) || full.time_from || null,
          };
        });
    } catch (error) {
      console.error('Error fetching collection point routes:', error);
      return ctx.badRequest('Error fetching collection point routes');
    }
  },

  /**
   * GET /api/orders/:id/history — who changed what on the order, newest first
   * (issues/119). Read from the change log, so it answers for a deleted order
   * too.
   */
  async history(ctx) {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0) return ctx.badRequest('Invalid order id');
    const rows = await changeLog.historyOf('api::order.order', id);
    return rows.map(({ id: rowId, action, changes, snapshot, user_id, username, createdAt }) => ({
      id: rowId,
      action,
      changes,
      snapshot,
      user_id,
      username,
      createdAt,
    }));
  },

  /**
   * Override core create: enforce the delivery date rules + set tracking user.
   * An order sent without a state is pending: with none it counted in «Totes»
   * and in no state tab (issues/168). With one too: every order is created
   * pending (the user's decision, 2026-10-19, issues/186).
   */
  async create(ctx) {
    // a request without body is refused below, not a 500 (issues/210)
    if (!ctx.request.body || typeof ctx.request.body !== 'object') ctx.request.body = {};
    if (!ctx.request.body._tracking_user && ctx.state.user) {
      ctx.request.body._tracking_user = ctx.state.user;
    }
    const payload = orderPayloadOf(ctx.request.body);
    const missing = missingOrderFields(payload);
    if (missing) return ctx.badRequest(missing);
    const refusal = await deliveryDateRefusal(payload.estimated_delivery_date, ctx.state.user);
    if (refusal) return ctx.badRequest(refusal);
    const pickupRefusal = await pickupDateRefusal(payload, ctx.state.user);
    if (pickupRefusal) return ctx.badRequest(pickupRefusal);
    // picked up before it is delivered (issues/429)
    const pickupAfter = newOrderPickupRefusal(payload);
    if (pickupAfter) return ctx.badRequest(pickupAfter.message, pickupAfter.details);
    // a route of the delivery point (issues/351)
    const wrongRoute = await routeRefusal(payload, ctx.state.user);
    if (wrongRoute) return ctx.badRequest(wrongRoute);
    payload.status = 'pending';
    await applySurchargeSwitch(payload, null);
    const late = await applyLateFlags(payload, ctx.state.user);
    const response = await super.create(ctx);
    // the incidence of a late order (issues/363)
    if (late) await openLateIncidence(await createdOrderId(response), late, ctx.state.user);
    return response;
  },

  /**
   * Override core update: set tracking user, and handle the incidences the
   * order form submits inline.
   *
   * OrdersForm sends `incidences` as full objects to create or update, not as
   * relation ids. v5 validates relation payloads BEFORE any lifecycle runs, so
   * the write is rejected with 400 "Invalid relations" and beforeUpdate's
   * `delete data.incidences` never gets to run (v3 validated nothing, so the
   * lifecycle was early enough there). Pull the array off here and apply it
   * after the order itself has saved.
   */
  async update(ctx) {
    if (!ctx.request.body._tracking_user && ctx.state.user) {
      ctx.request.body._tracking_user = ctx.state.user;
    }

    const body = ctx.request.body || {};
    const payload = body.data && typeof body.data === 'object' ? body.data : body;
    // a delivered, invoiced or cancelled order can't be deposited (issues/149)
    const refusal = await depositRefusal(numericId(ctx), payload);
    if (refusal) return ctx.badRequest(refusal);
    // nor can a cancelled or invoiced one start or end a transfer (issues/222)
    const transferRefused = await transferRefusal(numericId(ctx), payload);
    if (transferRefused) return ctx.badRequest(transferRefused);

    // moving the delivery date follows the same rules as a new order (issues/168)
    // and is judged late again, as is a moved farm pickup (issues/315)
    const judgesDates =
      payload.estimated_delivery_date || 'collection_pickup_date' in payload || 'late_order' in payload;
    const stored = judgesDates
      ? await strapi.db.query('api::order.order').findOne({
          where: { id: numericId(ctx) },
          select: ['id', 'estimated_delivery_date', 'collection_pickup_date', 'late_surcharge'],
          populate: {
            collection_pickup_route: { select: ['id'] },
            collection_point: { select: ['id'] },
            owner: { select: ['id'] },
          },
        })
      : null;
    if (payload.estimated_delivery_date) {
      if (!stored || toQueryDay(stored.estimated_delivery_date) !== toQueryDay(payload.estimated_delivery_date)) {
        const dateRefusal = await deliveryDateRefusal(payload.estimated_delivery_date, ctx.state.user);
        if (dateRefusal) return ctx.badRequest(dateRefusal.replace('crear', 'moure'));
      }
    }
    const pickupRefusal = await pickupDateRefusal(payload, ctx.state.user, stored);
    if (pickupRefusal) return ctx.badRequest(pickupRefusal);
    // a pickup comes before its delivery, a moved -R included (issues/429)
    if (judgesDates || 'route' in payload) {
      const current = await strapi.db.query('api::order.order').findOne({
        where: { id: numericId(ctx) },
        select: ['id', 'is_collection_order', 'estimated_delivery_date', 'collection_pickup_date'],
        populate: { collection_point: { select: ['id'] } },
      });
      const pickupAfter = await pickupOrderRefusal(numericId(ctx), payload, current);
      if (pickupAfter) return ctx.badRequest(pickupAfter.message, pickupAfter.details);
    }
    // a route of the delivery point (issues/351)
    if (['route', 'contact', 'estimated_delivery_date', 'collection_point', 'collection_pickup_route'].some((k) => k in payload)) {
      const routesStored = await storedForRoutes(numericId(ctx));
      if (routesStored && !routesStored.is_collection_order) {
        const wrongRoute = await routeRefusal(payload, ctx.state.user, routesStored);
        if (wrongRoute) return ctx.badRequest(wrongRoute);
      }
    }
    await applySurchargeSwitch(payload, stored);
    const late = judgesDates ? await applyLateFlags(payload, ctx.state.user, stored) : null;

    const incidences = Array.isArray(payload.incidences) ? payload.incidences : null;
    if (incidences) delete payload.incidences;
    // a new incidence needs its category (issues/431)
    const noCategory = incidences ? await categoryRefusal(incidences) : null;
    if (noCategory) return ctx.badRequest(noCategory);

    // a new delivery point without its data (the quick edit): copy the
    // point's data onto the order (issues/157)
    await addContactSnapshot(payload, numericId(ctx));

    const response = await super.update(ctx);

    if (incidences && incidences.length) {
      // The route addresses the order by its numeric id; the compat middleware
      // rewrote the path to the documentId and kept the numeric one on state.
      const orderId = numericId(ctx);
      await processIncidences(orderId, incidences, ctx.state.user);
    }
    if (late) await openLateIncidence(numericId(ctx), late, ctx.state.user);

    return response;
  },
}));

// The order rules the controller applies, for the integrations API
// (api/integration), which writes a member's orders without these routes.
// A property of the factory: Strapi only calls the factory itself.
module.exports.orderRules = {
  missingOrderFields,
  routeRefusal,
  deliveryDateRefusal,
  pickupDateRefusal,
  applyLateFlags,
  openLateIncidence,
  exemptFromDateRules,
};

// Guards order.invoice against overlapping runs (one process per tenant in
// fork mode, so a module-level flag covers every request).
let invoiceRunInFlight = false;

/**
 * POST /api/orders/invoice — actual run, reached only through order.invoice,
 * which serialises access. Function declaration: hoisted above the factory.
 */
async function invoiceRun(ctx) {
  const { orders: orderIds, project } = ctx.request.body;
  const startTime = Date.now();
  const timings = {};
  const log = (stage, msg = '') => {
    const elapsed = Date.now() - startTime;
    console.log(`[INVOICE][${elapsed}ms] ${stage}: ${msg}`);
    timings[stage] = elapsed;
  };
  log('START', `Processing ${orderIds.length} orders`);

  const year = new Date().getFullYear();
  const serials = await strapi.db.query('api::serie.serie').findMany({ where: { name: year } });
  if (serials.length === 0) {
    return ctx.send({ done: false, message: `ERROR. No hi ha sèrie per a l'any ${year}` }, 500);
  }
  log('SERIAL_LOADED', `Found serial: ${serials[0].id}`);

  const verifactu = await strapi.documents('api::verifactu.verifactu').findFirst();
  const verifactuEnabled = verifactu?.mode === 'test' || verifactu?.mode === 'real';
  log('VERIFACTU_LOADED');

  const ordersEntities = await strapi.db.query('api::order.order').findMany({
    where: { id: { $in: orderIds } },
    // v3's strapi.query().find() auto-populated first-level relations, so
    // `o.owner.id` and `o.route.name` just worked. v5 omits an unpopulated
    // relation entirely: without this every order had `owner === undefined`,
    // uniqueOwners came out empty, and the endpoint cheerfully created zero
    // invoices — the per-owner loop that would have raised an error never ran.
    populate: { owner: true, route: true, emitted_invoice: true },
  });
  log('ORDERS_FETCHED', `${ordersEntities.length} orders loaded`);

  // Never re-invoice. An order that is already invoiced, or still linked to
  // any invoice, must not enter a new draft: re-running this endpoint on the
  // same selection created a duplicate draft and silently stole the orders'
  // link from the first draft; deleting the duplicate later then reset the
  // shared orders back to 'delivered' (2026-09-30 incident).
  const invoiceable = ordersEntities.filter((o) => o.status !== 'invoiced' && !o.emitted_invoice);
  const skipped = ordersEntities.filter((o) => o.status === 'invoiced' || o.emitted_invoice).map((o) => o.id);
  log('INVOICEABLE', `${invoiceable.length} of ${ordersEntities.length} orders invoiceable`);

  if (invoiceable.length === 0) {
    return ctx.send(
      {
        done: false,
        message: "Les comandes seleccionades ja estan facturades. No s'ha creat cap factura.",
      },
      409,
    );
  }

  const uniqueOwners = [...new Set(invoiceable.map((o) => o.owner?.id).filter(Boolean))];
  log('OWNERS_IDENTIFIED', `${uniqueOwners.length} unique owners`);

  const paymentMethods = await strapi.db.query('api::payment-method.payment-method').findMany({});
  const paymentMethod = paymentMethods.length > 0 ? paymentMethods[0].id : null;

  // the text of the concept printed on the PDF (Configuració, issues/312)
  const meSettings = await getMe({ orders_options: true });
  const pdfConceptText = meSettings?.orders_options?.invoice_concept;

  // `users_permissions_user` is the field the owner lookup below matches on,
  // so it has to be populated for the same reason as the orders above.
  const allContacts = await strapi.db.query('api::contact.contact').findMany({
    populate: { users_permissions_user: true },
  });
  log('CONTACTS_FETCHED', `${allContacts.length} contacts fetched`);

  const contactsByOwnerId = {};
  for (const owner of uniqueOwners) {
    const ownerContacts = allContacts.filter((c) => c.users_permissions_user?.id === owner);
    if (ownerContacts.length === 0) {
      return ctx.send({ done: false, message: `ERROR. No hi ha contactes per a l'usuari ${owner}` }, 500);
    }
    contactsByOwnerId[owner] = ownerContacts[0];
  }
  log('CONTACTS_MAPPED');

  const target = await invoicingProject(project);
  if (target.error) return ctx.send({ done: false, message: target.error }, 500);
  log('PROJECTS_CACHED');

  // One draft per owner (services/order-invoices, shared with the monthly run, issues/430)
  log('INVOICE_CREATION_START', `Creating ${uniqueOwners.length} invoices`);
  const invoicesByOwner = await createOrderInvoices({
    groups: uniqueOwners.map((owner) => ({
      owner,
      contact: contactsByOwnerId[owner],
      orders: invoiceable.filter((o) => o.owner?.id === owner),
    })),
    project: target.project,
    phase: target.phase,
    serialId: serials[0].id,
    verifactuEnabled,
    paymentMethod,
    pdfConceptText,
    // «Venciment» and «Previsió de cobrament» (issues/441)
    paymentDays: meSettings?.orders_options?.invoice_payment_days,
    emitted: new Date(),
    log,
  });
  log('COMPLETE', `Total time: ${Date.now() - startTime}ms`);

  return { orders: orderIds, invoices: invoicesByOwner.map((x) => x.invoice), skipped, timings };
}
