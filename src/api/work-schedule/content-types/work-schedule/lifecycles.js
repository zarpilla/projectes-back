'use strict';
/* global strapi */

/**
 * «Hores de jornada laboral» (issues/475): the hours of a full-time day of one
 * kind of schedule (e.g. 7 h). A person's jornada period keeps the hours it
 * was given, as it keeps its cost per hour, so the hours of a schedule never
 * change once it exists (only its name): a person moves to another schedule
 * with a new period in Persones. One in use can't be deleted.
 */
const {
  errors: { ApplicationError },
} = require('@strapi/utils');

const UID = 'api::work-schedule.work-schedule';
const PERIOD = 'api::daily-dedication.daily-dedication';

const sameHours = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0001;

async function keepHours(event) {
  const { data, where } = event.params || {};
  if (!data || data.hours === undefined || !where) return;
  const rows = await strapi.db.query(UID).findMany({ where, select: ['id', 'name', 'hours'] });
  for (const row of rows) {
    if (!sameHours(row.hours, data.hours)) {
      throw new ApplicationError(
        `Les hores de la jornada «${row.name}» no es poden canviar. Crea'n una de nova i assigna-la a les persones a Persones.`,
      );
    }
  }
}

async function guardDelete(event) {
  const where = event && event.params && event.params.where;
  if (!where) return;
  const rows = await strapi.db.query(UID).findMany({ where, select: ['id', 'name'] });
  for (const row of rows) {
    const used = await strapi.db.query(PERIOD).count({ where: { work_schedule: row.id } });
    if (used) {
      throw new ApplicationError(
        `No es pot esborrar la jornada «${row.name}»: la fan servir ${used} ${used === 1 ? 'període' : 'períodes'} de Persones.`,
      );
    }
  }
}

module.exports = {
  beforeUpdate: keepHours,
  beforeUpdateMany: keepHours,
  beforeDelete: guardDelete,
  beforeDeleteMany: guardDelete,
};
