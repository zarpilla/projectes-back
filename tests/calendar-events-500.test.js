'use strict';

/**
 * issues/500 (2026-12-16): the hours views show the person's calendar events
 * beside the hours, asking for them each time they move to another week or
 * month. Reading Google or an iCal feed takes seconds, so the events of a
 * person and period are kept five minutes (?fresh=1 reads them again).
 * GET /me tells the front whether the entity reads Google calendars, without
 * the key. A slot of the workday register can be linked to an event
 * (workday_logs.uid_ical), for events added without a project.
 */

describe('calendar-cache', () => {
  const cache = require('../src/services/calendar-cache');
  beforeEach(() => cache.clear());

  it('gives back a value for five minutes, then forgets it', () => {
    cache.set('7|2026-12-01|2026-12-31', { ical: [1] }, 1000);
    expect(cache.get('7|2026-12-01|2026-12-31', 1000 + cache.TTL_MS)).toEqual({ ical: [1] });
    expect(cache.get('7|2026-12-01|2026-12-31', 1001 + cache.TTL_MS)).toBeNull();
    expect(cache.get('7|2026-12-01|2026-12-31', 1000)).toBeNull();
  });

  it('keeps the newest entries only', () => {
    for (let i = 0; i <= cache.MAX_ENTRIES; i++) cache.set(`k${i}`, i, 1000);
    expect(cache.get('k0', 1000)).toBeNull();
    expect(cache.get(`k${cache.MAX_ENTRIES}`, 1000)).toBe(cache.MAX_ENTRIES);
  });

  it('keeps at most MAX_EVENTS events in all, the oldest going first', () => {
    const many = (n) => ({ ical: new Array(n).fill(0) });
    const half = Math.floor(cache.MAX_EVENTS / 2) + 1;
    cache.set('a', many(half), 1000);
    cache.set('b', many(half), 1000);
    expect(cache.size().entries).toBe(1);
    expect(cache.get('a', 1000)).toBeNull();
    expect(cache.get('b', 1000).ical).toHaveLength(half);
    // one answer larger than all of it is given back, not kept
    const huge = many(cache.MAX_EVENTS + 1);
    expect(cache.set('c', huge, 1000)).toBe(huge);
    expect(cache.get('c', 1000)).toBeNull();
    expect(cache.size().events).toBe(half);
    // replacing an entry counts it once
    cache.set('b', many(3), 1000);
    expect(cache.size()).toEqual({ entries: 1, events: 3 });
  });
});

describe('import-calendar keeps the events a few minutes', () => {
  let list;
  beforeEach(() => {
    jest.resetModules();
    list = jest.fn(async () => ({
      data: {
        items: [
          {
            id: 'meeting',
            summary: 'PRN reunió',
            start: { dateTime: '2026-12-02T09:00:00+01:00' },
            end: { dateTime: '2026-12-02T10:30:00+01:00' },
          },
        ],
      },
    }));
    jest.doMock('@strapi/strapi', () => ({
      factories: { createCoreController: (uid, build) => (args) => build(args) },
    }));
    jest.doMock('../src/services/me-settings', () => ({
      getMe: async () => ({ google_credentials: { url: '/uploads/google.json' } }),
    }));
    jest.doMock('googleapis', () => ({
      google: { auth: { GoogleAuth: function GoogleAuth() {} }, calendar: () => ({ events: { list } }) },
    }));
    const fs = require('fs');
    const CREDENTIALS = './public/uploads/google.json';
    const { existsSync, readFileSync } = fs;
    jest.spyOn(fs, 'existsSync').mockImplementation((p) => p === CREDENTIALS || existsSync(p));
    jest
      .spyOn(fs, 'readFileSync')
      .mockImplementation((p, ...rest) =>
        p === CREDENTIALS ? JSON.stringify({ client_email: 'sa@exemple.coop' }) : readFileSync(p, ...rest)
      );
    global.strapi = {
      db: { query: () => ({ findOne: async () => ({ id: 7, email: 'carla@exemple.coop' }) }) },
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.dontMock('../src/services/me-settings');
    jest.dontMock('googleapis');
    delete global.strapi;
  });

  const ask = (controller, query) =>
    controller.importCalendar({ params: { id: 7 }, query, badRequest: jest.fn() });

  it('reads the calendar once per person and period, again with ?fresh=1', async () => {
    const controller = require('../src/api/activity/controllers/activity')({ strapi: global.strapi });
    const month = { from: '2026-12-01', to: '2026-12-31' };
    const first = await ask(controller, month);
    expect(first.ical.map((e) => e.uid)).toEqual(['meeting']);
    await ask(controller, month);
    expect(list).toHaveBeenCalledTimes(1);
    // another period is another read
    await ask(controller, { from: '2026-11-01', to: '2026-11-30' });
    expect(list).toHaveBeenCalledTimes(2);
    await ask(controller, { ...month, fresh: '1' });
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('a calendar that could not be read is not kept: the next look reads it again', async () => {
    const controller = require('../src/api/activity/controllers/activity')({ strapi: global.strapi });
    const month = { from: '2026-12-01', to: '2026-12-31' };
    jest.spyOn(console, 'error').mockImplementation(() => {});
    list.mockRejectedValueOnce(new Error('Google: 503'));
    const failed = await ask(controller, month);
    expect(failed.ical).toEqual([]);
    const again = await ask(controller, month);
    expect(again.ical.map((e) => e.uid)).toEqual(['meeting']);
    expect(list).toHaveBeenCalledTimes(2);
    // and once read, it is kept
    await ask(controller, month);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('reads it again when the person has another calendar', async () => {
    const controller = require('../src/api/activity/controllers/activity')({ strapi: global.strapi });
    const month = { from: '2026-12-01', to: '2026-12-31' };
    await ask(controller, month);
    global.strapi.db.query = () => ({ findOne: async () => ({ id: 7, email: 'carla@exemple.coop', ical: 'https://cal/nou.ics' }) });
    await ask(controller, month);
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe('GET /me google_calendar', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => delete global.strapi);

  const load = (googleCredentials) => {
    global.strapi = {
      db: { query: () => ({ findOne: async () => ({ id: 5, permissions: [{ permission: 'projects' }] }) }) },
      documents: () => ({ findFirst: async () => ({ id: 1, google_credentials: googleCredentials }) }),
    };
    jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (_uid, cfg) => cfg({ strapi: global.strapi }) } }));
    const controller = require('../src/api/me/controllers/me');
    Object.setPrototypeOf(controller, { find: async () => ({ data: { id: 1, name: 'Coop' } }) });
    return controller;
  };

  it('is true when the entity has a Google key, and the key stays out', async () => {
    const response = await load({ url: '/uploads/google.json' }).find({ query: {}, state: { user: { id: 5 } } });
    expect(response.data).toEqual({ id: 1, name: 'Coop', google_calendar: true });
  });

  it('is false without one', async () => {
    const response = await load(null).find({ query: {}, state: { user: { id: 5 } } });
    expect(response.data.google_calendar).toBe(false);
  });
});

describe('workday_logs.uid_ical', () => {
  it('a slot can be linked to a calendar event', () => {
    const schema = require('../src/api/workday-log/content-types/workday-log/schema.json');
    expect(schema.attributes.uid_ical).toEqual({ type: 'string' });
  });
});
