/**
 * issues/493 (2026-12-15): the mail-inbox service reads factures@esstrapis.org
 * (DonDominio, plus addressing confirmed: a test to factures+prova@ arrived
 * with «Delivered-To: factures+prova@esstrapis.org») and hands each e-mail to
 * its tenant.
 *
 * Guards: the tenant comes from the factures+<t>@ / factures-<t>@ address and
 * must be in tenants.conf; logos and signatures are not sent as invoices; the
 * per-tenant token is the same as deploy/docker/mail-inbox-tokens.sh derives;
 * 4xx answers are filed as refused, 5xx are retried.
 */
const { execFileSync } = require('child_process');
const { simpleParser } = require('mailparser');
const fetcher = require('../scripts/mail-inbox/fetch');

const TENANTS = fetcher.readTenants('# comment\nwebcoop 1339 /var/www/x/uploads\nsaio 1370 /var/www/y/uploads\n\nbad line\n');

function message({ to = 'factures+saio@esstrapis.org', delivered = to, headers = '', attachments = [] } = {}) {
  const boundary = 'b1';
  const parts = [
    `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nprojecte: 2026-001\r\n`,
    ...attachments.map(
      (a) =>
        `--${boundary}\r\nContent-Type: ${a.type}; name="${a.name}"\r\nContent-Disposition: ${a.disposition || 'attachment'}; filename="${a.name}"\r\n` +
        `${a.cid ? `Content-ID: <${a.cid}>\r\n` : ''}Content-Transfer-Encoding: base64\r\n\r\n${Buffer.alloc(a.bytes, 7).toString('base64')}\r\n`
    ),
  ];
  return simpleParser(
    `Delivered-To: ${delivered}\r\n${headers}From: Jordi <jordi@webcoop.cat>\r\nTo: "${to}" <${to}>\r\nSubject: prova\r\n` +
      `Message-ID: <m1@webcoop.cat>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
      `${parts.join('')}--${boundary}--\r\n`
  );
}

test('tenants.conf gives name → port and skips comments and bad lines', () => {
  expect([...TENANTS.entries()]).toEqual([
    ['webcoop', 1339],
    ['saio', 1370],
  ]);
});

describe('tenantOf', () => {
  test('plus address, as DonDominio delivers it', async () => {
    expect(fetcher.tenantOf(await message(), 'factures@esstrapis.org', TENANTS)).toBe('saio');
  });

  test('one alias per tenant (factures-<t>@) works too', async () => {
    const parsed = await message({ to: 'factures-webcoop@esstrapis.org' });
    expect(fetcher.tenantOf(parsed, 'factures@esstrapis.org', TENANTS)).toBe('webcoop');
  });

  test('a tenant not in tenants.conf, another domain or no tag → none', async () => {
    expect(fetcher.tenantOf(await message({ to: 'factures+prova@esstrapis.org' }), 'factures@esstrapis.org', TENANTS)).toBe(null);
    expect(fetcher.tenantOf(await message({ to: 'factures+saio@altre.org' }), 'factures@esstrapis.org', TENANTS)).toBe(null);
    expect(fetcher.tenantOf(await message({ to: 'factures@esstrapis.org' }), 'factures@esstrapis.org', TENANTS)).toBe(null);
  });

  test('sent to two tenants at once → none (never to both)', async () => {
    const parsed = await message({ to: 'factures+saio@esstrapis.org', delivered: 'factures+webcoop@esstrapis.org' });
    expect(fetcher.tenantOf(parsed, 'factures@esstrapis.org', TENANTS)).toBe(null);
  });
});

test('only PDFs and real photos are sent, not logos or inline images', async () => {
  const parsed = await message({
    attachments: [
      { name: 'factura.pdf', type: 'application/pdf', bytes: 3000 },
      { name: 'foto.jpg', type: 'image/jpeg', bytes: 60000 },
      { name: 'logo.png', type: 'image/png', bytes: 4000 },
      // iPhone Mail sends photos inline, in multipart/mixed: still an invoice
      { name: 'ios.jpg', type: 'image/jpeg', bytes: 60000, disposition: 'inline', cid: 'ios' },
      { name: 'full.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: 3000 },
    ],
  });
  expect(fetcher.invoiceAttachments(parsed).map((a) => a.filename)).toEqual(['factura.pdf', 'foto.jpg', 'ios.jpg']);
});

test('an image of the HTML body (multipart/related, e.g. a signature) is not sent', async () => {
  const image = Buffer.alloc(60000, 7).toString('base64');
  const parsed = await simpleParser(
    'From: a@b.cat\r\nTo: factures+saio@esstrapis.org\r\nMIME-Version: 1.0\r\n' +
      'Content-Type: multipart/related; boundary="r"\r\n\r\n' +
      '--r\r\nContent-Type: text/html\r\n\r\n<p>Hola</p><img src="cid:firma">\r\n' +
      `--r\r\nContent-Type: image/png\r\nContent-Disposition: inline; filename="firma.png"\r\nContent-ID: <firma>\r\nContent-Transfer-Encoding: base64\r\n\r\n${image}\r\n` +
      '--r--\r\n'
  );
  expect(parsed.attachments).toHaveLength(1);
  expect(fetcher.invoiceAttachments(parsed)).toEqual([]);
});

test('DMARC fail in Authentication-Results is detected', async () => {
  const failed = await message({ headers: 'Authentication-Results: mx.example; dmarc=fail (p=reject) header.from=x.com\r\n' });
  expect(fetcher.dmarcFailed(failed)).toBe(true);
  expect(fetcher.dmarcFailed(await message())).toBe(false);
});

test('2xx imported, 4xx refused, 5xx retried', () => {
  expect(fetcher.folderFor(200)).toBe('Importats');
  expect(fetcher.folderFor(403)).toBe('Rebutjats');
  expect(fetcher.folderFor(400)).toBe('Rebutjats');
  expect(fetcher.folderFor(502)).toBe(null);
});

test('tenant token = the one mail-inbox-tokens.sh writes (same HMAC in Python)', () => {
  const master = 'm'.repeat(64);
  const python = execFileSync(
    'python3',
    [
      '-c',
      'import base64,hashlib,hmac,os;print(base64.urlsafe_b64encode(hmac.new(os.environ["MASTER"].encode(),("esstrapis-mail-inbox:"+os.environ["TENANT"]).encode(),hashlib.sha256).digest()).decode().rstrip("="))',
    ],
    { env: { ...process.env, MASTER: master, TENANT: 'saio' } }
  )
    .toString()
    .trim();
  expect(fetcher.tenantToken(master, 'saio')).toBe(python);
  expect(fetcher.tenantToken(master, 'saio')).not.toBe(fetcher.tenantToken(master, 'webcoop'));
});

test('what the provider marks as spam is refused, the rest is not', async () => {
  expect(fetcher.markedAsSpam(await message({ headers: 'X-Spam-Status: Yes (7.2/5.0)\r\n' }))).toBe(true);
  expect(fetcher.markedAsSpam(await message({ headers: 'X-Spam-Flag: YES\r\n' }))).toBe(true);
  // as DonDominio marks the test e-mail of 2026-12-15
  expect(fetcher.markedAsSpam(await message({ headers: 'X-Spam-Status: No (-1.0/5.0)\r\n' }))).toBe(false);
  expect(fetcher.markedAsSpam(await message())).toBe(false);
});
