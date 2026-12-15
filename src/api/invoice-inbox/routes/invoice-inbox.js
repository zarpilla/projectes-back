'use strict';

/**
 * invoice-inbox core router (v5), issues/493. Full access only (projects or
 * admin): not listed in services/app-access-rules.js.
 */
const { createCoreRouter } = require('@strapi/strapi').factories;

module.exports = createCoreRouter('api::invoice-inbox.invoice-inbox');
