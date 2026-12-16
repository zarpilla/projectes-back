'use strict';

/**
 * issues/489 (Joel, la Diligència): «Impuls comercialització», the delivery
 * points visited in the last weeks for the members' commercial work.
 * Guards: what counts as a visit and a week, the recurrence thresholds, the
 * main and other days, the tariff zone, the members; the office's filters per
 * member (AND between kinds), applied by the server; a member without access
 * gets the blocking message; only the office changes the settings; the
 * comarca of a town.
 */

const POINTS = '../src/api/commercial-impulse/services/impulse-points';
const CTRL = '../src/api/commercial-impulse/controllers/commercial-impulse';

describe('aggregatePoints (issues/489)', () => {
  const { aggregatePoints, normalizeSettings, periodStart } = require(POINTS);
  const settings = normalizeSettings({ weeks: 4, weekly_pct: 75, fortnightly_pct: 40 });
  const today = '2026-12-15'; // a Tuesday
  const contacts = new Map([
    [1, { id: 1, name: 'Bio SL', trade_name: 'La Botiga', city: 'Girona', postcode: '17001', address: 'C/ Major 1', sector: { id: 4, name: 'Súpers i Similars' } }],
    [2, { id: 2, name: 'Bar', trade_name: '', city: 'Empuriabrava', sector: { id: 2, name: 'Restauració' } }],
    [3, { id: 3, name: ' Fonda ', city: 'Mataró ', sector: null }],
  ]);
  const cities = new Map([['Girona', { name: 'Girona', municipality_code: null }]]);
  const v = (contact, day, owner, rate = 'Girona') => ({ contact, day, owner, ownerName: `Sòcia ${owner}`, rate });

  // weeks back from today: 0 = 12-09..12-15, 1 = 12-02..12-08, 2 = 11-25..12-01, 3 = 11-18..11-24
  const visits = [
    // point 1: Tuesdays of 4 weeks and one Thursday; two orders the same day count once
    v(1, '2026-12-15', 7), v(1, '2026-12-15', 8), v(1, '2026-12-08', 7), v(1, '2026-12-01', 7),
    v(1, '2026-11-24', 9, 'TTGG, Maresme i Baix Montseny'), v(1, '2026-12-10', 7),
    // point 2: 2 weeks of 4 = 50 %, a Friday and a Wednesday the same number of times
    v(2, '2026-12-11', 7), v(2, '2026-11-25', 8),
    // point 3: 1 week of 4 = 25 %
    v(3, '2026-12-09', 9, 'TTGG, Maresme i Baix Montseny'),
  ];
  const points = aggregatePoints({ visits, contacts, cities, settings, today });
  const byId = new Map(points.map((p) => [p.id, p]));

  it('the period is the last weeks, today included', () => {
    expect(periodStart(today, 4)).toBe('2026-11-18');
    expect(periodStart(today, 13)).toBe('2026-09-16');
  });

  it('counts visits by day and weeks with a visit; recurrence by share of weeks', () => {
    const p1 = byId.get(1);
    expect(p1.visits).toBe(5);
    expect(p1.weeks_visited).toBe(4);
    expect(p1.weeks_pct).toBe(100);
    expect(p1.recurrence_name).toBe('Setmanal');
    expect(byId.get(2).weeks_pct).toBe(50);
    expect(byId.get(2).recurrence_name).toBe('Quinzenal');
    expect(byId.get(3).weeks_pct).toBe(25);
    expect(byId.get(3).recurrence_name).toBe('Ocasional');
  });

  it('main day = most visits, earlier on a tie; the others listed', () => {
    expect(byId.get(1).main_day).toBe('Dimarts');
    expect(byId.get(1).other_days).toBe('Dijous');
    expect(byId.get(1).weekdays).toEqual([2, 4]);
    expect(byId.get(2).main_day).toBe('Dimecres');
    expect(byId.get(2).other_days).toBe('Divendres');
  });

  it('tariff zone of most orders, members once each, name, sector and comarca', () => {
    const p1 = byId.get(1);
    expect(p1.tariff_zone).toBe('Girona');
    expect(p1.members_count).toBe(3);
    expect(p1.members_names).toBe('Sòcia 7, Sòcia 8, Sòcia 9');
    expect(p1.name).toBe('La Botiga');
    expect(p1.sector).toBe('Súpers i Similars');
    expect(p1.comarca).toBe('Gironès');
    expect(byId.get(2).name).toBe('Bar');
    expect(byId.get(2).comarca).toBe('Alt Empordà');
    expect(byId.get(3).comarca).toBe('Maresme');
    expect(byId.get(3).sector).toBe('');
    expect(byId.get(3).name).toBe('Fonda');
    expect(byId.get(3).city).toBe('Mataró');
  });

  it('sorted by main day, then name', () => {
    expect(points.map((p) => p.id)).toEqual([1, 2, 3]);
  });
});

