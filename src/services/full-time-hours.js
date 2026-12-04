'use strict';
/* global strapi */

/**
 * The hours of a full-time working day (issues/475). Not everyone's 100 % is
 * 8 h: Configuració general › «Persones i dietes» sets the entity's default
 * (`me.options.full_time_hours`, 8) and, with «Jornades diferents segons la
 * persona» (`full_time_mixed`), Taules auxiliars › «Hores de jornada laboral»
 * (work-schedule) lists the others. Each jornada period keeps the hours it was
 * given (`daily_dedication.full_time_hours`), as it keeps its cost per hour;
 * the periods saved before have none: 8 h.
 *
 * - The salary of a period is the share of its full-time week: weekly hours /
 *   (full-time hours × 5) × monthly salary (payroll-salary.js).
 * - The year's working hours («Anys») are those of the default full-time day:
 *   a period of another schedule has them in proportion (1760 h × 7/8 = 1540 h
 *   for 7 h with the default 8 h), for its cost per hour and Hores anuals.
 */
const { relationId } = require('./relation-input');

const FALLBACK = 8;

const positive = (v) => (Number(v) > 0 ? Number(v) : null);

// a period's full-time hours: its own, 8 h for those saved before
const periodFullTime = (period) => positive(period && period.full_time_hours) || FALLBACK;

// the entity's default full-time hours (Configuració general)
async function defaultFullTime() {
  const me = await strapi.db.query('api::me.me').findOne({ populate: { options: true } });
  return positive(me && me.options && me.options.full_time_hours) || FALLBACK;
}

// the year's working hours for a period of its full-time hours
const yearHoursFor = (workingHours, period, defaultHours = FALLBACK) =>
  (Number(workingHours) * periodFullTime(period)) / (positive(defaultHours) || FALLBACK);

// The full-time hours a jornada period keeps, set on its save: those of its
// «Hores de jornada laboral» when one is picked, else the ones sent, else (a
// new period) the entity's default. A period saved before keeps none (8 h).
async function fillFullTime(data, isCreate) {
  if (data.work_schedule !== undefined) {
    const id = relationId(data.work_schedule);
    if (id) {
      const schedule = await strapi.db
        .query('api::work-schedule.work-schedule')
        .findOne({ where: typeof id === 'number' ? { id } : { documentId: id }, select: ['hours'] });
      if (schedule && Number(schedule.hours) > 0) {
        data.full_time_hours = Number(schedule.hours);
        return data;
      }
    }
  }
  if (isCreate && !(Number(data.full_time_hours) > 0)) data.full_time_hours = await defaultFullTime();
  return data;
}

module.exports = { FALLBACK, periodFullTime, defaultFullTime, yearHoursFor, fillFullTime };
