'use strict';
/* global strapi */
const { getMe } = require('../../../../services/me-settings');
const { applyPartialPayments, storedPayments, splitPayments } = require('../../../../services/partial-payments');

/**
 * payroll lifecycles (v5). Ported from v3 api/payroll/models/payroll.js.
 * Defaults the bank account to the payroll account when not provided.
 *
 * A bestreta can be paid in several goes (issues/460): `partial_payments`
 * add up to the net (`net_base`, what the person gets) and set `paid` /
 * `paid_date`, as on invoices and expenses (issues/412). With payments, a
 * plain «paid» from Bestretes' «Paga» adds what is pending as the last one.
 *
 * The date of «Pagament» rules (issues/466): marking a bestreta paid, or
 * changing the date it was paid on, moves the date of its net («Salari net a
 * percebre per la treballadora»), which is the one Tresoreria shows. A save
 * that leaves «Pagament» as it was doesn't touch it (bestretes paid before
 * this keep their dates), nor one with partial payments, where each payment
 * has its own date and the net date is the one expected for the rest.
 */
const PARTIAL = { totalField: 'net_base', totalLabel: "l'import net de la bestreta" };

const { errors: { ApplicationError } } = require('@strapi/utils');

const day = (v) => (v ? String(v).substring(0, 10) : null);
const idOf = (v) => (v && typeof v === 'object' ? v.id : v);

// One extra payment a person and month (issues/474): «Crea» on the month and
// «Crear bestretes» each looked before saving, so both at once could make two.
async function refuseSecondExtra(data) {
  if (!data || data.extra !== true) return;
  const user = idOf(data.users_permissions_user);
  const year = idOf(data.year);
  const month = idOf(data.month);
  if (!user || !year || !month) return;
  const existing = await strapi.db.query('api::payroll.payroll').findOne({
    where: { extra: true, users_permissions_user: { id: user }, year: { id: year }, month: { id: month } },
    select: ['id'],
  });
  if (existing) throw new ApplicationError("Ja hi ha la paga extra d'aquest mes");
}

function netDateFollowsPayment(data, existing) {
  const value = (field) => (data[field] !== undefined ? data[field] : existing && existing[field]);
  const paidDate = day(value('paid_date'));
  if (!value('paid') || !paidDate) return;
  if (storedPayments({ partial_payments: value('partial_payments') }).length) return;
  if (existing && existing.paid && day(existing.paid_date) === paidDate) return;
  data.net_date = paidDate;
}

module.exports = {
  async beforeCreate(event) {
    await refuseSecondExtra(event.params.data);
    const me = await getMe();
    if (me && me.bank_account_payroll && !event.params.data.bank_account) {
      event.params.data.bank_account = me.bank_account_payroll;
    }
    applyPartialPayments(event.params.data, null, PARTIAL);
    netDateFollowsPayment(event.params.data, null);
  },

  async beforeUpdate(event) {
    const data = event.params.data || {};
    if (data.partial_payments === undefined && data.net_base === undefined && data.paid === undefined && data.paid_date === undefined) return;
    const existing = await strapi.db.query('api::payroll.payroll').findOne({ where: event.params.where });
    // «Paga» of Bestretes ({ paid: true, paid_date }) on one paid in part:
    // what is still pending becomes the last payment, on that day
    const stored = storedPayments(existing);
    if (data.paid === true && data.partial_payments === undefined && stored.length) {
      const split = splitPayments({ ...existing, net_base: data.net_base !== undefined ? data.net_base : existing.net_base }, 'net_base');
      if (split && split.pending) {
        const date = String(data.paid_date || new Date().toISOString()).substring(0, 10);
        data.partial_payments = [...stored, { date, amount: split.pending }];
      }
    }
    if (data.partial_payments !== undefined || data.net_base !== undefined || stored.length) {
      applyPartialPayments(data, existing, PARTIAL);
    }
    netDateFollowsPayment(data, existing);
  },
};
