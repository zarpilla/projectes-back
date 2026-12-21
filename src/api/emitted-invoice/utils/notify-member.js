'use strict';
/* global strapi */

/**
 * A member hears about a new invoice of hers in the app (issues/462, Joel):
 * the red counter next to «Factures» (Logística, /factures-proveidor). Only
 * when the invoice is issued (draft → real), never for the draft. Who: the
 * user linked to the invoice's contact (field «Usuària»), if she is a member
 * (`orders`), the people who see that screen.
 */
const { notify, toId } = require('../../../services/notifications');
const { appPermissionsOf } = require('../../../services/app-permissions');

const CONTACT = 'api::contact.contact';

async function notifyInvoiceIssued(invoice) {
  try {
    const contactId = toId(invoice && invoice.contact);
    if (!contactId) return 0;
    const contact = await strapi.db
      .query(CONTACT)
      .findOne({ where: { id: contactId }, select: ['id'], populate: { users_permissions_user: { select: ['id'] } } });
    const member = contact && toId(contact.users_permissions_user);
    if (!member || !(await appPermissionsOf(member)).includes('orders')) return 0;
    const total = Number(invoice.total);
    const amount = Number.isFinite(total)
      ? ` · ${total.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' })}`
      : '';
    return await notify('invoice', invoice.id, [member], {
      actor: toId(invoice.user_real),
      event: 'issued',
      text: `Factura ${invoice.code || invoice.id}${amount}`,
    });
  } catch (error) {
    strapi.log.error(`[notifications] invoice ${invoice && invoice.id}: ${error.message}`);
    return 0;
  }
}

module.exports = { notifyInvoiceIssued };
