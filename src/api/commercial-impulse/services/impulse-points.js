'use strict';

/**
 * «Impuls comercialització» (issues/489, Joel, la Diligència): the delivery
 * points the service went to in the last weeks, for the members' commercial
 * work, with when and how often it goes there and which members deliver there.
 *
 * - A point is visited on a day when an order to it was delivered that day
 *   (status delivered or invoiced, by `delivery_date`), whoever the member.
 * - The period is the last `weeks` weeks (13 by default): `weeks` blocks of 7
 *   days counted back from today, today included.
 * - Recurrence: the share of those weeks with a visit. «Setmanal» from
 *   `weekly_pct` (75 %), «Quinzenal» from `fortnightly_pct` (40 %), else
 *   «Ocasional».
 * - Main day: when the point has a main route («Rutes del punt», issues/351),
 *   a day of that route goes first (Joel, 2026-12-16): the one of its days with
 *   most visits, the earlier on a tie or with none. Without one, the weekday
 *   with most visits (the earlier in the week on a tie). The other days are the
 *   other weekdays with a visit.
 * - Tariff zone: the route rate of most of its orders in the period.
 * - Members: the different members whose orders went there in the period.
 *
 * A member sees the points that match the filters the office set for her
 * (`filtersMatch`): AND between kinds (days, sectors, recurrences, comarques),
 * OR inside one, an empty kind doesn't filter.
 */

const { comarcaOf } = require('../../../services/comarca');

const ORDER = 'api::order.order';
const CONTACT = 'api::contact.contact';
const CITY = 'api::city.city';
const POINT_ROUTE = 'api::point-route.point-route';
const RATE = 'api::route-rate.route-rate';
const USER = 'plugin::users-permissions.user';

const VISIT_STATUSES = ['delivered', 'invoiced'];

const DEFAULTS = { weeks: 13, weekly_pct: 75, fortnightly_pct: 40 };

// ISO weekday (1 = Monday) → route day field
const ROUTE_DAYS = { 1: 'monday', 2: 'tuesday', 3: 'wednesday', 4: 'thursday', 5: 'friday', 6: 'saturday', 7: 'sunday' };

// ISO weekday (1 = Monday) → name
const WEEKDAYS = { 1: 'Dilluns', 2: 'Dimarts', 3: 'Dimecres', 4: 'Dijous', 5: 'Divendres', 6: 'Dissabte', 7: 'Diumenge' };

const RECURRENCES = { weekly: 'Setmanal', fortnightly: 'Quinzenal', occasional: 'Ocasional' };

const DAY_MS = 24 * 60 * 60 * 1000;

// the points' texts carry stray spaces (« COOPERATIVA…», «Barcelona »)
const text = (value) => String(value || '').trim();

/** `YYYY-MM-DD` of a DATE column, whether the driver gives a string or a Date. */
function dayOf(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
}

// days since 1970-01-01 of a `YYYY-MM-DD` (no time zone in it)
const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

const isoWeekday = (day) => {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

/** The settings with their defaults, numbers checked. */
function normalizeSettings(row) {
  const num = (v, fallback) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? fallback : Number(v));
  return {
    weeks: Math.max(1, Math.round(num(row && row.weeks, DEFAULTS.weeks))),
    weekly_pct: num(row && row.weekly_pct, DEFAULTS.weekly_pct),
    fortnightly_pct: num(row && row.fortnightly_pct, DEFAULTS.fortnightly_pct),
    members: row && row.members && typeof row.members === 'object' && !Array.isArray(row.members) ? row.members : {},
  };
}

/** `weekly` / `fortnightly` / `occasional` for a share (0–100) of the weeks. */
function recurrenceOf(pct, settings) {
  if (pct >= settings.weekly_pct) return 'weekly';
  if (pct >= settings.fortnightly_pct) return 'fortnightly';
  return 'occasional';
}

/** First day of the period, `YYYY-MM-DD`. */
function periodStart(today, weeks) {
  const start = new Date(Date.parse(`${today}T00:00:00Z`) - (weeks * 7 - 1) * DAY_MS);
  return start.toISOString().slice(0, 10);
}

const mostFrequent = (counts) => {
  let best = null;
  for (const [key, n] of counts) if (best === null || n > counts.get(best)) best = key;
  return best;
};

/**
 * The points of the visits. `visits`: `[{ contact, day, owner, ownerName, rate }]`
 * (one per order); `contacts`: Map id → contact; `cities`: Map city name → city;
 * `mainRouteDays`: Map contact id → ISO weekdays of its main route.
 */
