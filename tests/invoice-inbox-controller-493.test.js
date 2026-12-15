/**
 * issues/493, review of 2026-12-16: the controller of POST /invoice-inboxes/email
 * had no test. Guards: the fields the mail-inbox service posts reach the
 * import service as they are (the verified `from` among them); every attached
 * file, one or several per field, is passed on; the temporary files are deleted
 * whatever the outcome; the service's 403/400 errors are not swallowed (the
 * fetcher files those e-mails as refused).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function setup(importEmail) {
  jest.resetModules();
  const base = {};
  jest.doMock('@strapi/strapi', () => ({
    factories: {
      createCoreController: (_uid, cfg) => Object.setPrototypeOf(cfg({ strapi: global.strapi }), base),
    },
  }));
  jest.doMock('../src/services/invoice-inbox-import', () => ({
    importEmail,
    inboxSettings: jest.fn(),
    saveInboxSenders: jest.fn(),
    reparseItem: jest.fn(),
  }));
  return require('../src/api/invoice-inbox/controllers/invoice-inbox');
}

function temp(name) {
  const filepath = path.join(os.tmpdir(), `inbox-ctl-${Date.now()}-${Math.random()}-${name}`);
  fs.writeFileSync(filepath, '%PDF-1.4');
  return { filepath, originalFilename: name };
}

const ctxWith = (files) => ({
  request: {
    body: { from: 'anna@coop.cat', subject: 'Factura', text: 'projecte: 2026-001', message_id: '<m1>', date: '2026-12-15T10:00:00Z' },
    files,
  },
});

test('passes the fields and every file on, then deletes the temporary files', async () => {
  const importEmail = jest.fn(async () => ({ created: [1, 2], duplicates: [] }));
  const controller = setup(importEmail);
  const a = temp('a.pdf');
  const b = temp('b.pdf');
  const c = temp('c.jpg');
  const ctx = ctxWith({ files: [a, b], other: c });
  await controller.email(ctx);
  expect(ctx.body).toEqual({ created: [1, 2], duplicates: [] });
  expect(importEmail).toHaveBeenCalledWith({
    from: 'anna@coop.cat',
    subject: 'Factura',
    text: 'projecte: 2026-001',
    messageId: '<m1>',
    date: '2026-12-15T10:00:00Z',
    files: [a, b, c],
  });
  [a, b, c].forEach((f) => expect(fs.existsSync(f.filepath)).toBe(false));
});

test('a refused e-mail: the error reaches the fetcher and the files are deleted all the same', async () => {
  const forbidden = Object.assign(new Error('Remitent no autoritzat: x@evil.com'), { name: 'ForbiddenError' });
  const controller = setup(jest.fn(async () => { throw forbidden; }));
  const a = temp('a.pdf');
  await expect(controller.email(ctxWith({ files: a }))).rejects.toBe(forbidden);
  expect(fs.existsSync(a.filepath)).toBe(false);
});

test('a file outside the temporary folder is never deleted', async () => {
  const controller = setup(jest.fn(async () => ({ created: [], duplicates: [] })));
  const outside = { filepath: path.join(__dirname, 'invoice-inbox-controller-493.test.js') };
  await controller.email(ctxWith({ files: outside }));
  expect(fs.existsSync(outside.filepath)).toBe(true);
});
