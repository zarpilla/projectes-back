'use strict';

/**
 * task CUSTOM routes (v5). Ported from v3 api/task/config/routes.json.
 * These are the 1 non-CRUD endpoints; their handlers are stubbed
 * and throw "not yet ported" until Phase 4 ports each controller method.
 *
 * v5 mounts custom routes at /api + the path exactly as written — it does NOT
 * namespace them by content type, so each path keeps its v3 plural prefix.
 * The `01-` filename prefix matters: route files load in alphabetical order and
 * the core router's `/<plural>/:id` would otherwise shadow static paths like
 * `/<plural>/basic`.
 */
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/tasks/email',
      handler: 'task.email',
    },
    {
      method: 'GET',
      path: '/tasks/hours',
      handler: 'task.hours',
    },
    // the Tasques menu dot of the logged-in person (issues/307)
    {
      method: 'GET',
      path: '/tasks/alerts',
      handler: 'task.alerts',
    },
    // the order of the tasks of one day in the Llista (issues/482)
    {
      method: 'PUT',
      path: '/tasks/day-order',
      handler: 'task.dayOrder',
    },
  ],
};
