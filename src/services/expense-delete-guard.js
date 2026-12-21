'use strict';
/* global strapi */

/**
 * Deleting an expense (issues/511): received invoices and other expenses
 * (diets included). VeriFactu only records issued invoices, so what an expense
 * can break is VAT and IRPF: once settled («Salda», vat_paid_date /
 * irpf_paid_date) or filed in a model, deleting it would leave the return out
 * of step with the app. So an expense can be deleted when:
 *   - «Modificable» is not off;
 *   - it is not paid: no paid flag or date, no partial payments, no Tresoreria
 *     / bank reconciliation validation;
 *   - its VAT and IRPF are not settled and it is in no filed VAT return.
 * A document of zero (total, VAT and IRPF) moves no money: «paid» doesn't stop
 * it (a diet left at zero), the other rules still do.
 *
 * The front mirrors the field rules (src/domain/expenseDelete.js) to disable
 * the button; the validations and filed returns are only checked here.
 */

const { storedPayments } = require('./partial-payments');

const CENT = 0.005;

const KIND_BY_UID = {
  'api::received-invoice.received-invoice': 'received-invoices',
  'api::received-expense.received-expense': 'received-expenses',
};

const isZero = (v) => Math.abs(Number(v) || 0) < CENT;

/** A document that moves no money: total, VAT and IRPF all zero. */
function isZeroDocument(doc) {
  return isZero(doc.total) && isZero(doc.total_vat) && isZero(doc.total_irpf);
}

/** The reasons readable from the document itself (the front shows the same). */
function fieldBlockers(doc) {
  const reasons = [];
  if (doc.updatable === false) reasons.push('té «Modificable» desactivat');
  if (!isZeroDocument(doc) && (doc.paid || doc.paid_date || storedPayments(doc).length)) {
    reasons.push('està pagada o té pagaments');
  }
  if (doc.vat_paid_date) reasons.push("té l'IVA saldat");
  if (doc.irpf_paid_date) reasons.push("té l'IRPF saldat");
  return reasons;
}

const QUARTERS = { 1: '1T', 2: '2T', 3: '3T', 4: '4T' };

function returnLabel(r) {
  const period = r.model === '390' || !r.period ? '' : ` ${QUARTERS[r.period] || r.period}`;
  return `model ${r.model || ''}${period} ${r.year || ''}`.replace(/\s+/g, ' ').trim();
}

/** Every reason the expense can't be deleted; empty when it can. */
async function deleteBlockers(uid, doc) {
  const kind = KIND_BY_UID[uid];
  if (!doc || !kind) return [];
  const reasons = fieldBlockers(doc);

  if (!isZeroDocument(doc)) {
    const validated = await strapi.db
      .query('api::treasury-validation.treasury-validation')
      .count({ where: { entity_type: kind, entity_id: doc.id } });
    if (validated > 0) reasons.push('està validada a Tresoreria o a la conciliació bancària');
  }

  const returns = await strapi.db
    .query('api::vat-return.vat-return')
    .findMany({ select: ['id', 'model', 'year', 'period', 'documents'] });
  const filed = returns.filter((r) => {
    let docs = r.documents;
    if (typeof docs === 'string') {
      try {
        docs = JSON.parse(docs);
      } catch {
        docs = null;
      }
    }
    return docs && typeof docs === 'object' &&
      Object.values(docs).some((d) => d && d.kind === kind && Number(d.id) === Number(doc.id));
  });
  if (filed.length) reasons.push(`és en un model d'IVA presentat (${filed.map(returnLabel).join(', ')})`);

  return reasons;
}

/**
 * What goes with the expense: its «Assignar document» rows (project-document)
 * and the dirty mark of the projects whose lines it covered (the phase lines
 * stay, as a forecast without document).
 */
async function cleanUpLinks(uid, doc) {
  const kind = KIND_BY_UID[uid];
  if (!doc || !kind) return [];
  const field = kind === 'received-invoices' ? 'received_invoice' : 'received_expense';
  const linkField = kind === 'received-invoices' ? 'invoice' : 'expense';
  const rows = await strapi.db.query('api::project-document.project-document').findMany({
    where: { [field]: doc.id },
    select: ['id'],
    populate: { project: { select: ['id'] } },
  });
  for (const row of rows) {
    await strapi.db.query('api::project-document.project-document').delete({ where: { id: row.id } });
  }
  const projectIds = rows.map((r) => r.project && r.project.id).filter(Boolean);
  return { projectIds, phaseWhere: { [linkField]: doc.id } };
}

module.exports = { deleteBlockers, fieldBlockers, isZeroDocument, cleanUpLinks, KIND_BY_UID };
