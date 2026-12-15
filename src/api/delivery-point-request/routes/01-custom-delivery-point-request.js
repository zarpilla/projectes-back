'use strict';

/**
 * GET /delivery-point-requests/pending: how many requests wait for the
 * office's decision, for the red counter of the menu (issues/490). Listed
 * before the core router, whose `/delivery-point-requests/:id` would take it.
 */
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/delivery-point-requests/pending',
      handler: 'delivery-point-request.pending',
    },
  ],
};
