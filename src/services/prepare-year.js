'use strict';
/* global strapi */

/**
 * Startup script: a new year's base data for every tenant (2026-12-29, for 2027).
 *
 *   - its row in «Anys», with the yearly hours of the Catalan offices agreement
 *     (AGREEMENT_HOURS in new-database-seed-data.js);
 *   - its invoice series, named after the year, with the leading zeros of the
 *     year before. The rectificative series are each tenant's own (R2026,
 *     AB 2026, 2026 AB…) and stay by hand.
 *
 * The official holidays have their own script (add-official-festives.js), which
 * runs before this one and may have created the year with the hours of the year
 * before. So a year without hours, or with an earlier figure of the agreement,
 * takes this year's; any other figure is the tenant's own and is kept.
 *
 * The year is written with db.query, so its lifecycles re-price the jornadas
 * that start in it (issues/416). Idempotent: a second run writes nothing.
 */
const { AGREEMENT_HOURS, YEAR_DEFAULTS, SERIE_DEFAULTS } = require('./new-database-seed-data');

const YEAR = 'api::year.year';
const SERIE = 'api::serie.serie';

const blank = (v) => v === null || v === undefined || v === '';
const named = (serie, year) => String(serie.name || '').trim() === String(year);

async function prepareYearRow(year) {
  const hours = AGREEMENT_HOURS[year];
  if (!hours) throw new Error(`no agreement hours for ${year} in AGREEMENT_HOURS`);

  const years = await strapi.db.query(YEAR).findMany({ select: ['id', 'year', 'working_hours', 'deductible_vat_pct'] });
  const rows = years.filter((y) => Number(y.year) === year);

  if (!rows.length) {
    const previous = years.filter((y) => Number(y.year) < year).sort((a, b) => b.year - a.year)[0];
    const deductible_vat_pct =
      previous && !blank(previous.deductible_vat_pct) ? previous.deductible_vat_pct : YEAR_DEFAULTS.deductible_vat_pct;
    await strapi.documents(YEAR).create({ data: { year, working_hours: hours, deductible_vat_pct } });
    strapi.log.info(`[prepareYear] ${year} created (${hours} h, ${deductible_vat_pct} % VAT)`);
    return 'created';
  }

  const earlier = Object.keys(AGREEMENT_HOURS)
    .filter((y) => Number(y) < year)
    .map((y) => AGREEMENT_HOURS[y]);
  let result = 'kept';
  for (const row of rows) {
    const current = blank(row.working_hours) ? 0 : Number(row.working_hours);
    if (current === hours) continue;
    if (current > 0 && !earlier.includes(current)) {
      strapi.log.info(`[prepareYear] ${year} keeps its own ${current} h (agreement: ${hours} h)`);
      continue;
    }
    await strapi.db.query(YEAR).update({ where: { id: row.id }, data: { working_hours: hours } });
    strapi.log.info(`[prepareYear] ${year}: ${current || 'no'} h → ${hours} h`);
    result = 'updated';
  }
  return result;
}

async function prepareSerie(year) {
  const series = await strapi.db.query(SERIE).findMany({ select: ['id', 'name', 'leadingZeros'] });
  if (series.some((s) => named(s, year))) return false;

  const previous = series.find((s) => named(s, year - 1));
  const leadingZeros = previous && !blank(previous.leadingZeros) ? previous.leadingZeros : SERIE_DEFAULTS.leadingZeros;
  await strapi.documents(SERIE).create({
    data: { ...SERIE_DEFAULTS, name: String(year), leadingZeros, rectificative: false },
  });
  strapi.log.info(`[prepareYear] invoice series ${year} created (${leadingZeros} leading zeros)`);
  return true;
}

async function prepareYear(year) {
  return { year: await prepareYearRow(year), serieCreated: await prepareSerie(year) };
}

module.exports = { prepareYear };
