/**
 * issues/492 (2026-12-16): the hours entered from calendar events before the
 * hours screen gave them a workday slot show «Sense hora». The backfill
 * (scripts/backfill-event-slots.js) plans their slots with the front's rules:
 * at the event's time in the tenant's zone, as long as the hours entered, the
 * clocked time without a project giving way to them.
 */

const {
  eventSlotTimes,
  localParts,
  planCarve,
  planEventSlots,
  minutesToTime,
  dayAfter,
} = require('../src/services/event-slots');

const TZ = 'Europe/Andorra';
// 09:15–10:45 in Andorra (UTC+1 in December)
const meeting = { uid: 'abc', start: '2026-12-02T08:15:00.000Z', end: '2026-12-02T09:45:00.000Z' };

describe('eventSlotTimes', () => {
  it('reads the start in the tenant zone, not the server UTC', () => {
    expect(localParts(meeting.start, TZ)).toEqual({ date: '2026-12-02', minutes: 555 });
    expect(eventSlotTimes(meeting, 1.5, TZ)).toEqual({ date: '2026-12-02', start: 555, end: 645 });
  });

  it('lasts the hours entered, or the event when they are empty or 0', () => {
    expect(eventSlotTimes(meeting, '0.75', TZ)).toEqual({ date: '2026-12-02', start: 555, end: 600 });
    expect(eventSlotTimes(meeting, null, TZ).end).toBe(645);
    expect(eventSlotTimes(meeting, 0, TZ).end).toBe(645);
  });

  it('an event late at night ends at 23:59 of its day', () => {
    const late = { start: '2026-12-02T22:30:00.000Z', end: '2026-12-03T01:00:00.000Z' };
    expect(eventSlotTimes(late, 3, TZ)).toEqual({ date: '2026-12-02', start: 1410, end: 1439 });
    // 00:30 in Andorra is still the 2nd in UTC: the local day counts
    expect(localParts('2026-12-02T23:30:00.000Z', TZ).date).toBe('2026-12-03');
  });

  it('none for whole-day events', () => {
    expect(eventSlotTimes({ ...meeting, allDay: true }, 8, TZ)).toBe(null);
    expect(eventSlotTimes({ ...meeting, datetype: 'date' }, 8, TZ)).toBe(null);
  });
});

describe('planCarve (same as the front)', () => {
  it('splits, shortens and deletes the free slots under the new one', () => {
    expect(planCarve([{ id: 1, start: 480, end: 840 }], 555, 645)).toEqual({
      updates: [{ id: 1, start: 480, end: 555 }],
      creates: [{ start: 645, end: 840 }],
      deletes: [],
    });
    expect(planCarve([{ id: 2, start: 560, end: 600 }], 555, 645).deletes).toEqual([2]);
    expect(planCarve([{ id: 3, start: 700, end: 800 }], 555, 645)).toEqual({ updates: [], creates: [], deletes: [] });
  });
});

