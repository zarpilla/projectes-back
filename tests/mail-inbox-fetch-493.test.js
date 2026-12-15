/**
 * issues/493 (2026-12-15): the mail-inbox service reads factures@esstrapis.org
 * (DonDominio, plus addressing confirmed: a test to factures+prova@ arrived
 * with «Delivered-To: factures+prova@esstrapis.org») and hands each e-mail to
 * its tenant.
 *
 * Guards: the tenant comes from the factures+<t>@ / factures-<t>@ address and
 * must be in tenants.conf; logos and signatures are not sent as invoices; the
 * per-tenant token is the same as deploy/docker/mail-inbox-tokens.sh derives;
 * 400/403/413 answers are filed as refused, any other error is retried; only
 * the verified From address is sent; one bad message never blocks the rest.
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

test('2xx imported; 400/403/413 refused; the rest (a misconfigured tenant) retried', () => {
  expect(fetcher.folderFor(200)).toBe('Importats');
  expect(fetcher.folderFor(403)).toBe('Rebutjats');
  expect(fetcher.folderFor(400)).toBe('Rebutjats');
  expect(fetcher.folderFor(413)).toBe('Rebutjats');
  expect(fetcher.folderFor(502)).toBe(null);
  // review of 2026-12-16: a wrong token or a tenant pinned to an image without
  // the route filed real invoices as refused, silently
  expect(fetcher.folderFor(401)).toBe(null);
  expect(fetcher.folderFor(404)).toBe(null);
  expect(fetcher.folderFor(405)).toBe(null);
});

// Review of 2026-12-16: the tenant got the From header text and took the first
// «<…>» in it, so «"Boss <boss@victim.cat>" <x@evil.com>», DKIM-signed by
// evil.com, passed the check here and was boss@victim.cat there.
describe('only the verified From address reaches the tenant', () => {
  const raw = (from) =>
    `Delivered-To: factures+saio@esstrapis.org\r\nFrom: ${from}\r\nTo: factures+saio@esstrapis.org\r\nSubject: f\r\n` +
    'Message-ID: <m1@evil.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="b1"\r\n\r\n' +
    `--b1\r\nContent-Type: application/pdf; name="f.pdf"\r\nContent-Disposition: attachment; filename="f.pdf"\r\n` +
    `Content-Transfer-Encoding: base64\r\n\r\n${Buffer.from('%PDF-1.4 x').toString('base64')}\r\n--b1--\r\n`;
  const deps = (post) => ({
    env: { MAIL_INBOX_SECRET: 's'.repeat(64) },
    tenants: TENANTS,
    mailbox: 'factures@esstrapis.org',
    parse: simpleParser,
    check: async () => ({ ok: true, why: 'DKIM' }),
    post,
  });

  test.each([
    ['"Boss <boss@victim.cat>" <x@evil.com>'],
    ['=?utf-8?q?boss=40victim.cat_=3Cboss=40victim.cat=3E?= <x@evil.com>'],
  ])('%s → x@evil.com', async (from) => {
    const post = jest.fn(async () => ({ status: 403, detail: 'no' }));
    const outcome = await fetcher.decide(Buffer.from(raw(from)), deps(post));
    expect(post.mock.calls[0][4]).toBe('x@evil.com');
    expect(outcome).toMatchObject({ folder: 'Rebutjats', tenant: 'saio' });
  });

  test('two From addresses: refused without asking the tenant', async () => {
    const post = jest.fn();
    const outcome = await fetcher.decide(Buffer.from(raw('a@coop.cat, b@coop.cat')), deps(post));
    expect(post).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ folder: 'Rebutjats', why: 'not exactly one From address' });
  });

  test('the tenant answer decides the folder; a network error is retried', async () => {
    const ok = await fetcher.decide(Buffer.from(raw('Anna <anna@coop.cat>')), deps(async () => ({ status: 200, detail: '' })));
    expect(ok.folder).toBe('Importats');
    const down = await fetcher.decide(Buffer.from(raw('Anna <anna@coop.cat>')), deps(async () => { throw new Error('ECONNREFUSED'); }));
    expect(down.folder).toBe(null);
  });
});

// Review of 2026-12-16: an exception on one message (unparseable, too big for
// the container's memory) stopped the round, and every round started again at
// the same message: nothing after it was ever delivered.
describe('one bad message never blocks the inbox', () => {
  function imap(messages) {
    const moves = [];
    return {
      moves,
      search: async () => messages.map((m) => m.uid),
      fetchOne: async (uid, query) => {
        const m = messages.find((x) => String(x.uid) === uid);
        if (query.size) return { size: m.size || 100 };
        if (m.fetchError) throw new Error(m.fetchError);
        return { source: Buffer.from(m.uid === 2 ? 'bad' : 'good') };
      },
      messageMove: async (uid, folder) => moves.push([Number(uid), folder]),
    };
  }
  const deps = (failures) => ({
    env: { MAIL_INBOX_SECRET: 's'.repeat(64) },
    failures,
    tenants: TENANTS,
    mailbox: 'factures@esstrapis.org',
    parse: async (source) => {
      if (String(source) === 'bad') throw new Error('unparseable');
      return { from: { value: [{ address: 'anna@coop.cat' }] }, headers: new Map([['delivered-to', 'factures+saio@esstrapis.org']]), attachments: [] };
    },
    check: async () => ({ ok: true }),
    post: async () => ({ status: 200, detail: '' }),
  });

  test('the messages after a failing one are still delivered; it is refused after 3 rounds', async () => {
    const failures = new Map();
    const client = imap([{ uid: 1 }, { uid: 2 }, { uid: 3 }]);
    await fetcher.processInbox(client, deps(failures));
    expect(client.moves).toEqual([[1, 'Importats'], [3, 'Importats']]);
    expect(failures.get(2)).toBe(1);

    const again = imap([{ uid: 2 }]);
    await fetcher.processInbox(again, deps(failures));
    expect(again.moves).toEqual([]);
    await fetcher.processInbox(again, deps(failures));
    expect(again.moves).toEqual([[2, 'Rebutjats']]);
    expect(failures.has(2)).toBe(false);
  });

  test('a message too big is refused without downloading it', async () => {
    const client = imap([{ uid: 7, size: fetcher.MAX_MESSAGE_BYTES + 1, fetchError: 'downloaded!' }]);
    await fetcher.processInbox(client, deps(new Map()));
    expect(client.moves).toEqual([[7, 'Rebutjats']]);
  });

  test('a move that fails is logged and the next message goes on', async () => {
    const client = imap([{ uid: 1 }, { uid: 3 }]);
    const move = client.messageMove;
    client.messageMove = async (uid, folder) => {
      if (uid === '1') throw new Error('NO [TRYCREATE]');
      return move(uid, folder);
    };
    await fetcher.processInbox(client, deps(new Map()));
    expect(client.moves).toEqual([[3, 'Importats']]);
  });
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
