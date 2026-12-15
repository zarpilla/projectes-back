'use strict';

/**
 * «Impuls comercialització» (issues/489). Only custom routes: the settings are
 * read and written through the controller, which gives a member only her own
 * access and filters, and the points list is computed.
 */
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/commercial-impulse/settings',
      handler: 'commercial-impulse.settings',
    },
    {
      method: 'PUT',
      path: '/commercial-impulse/settings',
      handler: 'commercial-impulse.updateSettings',
    },
    {
      method: 'GET',
      path: '/commercial-impulse/points',
      handler: 'commercial-impulse.points',
    },
  ],
};
