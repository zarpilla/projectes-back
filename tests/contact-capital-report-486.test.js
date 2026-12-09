'use strict';

/**
 * issues/486 (2026-12-09, Resilience): Informes › Aportacions de capital. The
 * contributions recorded on the contacts, one row each with the contact's name,
 * from GET /api/contacts/capital (full access only, like the partners' money).
 */

const { capitalContributionRows, CAPITAL_SQL } = require('../src/api/contact/services/capital-report');

describe('capital contributions report (issues/486)', () => {
  it('reads the component rows of every contact, with dates as days and amounts as numbers', async () => {
    let sql = null;
    const app = {
      db: {
        connection: {
          raw: async (q) => {
            sql = q;
            return [[
              { contact_id: 4, name: 'Anna', trade_name: null, id: 11, date: new Date(2025, 0, 1), amount: '300.00', comment: null },
              { contact_id: 4, name: 'Anna', trade_name: '', id: 12, date: '2026-02-17', amount: '-50.50', comment: 'Retorn' },
              { contact_id: 7, name: 'Pau', trade_name: 'Cal Pau', id: 13, date: null, amount: null, comment: 'Sense import' },
            ], []];
          },
        },
      },
    };
    expect(await capitalContributionRows(app)).toEqual([
      { contact_id: 4, name: 'Anna', trade_name: null, id: 11, date: '2025-01-01', amount: 300, comment: null },
      { contact_id: 4, name: 'Anna', trade_name: null, id: 12, date: '2026-02-17', amount: -50.5, comment: 'Retorn' },
      { contact_id: 7, name: 'Pau', trade_name: 'Cal Pau', id: 13, date: null, amount: null, comment: 'Sense import' },
    ]);
    expect(sql).toBe(CAPITAL_SQL);
    expect(sql).toMatch(/component_type = 'partners\.capital-contribution'/);
    expect(sql).toMatch(/field = 'capital_contributions'/);
  });

  it('has a route before /contacts/:id, granted to the logged-in role, for full access only', () => {
    const { routes } = require('../src/api/contact/routes/01-custom-contact');
    const index = routes.findIndex((r) => r.path === '/contacts/capital');
    expect(routes[index]).toEqual({ method: 'GET', path: '/contacts/capital', handler: 'contact.capital' });
    const source = require('fs').readFileSync(require.resolve('../src/services/bootstrap-permissions'), 'utf8');
    expect(source).toMatch(/contacts: \[[^\]]*'capital'/);
    const rules = require('fs').readFileSync(require.resolve('../src/services/app-access-rules'), 'utf8');
    expect(rules).not.toMatch(/'capital'/);
  });
});
