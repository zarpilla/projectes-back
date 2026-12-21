'use strict';

/**
 * Workday slots for hours entered from a calendar event (issues/492).
 *
 * Since 2026-12-01 the hours screen gives each activity saved from a calendar
 * event its slot in the workday register, at the event's time, as long as the
 * hours entered (front eventSlot / slotForEvent). The activities entered from
 * events before that change have none and show «Sense hora»; this plans the
 * slots they should have, for scripts/backfill-event-slots.js, with the same
 * rules as the front:
 *
 *   - start: the event's start in the tenant's time zone; length: the hours
 *     entered (the event's length when they are 0 or empty); never past 23:59;
 *   - no slot for a whole-day event, an event on another day than its activity
 *     (someone moved it), an event not found (deleted, moved out of range) or
 *     an activity that already has a slot;
 *   - the clocked time without a project of that person and day gives way to
 *     the slot (the front's planCarve).
 *
 * Pure functions: no database, no Google (tests/event-slots-backfill.test.js).
 */

const EVENT_SLOTS_FROM = '2026-12-01';
const DAY_END = 24 * 60 - 1;

/** A date in `timeZone`: { date: 'YYYY-MM-DD', minutes } or null. */
function localParts(value, timeZone) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** The slot of an event: { date, start, end } in minutes, or null. */
function eventSlotTimes(event, hours, timeZone) {
  if (!event || !event.start || event.allDay || event.datetype === 'date') return null;
  const start = localParts(event.start, timeZone);
  if (!start) return null;
  const entered = hours === null || hours === undefined || hours === '' ? NaN : Number(hours);
  const minutes = Number.isNaN(entered) || entered <= 0
    ? Math.round((new Date(event.end) - new Date(event.start)) / 60000)
    : Math.round(entered * 60);
  if (!(minutes > 0)) return null;
  return { date: start.date, start: start.minutes, end: Math.min(DAY_END, start.minutes + minutes) };
}

/**
 * What links hours to an event, as the front's eventKey: the occurrences of an
 * iCal recurring event share their uid and are told apart by their day
 * (`uid@YYYY-MM-DD`); Google gives each occurrence an id of its own.
 */
const eventKey = (e) => (e.recurringDate && !e.isGoogleCalendar ? `${e.uid}@${e.recurringDate}` : e.uid);

/** The uid of a key, without the day of an occurrence. */
const baseUid = (key) => String(key).replace(/@\d{4}-\d{2}-\d{2}$/, '');

/** 'YYYY-MM-DD' → the next day. */
const dayAfter = (day) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Same as the front's planCarve: free [{ id, start, end }] giving way to start–end. */
function planCarve(free, start, end) {
  const plan = { updates: [], creates: [], deletes: [] };
  for (const f of free) {
    if (f.end <= start || f.start >= end) continue;
    const before = f.start < start ? { start: f.start, end: start } : null;
    const after = f.end > end ? { start: end, end: f.end } : null;
    if (!before && !after) plan.deletes.push(f.id);
    else {
      const keep = before || after;
      plan.updates.push({ id: f.id, ...keep });
      if (before && after) plan.creates.push(after);
    }
  }
  return plan;
}