describe('planEventSlots', () => {
  const plan = (activities, events, logs = []) =>
    planEventSlots({ activities, eventsByUser: new Map(Object.entries(events)), logs, timeZone: TZ });

  it('one slot per activity, matched by uid of its own person', () => {
    const r = plan(
      [
        { id: 10, user: 5, date: '2026-12-02', hours: 1.5, uid_ical: 'abc' },
        { id: 11, user: 6, date: '2026-12-02', hours: 1, uid_ical: 'abc' },
      ],
      { 5: [meeting], 6: [meeting] }
    );
    expect(r.ops).toEqual([
      { op: 'slot', activityId: 10, user: 5, date: '2026-12-02', start: 555, end: 645 },
      { op: 'slot', activityId: 11, user: 6, date: '2026-12-02', start: 555, end: 615 },
    ]);
    expect(r.slots).toBe(2);
  });

  it('the person’s clocked time without a project gives way, pieces kept for the next', () => {
    const second = { uid: 'def', start: '2026-12-02T11:00:00.000Z', end: '2026-12-02T12:00:00.000Z' }; // 12–13
    const r = plan(
      [
        { id: 10, user: 5, date: '2026-12-02', hours: 1.5, uid_ical: 'abc' },
        { id: 12, user: 5, date: '2026-12-02', hours: 1, uid_ical: 'def' },
      ],
      { 5: [meeting, second] },
      [
        { id: 1, user: 5, date: '2026-12-02', hour_in: '08:00:00.000', hour_out: '14:00:00.000', activity: null },
        { id: 2, user: 6, date: '2026-12-02', hour_in: '08:00:00.000', hour_out: '14:00:00.000', activity: null },
      ]
    );
    expect(r.ops).toEqual([
      { op: 'update', id: 1, date: '2026-12-02', start: 480, end: 555 },
      { op: 'free', ref: 'new-1', user: 5, date: '2026-12-02', start: 645, end: 840 },
      { op: 'slot', activityId: 10, user: 5, date: '2026-12-02', start: 555, end: 645 },
      // the piece split off before gives way in turn
      { op: 'update', id: 'new-1', date: '2026-12-02', start: 645, end: 720 },
      { op: 'free', ref: 'new-2', user: 5, date: '2026-12-02', start: 780, end: 840 },
      { op: 'slot', activityId: 12, user: 5, date: '2026-12-02', start: 720, end: 780 },
    ]);
  });

  it('an iCal recurring event: each occurrence on its own day, by uid@day or by the bare uid', () => {
    // a weekly meeting with an iCal uid that has an @ of its own, 9:15 in Andorra
    const weekly = (day) => ({
      uid: 'setmanal@exemple.coop',
      start: `${day}T08:15:00.000Z`,
      end: `${day}T09:15:00.000Z`,
      isRecurring: true,
      recurringDate: day,
    });
    const r = plan(
      [
        { id: 30, user: 5, date: '2026-12-01', hours: 1, uid_ical: 'setmanal@exemple.coop@2026-12-01' },
        { id: 31, user: 5, date: '2026-12-08', hours: 1, uid_ical: 'setmanal@exemple.coop@2026-12-08' },
        // saved by «Importa .ics», with the bare uid
        { id: 32, user: 5, date: '2026-12-15', hours: 1, uid_ical: 'setmanal@exemple.coop' },
      ],
      { 5: [weekly('2026-12-01'), weekly('2026-12-08'), weekly('2026-12-15')] }
    );
    expect(r.skipped).toEqual([]);
    expect(r.ops.map((o) => [o.activityId, o.date, o.start])).toEqual([
      [30, '2026-12-01', 555],
      [31, '2026-12-08', 555],
      [32, '2026-12-15', 555],
    ]);
  });

  it('a Google occurrence keeps its own id, without the day', () => {
    const google = { ...meeting, uid: 'g_20261202', isGoogleCalendar: true, recurringDate: '2026-12-02' };
    const r = plan([{ id: 40, user: 5, date: '2026-12-02', hours: 1, uid_ical: 'g_20261202' }], { 5: [google] });
    expect(r.slots).toBe(1);
  });

  it('leaves «Sense hora» what it cannot place, saying why', () => {
    const r = plan(
      [
        { id: 20, user: 5, date: '2026-12-02', hours: 1, uid_ical: 'gone' },
        { id: 21, user: 5, date: '2026-12-03', hours: 8, uid_ical: 'holiday' },
        { id: 22, user: 5, date: '2026-12-04', hours: 1.5, uid_ical: 'abc' },
        { id: 23, user: 5, date: '2026-12-02', hours: 1, uid_ical: 'abc' },
      ],
      { 5: [meeting, { uid: 'holiday', start: '2026-12-03T00:00:00.000Z', end: '2026-12-04T00:00:00.000Z', allDay: true }] },
      [{ id: 3, user: 5, date: '2026-12-02', hour_in: '09:00:00.000', hour_out: '10:00:00.000', activity: 23 }]
    );
    expect(r.ops).toEqual([]);
    expect(r.skipped).toEqual([
      { activityId: 20, reason: 'event not found' },
      { activityId: 23, reason: 'already has a slot' },
      { activityId: 21, reason: 'whole-day event' },
      { activityId: 22, reason: 'event on 2026-12-02, hours on 2026-12-04' },
    ]);
  });

  it('dayAfter: the script reads the calendar up to the day after --to, so its events count', () => {
    expect(dayAfter('2026-12-21')).toBe('2026-12-22');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
  });

  it('minutesToTime writes the stored time format', () => {
    expect(minutesToTime(555)).toBe('09:15:00.000');
    expect(minutesToTime(2000)).toBe('23:59:00.000');
  });
});
