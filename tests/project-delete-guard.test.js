'use strict';

/**
 * 2026-11-30, resilience: projects deleted from the Strapi admin panel left 653
 * records of hours without a project. Only «Esborrar projecte» (trash) was
 * guarded; the panel and DELETE /api/projects/:id deleted the row whatever it
 * had. This guards every delete of a project with documents or hours.
 */

const PROJECT = 'api::project.project';

function stubStrapi({ projects, counts = {} }) {
  const subscribed = [];
  global.strapi = {
    db: {
      lifecycles: { subscribe: (s) => subscribed.push(s) },
      query: (uid) => ({
        findMany: async ({ where }) => {
          expect(uid).toBe(PROJECT);
          return projects.filter((p) => {
            if (where.documentId !== undefined) return p.documentId === where.documentId;
            return where.id && where.id.$in ? where.id.$in.includes(p.id) : p.id === where.id;
          });
        },
        count: async ({ where }) => {
          const { id } = where.$or ? where.$or[0].project : where.project;
          return (counts[uid] || {})[id] || 0;
        },
      }),
    },
  };
  return subscribed;
}

const ACTIVITY = 'api::activity.activity';
const projects = [
  { id: 1, documentId: 'aaa', name: 'Buit' },
  { id: 854, documentId: 'bbb', name: 'ESTRUCTURA-2027' },
];
const guard = (where) => require('../src/services/project-delete-guard').guardProjectDelete({ params: { where } });

describe('project delete guard', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => {
    delete global.strapi;
  });

  it('is registered in bootstrap, for single and bulk deletes of projects', () => {
    const subscribed = stubStrapi({ projects });
    require('../src/services/project-delete-guard').registerProjectDeleteGuard();
    expect(subscribed).toHaveLength(1);
    expect(subscribed[0].models).toEqual([PROJECT]);
    expect(subscribed[0].beforeDelete).toBeInstanceOf(Function);
    expect(subscribed[0].beforeDeleteMany).toBeInstanceOf(Function);
    const bootstrap = require('../src/index').bootstrap.toString();
    expect(bootstrap).toContain('registerProjectDeleteGuard()');
  });

  it('refuses a project with hours with a 400 that names them', async () => {
    stubStrapi({ projects, counts: { [ACTIVITY]: { 854: 592 } } });
    await expect(guard({ id: 854 })).rejects.toMatchObject({ name: 'ApplicationError' });
    await expect(guard({ documentId: 'bbb' })).rejects.toThrow(
      `No es pot esborrar el projecte "ESTRUCTURA-2027": té 592 registres d'hores.`,
    );
  });

  it('every kind of document blocks it', async () => {
    const { BLOCKERS } = require('../src/api/project/services/project-trash');
    for (const { uid } of BLOCKERS) {
      stubStrapi({ projects, counts: { [uid]: { 854: 1 } } });
      await expect(guard({ id: 854 })).rejects.toThrow('No es pot esborrar');
    }
  });

  it('a bulk delete is refused if any of the projects has hours', async () => {
    stubStrapi({ projects, counts: { [ACTIVITY]: { 854: 1 } } });
    await expect(guard({ id: { $in: [1, 854] } })).rejects.toThrow("1 registre d'hores");
  });

  it('lets an empty project be deleted', async () => {
    stubStrapi({ projects, counts: { [ACTIVITY]: { 854: 1 } } });
    await expect(guard({ id: 1 })).resolves.toBeUndefined();
  });

});