describe('main route day goes first (issues/489, Joel 2026-12-16)', () => {
  const { aggregatePoints, normalizeSettings, loadMainRouteDays } = require(POINTS);
  const settings = normalizeSettings({ weeks: 4 });
  const today = '2026-12-15';
  const contacts = new Map([
    [1, { id: 1, name: 'A', city: 'Girona' }],
    [2, { id: 2, name: 'B', city: 'Girona' }],
    [3, { id: 3, name: 'C', city: 'Girona' }],
    [4, { id: 4, name: 'D', city: 'Girona' }],
  ]);
  const v = (contact, day) => ({ contact, day, owner: 1, ownerName: 'S', rate: '' });
  // Tuesdays 12-15, 12-08, 12-01 and Thursday 12-10 for every point
  const visits = [1, 2, 3, 4].flatMap((c) => [v(c, '2026-12-15'), v(c, '2026-12-08'), v(c, '2026-12-01'), v(c, '2026-12-10')]);
  const mainRouteDays = new Map([
    [1, [4]], // main route on Thursdays: fewer visits, still first
    [2, [1]], // main route on Mondays, no visit on a Monday yet
    [3, [2, 4]], // main route on Tuesdays and Thursdays: the one with most visits
  ]);
  const points = aggregatePoints({ visits, contacts, cities: new Map(), settings, today, mainRouteDays });
  const byId = new Map(points.map((p) => [p.id, p]));

  it('the main route day wins over the visits', () => {
    expect(byId.get(1).main_day).toBe('Dijous');
    expect(byId.get(1).other_days).toBe('Dimarts');
    expect(byId.get(1).main_from_route).toBe(true);
  });

  it('a main route day without visits is still the main day, and counts for the day filter', () => {
    expect(byId.get(2).main_day).toBe('Dilluns');
    expect(byId.get(2).other_days).toBe('Dimarts, Dijous');
    expect(byId.get(2).weekdays).toEqual([1, 2, 4]);
  });

  it('a main route of several days: the one with most visits', () => {
    expect(byId.get(3).main_day).toBe('Dimarts');
    expect(byId.get(3).other_days).toBe('Dijous');
  });

  it('without a main route, the day with most visits as before', () => {
    expect(byId.get(4).main_day).toBe('Dimarts');
    expect(byId.get(4).main_from_route).toBe(false);
  });

  it('sorted by the main day', () => {
    expect(points.map((p) => p.id)).toEqual([2, 3, 4, 1]);
  });

  it('loads the days of the main, not cancelled, active route of each point', async () => {
    let asked;
    const strapi = {
      db: {
        query: () => ({
          findMany: async (q) => {
            asked = q;
            return [
              { id: 1, contact: { id: 10 }, route: { id: 1, active: true, tuesday: true, friday: true } },
              { id: 2, contact: { id: 11 }, route: { id: 2, active: false, monday: true } },
              { id: 3, contact: { id: 12 }, route: null },
              { id: 4, contact: { id: 13 }, cancelled: null, route: { id: 4, active: null, sunday: true } },
              { id: 5, contact: { id: 14 }, cancelled: true, route: { id: 5, active: true, monday: true } },
            ];
          },
        }),
      },
    };
    const days = await loadMainRouteDays(strapi, [10, 11, 12, 13, 14]);
    expect(asked.where).toEqual({ contact: { id: { $in: [10, 11, 12, 13, 14] } }, main: true });
    expect([...days]).toEqual([[10, [2, 5]], [13, [7]]]);
  });
});

