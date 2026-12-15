'use strict';

/**
 * POST /api/invoice-inboxes/email: the mail-inbox service (scripts/mail-inbox)
 * hands over one e-mail sent to factures+<tenant>@esstrapis.org. No user JWT:
 * authenticated by the shared MAIL_INBOX_SECRET (policies/mail-inbox.js).
 * The `01-` prefix keeps it ahead of the core `/invoice-inboxes/:id` routes.
 */
module.exports = {
  routes: [
    // the inbox screen: its address and who may send (full access only)
    { method: 'GET', path: '/invoice-inboxes/settings', handler: 'invoice-inbox.settings' },
    { method: 'PUT', path: '/invoice-inboxes/settings', handler: 'invoice-inbox.saveSettings' },
    { method: 'POST', path: '/invoice-inboxes/:id/reparse', handler: 'invoice-inbox.reparse' },
    {
      method: 'POST',
      path: '/invoice-inboxes/email',
      handler: 'invoice-inbox.email',
      config: { auth: false, policies: ['global::mail-inbox'] },
    },
  ],
};
