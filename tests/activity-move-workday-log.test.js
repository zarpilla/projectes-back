'use strict';

/**
 * issues/492 — hours calendar. A workday-log slot linked to an activity is the
 * same work as a time range (one slot = one activity). Dragging the activity
 * to another day in the month calendar only changes the activity's date; the
 * lifecycle must move its slot too, or the workday register keeps the old day.
 */

jest.mock('../src/api/project/services/totalsRefreshScheduler', () => ({
  scheduleRefresh: jest.fn(),
}));

let logs;
let updateMany;

function mockStrapi() {
  updateMany = jest.fn(async () => ({ count: 1 }));
  global.strapi = {
    requestContext: { get: () => undefined },
    db: {
      query: jest.fn((uid) => {
        if (uid === 'api::workday-log.workday-log') {
          return { findMany: jest.fn(async () => logs), updateMany };
        }
        return { findMany: jest.fn(async () => []), findOne: jest.fn(async () => null) };
      }),
    },
  };
}

beforeEach(() => {
  jest.resetModules();
  mockStrapi();
});

afterEach(() => {
  delete global.strapi;
});

const lifecycles = () => require('../src/api/activity/content-types/activity/lifecycles');

describe('activity date change moves its workday-log slot (issues/492)', () => {
  it('moves the linked slot to the new date', async () => {
    logs = [{ id: 7, date: '2026-12-14' }];
    await lifecycles().afterUpdate({ result: { id: 3 }, params: { where: { id: 3 }, data: { date: '2026-12-16' } } });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { $in: [7] } }, data: { date: '2026-12-16' } });
  });

  it('does nothing when the date is not part of the update', async () => {
    logs = [{ id: 7, date: '2026-12-14' }];
    await lifecycles().afterUpdate({ result: { id: 3 }, params: { where: { id: 3 }, data: { hours: 2 } } });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does nothing when the slot is already on that date or there is none', async () => {
    logs = [{ id: 7, date: '2026-12-16' }];
    await lifecycles().afterUpdate({ result: { id: 3 }, params: { where: { id: 3 }, data: { date: '2026-12-16' } } });
    logs = [];
    await lifecycles().afterUpdate({ result: { id: 3 }, params: { where: { id: 3 }, data: { date: '2026-12-17' } } });
    expect(updateMany).not.toHaveBeenCalled();
  });
});
