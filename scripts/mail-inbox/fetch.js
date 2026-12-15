#!/usr/bin/env node
'use strict';

/**
 * mail-inbox (issues/493): reads the shared mailbox factures@esstrapis.org by
 * IMAP and hands each e-mail to the tenant it was sent to, by its address:
 * factures+<tenant>@esstrapis.org (or factures-<tenant>@, when the provider
 * needs one alias per tenant). One process for all tenants, so only one
 * client ever moves messages in the mailbox.
 *
 * Each message is POSTed to http://127.0.0.1:<tenant port>/api/invoice-inboxes/email
 * (tenants.conf gives the port) with the tenant's own token, HMAC of its name
 * with MAIL_INBOX_SECRET (tenantToken; the tenant has it as MAIL_INBOX_TOKEN,
 * set by deploy/docker/mail-inbox-tokens.sh). Then:
 *   2xx                      → moved to «Importats»
 *   400 (no invoice attached),
 *   403 (sender not allowed),
 *   413, unknown tenant,
 *   marked as spam, too big,
 *   not one From address,
 *   sender not verified      → moved to «Rebutjats» (logged, no reply: the
 *                              sender may be forged)
 *   any other status (401 bad token, 404/405 a tenant without the route, 5xx),
 *   network error            → left in INBOX, tried again next round (logged
 *                              as an error: a misconfiguration must not file
 *                              real invoices as refused)
 *   a message that fails to read or check 3 rounds in a row → «Rebutjats»;
 *   one bad message never stops the others.
 *
 * Only the From address that was verified is sent to the tenant, never the
 * header text: a display name can hold another address.
 *
 * Runs as the `mail-inbox` service of deploy/docker (same image as the
 * backends, host network). Environment:
 *   INVOICE_HOST (IMAP server), INVOICE_IMAP_PORT (993), INVOICE_EMAIL (the
 *   mailbox address and IMAP user), INVOICE_EMAIL_PASSWORD, MAIL_INBOX_SECRET,
 *   MAIL_INBOX_TENANTS_CONF (/opt/app/tenants.conf),
 *   MAIL_INBOX_INTERVAL seconds between rounds (300), MAIL_INBOX_ONCE=1 = one round,
 *   MAIL_INBOX_MX the provider's receiving server, as in its Received header
 *   (mail-node.dondominio.com), MAIL_INBOX_VERIFY_SENDER=0 to skip the check.
 *
 * Sender check (senderVerified): the tenant trusts the From address (its users,
 * its listed senders), so From must be the real one: a DKIM signature or an SPF
 * pass aligned with the From domain (as DMARC defines it), checked here with
 * mailauth because DonDominio adds no Authentication-Results. SPF uses the IP
 * that delivered the message to MAIL_INBOX_MX, read from that server's own
 * Received header (the only one we can trust).
 */
const crypto = require('crypto');
const fs = require('fs');

const DONE_FOLDER = 'Importats';
const REFUSED_FOLDER = 'Rebutjats';
// smaller images are logos and signatures, not invoices
const MIN_IMAGE_BYTES = 20 * 1024;
const INVOICE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/i;
// bigger messages are refused before downloading them (the container has 256 MB)
const MAX_MESSAGE_BYTES = 30 * 1024 * 1024;
// rounds a message may fail to be read or checked before it is refused
const MAX_FAILURES = 3;

function log(message) {
  process.stdout.write(`${new Date().toISOString()} [mail-inbox] ${message}\n`);
}

function logError(message) {
  process.stderr.write(`${new Date().toISOString()} [mail-inbox] ERROR ${message}\n`);
}

/** tenants.conf: «<name> <port> <uploads>» per line → Map name → port. */
function readTenants(text) {
  const tenants = new Map();
  String(text || '')
    .split('\n')
    .forEach((line) => {
      const [name, port] = line.trim().split(/\s+/);
      if (!name || name.startsWith('#') || !/^\d+$/.test(port || '')) return;
      tenants.set(name.toLowerCase(), Number(port));
    });
  return tenants;
}