describe('member filters (issues/489)', () => {
  const { filtersMatch, memberFilters } = require(POINTS);
  const point = { weekdays: [2, 4], sector_id: 4, recurrence: 'weekly', comarca_code: '21' };

  it('an empty kind does not filter', () => {
    expect(filtersMatch(point, memberFilters({ enabled: true }))).toBe(true);
  });

  it('OR inside a kind, AND between kinds', () => {
    const f = (raw) => filtersMatch(point, memberFilters({ enabled: true, ...raw }));
    expect(f({ weekdays: [2, 3] })).toBe(true);
    expect(f({ weekdays: [3] })).toBe(false);
    expect(f({ weekdays: [2, 3], comarques: ['21', '34'] })).toBe(true);
    expect(f({ weekdays: [2, 3], comarques: ['34'] })).toBe(false);
    expect(f({ sectors: [1] })).toBe(false);
    expect(f({ recurrences: ['fortnightly', 'weekly'], sectors: [4] })).toBe(true);
  });

  it('cleans what it gets', () => {
    expect(memberFilters({ enabled: 'true', weekdays: ['2', 9], recurrences: ['weekly', 'daily'], comarques: [21] }))
      .toEqual({ enabled: false, weekdays: [2], sectors: [], recurrences: ['weekly'], comarques: ['21'] });
  });
});

