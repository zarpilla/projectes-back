/**
 * issues/493 (2026-12-15): the tenant trusts the From address of an invoice
 * e-mail (its users and listed senders), and DonDominio adds no
 * Authentication-Results, so the mail-inbox service checks it itself with
 * mailauth: a DKIM signature or an SPF pass aligned with the From domain.
 * The DNS is faked here: one DKIM key for coop.cat, nothing else.
 */
const crypto = require('crypto');
const { dkimSign } = require('mailauth');
const { senderVerified, deliveryOf } = require('../scripts/mail-inbox/fetch');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const DKIM_TXT = `v=DKIM1; k=rsa; p=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;

function notFound(name) {
  const error = new Error(`queryTxt ENOTFOUND ${name}`);
  error.code = 'ENOTFOUND';
  return error;
}

const resolver = async (name, type) => {
  if (type === 'TXT' && name === 's1._domainkey.coop.cat') return [[DKIM_TXT]];
  throw notFound(name);
};

const RECEIVED =
  'Received: from mail.coop.cat (mail.coop.cat [203.0.113.5])\r\n' +
  '\tby mail-node.dondominio.com (Postfix) with ESMTPS id 1A99C4061D\r\n' +
  '\tfor <factures+saio@esstrapis.org>; Tue, 15 Dec 2026 18:41:40 +0100 (CET)\r\n';

function message(from = 'Anna <anna@coop.cat>', body = 'projecte: 2026-001\r\n') {
  return (
    `From: ${from}\r\nTo: factures+saio@esstrapis.org\r\nSubject: factura\r\n` +
    'Date: Tue, 15 Dec 2026 17:41:34 +0000\r\nMessage-ID: <m1@coop.cat>\r\nMIME-Version: 1.0\r\n' +
    `Content-Type: text/plain; charset=utf-8\r\n\r\n${body}`
  );
}

async function signed(text, signingDomain = 'coop.cat') {
  const { signatures } = await dkimSign(text, {
    signatureData: [{ signingDomain, selector: 's1', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) }],
  });
  return Buffer.from(`Return-Path: <anna@coop.cat>\r\n${RECEIVED}${signatures}${text}`);
}

test('the delivering IP and HELO come from our provider own Received header', () => {
  const forged = 'Received: from evil (evil [198.51.100.1]) by mail.evil.com\r\n';
  expect(deliveryOf(`Return-Path: <a@coop.cat>\r\n${RECEIVED}${forged}\r\nbody`, 'mail-node.dondominio.com')).toEqual({
    ip: '203.0.113.5',
    helo: 'mail.coop.cat',
    sender: 'a@coop.cat',
  });
  expect(deliveryOf('Subject: x\r\n\r\nbody', 'mail-node.dondominio.com')).toEqual({ sender: undefined });
});

test('signed by the From domain: verified by DKIM', async () => {
  await expect(senderVerified(await signed(message()), { resolver })).resolves.toEqual({ ok: true, why: 'DKIM' });
});

test('From of another domain than the signature: refused', async () => {
  const result = await senderVerified(await signed(message('Anna <anna@coop2.cat>')), { resolver });
  expect(result.ok).toBe(false);
  expect(result.why).toMatch(/sender not verified/);
});

test('changed after signing (another invoice attached, say): refused', async () => {
  const original = await signed(message());
  const tampered = Buffer.from(original.toString().replace('projecte: 2026-001', 'projecte: 2026-999'));
  const result = await senderVerified(tampered, { resolver });
  expect(result.ok).toBe(false);
  expect(result.why).toMatch(/DKIM coop.cat=(fail|neutral)/);
});

test('no signature and no SPF: refused', async () => {
  const unsigned = Buffer.from(`Return-Path: <anna@coop.cat>\r\n${RECEIVED}${message()}`);
  await expect(senderVerified(unsigned, { resolver })).resolves.toMatchObject({ ok: false });
});

test('SPF pass of the From domain is enough without DKIM', async () => {
  const spfResolver = async (name, type) => {
    if (type === 'TXT' && name === 'coop.cat') return [['v=spf1 ip4:203.0.113.5 -all']];
    throw notFound(name);
  };
  const unsigned = Buffer.from(`Return-Path: <anna@coop.cat>\r\n${RECEIVED}${message()}`);
  await expect(senderVerified(unsigned, { resolver: spfResolver })).resolves.toEqual({ ok: true, why: 'SPF' });
});

test('DNS down: retried later, not refused', async () => {
  const down = async (name) => {
    const error = new Error(`queryTxt ESERVFAIL ${name}`);
    error.code = 'ESERVFAIL';
    throw error;
  };
  const result = await senderVerified(await signed(message()), { resolver: down });
  expect(result.ok).toBe(null);
});
