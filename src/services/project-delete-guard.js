'use strict';
/* global strapi */

/**
 * A project with documents or logged hours can't be deleted for good.
 *
 * «Esborrar projecte» only sends it to the trash, and services/project-trash.js
 * refuses that. The Strapi admin panel and DELETE /api/projects/:id really delete
 * the row, and nothing stopped them: its hours and documents stayed with no
 * project. On resilience, projects deleted from the panel in 2026-07 and 2026-08
 * left 653 records of hours as «Sense projecte», found in 2026-11.
 *
 * Subscribed from bootstrap() like services/user-delete-guard.js, so it covers
 * every way a project is deleted: the panel (one or several), the API, db query.
 * The same documents block it as for the trash, also for a project already there.
 */
const { errors } = require('@strapi/utils');
const { trashBlockers, joinLabels } = require('../api/project/services/project-trash');

const PROJECT = 'api::project.project';

async function guardProjectDelete(event) {
  const where = event && event.params && event.params.where;
  if (!where) return;
  const projects = await strapi.db.query(PROJECT).findMany({ where, select: ['id', 'name'] });

  for (const project of projects) {
    const blockers = await trashBlockers(project.id);
    if (blockers.length) {
      throw new errors.ApplicationError(
        `No es pot esborrar el projecte "${project.name}": té ${joinLabels(blockers.map((b) => b.label))}. ` +
          "Reassigna-ho abans o, si ja no hi treballeu, tanca'l canviant-ne l'estat.",
      );
    }
  }
}

function registerProjectDeleteGuard() {
  strapi.db.lifecycles.subscribe({
    models: [PROJECT],
    beforeDelete: guardProjectDelete,
    beforeDeleteMany: guardProjectDelete,
  });
}

module.exports = { guardProjectDelete, registerProjectDeleteGuard };
