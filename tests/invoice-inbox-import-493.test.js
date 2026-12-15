/**
 * issues/493 (2026-12-15): received invoices sent by e-mail to
 * factures+<tenant>@esstrapis.org land in the tenant's invoice inbox.
 *
 * Guards: only the tenant's users and the listed senders get in; each invoice
 * attachment becomes one pending inbox item (never a received invoice, so
 * nothing reaches Tresoreria/VAT unreviewed); the parser's vendor is matched
 * by NIF then name; «projecte: <code>» in the body suggests the project; the
 * same e-mail twice is imported once; a parser failure still keeps the file.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

// a file whose first bytes are those of its extension (PDF, JPEG), else plain text
function content(name, bytes) {
  const body = Buffer.alloc(bytes, 1);
  if (/\.pdf$/i.test(name)) Buffer.from('%PDF-1.4\n').copy(body);
  if (/\.jpe?g$/i.test(name)) Buffer.from([0xff, 0xd8, 0xff, 0xe0]).copy(body);
  return body;
}

function tempFile(name, bytes = 2048, data) {
  const filepath = path.join(os.tmpdir(), `inbox-test-${Date.now()}-${Math.random()}-${name.replace(/[/\\]/g, '_')}`);
  fs.writeFileSync(filepath, data || content(name, bytes));
  return { filepath, originalFilename: name, mimetype: 'application/pdf', size: data ? data.length : bytes };
}

function setup({ users = [], senders = '', projects = [], contacts = [], parser, existingRefs = [] } = {}) {
  jest.resetModules();
  const created = [];
  const uploads = [];
  const parse = parser || jest.fn(async () => ({ vendor_name: 'Paperera SL', vendor_tax_id: 'ESB12345678', invoice_number: 'F-1' }));
  jest.doMock('../src/services/invoice-parser-proxy', () => ({ parseInvoiceFile: parse }));
  jest.doMock('../src/services/me-settings', () => ({
    getMe: async () => ({ documentId: 'me1', invoice_inbox_senders: senders, invoice_parser_api_url: 'https://p', invoice_parser_api_token: 't' }),
  }));

  const queries = {
    'plugin::users-permissions.user': {
      findMany: jest.fn(async ({ where }) =>
        users.filter((u) => u.email.toLowerCase() === where.email.$eqi.toLowerCase() && !u.blocked).map((u) => ({ id: u.id || 1, ...u }))
      ),
    },
    'api::project.project': {
      findMany: jest.fn(async ({ where }) =>
        projects.filter((p) =>
          where.name.$startsWithi
            ? p.name.toLowerCase().startsWith(where.name.$startsWithi.toLowerCase())
            : p.name.toLowerCase() === where.name.$eqi.toLowerCase()
        )
      ),
    },
    'api::contact.contact': { findMany: jest.fn(async () => contacts) },
    'api::invoice-inbox.invoice-inbox': {
      findOne: jest.fn(async ({ where }) => (existingRefs.includes(where.message_ref) ? { id: 99 } : null)),
      create: jest.fn(async ({ data }) => {
        const row = { id: created.length + 1, ...data };
        created.push(row);
        existingRefs.push(data.message_ref);
        return row;
      }),
    },
  };
  global.strapi = {
    db: { query: (uid) => queries[uid] },
    plugin: () => ({
      service: () => ({
        upload: jest.fn(async ({ files }) => {
          uploads.push(files);
          return [{ id: 500 + uploads.length }];
        }),
      }),
    }),
    log: { info: jest.fn(), warn: jest.fn() },
  };
  const service = require('../src/services/invoice-inbox-import');
  return { service, created, uploads, parse, queries };
}

afterEach(() => {
  delete global.strapi;
});

describe('sender', () => {
  test('emailAddress takes the address out of a display name', () => {
    const { service } = setup();
    expect(service.emailAddress('=?utf-8?Q?Jordi?= <Jordi@WebCoop.cat>')).toBe('jordi@webcoop.cat');
    expect(service.emailAddress('jordi@webcoop.cat')).toBe('jordi@webcoop.cat');
    expect(service.emailAddress('')).toBe('');
  });

  // Review of 2026-12-16: the first «<…>» was taken, the one a sender can put
  // in the display name; the fetcher now sends only the verified address.
  test('a display name holding another address does not count', async () => {
    const { service, created } = setup({ users: [{ email: 'boss@victim.cat' }] });
    expect(service.emailAddress('"Boss <boss@victim.cat>" <x@evil.com>')).toBe('x@evil.com');
    expect(service.emailAddress('boss@victim.cat <x@evil.com>')).toBe('x@evil.com');
    expect(service.emailAddress('a@coop.cat, b@coop.cat')).toBe('');
    await expect(
      service.importEmail({ from: '"Boss <boss@victim.cat>" <x@evil.com>', messageId: '<f1>', files: [tempFile('f.pdf')] })
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(created).toHaveLength(0);
  });

  test('a user of the tenant, a listed address and a listed domain get in', async () => {
    const { service } = setup({ users: [{ email: 'anna@coop.cat' }], senders: 'gestoria@g.cat\n@proveidora.cat' });
    const me = { invoice_inbox_senders: 'gestoria@g.cat\n@proveidora.cat' };
    expect(await service.senderAllowed('anna@coop.cat', me)).toBe(true);
    expect(await service.senderAllowed('gestoria@g.cat', me)).toBe(true);
    expect(await service.senderAllowed('factures@proveidora.cat', me)).toBe(true);
    expect(await service.senderAllowed('altre@g.cat', me)).toBe(false);
    expect(await service.senderAllowed('', me)).toBe(false);
  });

  test('a blocked user does not get in', async () => {
    const { service } = setup({ users: [{ email: 'anna@coop.cat', blocked: true }] });
    expect(await service.senderAllowed('anna@coop.cat', {})).toBe(false);
  });

  test('an unknown sender is refused with a 403 and nothing is created', async () => {
    const { service, created } = setup();
    await expect(
      service.importEmail({ from: 'spam@x.com', files: [tempFile('f.pdf')] })
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(created).toHaveLength(0);
  });
});

describe('project code in the body', () => {
  test('reads «projecte: <code>» in any case, quoted or in brackets', () => {
    const { service } = setup();
    expect(service.projectCodeFromText('Hola\nProjecte: 2026-001\nGràcies')).toBe('2026-001');
    expect(service.projectCodeFromText('> projecte = [2026-002]')).toBe('2026-002');
    expect(service.projectCodeFromText('el projecte és bonic')).toBe('');
  });

  test('finds a numbered project by its code, else by its whole name', async () => {
    const { service } = setup({
      projects: [
        { id: 1, name: '[2026-001] Web cooperativa' },
        { id: 2, name: 'Manteniment' },
      ],
    });
    expect(await service.findProjectByCode('2026-001')).toMatchObject({ id: 1 });
    expect(await service.findProjectByCode('manteniment')).toMatchObject({ id: 2 });
    expect(await service.findProjectByCode('2026-009')).toBe(null);
  });
});

describe('importEmail', () => {
  const contacts = [
    { id: 7, name: 'Paperera SL', nif: 'B12345678' },
    { id: 8, name: 'Altra', nif: 'B87654321' },
  ];

  test('each invoice attachment becomes a pending inbox item with vendor and project suggested', async () => {
    const { service, created, uploads, parse } = setup({
      users: [{ email: 'anna@coop.cat' }],
      projects: [{ id: 3, name: '[2026-001] Web' }],
      contacts,
    });
    const result = await service.importEmail({
      from: 'Anna <anna@coop.cat>',
      subject: 'Factures desembre',
      text: 'projecte: 2026-001',
      messageId: '<m1@coop.cat>',
      date: '2026-12-15T10:00:00Z',
      files: [tempFile('a.pdf'), { ...tempFile('b.jpg', 50000), mimetype: 'image/jpeg' }, { ...tempFile('notes.txt'), mimetype: 'text/plain' }],
    });

    expect(result.created).toEqual([1, 2]);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(parse.mock.calls[1][1]).toMatchObject({ filename: 'b.jpg', contentType: 'image/jpeg' });
    expect(uploads).toHaveLength(2);
    expect(created[0]).toMatchObject({
      state: 'pending',
      from_email: 'anna@coop.cat',
      subject: 'Factures desembre',
      file_name: 'a.pdf',
      file: 501,
      contact: 7,
      project: 3,
      project_code: '2026-001',
      parse_error: null,
    });
    expect(created[0].parsed).toMatchObject({ invoice_number: 'F-1' });
  });

  test('the same e-mail twice is imported once', async () => {
    const env = setup({ users: [{ email: 'anna@coop.cat' }], contacts });
    const file = tempFile('a.pdf');
    const email = { from: 'anna@coop.cat', messageId: '<same@coop.cat>', files: [file] };
    await env.service.importEmail(email);
    fs.writeFileSync(file.filepath, content('a.pdf', 2048));
    const again = await env.service.importEmail(email);
    expect(env.created).toHaveLength(1);
    expect(again).toMatchObject({ created: [], duplicates: [99] });
  });

  test('when the parser fails the file is still kept, with the reason', async () => {
    const parser = jest.fn(async () => {
      throw new Error('timeout');
    });
    const { service, created } = setup({ users: [{ email: 'anna@coop.cat' }], parser, contacts });
    await service.importEmail({ from: 'anna@coop.cat', messageId: '<m2>', files: [tempFile('a.pdf')] });
    expect(created[0]).toMatchObject({ file: 501, parsed: null, contact: null });
    expect(created[0].parse_error).toMatch(/No s'ha pogut llegir la factura: timeout/);
  });

  test('an e-mail with no invoice attached is a 400', async () => {
    const { service, created } = setup({ users: [{ email: 'anna@coop.cat' }] });
    await expect(
      service.importEmail({ from: 'anna@coop.cat', files: [{ ...tempFile('x.txt'), mimetype: 'text/plain' }] })
    ).rejects.toMatchObject({ name: 'ValidationError' });
    expect(created).toHaveLength(0);
  });

  test('vendor by NIF with or without country code, else by name', () => {
    const { service } = setup();
    expect(service.matchVendorContact(contacts, { vendor_tax_id: 'ES-B12345678' })).toMatchObject({ id: 7 });
    expect(service.matchVendorContact(contacts, { vendor_name: 'altra' })).toMatchObject({ id: 8 });
    expect(service.matchVendorContact(contacts, { vendor_name: 'Ningú' })).toBe(null);
  });
});

describe('mail-inbox policy', () => {
  const OLD = process.env.MAIL_INBOX_TOKEN;
  afterEach(() => {
    if (OLD === undefined) delete process.env.MAIL_INBOX_TOKEN;
    else process.env.MAIL_INBOX_TOKEN = OLD;
  });
  const ctx = (token) => ({ request: { header: token ? { 'x-mail-inbox-token': token } : {} } });

  test('closed when the tenant has no token', async () => {
    delete process.env.MAIL_INBOX_TOKEN;
    const policy = require('../src/policies/mail-inbox');
    await expect(policy(ctx('x'.repeat(43)))).rejects.toMatchObject({ status: 401 });
  });

  test('only the tenant token gets in', async () => {
    process.env.MAIL_INBOX_TOKEN = 'a'.repeat(43);
    const policy = require('../src/policies/mail-inbox');
    await expect(policy(ctx('a'.repeat(43)))).resolves.toBe(true);
    await expect(policy(ctx('b'.repeat(43)))).rejects.toMatchObject({ status: 401 });
    await expect(policy(ctx(''))).rejects.toMatchObject({ status: 401 });
  });
});

describe('inbox settings', () => {
  const KEYS = ['MAIL_INBOX_TENANT', 'MAIL_INBOX_TOKEN', 'MAIL_INBOX_ADDRESS'];
  const saved = {};
  beforeEach(() => KEYS.forEach((k) => (saved[k] = process.env[k])));
  afterEach(() =>
    KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])))
  );

  test('the address is factures+<tenant>@ and needs the token to be enabled', async () => {
    const { service } = setup({ senders: '@g.cat' });
    process.env.MAIL_INBOX_TENANT = 'saio';
    delete process.env.MAIL_INBOX_TOKEN;
    delete process.env.MAIL_INBOX_ADDRESS;
    expect(await service.inboxSettings()).toEqual({ enabled: false, address: 'factures+saio@esstrapis.org', senders: '@g.cat' });
    process.env.MAIL_INBOX_TOKEN = 't'.repeat(43);
    expect((await service.inboxSettings()).enabled).toBe(true);
    delete process.env.MAIL_INBOX_TENANT;
    expect(await service.inboxSettings()).toMatchObject({ enabled: false, address: null });
  });

  test('saving keeps only addresses and @domains, once each', async () => {
    const { service } = setup();
    const update = jest.fn(async () => ({}));
    global.strapi.documents = () => ({ update });
    await service.saveInboxSenders(' A@b.cat \nnot an address\n@g.cat, a@b.cat');
    expect(update).toHaveBeenCalledWith({ documentId: 'me1', data: { invoice_inbox_senders: 'a@b.cat\n@g.cat' } });
  });
});

describe('«Torna a llegir»', () => {
  test('reads the stored file again and matches the vendor', async () => {
    const contacts = [{ id: 7, name: 'Paperera SL', nif: 'B12345678' }];
    const { service, queries } = setup({ contacts });
    const file = tempFile('a.pdf');
    global.strapi.dirs = { static: { public: path.dirname(file.filepath) } };
    queries['api::invoice-inbox.invoice-inbox'].findOne = jest.fn(async () => ({
      id: 4,
      state: 'pending',
      file_name: 'a.pdf',
      file: { url: `/${path.basename(file.filepath)}`, mime: 'application/pdf' },
    }));
    const update = jest.fn(async ({ data }) => ({ id: 4, ...data }));
    queries['api::invoice-inbox.invoice-inbox'].update = update;
    const result = await service.reparseItem(4);
    expect(result).toMatchObject({ parse_error: null, contact: 7 });
    expect(result.parsed).toMatchObject({ invoice_number: 'F-1' });
  });

  test('only pending items', async () => {
    const { service, queries } = setup();
    queries['api::invoice-inbox.invoice-inbox'].findOne = jest.fn(async () => ({ id: 4, state: 'done' }));
    await expect(service.reparseItem(4)).rejects.toMatchObject({ name: 'ValidationError' });
  });
});

// Review of 2026-12-16: the type and the name came from the sender, so an HTML
// or SVG page sent as «image/png» was stored and served as a page from /uploads.
describe('the file is what its content says', () => {
  test('a page named and declared as an image or PDF is not an invoice', async () => {
    const { service, created } = setup({ users: [{ email: 'anna@coop.cat' }] });
    const page = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    await expect(
      service.importEmail({
        from: 'anna@coop.cat',
        messageId: '<x1>',
        files: [{ ...tempFile('x.svg', 0, page), mimetype: 'image/png' }, { ...tempFile('y.html', 0, page), mimetype: 'application/pdf' }],
      })
    ).rejects.toMatchObject({ name: 'ValidationError' });
    expect(created).toHaveLength(0);
  });

  test('a real PDF with a wrong name or type is stored as .pdf, application/pdf', async () => {
    const { service, created, uploads } = setup({ users: [{ email: 'anna@coop.cat' }] });
    await service.importEmail({
      from: 'anna@coop.cat',
      messageId: '<x2>',
      files: [{ ...tempFile('factura.html', 0, content('a.pdf', 3000)), mimetype: 'text/html' }, { ...tempFile('../../foto', 0, content('b.jpg', 3000)), mimetype: 'application/octet-stream' }],
    });
    expect(created.map((c) => c.file_name)).toEqual(['factura.pdf', 'foto.jpg']);
    expect(uploads[0]).toMatchObject({ originalFilename: 'factura.pdf', mimetype: 'application/pdf' });
    expect(uploads[1]).toMatchObject({ originalFilename: 'foto.jpg', mimetype: 'image/jpeg' });
  });

  test('sniffType knows PDF, JPEG, PNG, WebP and HEIC by their first bytes', () => {
    const { service } = setup();
    expect(service.sniffType(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(service.sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))).toBe('image/jpeg');
    expect(service.sniffType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(service.sniffType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(service.sniffType(Buffer.from('\0\0\0\x18ftypheic'))).toBe('image/heic');
    expect(service.sniffType(Buffer.from('<html>'))).toBe(null);
  });
});

// Review of 2026-12-16: without a Message-ID every retry got a random ref, so a
// retry after a timeout imported the invoice again.
test('an e-mail without Message-ID sent twice is imported once', async () => {
  const env = setup({ users: [{ email: 'anna@coop.cat' }] });
  const email = () => ({ from: 'anna@coop.cat', subject: 'f', date: '2026-12-15T10:00:00Z', files: [tempFile('a.pdf')] });
  await env.service.importEmail(email());
  const again = await env.service.importEmail(email());
  expect(env.created).toHaveLength(1);
  expect(again.duplicates).toEqual([99]);
});

describe('dietes i despeses', () => {
  test('«tipus: …» in the body says what to make of it; an invoice by default', () => {
    const { service } = setup();
    // a diet ticket (a meal) is an expense: the app's diets are mileage only (2026-12-16)
    expect(service.kindFromText('Hola\ntipus: dieta\n')).toBe('expense');
    expect(service.kindFromText('Tipus = Despesa')).toBe('expense');
    expect(service.kindFromText('tipus: factura')).toBe('invoice');
    expect(service.kindFromText('tipus: altres')).toBe('invoice');
    expect(service.kindFromText('')).toBe('invoice');
  });

  test('the item keeps the kind and the user who sent it; «tipus: dieta» is an expense', async () => {
    const { service, created } = setup({ users: [{ id: 12, email: 'anna@coop.cat' }] });
    await service.importEmail({ from: 'anna@coop.cat', text: 'tipus: dieta', messageId: '<d1>', files: [tempFile('dinar.pdf')] });
    expect(created[0]).toMatchObject({ kind: 'expense', sender_user_id: 12 });
  });

  test('a listed sender who is not a user: no user', async () => {
    const { service, created } = setup({ senders: '@gestoria.cat' });
    await service.importEmail({ from: 'g@gestoria.cat', messageId: '<d2>', files: [tempFile('f.pdf')] });
    expect(created[0]).toMatchObject({ kind: 'invoice', sender_user_id: null });
  });
});