/** Every address the message was delivered to: envelope headers first, then To and Cc. */
function recipientAddresses(parsed) {
  const out = [];
  const headers = parsed.headers || new Map();
  ['delivered-to', 'x-original-to', 'envelope-to', 'x-envelope-to'].forEach((name) => {
    const value = headers.get(name);
    (Array.isArray(value) ? value : [value]).forEach((v) => {
      if (!v) return;
      const text = typeof v === 'string' ? v : v.text || '';
      (text.match(/[^\s<>"',;:]+@[^\s<>"',;:]+/g) || []).forEach((a) => out.push(a));
    });
  });
  ['to', 'cc'].forEach((name) => {
    const field = parsed[name];
    (Array.isArray(field) ? field : [field]).forEach((f) => {
      ((f && f.value) || []).forEach((a) => a.address && out.push(a.address));
    });
  });
  return out.map((a) => a.toLowerCase());
}

/**
 * The tenant of a message: factures+<tenant>@domain or factures-<tenant>@domain,
 * among the tenants of tenants.conf. null when none (or two different ones).
 */
function tenantOf(parsed, mailbox, tenants) {
  const [local, domain] = String(mailbox).toLowerCase().split('@');
  const found = new Set();
  recipientAddresses(parsed).forEach((address) => {
    const [user, host] = address.split('@');
    if (host !== domain) return;
    const match = user.match(new RegExp(`^${local.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[+-]([a-z0-9_]+)$`));
    if (match && tenants.has(match[1])) found.add(match[1]);
  });
  return found.size === 1 ? [...found][0] : null;
}

/**
 * Who delivered the message to our provider: the Received header written by
 * MAIL_INBOX_MX («from <helo> (<name> [<ip>]) ... by <mx>»), and the envelope
 * sender from Return-Path. Headers above it can be forged by anyone.
 */
function deliveryOf(source, mx) {
  const text = Buffer.isBuffer(source) ? source.toString('utf8', 0, Math.min(source.length, 200000)) : String(source);
  const head = text.split(/\r?\n\r?\n/)[0];
  const received = (head.match(/^Received:[^\n]*(?:\r?\n[ \t][^\n]*)*/gim) || []).map((h) => h.replace(/\s+/g, ' '));
  const ours = received.find((h) => h.toLowerCase().includes(`by ${String(mx).toLowerCase()} `));
  const sender = (head.match(/^Return-Path:\s*<([^>]*)>/im) || [])[1];
  if (!ours) return { sender };
  // «from <HELO> (<rdns> [<ip>]) by …»: the IP the server saw is the one in
  // the parentheses; a bracketed HELO («from [1.2.3.4]») is the sender's word
  const ip =
    (ours.match(/^Received: from \S+ \([^)]*?\[(?:IPv6:)?([0-9a-f.:]+)\][^)]*\)/i) || [])[1] ||
    (ours.match(/^Received: from \[(?:IPv6:)?([0-9a-f.:]+)\] by /i) || [])[1];
  const helo = (ours.match(/^Received: from (\S+)/i) || [])[1];
  return { ip, helo, sender };
}

/**
 * DKIM or SPF pass, aligned with the From domain. `authenticate` is mailauth's
 * (a parameter for the tests, with their own DNS resolver).
 */
async function senderVerified(source, { mx, authenticate, resolver } = {}) {
  const check = authenticate || require('mailauth').authenticate;
  const delivery = deliveryOf(source, mx || 'mail-node.dondominio.com');
  const result = await check(source, {
    ip: delivery.ip,
    helo: delivery.helo,
    sender: delivery.sender,
    mta: mx || 'mail-node.dondominio.com',
    trustReceived: false,
    ...(resolver ? { resolver } : {}),
  });
  // the From domain, and whether a checked domain is it or one of its sub/parent
  // domains (DMARC relaxed alignment, without the public suffix list: stricter)
  const fromDomain = String((result.dmarc && result.dmarc.domain) || '').toLowerCase();
  const aligned = (domain) => {
    const d = String(domain || '').toLowerCase();
    return Boolean(d && fromDomain && (d === fromDomain || d.endsWith(`.${fromDomain}`) || fromDomain.endsWith(`.${d}`)));
  };
  const dkimAligned = ((result.dkim && result.dkim.results) || []).some(
    (r) => r.status && r.status.result === 'pass' && (r.status.aligned || aligned(r.signingDomain))
  );
  const spfAligned = Boolean(result.spf && result.spf.status && result.spf.status.result === 'pass' && aligned(result.spf.domain));
  const dmarc = result.dmarc && result.dmarc.status && result.dmarc.status.result;
  if (dmarc === 'fail') return { ok: false, why: 'DMARC fail' };
  if (dkimAligned || spfAligned) return { ok: true, why: dkimAligned ? 'DKIM' : 'SPF' };
  const dkimResults = ((result.dkim && result.dkim.results) || []).map((r) => r.status && r.status.result);
  const dkim = ((result.dkim && result.dkim.results) || []).map((r) => `${r.signingDomain || '?'}=${r.status && r.status.result}`);
  const spf = result.spf && result.spf.status && result.spf.status.result;
  // DNS down: try again later rather than refuse a real invoice
  if (dkimResults.includes('temperror') || spf === 'temperror') {
    return { ok: null, why: `sender check: DNS temporary error (DKIM ${dkim.join(',')}, SPF ${spf})` };
  }
  return { ok: false, why: `sender not verified (DKIM ${dkim.join(',') || 'none'}, SPF ${spf || 'none'})` };
}

async function checkSender(source, env) {
  if (env.MAIL_INBOX_VERIFY_SENDER === '0') return { ok: true, why: 'not checked' };
  try {
    return await senderVerified(source, { mx: env.MAIL_INBOX_MX });
  } catch (error) {
    return { ok: null, why: `sender check failed: ${error.message}` };
  }
}

/** DMARC said the From is forged (Authentication-Results of the receiving server). */
function dmarcFailed(parsed) {
  const value = parsed.headers && parsed.headers.get('authentication-results');
  const text = (Array.isArray(value) ? value : [value]).map((v) => (typeof v === 'string' ? v : (v && v.text) || '')).join(' ');
  return /\bdmarc=fail\b/i.test(text);
}

/** The attachments that can be invoices: PDFs and photos big enough not to be a logo. */
function invoiceAttachments(parsed) {
  return (parsed.attachments || []).filter((a) => {
    const type = String(a.contentType || '').toLowerCase();
    const named = String(a.filename || '').toLowerCase();
    const isPdf = type === 'application/pdf' || named.endsWith('.pdf');
    if (!isPdf && !INVOICE_TYPES.test(type)) return false;
    if (!isPdf && (a.size || (a.content && a.content.length) || 0) < MIN_IMAGE_BYTES) return false;
    // an image shown inside the body (cid:) is part of the message, not an attachment
    if (!isPdf && a.contentDisposition === 'inline' && a.related) return false;
    return true;
  });
}

/** The token tenant <name> expects (same derivation as deploy/docker/mail-inbox-tokens.sh). */
function tenantToken(secret, tenant) {
  return crypto.createHmac('sha256', secret).update(`esstrapis-mail-inbox:${tenant}`).digest('base64url');
}

/**
 * The provider's antispam said spam (DonDominio adds «X-Spam-Status: No
 * (-1.0/5.0)» to every message; what it is sure of goes to its Spam folder,
 * which is never read).
 */
function markedAsSpam(parsed) {
  const header = (name) => {
    const value = parsed.headers && parsed.headers.get(name);
    return (Array.isArray(value) ? value : [value]).map((v) => (typeof v === 'string' ? v : (v && v.text) || '')).join(' ');
  };
  return /^\s*yes\b/i.test(header('x-spam-status')) || /^\s*yes\b/i.test(header('x-spam-flag'));
}

function folderFor(status) {
  if (status >= 200 && status < 300) return DONE_FOLDER;
  // the e-mail itself is wrong: a sender not allowed, nothing attached, too big
  if (status === 400 || status === 403 || status === 413) return REFUSED_FOLDER;
  return null; // retry: the tenant is down or misconfigured, not the e-mail
}

/** The one From address of the message, lower case; null when there are none or several. */
function fromAddress(parsed) {
  const list = (parsed && parsed.from && parsed.from.value) || [];
  if (list.length !== 1 || !list[0].address || (list[0].group && list[0].group.length)) return null;
  return String(list[0].address).trim().toLowerCase();
}

async function postToTenant(port, token, parsed, attachments, from) {
  const form = new FormData();
  form.append('from', from);
  form.append('subject', parsed.subject || '');
  form.append('text', parsed.text || '');
  form.append('message_id', parsed.messageId || '');
  form.append('date', parsed.date ? parsed.date.toISOString() : '');
  attachments.forEach((a, i) => {
    const name = a.filename || (a.contentType === 'application/pdf' ? `factura-${i + 1}.pdf` : `factura-${i + 1}`);
    form.append('files', new Blob([a.content], { type: a.contentType }), name);
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/invoice-inboxes/email`, {
    method: 'POST',
    headers: { 'x-mail-inbox-token': token },
    body: form,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  let detail = '';
  try {
    const json = await response.json();
    detail = (json && json.error && json.error.message) || JSON.stringify(json);
  } catch {
    // no JSON body
  }
  return { status: response.status, detail };
}

async function ensureFolders(client) {
  const existing = new Set((await client.list()).map((box) => box.path));
  for (const folder of [DONE_FOLDER, REFUSED_FOLDER]) {
    if (!existing.has(folder)) await client.mailboxCreate(folder);
  }
}

/**
 * Where one message goes: { folder, why, tenant } (folder null = retry).
 * deps: { env, tenants, mailbox, parse, check, post } (the IMAP-free part, tested).
 */
async function decide(source, deps) {
  const { env, tenants, mailbox } = deps;
  const parsed = await deps.parse(source);
  const from = fromAddress(parsed);
  const tenant = tenantOf(parsed, mailbox, tenants);
  const out = (folder, why) => ({ folder, why, tenant, from: from || (parsed.from && parsed.from.text) || '?' });
  if (!tenant) return out(REFUSED_FOLDER, 'no tenant in the address');
  if (!from) return out(REFUSED_FOLDER, 'not exactly one From address');
  if (dmarcFailed(parsed)) return out(REFUSED_FOLDER, 'DMARC fail');
  if (markedAsSpam(parsed)) return out(REFUSED_FOLDER, 'marked as spam');
  const verified = await deps.check(source, env);
  // a DNS failure (ok: null) is retried next round, a forged sender refused
  if (!verified.ok) return out(verified.ok === null ? null : REFUSED_FOLDER, verified.why);
  try {
    const result = await deps.post(tenants.get(tenant), tenantToken(env.MAIL_INBOX_SECRET, tenant), parsed, invoiceAttachments(parsed), from);
    const folder = folderFor(result.status);
    return out(folder, `${result.status} ${String(result.detail).slice(0, 200)}`);
  } catch (error) {
    return out(null, `error ${error.message}`);
  }
}

/**
 * Every message of INBOX, each on its own: an error reading or checking one is
 * logged and counted (deps.failures, uid → rounds failed), and after
 * MAX_FAILURES rounds it is refused, so one bad message never blocks the rest.
 * client: an ImapFlow (search, fetchOne, messageMove).
 */
async function processInbox(client, deps) {
  const failures = deps.failures || new Map();
  const uids = (await client.search({ all: true }, { uid: true })) || [];
  for (const uid of uids) {
    let outcome;
    try {
      const meta = await client.fetchOne(String(uid), { size: true }, { uid: true });
      if (meta && meta.size > MAX_MESSAGE_BYTES) {
        outcome = { folder: REFUSED_FOLDER, why: `too big (${meta.size} bytes)` };
      } else {
        const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!message || !message.source) continue;
        outcome = await decide(message.source, deps);
      }
      failures.delete(uid);
    } catch (error) {
      const count = (failures.get(uid) || 0) + 1;
      failures.set(uid, count);
      outcome = { folder: count >= MAX_FAILURES ? REFUSED_FOLDER : null, why: `failed ${count}/${MAX_FAILURES}: ${error.message}` };
    }
    const line = `uid ${uid} from ${outcome.from || '?'} → ${outcome.tenant || '-'}: ${outcome.why} → ${outcome.folder || 'retry'}`;
    (outcome.folder ? log : logError)(line);
    if (!outcome.folder) continue;
    try {
      await client.messageMove(String(uid), outcome.folder, { uid: true });
      failures.delete(uid);
    } catch (error) {
      logError(`uid ${uid}: could not move to ${outcome.folder}: ${error.message}`);
    }
  }
}

const roundFailures = new Map();

async function round(env) {
  const { ImapFlow } = require('imapflow');
  const { simpleParser } = require('mailparser');
  const tenants = readTenants(fs.readFileSync(env.MAIL_INBOX_TENANTS_CONF || '/opt/app/tenants.conf', 'utf8'));
  const client = new ImapFlow({
    host: env.INVOICE_HOST,
    port: Number(env.INVOICE_IMAP_PORT || 993),
    secure: true,
    auth: { user: env.INVOICE_EMAIL, pass: env.INVOICE_EMAIL_PASSWORD },
    logger: false,
  });
  await client.connect();
  try {
    await ensureFolders(client);
    const lock = await client.getMailboxLock('INBOX');
    try {
      await processInbox(client, {
        env,
        tenants,
        mailbox: env.INVOICE_EMAIL,
        parse: simpleParser,
        check: checkSender,
        post: postToTenant,
        failures: roundFailures,
      });
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

async function main(env = process.env) {
  const missing = ['INVOICE_HOST', 'INVOICE_EMAIL', 'INVOICE_EMAIL_PASSWORD', 'MAIL_INBOX_SECRET'].filter(
    (name) => !env[name]
  );
  if (missing.length) {
    log(`missing ${missing.join(', ')}: not started`);
    process.exit(1);
  }
  const interval = Math.max(60, Number(env.MAIL_INBOX_INTERVAL || 300)) * 1000;
  for (;;) {
    try {
      await round(env);
    } catch (error) {
      log(`round failed: ${error.message}`);
    }
    if (env.MAIL_INBOX_ONCE === '1') return;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

if (require.main === module) main();

module.exports = {
  tenantToken,
  readTenants,
  recipientAddresses,
  tenantOf,
  dmarcFailed,
  markedAsSpam,
  deliveryOf,
  senderVerified,
  invoiceAttachments,
  folderFor,
  fromAddress,
  decide,
  processInbox,
  MAX_MESSAGE_BYTES,
  MAX_FAILURES,
};
