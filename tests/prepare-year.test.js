'use strict';

/**
 * 2026-12-29: 2027 ready on every tenant before the year starts. Without the
 * series «2027» the orders and the automatic invoicing fail («No hi ha sèrie
 * per a l'any 2027»), and addOfficialFestives2027 had created the year with
 * 2026's hours (1760 h) instead of the agreement's 1744 h. Raiels had the year
 * without hours; Diligència has its own figure (1766 h), which is kept.
 */
const YEAR = 'api::year.year';
const SERIE = 'api::serie.serie';

let db;
let created;
let updated;
let prepareYear;

beforeEach(() => {
  jest.resetModules();
  db = {
    [YEAR]: [
      { id: 7, year: 2025, working_hours: 1760, deductible_vat_pct: 100 },
      { id: 8, year: 2026, working_hours: 1760, deductible_vat_pct: 85 },
    ],
    [SERIE]: [
      { id: 1, name: '2026', leadingZeros: 4 },
      { id: 2, name: 'R2026', leadingZeros: null },
    ],
  };
  created = [];
  updated = [];
  global.strapi = {
    log: { info: jest.fn(), warn: jest.fn() },
    db: {
      query: (uid) => ({
        findMany: jest.fn(async () => db[uid]),
        update: jest.fn(async ({ where, data }) => {
          updated.push({ uid, id: where.id, data });
          Object.assign(db[uid].find((r) => r.id === where.id), data);
        }),
      }),
    },
    documents: (uid) => ({
      create: jest.fn(async ({ data }) => {
        created.push({ uid, data });
        db[uid].push({ id: 100 + created.length, ...data });
      }),
    }),
  };
  ({ prepareYear } = require('../src/services/prepare-year'));
});

const createdOf = (uid) => created.filter((c) => c.uid === uid).map((c) => c.data);
const with2027 = (working_hours) => db[YEAR].push({ id: 9, year: 2027, working_hours, deductible_vat_pct: 85 });

describe('prepareYear: «Anys»', () => {
  it('creates the missing year with the agreement hours and the VAT % of the year before', async () => {
    await prepareYear(2027);
    expect(createdOf(YEAR)).toEqual([{ year: 2027, working_hours: 1744, deductible_vat_pct: 85 }]);
    expect(updated).toEqual([]);
  });

  it.each([[1760], ['1760.00'], [1752], [null], [0]])('a year with %p h takes the 1744 h', async (hours) => {
    with2027(hours);
    await prepareYear(2027);
    expect(createdOf(YEAR)).toEqual([]);
    expect(updated).toEqual([{ uid: YEAR, id: 9, data: { working_hours: 1744 } }]);
  });

  it.each([[1744], ['1744.00'], [1766], [1720]])('a year with %p h is left alone', async (hours) => {
    with2027(hours);
    await prepareYear(2027);
    expect(createdOf(YEAR)).toEqual([]);
    expect(updated).toEqual([]);
  });

  it('refuses a year without agreement hours, before writing anything', async () => {
    await expect(prepareYear(2031)).rejects.toThrow('2031');
    expect(created).toEqual([]);
  });
});

describe('prepareYear: the invoice series', () => {
  it('creates it from number 0, with the leading zeros of the year before', async () => {
    await prepareYear(2027);
    expect(createdOf(SERIE)).toEqual([
      { name: '2027', leadingZeros: 4, emitted_invoice_number: 0, rectificative: false },
    ]);
  });

  it('three leading zeros when there is no series of the year before', async () => {
    db[SERIE] = [];
    await prepareYear(2027);
    expect(createdOf(SERIE)[0].leadingZeros).toBe(3);
  });

  it('leaves an existing one alone, and a rectificative one does not count as it', async () => {
    db[SERIE].push({ id: 3, name: ' 2027 ', leadingZeros: 3 });
    await prepareYear(2027);
    expect(createdOf(SERIE)).toEqual([]);

    db[SERIE] = [{ id: 4, name: 'R2027', leadingZeros: 3 }];
    await prepareYear(2027);
    expect(createdOf(SERIE)).toHaveLength(1);
  });
});

it('writes nothing the second time', async () => {
  await prepareYear(2027);
  created = [];
  await prepareYear(2027);
  expect(created).toEqual([]);
  expect(updated).toEqual([]);
});
