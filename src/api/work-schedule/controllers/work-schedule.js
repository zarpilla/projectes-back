'use strict';

/**
 * work-schedule controller (v5): core CRUD, with the v3 query params the front
 * still sends (_limit, _sort…). «Hores de jornada laboral» (issues/475).
 */
const { createCoreController } = require('@strapi/strapi').factories;
const { adaptCtxQuery } = require('../../../services/query-adapter');

module.exports = createCoreController('api::work-schedule.work-schedule', () => ({
  async find(ctx) {
    adaptCtxQuery(ctx);
    return super.find(ctx);
  },
}));
