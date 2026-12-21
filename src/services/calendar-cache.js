'use strict';

/**
 * The calendar events read for a person and a period (activities/import-calendar),
 * kept a few minutes in memory (issues/500): the hours views show them beside
 * the hours and ask for them every time they move to another week or month.
 * Reading a whole iCal feed or Google takes seconds.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;
// and at most this many events in all: a feed of years of recurring events
// expanded is large, and every tenant keeps its own in memory
const MAX_EVENTS = 50000;

const entries = new Map();
let events = 0;

const sizeOf = (value) => (value && Array.isArray(value.ical) ? value.ical.length : 0);

function drop(key) {
  const entry = entries.get(key);
  if (!entry) return;
  events -= entry.size;
  entries.delete(key);
}

function get(key, now = Date.now()) {
  const entry = entries.get(key);
  if (!entry) return null;
  if (now - entry.at > TTL_MS) {
    drop(key);
    return null;
  }
  return entry.value;
}

function set(key, value, now = Date.now()) {
  drop(key);
  const size = sizeOf(value);
  // one answer larger than all of it is given, not kept
  if (size > MAX_EVENTS) return value;
  entries.set(key, { at: now, value, size });
  events += size;
  // the oldest go first (a Map keeps insertion order)
  while (entries.size > MAX_ENTRIES || events > MAX_EVENTS) drop(entries.keys().next().value);
  return value;
}

function clear() {
  entries.clear();
  events = 0;
}

const size = () => ({ entries: entries.size, events });

module.exports = { get, set, clear, size, TTL_MS, MAX_ENTRIES, MAX_EVENTS };
