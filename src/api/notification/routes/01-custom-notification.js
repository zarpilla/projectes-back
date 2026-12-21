'use strict';

/**
 * The logged-in person's notifications (issues/462): the red counters of the
 * side menu and the elements they stand for. Her own rows only; no core CRUD
 * routes: the rows are written by services/notifications.js.
 */
module.exports = {
  routes: [
    { method: 'GET', path: '/notifications/counts', handler: 'notification.counts' },
    { method: 'GET', path: '/notifications/mine', handler: 'notification.mine' },
    { method: 'POST', path: '/notifications/read', handler: 'notification.markRead' },
  ],
};
