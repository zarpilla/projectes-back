#!/usr/bin/env node
'use strict';

/**
 * Workday slots for the hours entered from calendar events (issues/492).
 *
 * The hours screen now gives each activity saved from a calendar event its slot
 * in the workday register, at the event's time. This gives one to the
 * activities entered from an event between --from and --to that have none:
 * it asks the calendar of each person for the events of those days (Google or
 * iCal, the same call as the hours screen: activity importCalendar), matches
 * them by uid_ical and plans the slots with src/services/event-slots.js.
 *
 * Run against one tenant (DATABASE_* env, as Strapi):
 *
 *   node scripts/backfill-event-slots.js [--from 2026-12-01] [--to YYYY-MM-DD]
 *       [--events events.json] [--apply]
 *
 * --events: the events from a file instead of the calendars,
 *   { "<user id>": [{ uid, start, end, allDay }] } (a local copy has no
 *   Google credentials). --to defaults to today.
 * Without --apply it only prints what it would do.
 */

const fs = require('fs');
const path = require('path');
const {
  EVENT_SLOTS_FROM,
  planEventSlots,
  minutesToTime,
  dayAfter,
} = require('../src/services/event-slots');

const ROOT = path.join(__dirname, '..');
const WORKDAY_LOG = 'api::workday-log.workday-log';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function parseArgs(argv) {
  const value = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? null : argv[i + 1];
  };
  const today = new Date().toISOString().slice(0, 10);
  const args = {
    from: value('--from') || EVENT_SLOTS_FROM,
    to: value('--to') || today,
    events: value('--events'),
    apply: argv.includes('--apply'),
  };
  if (!DAY.test(args.from) || !DAY.test(args.to) || args.to < args.from) {
    console.error('Usage: backfill-event-slots.js [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--events file.json] [--apply]');
    process.exit(1);
  }
  return args;
}

const findActivities = (knex, { from, to }) =>
  knex('activities as a')
    .join('activities_users_permissions_user_lnk as u', 'u.activity_id', 'a.id')
    .leftJoin('workday_logs_activity_lnk as l', 'l.activity_id', 'a.id')
    .whereNull('l.id')
    .whereNotNull('a.uid_ical')
    .where('a.uid_ical', '<>', '')
    .whereBetween('a.date', [from, to])
    .select(
      'a.id',
      'u.user_id as user',
      knex.raw('DATE_FORMAT(a.date, "%Y-%m-%d") as date'),
      'a.hours',
      'a.uid_ical'
    )
    .orderBy(['u.user_id', 'a.date', 'a.id']);

const findLogs = (knex, { from, to }, users) =>
  knex('workday_logs as w')
    .join('workday_logs_users_permissions_user_lnk as u', 'u.workday_log_id', 'w.id')
    .leftJoin('workday_logs_activity_lnk as l', 'l.workday_log_id', 'w.id')
    .whereIn('u.user_id', users)
    .whereBetween('w.date', [from, to])
    .select(
      'w.id',
      'u.user_id as user',
      knex.raw('DATE_FORMAT(w.date, "%Y-%m-%d") as date'),
      'w.hour_in',
      'w.hour_out',
      'l.activity_id as activity'
    );

async function calendarEvents(app, user, { from, to }) {
  const controller = app.controller('api::activity.activity');
  const ctx = {
    params: { id: user },
    // the calendar is read up to the start of `to` (as the hours views ask
    // for the day after): the day after, so the events of `to` count too
    query: { from, to: dayAfter(to) },
    badRequest: (message) => {
      throw new Error(message);
    },
  };
  const result = await controller.importCalendar(ctx);
  return (result && result.ical) || [];
}

const label = (m) => minutesToTime(m).slice(0, 5);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  process.chdir(ROOT);
  const { createStrapi } = require('@strapi/strapi');
  const app = await createStrapi({ appDir: ROOT, distDir: ROOT }).load();
  app.log.level = 'warn';

  try {
    const knex = app.db.connection;
    const { loadTimeZone } = require('../src/services/time-zone');
    const timeZone = await loadTimeZone();

    const activities = (await findActivities(knex, args)).map((a) => ({ ...a, hours: Number(a.hours) }));
    const users = [...new Set(activities.map((a) => a.user))];
    console.log(`${args.from} – ${args.to}, ${timeZone}: ${activities.length} hours from events without a slot, ${users.length} people`);
    if (!activities.length) return;

    const eventsByUser = new Map();
    if (args.events) {
      const file = JSON.parse(fs.readFileSync(args.events, 'utf8'));
      for (const u of users) eventsByUser.set(String(u), file[u] || []);
    } else {
      for (const u of users) {
        const events = await calendarEvents(app, u, args);
        console.log(`  user ${u}: ${events.length} events in the calendar`);
        eventsByUser.set(String(u), events);
      }
    }

    const logs = await findLogs(knex, args, users);
    const { ops, slots, skipped } = planEventSlots({ activities, eventsByUser, logs, timeZone });

    for (const o of ops) {
      if (o.op === 'slot') console.log(`slot      user ${o.user} ${o.date} ${label(o.start)}–${label(o.end)} activity #${o.activityId}`);
      else if (o.op === 'update') console.log(`  shorter free slot #${o.id} ${o.date} → ${label(o.start)}–${label(o.end)}`);
      else if (o.op === 'delete') console.log(`  covered free slot #${o.id} deleted`);
      else console.log(`  free piece ${o.ref} user ${o.user} ${o.date} ${label(o.start)}–${label(o.end)}`);
    }
    const reasons = {};
    for (const s of skipped) {
      const reason = s.reason.startsWith('event on') ? 'moved to another day' : s.reason;
      reasons[reason] = (reasons[reason] || 0) + 1;
    }
    for (const s of skipped) console.log(`skipped   activity #${s.activityId}: ${s.reason}`);
    const free = ops.filter((o) => o.op !== 'slot').length;
    console.log(`\n${slots} slots, ${free} changes to clocked time without a project, ${skipped.length} left «Sense hora» ${JSON.stringify(reasons)}`);

    if (!args.apply) {
      console.log('Dry run. Re-run with --apply to write.');
      return;
    }

    const refs = new Map();
    const query = app.db.query(WORKDAY_LOG);
    for (const o of ops) {
      const id = refs.get(o.id) || o.id;
      if (o.op === 'update') {
        await query.update({ where: { id }, data: { hour_in: minutesToTime(o.start), hour_out: minutesToTime(o.end) } });
      } else if (o.op === 'delete') {
        await query.delete({ where: { id } });
      } else {
        const created = await app.documents(WORKDAY_LOG).create({
          data: {
            date: o.date,
            hour_in: minutesToTime(o.start),
            hour_out: minutesToTime(o.end),
            users_permissions_user: o.user,
            activity: o.op === 'slot' ? o.activityId : null,
          },
        });
        if (o.ref) refs.set(o.ref, created.id);
      }
    }
    console.log(`Applied: ${ops.length} writes.`);
  } finally {
    await app.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
