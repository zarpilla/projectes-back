'use strict';

/**
 * issues/352 (La Diligència, 2026-12-22): a delivery point has an alternative
 * point, a neighbour who takes the boxes when the point is closed. The albarà
 * shows it smaller under the address, with a flag, and its NOTES carry it with
 * its hours and phone; a private customer's phone is always in the NOTES.
 * Members write it on their points and on the shared ones, like the address.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const { isParticular, alternativePointText, slipPointNotes } = require('../src/api/order/services/slip-text');
const { SHARED_CONTACT_FIELDS, MEMBER_CONTACT_FIELDS } = require('../src/middlewares/app-permissions').memberRules;

const ALT = { alt_name: 'Maria (veïna)', alt_address: 'C/ Major 3, 2n 1a', alt_schedule: 'De 9 a 21 h', alt_phone: '600 111 222' };

describe('alternative point texts (issues/352)', () => {
  it('names the alternative point only when it has an address', () => {
    expect(alternativePointText({ ...ALT })).toBe('Maria (veïna) - C/ Major 3, 2n 1a');
    expect(alternativePointText({ alt_address: ' C/ Major 3 ' })).toBe('C/ Major 3');
    expect(alternativePointText({ alt_name: 'Maria', alt_address: '  ' })).toBeNull();
    expect(alternativePointText(null)).toBeNull();
  });

  it('tells a private customer by its sector', () => {
    expect(isParticular({ sector: { name: 'Particular' } })).toBe(true);
    expect(isParticular({ sector: { name: ' PARTICULAR ' } })).toBe(true);
    expect(isParticular({ sector: { name: 'Restauració' } })).toBe(false);
    expect(isParticular({ sector: 3 })).toBe(false);
    expect(isParticular({})).toBe(false);
  });

  it("adds a private customer's phone and the alternative point to the NOTES", () => {
    const contact = { sector: { name: 'Particular' }, phone: '933 000 000', ...ALT };
    expect(slipPointNotes({ contact_phone: '611 222 333', contact })).toEqual([
      'Tel.: 611 222 333',
      'PUNT ALTERNATIU: Maria (veïna) - C/ Major 3, 2n 1a - De 9 a 21 h - Tel. 600 111 222',
    ]);
    // the point's phone when the order has no copy of it
    expect(slipPointNotes({ contact: { sector: { name: 'Particular' }, phone: '933 000 000' } })).toEqual([
      'Tel.: 933 000 000',
    ]);
    // a shop: no phone, the alternative point if any
    expect(slipPointNotes({ contact_phone: '611', contact: { sector: { name: 'Botiga' } } })).toEqual([]);
    expect(slipPointNotes({ contact: { sector: { name: 'Botiga' }, alt_address: 'C/ Nou 1' } })).toEqual([
      'PUNT ALTERNATIU: C/ Nou 1',
    ]);
  });

  it('lets members write it on their points and on the shared ones', () => {
    for (const field of Object.keys(ALT)) {
      expect(SHARED_CONTACT_FIELDS).toContain(field);
      expect(MEMBER_CONTACT_FIELDS).toContain(field);
    }
  });
});

describe('order.pdfmultiple prints the alternative point (issues/352)', () => {
  const cwd = process.cwd();
  let tmp;
  let texts;
  let lines;
  let populate;

  beforeEach(() => {
    jest.resetModules();
    texts = [];
    lines = 0;
    const PDFKit = require('pdfkit');
    const text = PDFKit.prototype.text;
    jest.spyOn(PDFKit.prototype, 'text').mockImplementation(function (value, ...rest) {
      texts.push(String(value));
      return text.call(this, value, ...rest);
    });
    const lineTo = PDFKit.prototype.lineTo;
    jest.spyOn(PDFKit.prototype, 'lineTo').mockImplementation(function (...args) {
      lines += 1;
      return lineTo.call(this, ...args);
    });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'order-slip-352-'));
    process.chdir(tmp);

    const ct = { uid: 'api::order.order', modelName: 'order', apiName: 'order', kind: 'collectionType', attributes: {} };
    const order = {
      id: 25001,
      createdAt: '2026-12-01T08:00:00.000Z',
      units: 2,
      kilograms: '8.00',
      estimated_delivery_date: '2026-12-23',
      contact_phone: '611 222 333',
      contact_time_slot_1_ini: '8.00',
      contact_time_slot_1_end: '19.00',
      comments: 'Truqueu abans',
      owner: { id: 7, username: 'productora' },
      contact: {
        trade_name: 'Joana Puig',
        address: 'C/ Major 1, 3r',
        postcode: '08001',
        city: 'Barcelona',
        sector: { name: 'Particular' },
        ...ALT,
      },
      route: { name: 'R1' },
      pickup: { name: 'Magatzem' },
    };
    global.strapi = {
      contentType: () => ct,
      contentTypes: { 'api::order.order': ct },
      log: { warn: () => {}, info: () => {} },
      documents: (uid) => ({
        findFirst: async () => (uid === 'api::me.me' ? { name: 'La Diligència' } : { front_url: 'https://example.org/' }),
      }),
      db: {
        query: (uid) => ({
          findMany: async (params) => {
            if (uid === 'api::contact.contact') return [{ id: 9, name: 'Productora SCCL' }];
            if (uid === 'api::order.order') {
              populate = params.populate;
              return [order];
            }
            return [];
          },
        }),
      },
    };
  });

  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
    delete global.strapi;
    jest.restoreAllMocks();
  });

  it('under the address with a flag, and in the NOTES with the phone', async () => {
    const ctrl = require('../src/api/order/controllers/order.js')({ strapi: global.strapi });
    const flagless = lines;
    const result = await ctrl.pdfmultiple({ request: { body: { orders: [25001] } }, send: () => {} });
    if (process.env.ALBARA_OUT) fs.copyFileSync(path.join(tmp, 'public', result.urls), process.env.ALBARA_OUT);
    expect(populate.contact).toEqual({ populate: { sector: true } });
    const all = texts.join('\n');
    expect(texts).toContain('Maria (veïna) - C/ Major 3, 2n 1a');
    expect(all).toContain('Tel.: 611 222 333');
    expect(all).toContain('PUNT ALTERNATIU: Maria (veïna) - C/ Major 3, 2n 1a - De 9 a 21 h - Tel. 600 111 222');
    expect(all).toContain('Truqueu abans');
    expect(lines - flagless).toBeGreaterThan(0);
  }, 30000);
});
