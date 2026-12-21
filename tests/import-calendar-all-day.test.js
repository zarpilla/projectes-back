/**
 * issues/492 (2026-12-16): hours entered from a calendar event get their slot in
 * the workday register at the event's time. A whole-day Google event has no
 * time: the import marks it `allDay`, so the hours screen makes no slot for it
 * (front eventSlot). Events with a time are not marked.
 */

describe('import-calendar marks whole-day Google events', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.doMock('@strapi/strapi', () => ({
      factories: { createCoreController: (uid, build) => (args) => build(args) },
    }));
    jest.doMock('../src/services/me-settings', () => ({
      getMe: async () => ({ google_credentials: { url: '/uploads/google.json' } }),
    }));
    jest.doMock('googleapis', () => ({
      google: {
        auth: { GoogleAuth: function GoogleAuth() {} },
        calendar: () => ({
          events: {
            list: async () => ({
              data: {
                items: [
                  {
                    id: 'meeting',
                    summary: 'PRN reunió',
                    start: { dateTime: '2026-12-02T09:00:00+01:00' },
                    end: { dateTime: '2026-12-02T10:30:00+01:00' },
                  },
                  {
                    id: 'holiday',
                    summary: 'Vacances',
                    start: { date: '2026-12-03' },
                    end: { date: '2026-12-04' },
                  },
                ],
              },
            }),
          },
        }),
      },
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
      db: {
        query: () => ({ findOne: async () => ({ id: 7, email: 'carla@exemple.coop' }) }),
      },
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete global.strapi;
  });

  it('allDay only on the event without a time', async () => {
    const controller = require('../src/api/activity/controllers/activity')({ strapi: global.strapi });
    const ctx = { params: { id: 7 }, query: { from: '2026-12-01', to: '2026-12-31' }, badRequest: jest.fn() };
    const result = await controller.importCalendar(ctx);
    const byUid = Object.fromEntries(result.ical.map((e) => [e.uid, e]));
    expect(byUid.meeting.allDay).toBe(false);
    expect(byUid.holiday.allDay).toBe(true);
  });
});