describe('commercial-impulse controller (issues/489)', () => {
  let saved;
  const POINT_ROWS = [
    { id: 1, weekdays: [2], sector_id: 4, recurrence: 'weekly', comarca_code: '21' },
    { id: 2, weekdays: [5], sector_id: 2, recurrence: 'occasional', comarca_code: '20' },
  ];

  function load(permissionsByUser, row) {
    jest.resetModules();
    saved = null;
    global.strapi = {
      db: {
        query: () => ({
          findOne: async () => row,
          update: async ({ data }) => { saved = data; return data; },
          create: async ({ data }) => { saved = data; return data; },
        }),
      },
    };
    jest.doMock('../src/services/app-permissions', () => ({
      appPermissionsOf: async (id) => permissionsByUser[id] || [],
    }));
    jest.doMock(POINTS, () => ({ ...jest.requireActual(POINTS), impulsePoints: async () => POINT_ROWS }));
    return require(CTRL);
  }
  const ctx = (userId, extra = {}) => ({
    query: {},
    request: { body: {} },
    state: { user: { id: userId } },
    forbidden: (m) => ({ forbidden: m }),
    badRequest: (m) => ({ badRequest: m }),
    ...extra,
  });
  afterEach(() => { delete global.strapi; });

  const row = { id: 1, weeks: 13, weekly_pct: 75, fortnightly_pct: 40, members: { 5: { enabled: true, comarques: ['21'] }, 6: { enabled: false } } };
  const perms = { 1: ['orders_admin'], 2: ['orders_delivery'], 5: ['orders'], 6: ['orders'], 7: ['orders'] };

  it('a member without access gets the blocking message, and no points', async () => {
    const ctrl = load(perms, row);
    expect(await ctrl.points(ctx(6))).toEqual({ forbidden: 'Parla amb la coordinació de la Diligència per activar aquesta funcionalitat' });
    expect(await ctrl.points(ctx(7))).toEqual({ forbidden: 'Parla amb la coordinació de la Diligència per activar aquesta funcionalitat' });
  });

  it('an enabled member gets only the points of her filters', async () => {
    const ctrl = load(perms, row);
    const res = await ctrl.points(ctx(5));
    expect(res.weeks).toBe(13);
    expect(res.points.map((p) => p.id)).toEqual([1]);
  });

  it('the office and the drivers get them all; ?member= previews a member', async () => {
    const ctrl = load(perms, row);
    expect((await ctrl.points(ctx(1))).points).toHaveLength(2);
    expect((await ctrl.points(ctx(2))).points).toHaveLength(2);
    expect((await ctrl.points(ctx(1, { query: { member: '5' } }))).points.map((p) => p.id)).toEqual([1]);
  });

  it('settings: a member reads only her own part; the office everyone', async () => {
    const ctrl = load(perms, row);
    const mine = await ctrl.settings(ctx(5));
    expect(mine.members).toBeUndefined();
    expect(mine.own).toMatchObject({ enabled: true, comarques: ['21'] });
    expect(mine.weeks).toBe(13);
    const office = await ctrl.settings(ctx(1));
    expect(Object.keys(office.members)).toEqual(['5', '6']);
    expect(office.comarques.length).toBe(43);
  });

  it('defaults when nothing was saved yet', async () => {
    const ctrl = load(perms, null);
    const s = await ctrl.settings(ctx(1));
    expect(s).toMatchObject({ weeks: 13, weekly_pct: 75, fortnightly_pct: 40, members: {} });
  });

  it('only the office saves; values are checked', async () => {
    const ctrl = load(perms, row);
    expect(await ctrl.updateSettings(ctx(5, { request: { body: { weeks: 20 } } }))).toHaveProperty('forbidden');
    expect(await ctrl.updateSettings(ctx(2, { request: { body: { weeks: 20 } } }))).toHaveProperty('forbidden');
    expect(saved).toBeNull();
    expect(await ctrl.updateSettings(ctx(1, { request: { body: { weeks: 0 } } }))).toHaveProperty('badRequest');
    expect(await ctrl.updateSettings(ctx(1, { request: { body: { weekly_pct: 30 } } }))).toHaveProperty('badRequest');
    expect(saved).toBeNull();
    await ctrl.updateSettings(ctx(1, { request: { body: { data: { weeks: 20, members: { 6: { enabled: true, weekdays: [2, 3] }, x: {} } } } } }));
    expect(saved).toEqual({
      weeks: 20,
      weekly_pct: 75,
      fortnightly_pct: 40,
      members: { 6: { enabled: true, weekdays: [2, 3], sectors: [], recurrences: [], comarques: [] } },
    });
  });

  it('the access rules: logistics reads, the office writes', () => {
    jest.resetModules();
    const { isAllowed } = require('../src/services/app-access-rules');
    const uid = 'api::commercial-impulse.commercial-impulse';
    expect(isAllowed(`${uid}.points`, ['orders'])).toBe(true);
    expect(isAllowed(`${uid}.settings`, ['orders'])).toBe(true);
    expect(isAllowed(`${uid}.updateSettings`, ['orders'])).toBe(false);
    expect(isAllowed(`${uid}.updateSettings`, ['orders_admin'])).toBe(true);
    expect(isAllowed(`${uid}.points`, ['hours'])).toBe(false);
  });
});

describe('comarca of a town (issues/489)', () => {
  const { comarcaOf } = require('../src/services/comarca');
  it('by code, by village, by name; null when unknown or off the map', () => {
    expect(comarcaOf({ name: 'x', municipality_code: '17079' })).toMatchObject({ name: 'Gironès' });
    expect(comarcaOf({ name: 'Peratallada' })).toMatchObject({ name: 'Baix Empordà' });
    expect(comarcaOf({ name: "L'Escala" })).toMatchObject({ name: 'Alt Empordà' });
    expect(comarcaOf({ name: 'Magatzem Girona' })).toBeNull();
    expect(comarcaOf({ name: 'Girona', municipality_code: 'none' })).toBeNull();
  });
});
