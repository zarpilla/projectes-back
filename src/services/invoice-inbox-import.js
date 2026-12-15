'use strict';
/* global strapi */

/**
 * Received invoices sent by e-mail (issues/493).
 *
 * The mail-inbox service (scripts/mail-inbox) reads factures@esstrapis.org and
 * posts each e-mail to the tenant it was addressed to (factures+<tenant>@).
 * Here, in the tenant:
 *
 * - the sender must be one of the tenant's users (not blocked) or be listed in
 *   «Remitents de la bústia de factures» (`me.invoice_inbox_senders`: one
 *   address or `@domain` per line); otherwise the e-mail is refused;
 * - every invoice attachment becomes one item of the inbox
 *   (api::invoice-inbox), not a received invoice: nothing reaches Tresoreria,
 *   VAT or the projects until someone reviews it and creates the invoice;
 * - the file goes through the invoice parser when the tenant has it
 *   configured; the vendor is matched by NIF, then by name, as the form does;
 * - a line `projecte: 2026-001` in the body suggests the project (the code in
 *   brackets of a numbered project, or its whole name);
 * - a line `tipus: dieta` / `tipus: despesa` suggests what to make of it
 *   (default: a received invoice); a diet is for the user who sent it;
 * - the same e-mail sent twice (same Message-ID and file) is imported once.
 */
const crypto = require('crypto');
const fs = require('fs');
const { errors } = require('@strapi/utils');
const { parseInvoiceFile } = require('./invoice-parser-proxy');
const { getMe } = require('./me-settings');

const INBOX = 'api::invoice-inbox.invoice-inbox';
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 10;
const BODY_CHARS = 5000;

const INVOICE_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/heic': 'image',
  'image/heif': 'image',
};
const EXTENSIONS = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };

