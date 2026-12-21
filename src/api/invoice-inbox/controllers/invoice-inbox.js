'use strict';
/* global strapi */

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
const notifications = require('../../../services/notifications');
const { numericId } = require('../../../middlewares/v3-compat');
const { appPermissionsOf } = require('../../../services/app-permissions');

const UID = 'api::invoice-inbox.invoice-inbox';
const USER = 'plugin::users-permissions.user';
// who can open the Safata (full access, as the received invoices)
const REVIEWERS = ['projects', 'admin'];

/** The person an item is assigned to, from what the screen sends: a user id or null. */
function assigneeOf(value) {
  if (value === null || value === '' || value === 0 || value === '0') return null;
  const id = Number(value && typeof value === 'object' ? value.id : value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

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

  /**
   * PUT /api/invoice-inboxes/:id. «Assignada a» (`assigned_user_id`, issues/462):
   * the person who has to review it gets it on her red counter (Despeses and
   * the Safata button); whoever saves an item has seen it.
   */
  async update(ctx) {
    const body = ctx.request.body || {};
    const payload = body.data && typeof body.data === 'object' ? body.data : body;
    const id = Number(numericId(ctx));
    const actor = ctx.state.user ? ctx.state.user.id : null;
    let before = null;
    if ('assigned_user_id' in payload) {
      const assignee = assigneeOf(payload.assigned_user_id);
      if (assignee === undefined) return ctx.badRequest('Persona desconeguda');
      if (assignee) {
        const user = await strapi.db.query(USER).findOne({ where: { id: assignee }, select: ['id', 'blocked'] });
        if (!user || user.blocked) return ctx.badRequest('Persona desconeguda');
        // only someone who can open the Safata: she could never clear it otherwise
        const permissions = await appPermissionsOf(assignee);
        if (!REVIEWERS.some((p) => permissions.includes(p))) {
          return ctx.badRequest('Aquesta persona no pot revisar la safata de factures');
        }
      }
      payload.assigned_user_id = assignee;
      if (!body.data) ctx.request.body = { data: payload };
      before = Number.isInteger(id)
        ? await strapi.db.query(UID).findOne({ where: { id }, select: ['id', 'assigned_user_id', 'from_email', 'subject', 'file_name', 'state'] })
        : null;
    }
    const res = await super.update(ctx);
    if (before && payload.assigned_user_id !== (before.assigned_user_id || null)) {
      if (before.assigned_user_id) await notifications.clear('inbox', before.id, before.assigned_user_id);
      if (payload.assigned_user_id && (!payload.state || payload.state === 'pending') && before.state === 'pending') {
        await notifications.notify('inbox', before.id, [payload.assigned_user_id], {
          actor,
          event: 'assigned',
          text: [before.subject || before.file_name, before.from_email].filter(Boolean).join(' · '),
        });
      }
    }
    if (actor && Number.isInteger(id)) await notifications.clear('inbox', id, actor);
    return res;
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
