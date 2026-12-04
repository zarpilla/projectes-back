'use strict';
/* global strapi */

/**
 * Startup script (issues/477): holiday types become «festius» or «absències».
 *
 * Hores dedicades has a «Festiu» and an «Absència» button, and Taules
 * auxiliars a table for each, both on `festive_types` by its new `kind`.
 * The types already there are sorted once:
 * - a type for everyone (personal = false) is a holiday (estatal, autonòmic);
 * - a personal type named «Festiu …» is a holiday too (Festiu Local);
 * - any other personal type is an absence (Vacances, Lliure Elecció, Permís,
 *   Baixa…).
 * Only rows with no kind yet, or still the default «festive», are looked at;
 * the counts of the hours screens don't change (both kinds are subtracted).
 */

const TABLE = 'festive_types';

const isAbsence = (type) => type.personal !== false && type.personal !== 0 && !/^\s*festiu\b/i.test(String(type.name || ''));

async function classifyFestiveTypes() {
  const knex = strapi.db.connection;
  const types = await knex(TABLE).select('id', 'name', 'personal', 'kind');
  const absences = types.filter((t) => (t.kind == null || t.kind === 'festive') && isAbsence(t));
  const unset = types.filter((t) => t.kind == null && !isAbsence(t));

  if (absences.length) {
    await knex(TABLE).whereIn('id', absences.map((t) => t.id)).update({ kind: 'absence' });
  }
  if (unset.length) {
    await knex(TABLE).whereIn('id', unset.map((t) => t.id)).update({ kind: 'festive' });
  }
  strapi.log.info(
    `[classifyFestiveTypes] ${absences.length} absence types` +
      (absences.length ? ` (${absences.map((t) => t.name).join(', ')})` : '') +
      `, ${types.length - absences.length} holiday types`,
  );
  return { absences: absences.map((t) => t.name) };
}

module.exports = { classifyFestiveTypes, isAbsence };