/** «Name <a@b.cat>» or «a@b.cat» → «a@b.cat», lower case; '' when there is none. */
function emailAddress(value) {
  const text = String(value || '');
  const angle = text.match(/<([^<>\s]+@[^<>\s]+)>/);
  const bare = angle ? angle[1] : (text.match(/[^\s<>"',;:]+@[^\s<>"',;:]+/) || [])[0];
  return (bare || '').trim().toLowerCase();
}

/** `me.invoice_inbox_senders`: addresses and `@domain`s, one per line (commas too). */
function senderList(text) {
  return String(text || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s.includes('@'));
}

function listedSender(address, list) {
  const domain = address.slice(address.lastIndexOf('@'));
  return list.some((entry) => (entry.startsWith('@') ? entry === domain : entry === address));
}

/** The tenant's user with this address (not blocked), or null. */
async function senderUser(address) {
  if (!address) return null;
  const users = await strapi.db.query('plugin::users-permissions.user').findMany({
    where: { email: { $eqi: address }, blocked: { $ne: true } },
    select: ['id'],
    limit: 1,
  });
  return users[0] || null;
}

async function senderAllowed(address, me) {
  if (!address) return false;
  if (listedSender(address, senderList(me && me.invoice_inbox_senders))) return true;
  return Boolean(await senderUser(address));
}

const KINDS = { factura: 'invoice', despesa: 'expense', dieta: 'diet', diet: 'diet', expense: 'expense', invoice: 'invoice' };

/** «tipus: dieta» (or despesa, factura) in the body → diet / expense / invoice. */
function kindFromText(text) {
  const match = String(text || '').match(/^[ \t>]*tipus[ \t]*[:=][ \t]*([a-zà-ú]+)/im);
  return (match && KINDS[match[1].toLowerCase()]) || 'invoice';
}

/** «projecte: 2026-001» (or «projecte=…», any case) in the body → «2026-001». */
function projectCodeFromText(text) {
  const match = String(text || '').match(/^[ \t>]*projecte[ \t]*[:=][ \t]*(.+?)[ \t]*$/im);
  return match ? match[1].replace(/^\[|\]$/g, '').trim() : '';
}

/** A numbered project is named «[2026-001] Nom»: by its code, else by its whole name. */
async function findProjectByCode(code) {
  if (!code) return null;
  const query = strapi.db.query('api::project.project');
  const byCode = await query.findMany({
    where: { name: { $startsWithi: `[${code}]` } },
    select: ['id', 'name'],
    limit: 2,
  });
  if (byCode.length === 1) return byCode[0];
  const byName = await query.findMany({ where: { name: { $eqi: code } }, select: ['id', 'name'], limit: 2 });
  return byName.length === 1 ? byName[0] : null;
}

// Same matching as the form (projectes-front src/service/parsedInvoice.js).
const compact = (value) =>
  String(value || '')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase();
const withoutCountry = (id) => (/^[A-Z]{2}/.test(id) && id.length >= 10 ? id.slice(2) : id);

function taxIdsMatch(a, b) {
  const x = compact(a);
  const y = compact(b);
  if (!x || !y) return false;
  return x === y || withoutCountry(x) === y || x === withoutCountry(y);
}

function matchVendorContact(contacts, parsed) {
  if (!parsed) return null;
  if (compact(parsed.vendor_tax_id)) {
    const byId = contacts.find((c) => taxIdsMatch(c.nif, parsed.vendor_tax_id));
    if (byId) return byId;
  }
  const wanted = String(parsed.vendor_name || '').trim().toLowerCase();
  if (!wanted) return null;
  return contacts.find((c) => c.name && c.name.toLowerCase().includes(wanted)) || null;
}

/** The type of an attachment by its MIME type, else by its extension; null = not an invoice file. */
function invoiceFileType(file) {
  const declared = String(file.mimetype || '').toLowerCase();
  if (INVOICE_TYPES[declared]) return { kind: INVOICE_TYPES[declared], mimetype: declared };
  const ext = String(file.originalFilename || '').toLowerCase().split('.').pop();
  const byExt = EXTENSIONS[ext];
  return byExt ? { kind: INVOICE_TYPES[byExt], mimetype: byExt } : null;
}

function messageRef(messageId, file) {
  return crypto
    .createHash('sha256')
    .update(`${messageId}\n${file.originalFilename || ''}\n${file.size || 0}`)
    .digest('hex');
}

function refused(message) {
  return new errors.ForbiddenError(message);
}

/**
 * @param {object} email { from, subject, text, messageId, date, files: formidable files }
 * @returns {{ created: number[], duplicates: number[], project: object|null }}
 */
async function importEmail(email) {
  const me = await getMe();
  const from = emailAddress(email.from);
  if (!(await senderAllowed(from, me))) {
    throw refused(`Remitent no autoritzat: ${from || '(cap)'}`);
  }

  const user = await senderUser(from);
  const kind = kindFromText(email.text);
  const files = (email.files || [])
    .map((file) => ({ file, type: invoiceFileType(file) }))
    .filter(({ file, type }) => type && file.filepath && file.size > 0 && file.size <= MAX_FILE_BYTES)
    .slice(0, MAX_FILES);
  if (!files.length) throw new errors.ValidationError('El correu no porta cap factura adjunta (PDF o imatge)');

  const messageId = String(email.messageId || '').trim() || crypto.randomUUID();
  const projectCode = projectCodeFromText(email.text);
  const project = await findProjectByCode(projectCode);
  const contacts = await strapi.db.query('api::contact.contact').findMany({ select: ['id', 'name', 'nif'] });
  const receivedAt = email.date && !isNaN(new Date(email.date)) ? new Date(email.date) : new Date();

  const created = [];
  const duplicates = [];
  for (const { file, type } of files) {
    const ref = messageRef(messageId, file);
    const existing = await strapi.db.query(INBOX).findOne({ where: { message_ref: ref }, select: ['id'] });
    if (existing) {
      duplicates.push(existing.id);
      continue;
    }

    const fileName = file.originalFilename || (type.kind === 'pdf' ? 'factura.pdf' : 'factura');
    let parsed = null;
    let parseError = null;
    try {
      parsed = await parseInvoiceFile(fs.readFileSync(file.filepath), { filename: fileName, contentType: type.mimetype, me });
      if (parsed && parsed.data && !parsed.vendor_name) parsed = parsed.data;
    } catch (error) {
      parseError = error.notConfigured
        ? 'El lector de factures no està configurat'
        : `No s'ha pogut llegir la factura: ${String(error.message || error).slice(0, 200)}`;
      strapi.log.warn(`[invoice-inbox] parser failed for ${fileName}: ${error.message}`);
    }

    const [stored] = await strapi
      .plugin('upload')
      .service('upload')
      .upload({
        data: { fileInfo: { name: fileName } },
        files: { ...file, mimetype: type.mimetype },
      });

    const contact = matchVendorContact(contacts, parsed);
    const item = await strapi.db.query(INBOX).create({
      data: {
        state: 'pending',
        kind,
        message_ref: ref,
        from_email: from,
        sender_user_id: user ? user.id : null,
        subject: String(email.subject || '').slice(0, 250),
        body_text: String(email.text || '').slice(0, BODY_CHARS),
        received_at: receivedAt,
        file_name: fileName.slice(0, 250),
        file: stored ? stored.id : null,
        parsed,
        parse_error: parseError,
        project_code: projectCode ? projectCode.slice(0, 250) : null,
        contact: contact ? contact.id : null,
        project: project ? project.id : null,
      },
    });
    created.push(item.id);
  }

  strapi.log.info(
    `[invoice-inbox] ${from}: ${created.length} new, ${duplicates.length} already in the inbox` +
      (projectCode ? `, project «${projectCode}» ${project ? `→ ${project.id}` : 'not found'}` : '')
  );
  return { created, duplicates, project: project ? { id: project.id, name: project.name } : null };
}

/**
 * «Torna a llegir»: the parser again on a pending item's file (it was down,
 * or the key was missing), and the vendor matched again.
 */
async function reparseItem(id) {
  const item = await strapi.db.query(INBOX).findOne({ where: { id }, populate: { file: true } });
  if (!item) throw new errors.NotFoundError('No existeix');
  if (item.state !== 'pending') throw new errors.ValidationError('Només es poden tornar a llegir les pendents');
  if (!item.file || !item.file.url || /^https?:/.test(item.file.url)) {
    throw new errors.ValidationError('El fitxer no és al servidor');
  }
  const path = require('path');
  const filePath = path.join(strapi.dirs.static.public, item.file.url);
  let parsed = null;
  let parseError = null;
  try {
    parsed = await parseInvoiceFile(fs.readFileSync(filePath), {
      filename: item.file_name || item.file.name,
      contentType: item.file.mime,
    });
    if (parsed && parsed.data && !parsed.vendor_name) parsed = parsed.data;
  } catch (error) {
    parseError = error.notConfigured
      ? 'El lector de factures no està configurat'
      : `No s'ha pogut llegir la factura: ${String(error.message || error).slice(0, 200)}`;
  }
  const contacts = parsed ? await strapi.db.query('api::contact.contact').findMany({ select: ['id', 'name', 'nif'] }) : [];
  const contact = matchVendorContact(contacts, parsed);
  const updated = await strapi.db.query(INBOX).update({
    where: { id },
    data: { parsed, parse_error: parseError, contact: contact ? contact.id : null },
    populate: { file: true, contact: true, project: true },
  });
  // the entity layer skips the private fields; db.query does not
  if (updated) delete updated.message_ref;
  return updated;
}

/**
 * The inbox's address and senders for the screen. The tenant knows its name
 * from MAIL_INBOX_TENANT (mail-inbox-tokens.sh writes it with the token).
 */
async function inboxSettings() {
  const tenant = String(process.env.MAIL_INBOX_TENANT || '').trim();
  const [local, domain] = String(process.env.MAIL_INBOX_ADDRESS || 'factures@esstrapis.org').split('@');
  const me = await getMe();
  return {
    enabled: Boolean(tenant && (process.env.MAIL_INBOX_TOKEN || '').trim()),
    address: tenant ? `${local}+${tenant}@${domain}` : null,
    senders: (me && me.invoice_inbox_senders) || '',
  };
}

/** Keeps the valid lines only (an address or @domain), one per line. */
async function saveInboxSenders(text) {
  const senders = [...new Set(senderList(text))].join('\n');
  const me = await getMe();
  if (!me) throw new errors.NotFoundError('No hi ha configuració');
  await strapi.documents('api::me.me').update({ documentId: me.documentId, data: { invoice_inbox_senders: senders } });
  return inboxSettings();
}

module.exports = {
  importEmail,
  inboxSettings,
  saveInboxSenders,
  reparseItem,
  emailAddress,
  senderList,
  listedSender,
  senderAllowed,
  senderUser,
  kindFromText,
  projectCodeFromText,
  findProjectByCode,
  matchVendorContact,
  invoiceFileType,
};
