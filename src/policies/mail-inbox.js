'use strict';

/**
 * `mail-inbox` policy (issues/493): POST /api/invoice-inboxes/email is called
 * by the mail-inbox service (scripts/mail-inbox), not by a user. It sends this
 * tenant's token in the `x-mail-inbox-token` header: HMAC of its name with the
 * service's master key (scripts/mail-inbox/fetch.js tenantToken), written into
 * envs/<tenant>.env as MAIL_INBOX_TOKEN by deploy/docker/mail-inbox-tokens.sh.
 * A tenant never holds the master key, so reading its env doesn't open the
 * other tenants' inboxes. Without the variable the route is closed.
 */
const crypto = require('crypto');

class TokenRefused extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnauthorizedError';
    this.status = 401;
    this.expose = true;
  }
}

function sameSecret(given, expected) {
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = async (policyContext) => {
  const expected = (process.env.MAIL_INBOX_TOKEN || '').trim();
  if (expected.length < 32) throw new TokenRefused('La bústia de factures no està activada');
  const header = policyContext.request && policyContext.request.header;
  const given = header && (header['x-mail-inbox-token'] || '').trim();
  if (!given || !sameSecret(given, expected)) throw new TokenRefused('Testimoni de la bústia no vàlid');
  return true;
};

module.exports.TokenRefused = TokenRefused;
