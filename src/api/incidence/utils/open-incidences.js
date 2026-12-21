'use strict';
/* global strapi */

/**
 * The open incidences a person has to look at (issues/496, Joel, la
 * Diligència): the red number next to «Incidències» counts the incidences
 * still «Oberta», not only what she hasn't opened yet (issues/462). It goes
 * down when they move to «En procés» or «Tancada».
 *
 * - A member (`orders` only): the open incidences of her orders (owner or her
 *   contact, like her list, app-permissions scopeIncidenceList) or that she
 *   created.
 * - Whoever else sees the incidences (the office, full access): all of them.
 * - Who cannot see the incidences: none.
 */
const { isAllowed, isOrdersMember } = require('../../../services/app-access-rules');
const { appPermissionsOf } = require('../../../services/app-permissions');

const INCIDENCE = 'api::incidence.incidence';
const CONTACT = 'api::contact.contact';

/** @returns {Promise<number[]>} ids of the open incidences she has to look at */
async function openIncidenceIds(userId) {
  if (!userId) return [];
  const permissions = await appPermissionsOf(userId, strapi);
  if (!isAllowed(`${INCIDENCE}.find`, permissions)) return [];
  const where = { state: 'open' };
  if (isOrdersMember(permissions)) {
    const contacts = await strapi.db.query(CONTACT).findMany({
      where: { users_permissions_user: { id: userId } },
      select: ['id'],
    });
    const or = [{ order: { owner: { id: userId } } }, { created_user: { id: userId } }];
    if (contacts.length) or.push({ order: { contact: { id: { $in: contacts.map((c) => c.id) } } } });
    where.$or = or;
  }
  const rows = await strapi.db.query(INCIDENCE).findMany({ where, select: ['id'] });
  return (rows || []).map((r) => r.id);
}

module.exports = { openIncidenceIds };
