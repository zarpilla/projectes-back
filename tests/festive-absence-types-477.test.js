'use strict';

/**
 * issues/477 (2026-12-03, Eduxarxa): in Hores dedicades the «Festiu» button
 * offers the holiday types (estatal, autonòmic, local, de l'organització) and
 * a new «Absència» button the absence types (vacances, lliure elecció,
 * permisos, baixa…). In Taules auxiliars each kind is its own table, both on
 * `festive_types` by its new `kind`. This guards:
 * - the run-once that sorts the types already there;
 * - the admin metadata: «Tipus d'absència» is a view of festive-types, each
 *   table lists only its kind and saves rows with it;
 * - the seed of a new database.
 */

const path = require('path');

afterEach(() => {
  delete global.strapi;
});

describe('classifyFestiveTypes', () => {
  let rows;
  let updates;
  beforeEach(() => {
    jest.resetModules();
    updates = [];
    const knex = () => {
      let ids = null;
      const q = {
        select: async () => rows,
        whereIn: (col, list) => {
          ids = list;
          return q;
        },
        update: async (data) => {
          updates.push({ ids, data });
          rows = rows.map((r) => (ids.includes(r.id) ? { ...r, ...data } : r));
        },
      };
      return q;
    };
    global.strapi = { db: { connection: knex }, log: { info: jest.fn() } };
  });

  it("makes the personal types that aren't «Festiu …» absences", async () => {
    // Eduxarxa's types on 2026-12-04
    rows = [
      { id: 1, name: 'Festiu Estatal', personal: 0, kind: null },
      { id: 2, name: 'Festiu Catalunya', personal: 0, kind: null },
      { id: 3, name: 'Festiu Local', personal: 1, kind: null },
      { id: 4, name: 'Vacances', personal: 1, kind: null },
      { id: 6, name: 'Permís remunerat', personal: 1, kind: null },
      { id: 7, name: 'Baixa mèdica', personal: 1, kind: null },
    ];
    const { classifyFestiveTypes } = require('../src/services/classify-festive-types');

    const { absences } = await classifyFestiveTypes();

    expect(absences).toEqual(['Vacances', 'Permís remunerat', 'Baixa mèdica']);
    const kindOf = Object.fromEntries(rows.map((r) => [r.name, r.kind]));
    expect(kindOf).toEqual({
      'Festiu Estatal': 'festive',
      'Festiu Catalunya': 'festive',
      'Festiu Local': 'festive',
      Vacances: 'absence',
      'Permís remunerat': 'absence',
      'Baixa mèdica': 'absence',
    });
  });

  // review of issues/477: only «Festiu …» was a holiday, so a personal
  // «Festius locals» or «Fira local» became an absence
  it('keeps the personal types named as holidays among the holidays', () => {
    const { isAbsence } = require('../src/services/classify-festive-types');
    for (const name of ['Festius locals', 'Festiu local', 'Fira local', 'Festa major', 'Dia local', 'festes de la vila']) {
      expect(isAbsence({ name, personal: true })).toBe(false);
    }
    for (const name of ['Vacances', 'Lliure Elecció', 'Assumptes propis', 'Permís retribuït', 'Baixa per incapacitat temporal']) {
      expect(isAbsence({ name, personal: true })).toBe(true);
    }
    expect(isAbsence({ name: 'Vacances', personal: false })).toBe(false);
  });

  it('also sorts types the column default already marked «festive»', async () => {
    rows = [
      { id: 1, name: 'Festiu Estatal', personal: false, kind: 'festive' },
      { id: 5, name: 'Lliure Elecció', personal: true, kind: 'festive' },
    ];
    const { classifyFestiveTypes } = require('../src/services/classify-festive-types');

    await classifyFestiveTypes();

    expect(rows.find((r) => r.id === 5).kind).toBe('absence');
    expect(rows.find((r) => r.id === 1).kind).toBe('festive');
    // nothing to write for a type already right
    expect(updates).toEqual([{ ids: [5], data: { kind: 'absence' } }]);
  });
});

describe('admin metadata: one table per kind', () => {
  beforeEach(() => {
    jest.resetModules();
    global.strapi = {
      dirs: { app: { root: path.join(__dirname, '..') } },
      db: { query: () => ({ findOne: async () => ({ permissions: [{ permission: 'admin' }] }) }) },
    };
  });

  const load = async () => {
    const controller = require('../src/api/entity-metadata/controllers/entity-metadata');
    const body = await controller.adminEntities({ state: { user: { id: 1 } } });
    return Object.fromEntries(body.entities.map((e) => [e.name, e]));
  };

  it("«Tipus d'absència» are the holiday types of kind absence", async () => {
    const byName = await load();
    const absence = byName['absence-type'];
    expect(absence).toBeTruthy();
    expect(absence.apiPath).toBe('festive-types');
    expect(absence.displayName).toBe("Tipus d'absència");
    expect(absence.listQuery).toBe('_where[kind]=absence');
    expect(absence.fixed).toEqual({ kind: 'absence', personal: true });
    // the form asks for the name and the maximum only
    expect(Object.keys(absence.attributes).sort()).toEqual(['max', 'name']);
  });

  it('«Tipus de festiu» lists and saves the holidays only', async () => {
    const byName = await load();
    const festive = byName['festive-type'];
    expect(festive.listQuery).toBe('_where[kind]=festive');
    expect(festive.fixed).toEqual({ kind: 'festive' });
    expect(festive.attributes.kind).toBeUndefined();
    expect(festive.attributes.personal).toBeTruthy();
    // a holiday for everyone takes a holiday type for everyone
    expect(byName.festive.attributes.festive_type.optionsWhere).toEqual({ personal: false, kind: 'festive' });
  });
});

describe('seed of a new database', () => {
  it('has the holiday and absence types of the ticket', () => {
    const { CATALOGS } = require('../src/services/new-database-seed-data');
    const types = CATALOGS['api::festive-type.festive-type'];
    const of = (kind) => types.filter((t) => t.kind === kind).map((t) => t.name);
    expect(of('festive')).toEqual([
      'Festiu Estatal',
      'Festiu Catalunya',
      'Festiu Local',
      "Festiu establert per l'organització",
    ]);
    expect(of('absence')).toEqual([
      'Vacances',
      'Lliure Elecció',
      'Permís retribuït',
      'Permís no retribuït',
      'Baixa per incapacitat temporal',
      'Altres absències',
    ]);
    expect(types.filter((t) => t.kind === 'absence').every((t) => t.personal === true)).toBe(true);
  });
});
