'use strict';

/**
 * issues/473: a project sent to the trash kept its name. `name` was
 * `unique: true` in the schema, and Strapi counted the trashed projects too:
 * eduxarxa deleted «PRO_2026_10_Generació Reset VI» and couldn't create it
 * again («must be unique»), with no way to find the old one. The name is now
 * unique among the projects out of the trash only.
 */

const schema = require('../src/api/project/content-types/project/schema.json');

// a tiny evaluator of the where clauses the service sends
function matches(row, where) {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === '$and') return value.every((w) => matches(row, w));
    if (key === '$or') return value.some((w) => matches(row, w));
    if (value && typeof value === 'object' && '$ne' in value) return row[key] !== value.$ne;
    if (value === null) return row[key] === null || row[key] === undefined;
    return row[key] === value;
  });
}

describe('project name unique out of the trash (issues/473)', () => {
  let rows;
  let service;

  beforeEach(() => {
    jest.resetModules();
    rows = [
      { id: 1, documentId: 'a1', name: 'PRO_2026_10_Generació Reset VI', trashed: true },
      { id: 2, documentId: 'b2', name: 'Viu', trashed: false },
      { id: 3, documentId: 'c3', name: 'Antic ETL', trashed: null },
      { id: 4, documentId: 'd4', name: 'Viu', trashed: true },
    ];
    global.strapi = {
      db: {
        query: (uid) => {
          expect(uid).toBe('api::project.project');
          return { findOne: async ({ where }) => rows.find((r) => matches(r, where)) || null };
        },
      },
    };
    service = require('../src/api/project/services/project-name');
  });

  afterEach(() => {
    delete global.strapi;
  });

  it('the schema no longer makes Strapi count the trashed projects', () => {
    expect(schema.attributes.name.unique).toBeUndefined();
    expect(schema.attributes.name.required).toBe(true);
  });

  it('a new project takes the name of a trashed one', async () => {
    await expect(service.checkCreate({ name: 'PRO_2026_10_Generació Reset VI' })).resolves.toBeUndefined();
  });

  it("a new project can't take the name of a live one, with Strapi's error", async () => {
    const error = await service.checkCreate({ name: 'Viu' }).catch((e) => e);
    expect(error.name).toBe('ValidationError');
    expect(error.message).toBe('This attribute must be unique');
    expect(error.details.errors).toEqual([
      { path: ['name'], message: 'This attribute must be unique', name: 'ValidationError', value: 'Viu' },
    ]);
  });

  it('a project left with trashed null by the ETL is live', async () => {
    await expect(service.checkCreate({ name: 'Antic ETL' })).rejects.toThrow('must be unique');
  });

  it('renaming to a trashed name is fine, to a live one is not', async () => {
    await expect(service.checkUpdate({ id: 2 }, { name: 'PRO_2026_10_Generació Reset VI' })).resolves.toBeUndefined();
    await expect(service.checkUpdate({ id: 3 }, { name: 'Viu' })).rejects.toThrow('must be unique');
  });

  it('saving a project with its own name passes', async () => {
    await expect(service.checkUpdate({ id: 2 }, { name: 'Viu', description: 'x' })).resolves.toBeUndefined();
    await expect(service.checkUpdate({ documentId: 'b2' }, { name: 'Viu' })).resolves.toBeUndefined();
  });

  it('sending a project to the trash is never refused', async () => {
    await expect(service.checkUpdate({ id: 2 }, { trashed: true })).resolves.toBeUndefined();
  });

  it("a trashed project can't come back while a live one has its name", async () => {
    await expect(service.checkUpdate({ id: 4 }, { trashed: false })).rejects.toThrow('must be unique');
    await expect(service.checkUpdate({ id: 1 }, { trashed: false })).resolves.toBeUndefined();
  });

  it('a trashed project renamed stays out of the check', async () => {
    await expect(service.checkUpdate({ id: 4 }, { name: 'Viu' })).resolves.toBeUndefined();
  });
});

describe('the project lifecycles run the name check (issues/473)', () => {
  it('beforeCreate refuses a live name before anything else', async () => {
    jest.resetModules();
    const checkCreate = jest.fn(async () => {
      throw new Error('This attribute must be unique');
    });
    jest.doMock('../src/api/project/services/project-name', () => ({ checkCreate, checkUpdate: jest.fn() }));
    const lifecycles = require('../src/api/project/content-types/project/lifecycles');
    const data = { name: 'Viu' };
    await expect(lifecycles.beforeCreate({ params: { data }, state: {} })).rejects.toThrow('must be unique');
    expect(checkCreate).toHaveBeenCalledWith(data);
  });

  it('beforeUpdate refuses a live name before computing the totals', async () => {
    jest.resetModules();
    const checkUpdate = jest.fn(async () => {
      throw new Error('This attribute must be unique');
    });
    jest.doMock('../src/api/project/services/project-name', () => ({ checkCreate: jest.fn(), checkUpdate }));
    global.strapi = { db: { query: () => { throw new Error('the totals ran'); } } };
    const lifecycles = require('../src/api/project/content-types/project/lifecycles');
    const data = { name: 'Viu' };
    await expect(lifecycles.beforeUpdate({ params: { where: { id: 3 }, data }, state: {} })).rejects.toThrow('must be unique');
    expect(checkUpdate).toHaveBeenCalledWith({ id: 3 }, data);
    delete global.strapi;
  });
});
