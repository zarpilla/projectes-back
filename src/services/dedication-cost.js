'use strict';
/* global strapi */

/**
 * issues/416: a jornada's cost per hour, computed by the API on every save
 * with the same rule as the working-day modal (ModalBoxWorkingDay.vue
 * calcCostByHour):
 *
 *   (monthly_salary + pct_quota % of it) × its payments a year (12, or 14
 *   with the extra payments, issues/474) + quota × 12
 *   ÷ working hours of the year the period starts in (Anys), 1764 h if that
 *   year has none, in proportion to the period's full-time hours against the
 *   entity's default (issues/475: 7 h with the default 8 h → 7/8 of them).
 *
 * The modal priced a jornada with the year table of the day it was saved: a
 * 2026–27 jornada saved before 2026 existed in «Anys» kept the 1764 h
 * fallback (Joel at Arran de Terra: 22.40 instead of 22.45 with 1760 h). Now
 * the API re-derives it when the jornada changes and when a year's working
 * hours are created or changed; the planning lines follow the jornada
 * (estimated-hours-pricing.js).
 */
const DEDICATION = 'api::daily-dedication.daily-dedication';
const YEAR = 'api::year.year';
const DEFAULT_WORKING_HOURS = 1764;
const { yearHoursFor, defaultFullTime } = require('./full-time-hours');
const { periodPayments } = require('./payments');

const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const blank = (v) => v === null || v === undefined || v === '';
const num = (v) => (blank(v) ? 0 : Number(v));

// 'YYYY-MM-DD' (or a Date) → the year as a number
const yearOf = (from) => {
  if (blank(from)) return null;
  const s = from instanceof Date ? from.toISOString() : String(from);
  const y = Number(s.slice(0, 4));
  return Number.isInteger(y) ? y : null;
};

/**
 * The cost per hour of a jornada, or undefined when it has no salary (then the
 * caller keeps the costByHour it has: periods without a salary price nothing).
 */
function costByHourOf(dedication, workingHours, defaultHours) {
  if (!dedication || blank(dedication.monthly_salary)) return undefined;
  const salary = Number(dedication.monthly_salary);
  if (!Number.isFinite(salary)) return undefined;
  const hours = yearHoursFor(Number(workingHours) > 0 ? Number(workingHours) : DEFAULT_WORKING_HOURS, dedication, defaultHours);
  const yearly = (salary + (num(dedication.pct_quota) * salary) / 100) * periodPayments(dedication) + num(dedication.quota) * 12;
  return round2(yearly / hours);
}

// The working hours «Anys» gives the year a period starts in (null: none).
async function workingHoursOf(year) {
  if (!year) return null;
  const row = await strapi.db.query(YEAR).findOne({ where: { year } });
  return row && !blank(row.working_hours) ? Number(row.working_hours) : null;
}

/** The cost per hour of a jornada (merged saved + sent fields), from «Anys». */
async function deriveCostByHour(dedication) {
  if (!dedication || blank(dedication.monthly_salary)) return undefined;
  return costByHourOf(dedication, await workingHoursOf(yearOf(dedication.from)), await defaultFullTime());
}

/**
 * A year's working hours were created or changed: re-derive the jornadas that
 * start in it. Each one goes through the daily-dedication lifecycles, so its
 * activities and the person's planning lines follow. Returns how many changed.
 */
async function rederiveYear(year, workingHours) {
  if (!year) return 0;
  const rows = await strapi.db.query(DEDICATION).findMany({
    where: { from: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } },
  });
  const defaultHours = await defaultFullTime();
  let written = 0;
  for (const row of rows) {
    const cost = costByHourOf(row, workingHours, defaultHours);
    if (cost === undefined || (!blank(row.costByHour) && Number(row.costByHour) === cost)) continue;
    await strapi.db.query(DEDICATION).update({ where: { id: row.id }, data: { costByHour: cost } });
    written += 1;
  }
  if (written) strapi.log.info(`[dedicationCost] year ${year}: ${written} jornades re-priced`);
  return written;
}

/**
 * Startup repair (issues/416): the jornadas starting from 2026 on whose stored
 * cost per hour isn't the one their salary and year give (saved before their
 * year existed in «Anys»). Older ones are left as they are: re-pricing them
 * would change the costs of closed projects; saving one re-derives it.
 * Each update goes through the lifecycles (activities and lines follow).
 * Idempotent: a second run writes nothing.
 */
async function rederiveFrom(day = '2026-01-01') {
  const rows = await strapi.db.query(DEDICATION).findMany({ where: { from: { $gte: day } } });
  const hoursByYear = new Map();
  const defaultHours = await defaultFullTime();
  let written = 0;
  for (const row of rows) {
    const year = yearOf(row.from);
    if (!hoursByYear.has(year)) hoursByYear.set(year, await workingHoursOf(year));
    const cost = costByHourOf(row, hoursByYear.get(year), defaultHours);
    if (cost === undefined || (!blank(row.costByHour) && Number(row.costByHour) === cost)) continue;
    strapi.log.info(`[dedicationCost] jornada ${row.id} (${row.from}): ${row.costByHour} → ${cost}`);
    await strapi.db.query(DEDICATION).update({ where: { id: row.id }, data: { costByHour: cost } });
    written += 1;
  }
  strapi.log.info(`[dedicationCost] ${written} of ${rows.length} jornades from ${day} re-priced`);
  return written;
}

module.exports = { costByHourOf, deriveCostByHour, rederiveYear, rederiveFrom, yearOf, DEFAULT_WORKING_HOURS };
