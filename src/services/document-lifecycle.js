'use strict';
/* global strapi */

/**
 * Shared v5 lifecycles for "document" entities — ported from the identical v3
 * model files (diet, ticket, emitted-grant, received-grant, received-invoice,
 * received-expense, received-income).
 *
 * Common behavior:
 *   - beforeCreate/beforeUpdate: serie-based code numbering (SERIE-000N) and
 *     totals calculation (from lines when present, else from base fields)
 *   - beforeUpdate: updatable guard (updatable_admin bypass, reset after use)
 *   - beforeDelete: updatable guard
 *   - afterCreate/afterUpdate/beforeDelete: mark linked projects dirty for the
 *     totals-refresh queue (P4.10 scheduler)
 *
 * Options:
 *   - withPaymentMethod: default payment_method (first in DB) and derive
 *     bank_account from it (received-* documents)
 *   - withContactInfo: denormalize contact fields into contact_info
 *     (received-* documents)
 *   - withPartialPayments: check `partial_payments` against the total and
 *     derive paid / paid_date from it (issues/412)
 *   - withDeleteGuard: expenses (issues/511): refuse deleting a paid, settled
 *     or filed one (services/expense-delete-guard), drop its «Assignar
 *     document» rows and mark the projects of its lines dirty
 *   - skipTotalsOnInternal: skip totals recalc when the internal admin flag is
 *     set on update (received-* use the v3 `_internal` convention; in v5 the
 *     flag is `updatable_admin`-style passthrough data, kept as `_internal`)
 *
 * @param {object} opts
 * @param {string} opts.uid       v5 UID, e.g. 'api::diet.diet'
 * @param {string} opts.entity    label for error messages, e.g. 'diet'
 * @param {boolean} opts.hasLines true when totals are computed from a lines component
 * @param {boolean} [opts.withPaymentMethod=false]
 * @param {boolean} [opts.withContactInfo=false]
 * @param {boolean} [opts.skipTotalsOnInternal=false]
 * @param {boolean} [opts.withPartialPayments=false]
 * @param {boolean} [opts.withDeleteGuard=false]
 */
const { scheduleFromEntityProjects, scheduleFromPhaseRows } = require('../api/project/services/totalsRefreshScheduler');
const { relationId } = require('./relation-input');
const { applyPartialPayments } = require('./partial-payments');
const { applyPaidByUser } = require('../api/treasury/services/reimbursements');
const { deleteBlockers, cleanUpLinks } = require('./expense-delete-guard');
// A plain Error from a lifecycle surfaces as a bare 500 'Internal Server Error',
// so the rule that rejected the write never reaches the user. ApplicationError
// answers 400 with the message, which the views already display.
const { errors: { ApplicationError } } = require('@strapi/utils');

function createDocumentLifecycles({
  uid,
  entity,
  hasLines,
  withPaymentMethod = false,
  withContactInfo = false,
  skipTotalsOnInternal = false,
  withPartialPayments = false,
  withDeleteGuard = false,
  // «Pagat per» (issues/510): paid by a person, owed to her
  withPaidByUser = false,
}) {
  return {
    async beforeCreate(event) {
      const data = event.params.data;
      if (withPaymentMethod) await applyPaymentMethod(data, null);
      if (withContactInfo) await fillContactInfo(data);
      await calculateTotals(data);
      if (withPartialPayments) applyPartialPayments(data);
      if (withPaidByUser) applyPaidByUser(data);
    },
    async afterCreate(event) {
      scheduleFromEntityProjects(event.result);
    },
    async beforeUpdate(event) {
      const data = event.params.data;
      // who paid it (issues/510): taking it off forgets its reimbursement
      const existing = await strapi.db.query(uid).findOne({
        where: event.params.where,
        ...(withPaidByUser ? { populate: { paid_by_user: { select: ['id'] } } } : {}),
      });
      if (existing && existing.updatable === false && !(data.updatable_admin === true)) {
        throw new ApplicationError(`${entity} NOT updatable`);
      }
      if (withPaymentMethod && existing) {
        await applyPaymentMethod(data, existing.payment_method);
      }
      if (withContactInfo) await fillContactInfo(data);

      const skipTotals = skipTotalsOnInternal && data._internal === true;
      if (!skipTotals) {
        data.updatable_admin = false;
        await calculateTotals(data, true);
      }
      if (withPartialPayments) applyPartialPayments(data, existing);
      if (withPaidByUser) applyPaidByUser(data, existing);
    },
    async afterUpdate(event) {
      scheduleFromEntityProjects(event.result);
      scheduleFromEntityProjects(event.params.data);
    },
    async beforeDelete(event) {
      // the projects too: without them no project was marked dirty on delete
      const existing = await strapi.db.query(uid).findOne({
        where: event.params.where,
        populate: { project: { select: ['id'] }, projects: { select: ['id'] } },
      });
      if (withDeleteGuard && existing) {
        const reasons = await deleteBlockers(uid, existing);
        if (reasons.length) throw new ApplicationError(`No es pot esborrar: ${reasons.join(', ')}.`);
        const { projectIds, phaseWhere } = await cleanUpLinks(uid, existing);
        await scheduleFromPhaseRows('api::phase-expense.phase-expense', phaseWhere, projectIds);
      } else if (existing && existing.updatable === false) {
        throw new ApplicationError(`${entity} NOT updatable`);
      }
      scheduleFromEntityProjects(existing);
    },
  };

  // Default payment_method to the first one in DB; derive bank_account from it.
  async function applyPaymentMethod(data, previousPaymentMethod) {
    if (!relationId(data.payment_method) && previousPaymentMethod == null) {
      const first = await strapi.db
        .query('api::payment-method.payment-method')
        .findOne({ populate: { bank_account: true } });
      if (first) {
        data.payment_method = first.id;
      }
    }
    const paymentMethodId = relationId(data.payment_method);
    if (paymentMethodId) {
      const paymentMethod = await strapi.db
        .query('api::payment-method.payment-method')
        .findOne({ where: { id: paymentMethodId }, populate: { bank_account: true } });
      if (paymentMethod && paymentMethod.bank_account) {
        data.bank_account = paymentMethod.bank_account.id || paymentMethod.bank_account;
      }
    }
  }

  // Denormalize contact fields into contact_info (v3 filled it on every write).
  async function fillContactInfo(data) {
    if (data.contact) {
      const contactId = relationId(data.contact);
      if (contactId) {
        const contact = await strapi.db.query('api::contact.contact').findOne({ where: { id: contactId } });
        if (contact) {
          data.contact_info = {
            name: contact.name || null,
            nif: contact.nif || null,
            address: contact.address || null,
            postcode: contact.postcode || null,
            city: contact.city || null,
            state: contact.state || null,
            country: contact.country || null,
          };
        }
      }
    }
  }

  function resolveLines(lines) {
    return resolveComponentLines(uid, lines);
  }

  async function calculateTotals(data, isUpdate) {
    // A partial update that does not touch the lines (assigning a project, a
    // payment, …) must keep the stored totals rather than zero them.
    if (hasLines && !(isUpdate && data.lines === undefined)) {
      data.total_base = 0;
      data.total_vat = 0;
      data.total_irpf = 0;
      data.total = 0;
    }

    // Serie-based code numbering: SERIE-000N. Without a series there is
    // nothing to number from: a findOne on `id: undefined` throws in v5 and the
    // API answered 500 to a POST/PUT without `serial` (the form always sends
    // one; an API client may not). Same guard as quote and emitted-invoice.
    const serialId = data.code ? null : relationId(data.serial);
    if (serialId) {
      const serial = await strapi.db.query('api::serie.serie').findOne({ where: { id: serialId } });
      if (serial) {
        if (!data.number) {
          const existing = await strapi.db.query(uid).findMany({
            where: { serial: serialId },
          });
          data.number = existing.length + 1;
        }
        const zeroPad = (num, places) => String(num).padStart(places, '0');
        const places = serial.leadingZeros || 1;
        data.code = `${serial.name}-${zeroPad(data.number, places)}`;
      }
    }

    if (hasLines && data.lines) {
      Object.assign(data, computeLineTotals(await resolveLines(data.lines)));
    } else if (!hasLines) {
      data.total = (data.total_base || 0) + (data.total_vat || 0) - (data.total_irpf || 0);
    }
  }
}