function aggregatePoints({ visits, contacts, cities, settings, today, mainRouteDays = new Map() }) {
  const todayNumber = dayNumber(today);
  const byContact = new Map();
  for (const v of visits) {
    if (!byContact.has(v.contact)) byContact.set(v.contact, []);
    byContact.get(v.contact).push(v);
  }

  const points = [];
  for (const [contactId, rows] of byContact) {
    const contact = contacts.get(contactId);
    if (!contact) continue;
    const days = new Set(rows.map((r) => r.day));
    const weeks = new Set([...days].map((d) => Math.floor((todayNumber - dayNumber(d)) / 7)));
    const pct = Math.round((weeks.size / settings.weeks) * 1000) / 10;

    const perWeekday = new Map();
    for (const d of days) {
      const w = isoWeekday(d);
      perWeekday.set(w, (perWeekday.get(w) || 0) + 1);
    }
    const routeDays = [...new Set(mainRouteDays.get(contactId) || [])].sort((a, b) => a - b);
    const candidates = routeDays.length ? routeDays : [...perWeekday.keys()].sort((a, b) => a - b);
    const visitsOn = (w) => perWeekday.get(w) || 0;
    const main = candidates.reduce((best, w) => (best === null || visitsOn(w) > visitsOn(best) ? w : best), null);
    // the main route's day is offered even without a visit on it yet
    const weekdays = [...new Set([...perWeekday.keys(), ...(main ? [main] : [])])].sort((a, b) => a - b);

    const rates = new Map();
    for (const r of rows) if (r.rate) rates.set(r.rate, (rates.get(r.rate) || 0) + 1);

    const members = new Map();
    for (const r of rows) if (r.owner && !members.has(r.owner)) members.set(r.owner, text(r.ownerName));
    const memberNames = [...members.values()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ca'));

    const city = cities.get(contact.city) || cities.get(text(contact.city)) || (contact.city ? { name: text(contact.city) } : null);
    const comarca = comarcaOf(city);
    const recurrence = recurrenceOf(pct, settings);

    points.push({
      id: contact.id,
      name: text(contact.trade_name) || text(contact.name),
      legal_name: text(contact.name),
      city: text(contact.city),
      postcode: text(contact.postcode),
      address: text(contact.address),
      comarca: comarca ? comarca.name : '',
      comarca_code: comarca ? comarca.code : null,
      tariff_zone: text(mostFrequent(rates)),
      sector: contact.sector ? text(contact.sector.name) : '',
      sector_id: contact.sector ? contact.sector.id : null,
      time_slot_1_ini: contact.time_slot_1_ini ?? null,
      time_slot_1_end: contact.time_slot_1_end ?? null,
      time_slot_2_ini: contact.time_slot_2_ini ?? null,
      time_slot_2_end: contact.time_slot_2_end ?? null,
      main_weekday: main,
      main_day: main ? WEEKDAYS[main] : '',
      main_from_route: routeDays.length > 0,
      weekdays,
      other_days: weekdays.filter((w) => w !== main).map((w) => WEEKDAYS[w]).join(', '),
      visits: days.size,
      weeks_visited: weeks.size,
      weeks_pct: pct,
      recurrence,
      recurrence_name: RECURRENCES[recurrence],
      members_count: members.size,
      members: memberNames,
      members_names: memberNames.join(', '),
    });
  }
  return points.sort((a, b) => (a.main_weekday || 8) - (b.main_weekday || 8) || a.name.localeCompare(b.name, 'ca'));
}

const list = (value) => (Array.isArray(value) ? value : []);

/** A member's access and filters, cleaned up. */
function memberFilters(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: r.enabled === true,
    weekdays: list(r.weekdays).map(Number).filter((n) => n >= 1 && n <= 7),
    sectors: list(r.sectors).map(Number).filter((n) => Number.isFinite(n)),
    recurrences: list(r.recurrences).filter((k) => Object.prototype.hasOwnProperty.call(RECURRENCES, k)),
    comarques: list(r.comarques).map(String),
  };
}

/** Whether a point passes a member's filters. */
function filtersMatch(point, filters) {
  if (filters.weekdays.length && !point.weekdays.some((w) => filters.weekdays.includes(w))) return false;
  if (filters.sectors.length && !filters.sectors.includes(point.sector_id)) return false;
  if (filters.recurrences.length && !filters.recurrences.includes(point.recurrence)) return false;
  if (filters.comarques.length && !filters.comarques.includes(point.comarca_code)) return false;
  return true;
}