const minutesToTime = (m) => {
  const v = Math.min(Math.max(0, Math.round(m)), DAY_END);
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}:00.000`;
};

const timeToMinutes = (t) => {
  if (!t) return null;
  const [h, m] = String(t).split(':');
  const v = Number(h) * 60 + Number(m);
  return Number.isNaN(v) ? null : v;
};

/**
 * activities: [{ id, user, date, hours, uid_ical }] without a slot
 * eventsByUser: Map user id -> [event] (uid, start, end, allDay)
 * logs: [{ id, user, date, hour_in, hour_out, activity }] of those days
 * Returns { ops, slots, skipped }: ops in order, to apply one by one —
 *   { op: 'update', id, date, start, end }     a free slot made shorter
 *   { op: 'delete', id }                       a free slot covered whole
 *   { op: 'free', ref, user, date, start, end } a free piece split off (ref: 'new-N')
 *   { op: 'slot', activityId, user, date, start, end }
 * A later op may name a piece made before by its ref.
 */
function planEventSlots({ activities, eventsByUser, logs, timeZone }) {
  const ops = [];
  const skipped = [];
  let slots = 0;
  let next = 1;
  const free = new Map(); // `${user}|${date}` -> [{ id, start, end }]
  const linked = new Set();
  for (const l of logs) {
    if (l.activity) {
      linked.add(l.activity);
      continue;
    }
    const start = timeToMinutes(l.hour_in);
    const end = timeToMinutes(l.hour_out);
    if (start === null || end === null || end <= start) continue;
    const key = `${l.user}|${l.date}`;
    if (!free.has(key)) free.set(key, []);
    free.get(key).push({ id: l.id, start, end });
  }
  // each event by its key, and an occurrence also by `uid|day`: hours saved
  // with the bare uid (before the day was in the key) find the one of their day
  const byKey = new Map();
  for (const [user, events] of eventsByUser) {
    const m = new Map();
    for (const e of events || []) {
      if (!e || !e.uid) continue;
      const key = eventKey(e);
      if (!m.has(key)) m.set(key, e);
      if (e.recurringDate) {
        const day = localParts(e.start, timeZone);
        const byDay = day && `${e.uid}|${day.date}`;
        if (byDay && !m.has(byDay)) m.set(byDay, e);
      }
    }
    byKey.set(String(user), m);
  }

  const ordered = [...activities].sort((a, b) =>
    a.user - b.user || String(a.date).localeCompare(String(b.date)) || a.id - b.id
  );
  for (const a of ordered) {
    if (linked.has(a.id)) {
      skipped.push({ activityId: a.id, reason: 'already has a slot' });
      continue;
    }
    const events = byKey.get(String(a.user));
    const event = events && (events.get(a.uid_ical) || events.get(`${baseUid(a.uid_ical)}|${a.date}`));
    if (!event) {
      skipped.push({ activityId: a.id, reason: 'event not found' });
      continue;
    }
    if (event.allDay || event.datetype === 'date') {
      skipped.push({ activityId: a.id, reason: 'whole-day event' });
      continue;
    }
    const slot = eventSlotTimes(event, a.hours, timeZone);
    if (!slot) {
      skipped.push({ activityId: a.id, reason: 'event without a length' });
      continue;
    }
    if (slot.date !== a.date) {
      skipped.push({ activityId: a.id, reason: `event on ${slot.date}, hours on ${a.date}` });
      continue;
    }
    const key = `${a.user}|${a.date}`;
    const day = free.get(key) || [];
    const plan = planCarve(day, slot.start, slot.end);
    for (const u of plan.updates) {
      ops.push({ op: 'update', id: u.id, date: a.date, start: u.start, end: u.end });
      const f = day.find((x) => x.id === u.id);
      f.start = u.start;
      f.end = u.end;
    }
    for (const id of plan.deletes) {
      ops.push({ op: 'delete', id });
      day.splice(day.findIndex((x) => x.id === id), 1);
    }
    for (const c of plan.creates) {
      const ref = `new-${next++}`;
      ops.push({ op: 'free', ref, user: a.user, date: a.date, start: c.start, end: c.end });
      day.push({ id: ref, start: c.start, end: c.end });
    }
    free.set(key, day);
    ops.push({ op: 'slot', activityId: a.id, user: a.user, date: a.date, start: slot.start, end: slot.end });
    linked.add(a.id);
    slots++;
  }
  return { ops, slots, skipped };
}

module.exports = {
  EVENT_SLOTS_FROM,
  DAY_END,
  localParts,
  eventSlotTimes,
  planCarve,
  planEventSlots,
  eventKey,
  dayAfter,
  minutesToTime,
  timeToMinutes,
};
