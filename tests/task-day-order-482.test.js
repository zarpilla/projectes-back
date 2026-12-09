'use strict';

/**
 * issues/482 (2026-12-04, Raiels): in the Llista of Tasques, sorted by «Data
 * límit», the tasks of the same day came in the order they were entered, and the
 * three priorities can't sort ten tasks. They can now be dragged into the order
 * they will be done in: a shared `day_order` per task, saved by
 * PUT /api/tasks/day-order without touching their «Actualitzada» date.
 */

describe('task day order (issues/482)', () => {
  let controller;
  let writes;

  beforeEach(() => {
    jest.resetModules();
    writes = [];
    jest.doMock('@strapi/strapi', () => ({ factories: { createCoreController: (uid, build) => build } }));
    const trx = (table) => ({
      where: (where) => ({
        update: async (data) => {
          writes.push([table, where, data]);
          return 1;
        },
      }),
    });
    global.strapi = { db: { connection: { transaction: async (fn) => fn(trx) } } };
    controller = require('../src/api/task/controllers/task')({ strapi: global.strapi });
  });

  afterEach(() => {
    delete global.strapi;
  });

  const put = (body) => controller.dayOrder({ request: { body }, badRequest: (m) => `bad: ${m}` });

  it('is an optional integer of the task', () => {
    const schema = require('../src/api/task/content-types/task/schema.json');
    expect(schema.attributes.day_order).toEqual({ type: 'integer' });
  });

  it('numbers the tasks in the order given, only the day_order column', async () => {
    expect(await put({ ids: [7, 3, 9] })).toEqual({ ids: [7, 3, 9] });
    expect(writes).toEqual([
      ['tasks', { id: 7 }, { day_order: 1 }],
      ['tasks', { id: 3 }, { day_order: 2 }],
      ['tasks', { id: 9 }, { day_order: 3 }],
    ]);
  });

  it('refuses anything but a list of distinct ids', async () => {
    for (const body of [{}, { ids: [] }, { ids: 'x' }, { ids: [1, 1] }, { ids: [1, '2'] }, { ids: [0] }, null]) {
      expect(await put(body)).toMatch(/^bad:/);
    }
    expect(writes).toEqual([]);
  });

  it('has a route before /tasks/:id, granted to the logged-in role', () => {
    const { routes } = require('../src/api/task/routes/01-custom-task');
    expect(routes).toContainEqual({ method: 'PUT', path: '/tasks/day-order', handler: 'task.dayOrder' });
    const source = require('fs').readFileSync(require.resolve('../src/services/bootstrap-permissions'), 'utf8');
    expect(source).toMatch(/task: \[[^\]]*'dayOrder'/);
  });
});
