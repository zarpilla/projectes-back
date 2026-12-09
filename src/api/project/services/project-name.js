'use strict';
/* global strapi */

/**
 * The project's `name` (its «Codi») is unique among the projects that are not
 * in the trash (issues/473). With `unique: true` in the schema Strapi counted
 * the trashed ones too: a project sent to the trash, out of every list, still
 * kept its name, and a new project with that name was refused with no way to
 * find the old one. The schema flag is gone and the check lives here, in the
 * project's beforeCreate / beforeUpdate, with the error Strapi gave, so the
 * front's «Ja hi ha un projecte amb aquest codi» still shows.
 *
 * Taking a project out of the trash (`trashed: false`) is checked too: its
 * name may belong to a live project by then.
 */

const { errors } = require('@strapi/utils');

const PROJECT_UID = 'api::project.project';
const UNIQUE_MESSAGE = 'This attribute must be unique';
const NOT_TRASHED = { $or: [{ trashed: false }, { trashed: null }] };

function uniqueError(name) {
  return new errors.ValidationError(UNIQUE_MESSAGE, {
    errors: [{ path: ['name'], message: UNIQUE_MESSAGE, name: 'ValidationError', value: name }],
  });
}

/** Is `name` taken by a project out of the trash, other than `exceptId`? */
async function nameTaken(name, exceptId) {
  const where = { $and: [{ name }, NOT_TRASHED] };
  if (exceptId) where.$and.push({ id: { $ne: exceptId } });
  const found = await strapi.db.query(PROJECT_UID).findOne({ where, select: ['id'] });
  return Boolean(found);
}

/** beforeCreate: a new project out of the trash takes a free name. */
async function checkCreate(data) {
  if (!data || data.trashed === true) return;
  if (typeof data.name !== 'string' || data.name === '') return;
  if (await nameTaken(data.name, null)) throw uniqueError(data.name);
}

/**
 * beforeUpdate of project `where` ({ id } or { documentId }): checked when the
 * name changes or the project comes back from the trash, and it ends out of it.
 */
async function checkUpdate(where, data) {
  if (!data) return;
  const touchesName = typeof data.name === 'string';
  const restoring = data.trashed === false || data.trashed === null;
  if (!touchesName && !restoring) return;
  if (data.trashed === true) return;
  const stored = await strapi.db.query(PROJECT_UID).findOne({ where, select: ['id', 'name', 'trashed'] });
  if (!stored) return;
  const name = touchesName ? data.name : stored.name;
  const trashed = data.trashed === undefined ? stored.trashed === true : data.trashed === true;
  if (trashed || !name) return;
  // the same name and already out of the trash: nothing new to check
  if (name === stored.name && stored.trashed !== true) return;
  if (await nameTaken(name, stored.id)) throw uniqueError(name);
}

module.exports = { UNIQUE_MESSAGE, nameTaken, checkCreate, checkUpdate };
