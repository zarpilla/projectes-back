'use strict';

/**
 * The calendar events read for a person and a period (activities/import-calendar),
 * kept a few minutes in memory (issues/500): the hours views show them beside
 * the hours and ask for them every time they move to another week or month.
 * Reading a whole iCal feed or Google takes seconds.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;

const entries = new Map();

function get(key, now = Date.now()) {
  const entry = entries.get(key);
  if (!entry) return null;
  if (now - entry.at > TTL_MS) {
    entries.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value, now = Date.now()) {
  entries.delete(key);
  entries.set(key, { at: now, value });
  // the oldest go first (a Map keeps insertion order)
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
  return value;
}

function clear() {
  entries.clear();
}

module.exports = { get, set, clear, TTL_MS, MAX_ENTRIES };