/**
 * Returns the lines of a document of type `uid` with their VALUES.
 *
 * v5 inserts the component rows before the db lifecycle runs and replaces the
 * payload's objects with bare references — `{ id, __pivot }` — so `data.lines`
 * no longer carries `base`, `quantity` or `vat`. v3 handed the model the raw
 * objects; run on references, the same arithmetic saved every document with a
 * 0.00 total (which the treasury and the stats then showed). Same fix as
 * emitted-invoice's resolveLines, but the component differs per document
 * type, so it is read from the schema. Also used by quotes (issues/022).
 */
async function resolveComponentLines(uid, lines) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  const refs = lines.filter((l) => l && l.id !== undefined && l.base === undefined);
  if (refs.length === 0) return lines;
  const ct = strapi.contentTypes[uid];
  const component = ct && ct.attributes && ct.attributes.lines && ct.attributes.lines.component;
  if (!component) return lines;
  const rows = await strapi.db
    .query(component)
    .findMany({ where: { id: { $in: refs.map((l) => l.id) } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  // Keep any line that already carried its values (a caller passing raw objects).
  return lines.map((l) => (l && l.base === undefined && byId.has(l.id) ? byId.get(l.id) : l));
}

/**
 * total_base / total_vat / total_irpf / total from line VALUES (not the bare
 * `{ id }` references v5 leaves in a lifecycle payload). Shared with the
 * recalcZeroDocumentTotals startup script so both compute the same numbers.
 */
// Each line's base, VAT and IRPF are rounded to cents before adding them up,
// as the views show them and as Facturae sends them (face-queue
// getInvoiceLineAmounts): adding unrounded lines gave a base a cent away from
// the sum of its lines (emitted invoice 642, issues/073).
const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

function computeLineTotals(lines) {
  let total_base = 0;
  let total_vat = 0;
  let total_irpf = 0;
  (lines || []).forEach((i) => {
    if (!i) return;
    let base = (i.base ? i.base : 0) * (i.quantity ? i.quantity : 0);
    if (i.discount) {
      base = base * (1 - i.discount / 100.0);
    }
    base = round2(base);
    total_base += base;
    total_vat += round2((base * (i.vat ? i.vat : 0)) / 100.0);
    total_irpf += round2((base * (i.irpf ? i.irpf : 0)) / 100.0);
  });
  total_base = round2(total_base);
  total_vat = round2(total_vat);
  total_irpf = round2(total_irpf);
  return { total_base, total_vat, total_irpf, total: round2(total_base + total_vat - total_irpf) };
}

/**
 * Quote totals: same as the other documents. v3 left IRPF out of quotes, so the
 * stored total differed from the form's whenever a line had IRPF (issues/011).
 */
const computeQuoteTotals = computeLineTotals;

module.exports = { createDocumentLifecycles, computeLineTotals, computeQuoteTotals, resolveComponentLines };
