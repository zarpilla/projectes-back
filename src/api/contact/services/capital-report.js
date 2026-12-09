'use strict';

/**
 * Informes › Aportacions de capital (issues/486): every contribution to the
 * cooperative's capital recorded on the contacts (the repeatable component
 * `capital_contributions`, services/capital-contributions.js), one row each
 * with its contact's name. The front adds them up per person.
 *
 * One query over the component's join table instead of loading every contact
 * with its components.
 */
const CAPITAL_SQL = `
  SELECT c.id AS contact_id, c.name, c.trade_name,
         cc.id, cc.date, cc.amount, cc.comment
  FROM contacts_cmps j
  JOIN contacts c ON c.id = j.entity_id
  JOIN components_partners_capital_contributions cc ON cc.id = j.cmp_id
  WHERE j.component_type = 'partners.capital-contribution'
    AND j.field = 'capital_contributions'
  ORDER BY c.name, cc.date, j.\`order\``;

const day = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    // a DATE column comes as a local-midnight Date from mysql2
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};

/** [{ contact_id, name, trade_name, id, date: 'YYYY-MM-DD'|null, amount: number|null, comment }] */
async function capitalContributionRows(app = global.strapi) {
  const result = await app.db.connection.raw(CAPITAL_SQL);
  const rows = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result.rows || result;
  return rows.map((r) => ({
    contact_id: r.contact_id,
    name: r.name,
    trade_name: r.trade_name || null,
    id: r.id,
    date: day(r.date),
    amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
    comment: r.comment || null,
  }));
}

module.exports = { capitalContributionRows, CAPITAL_SQL };
