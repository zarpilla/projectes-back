'use strict';

/**
 * invoice-inbox controller (v5), issues/493: received invoices sent by e-mail,
 * waiting to be reviewed. Core CRUD for the inbox screen (full access only)
 * and `email`, the entry point of the mail-inbox service.
 */
const fs = require('fs');
const os = require('os');
const { createCoreController } = require('@strapi/strapi').factories;
const { importEmail, inboxSettings, saveInboxSenders, reparseItem } = require('../../../services/invoice-inbox-import');
const { adaptCtxQuery } = require('../../../services/query-adapter');

function uploadedFiles(ctx) {
  const files = (ctx.request && ctx.request.files) || {};
  const list = [];
  Object.keys(files).forEach((key) => {
    const value = files[key];
    if (Array.isArray(value)) list.push(...value);
    else if (value) list.push(value);
  });
  return list;
}

function cleanup(files) {
  files.forEach((file) => {
    try {
      if (file.filepath && file.filepath.startsWith(os.tmpdir())) fs.unlinkSync(file.filepath);
    } catch {
      // already gone
    }
  });
}

module.exports = createCoreController('api::invoice-inbox.invoice-inbox', () => ({
  // v3 query parameters (_limit, _sort, _where) as the other lists
  async find(ctx) {
    adaptCtxQuery(ctx);
    return super.find(ctx);
  },

  /** GET /api/invoice-inboxes/settings: { enabled, address, senders } */
  async settings() {
    return inboxSettings();
  },

  /** POST /api/invoice-inboxes/:id/reparse: «Torna a llegir» */
  async reparse(ctx) {
    return reparseItem(Number(ctx.params.id));
  },

  /** PUT /api/invoice-inboxes/settings { senders }: who may send, besides the users */
  async saveSettings(ctx) {
    return saveInboxSenders((ctx.request.body || {}).senders);
  },

  /**
   * POST /api/invoice-inboxes/email (multipart): fields from, subject, text,
   * message_id, date and the attachments. 403 = sender not allowed, 400 = no
   * invoice attached: the service files the e-mail as refused. 5xx = retry.
   */
  async email(ctx) {
    const body = ctx.request.body || {};
    const files = uploadedFiles(ctx);
    try {
      ctx.body = await importEmail({
        from: body.from,
        subject: body.subject,
        text: body.text,
        messageId: body.message_id,
        date: body.date,
        files,
      });
    } finally {
      cleanup(files);
    }
  },
}));
