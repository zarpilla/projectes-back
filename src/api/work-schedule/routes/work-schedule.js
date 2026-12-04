'use strict';

/**
 * work-schedule core router (v5): the hours screens read the schedules, admins
 * write them from Taules auxiliars (issues/475).
 */
const { createCoreRouter } = require('@strapi/strapi').factories;

module.exports = createCoreRouter('api::work-schedule.work-schedule', {
  config: {
    create: { policies: ['global::isAdmin'] },
    update: { policies: ['global::isAdmin'] },
    delete: { policies: ['global::isAdmin'] },
  },
});
