'use strict';

/**
 * invoice-inbox core service (v5), issues/493. The import logic lives in
 * services/invoice-inbox-import.js.
 */
const { createCoreService } = require('@strapi/strapi').factories;

module.exports = createCoreService('api::invoice-inbox.invoice-inbox');