/** One row per order delivered in the period, with its point, member and rate. */
async function loadVisits(strapi, since, until) {
  const order = strapi.db.metadata.get(ORDER);
  const contactLnk = order.attributes.contact.joinTable;
  const ownerLnk = order.attributes.owner.joinTable;
  const rateLnk = order.attributes.route_rate.joinTable;
  const users = strapi.db.metadata.get(USER).tableName;
  const rates = strapi.db.metadata.get(RATE).tableName;
  const knex = strapi.db.connection;

  const rows = await knex(`${order.tableName} as o`)
    .join(`${contactLnk.name} as oc`, `oc.${contactLnk.joinColumn.name}`, 'o.id')
    .leftJoin(`${ownerLnk.name} as ow`, `ow.${ownerLnk.joinColumn.name}`, 'o.id')
    .leftJoin(`${users} as u`, 'u.id', `ow.${ownerLnk.inverseJoinColumn.name}`)
    .leftJoin(`${rateLnk.name} as orr`, `orr.${rateLnk.joinColumn.name}`, 'o.id')
    .leftJoin(`${rates} as rr`, 'rr.id', `orr.${rateLnk.inverseJoinColumn.name}`)
    .whereIn('o.status', VISIT_STATUSES)
    .where('o.delivery_date', '>=', since)
    .where('o.delivery_date', '<=', until)
    .select({
      contact: `oc.${contactLnk.inverseJoinColumn.name}`,
      day: 'o.delivery_date',
      owner: 'u.id',
      fullname: 'u.fullname',
      username: 'u.username',
      rate: 'rr.name',
    });
  return rows.map((r) => ({
    contact: Number(r.contact),
    day: dayOf(r.day),
    owner: r.owner ? Number(r.owner) : null,
    ownerName: r.fullname || r.username || '',
    rate: r.rate || '',
  }));
}

/** Map contact id → ISO weekdays of its main route (not cancelled, route active). */
async function loadMainRouteDays(strapi, ids) {
  const rows = await strapi.db.query(POINT_ROUTE).findMany({
    // `cancelled` filtered here: SQL `<> true` would drop NULLs too
    where: { contact: { id: { $in: ids } }, main: true },
    select: ['id', 'cancelled'],
    populate: { contact: { select: ['id'] }, route: { select: ['id', 'active', ...Object.values(ROUTE_DAYS)] } },
  });
  const days = new Map();
  for (const r of rows) {
    if (r.cancelled || !r.contact || !r.route || r.route.active === false) continue;
    const ws = Object.entries(ROUTE_DAYS).filter(([, f]) => r.route[f]).map(([w]) => Number(w));
    if (ws.length) days.set(r.contact.id, [...(days.get(r.contact.id) || []), ...ws]);
  }
  return days;
}

/** Every visited point of the period (before any member's filters). */
async function impulsePoints(strapi, settings, today) {
  const since = periodStart(today, settings.weeks);
  const visits = await loadVisits(strapi, since, today);
  const ids = [...new Set(visits.map((v) => v.contact))];
  if (!ids.length) return [];
  const [contactRows, cityRows, mainRouteDays] = await Promise.all([
    strapi.db.query(CONTACT).findMany({
      where: { id: { $in: ids } },
      select: [
        'id', 'name', 'trade_name', 'address', 'city', 'postcode',
        'time_slot_1_ini', 'time_slot_1_end', 'time_slot_2_ini', 'time_slot_2_end',
      ],
      populate: { sector: { select: ['id', 'name'] } },
    }),
    strapi.db.query(CITY).findMany({ select: ['id', 'name', 'municipality_code'] }),
    loadMainRouteDays(strapi, ids),
  ]);
  const contacts = new Map(contactRows.map((c) => [c.id, c]));
  const cities = new Map(cityRows.map((c) => [c.name, c]));
  return aggregatePoints({ visits, contacts, cities, settings, today, mainRouteDays });
}

module.exports = {
  DEFAULTS,
  WEEKDAYS,
  RECURRENCES,
  VISIT_STATUSES,
  dayOf,
  periodStart,
  recurrenceOf,
  normalizeSettings,
  aggregatePoints,
  memberFilters,
  filtersMatch,
  loadVisits,
  loadMainRouteDays,
  impulsePoints,
};
