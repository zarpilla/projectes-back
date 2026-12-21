'use strict';
/* global strapi */

/**
 * Reimbursements to people (issues/510): a member or worker pays a received
 * invoice or expense of the cooperative out of her own pocket, and the
 * cooperative pays it back to her later, once a month or whenever.
 *
 * - The document gets «Pagat per» (`paid_by_user`): it is paid to the
 *   provider, on the day she paid it (`paid_date`), and the cooperative owes
 *   its total to her until `reimbursed_date`. No partial payments on it.
 * - Her diets (received expenses of the «Dieta» type addressed to the contact
 *   linked to her user, issues/476) are also owed to her: they are pending
 *   until paid, as before.
 * - «Reemborsaments» (a tab of Tresoreria) lists them per person and marks
 *   them reimbursed, on a date and a bank account, or «dins de la nòmina»
 *   (`reimbursed_in_payroll`): then Tresoreria shows them with that month's
 *   bestretes.
 * - Tresoreria: the documents paid by a person don't leave the bank on their
 *   own; one line «Reemborsament a <persona>» per person, date and account
 *   does, pending on the last day of the month she paid (decided on
 *   issues/510), or on the day it was reimbursed.
 *
 * Only the full-access staff reach the endpoints (app-access-rules lists none
 * for other permissions); a worker saving her own diet can't set these
 * fields (DIET_OFFICE_FIELDS, middlewares/app-permissions.js).
 */
const moment = require('moment');
const changeLog = require('../../../services/change-log');
const { relationId } = require('../../../services/relation-input');
const { splitPayments, round2 } = require('../../../services/partial-payments');

const DIET_DOCUMENT_TYPE = 4;
const KINDS = {
  'received-invoices': 'api::received-invoice.received-invoice',
  'received-expenses': 'api::received-expense.received-expense',
};
const SCALARS = ['paid', 'paid_date', 'reimbursed_date', 'reimbursed_in_payroll'];
const DAY = 'YYYY-MM-DD';

class ReimbursementError extends Error {}

const isDay = (value) => typeof value === 'string' && moment(value, DAY, true).isValid();
const dayOf = (value) => {
  if (!value) return null;
  const m = moment(value instanceof Date ? value : String(value).substring(0, 10), DAY);
  return m.isValid() ? m.format(DAY) : null;
};
const endOfMonth = (day) => moment(day, DAY).endOf('month').format(DAY);
const personName = (user) => (user && (user.username || user.email)) || '?';

/** Is a lifecycle payload clearing this relation (null, `set: []`, only a disconnect)? */
function isClearing(value) {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Array.isArray(value.set)) return value.set.length === 0;
  const connects = Array.isArray(value.connect) ? value.connect.length : 0;
  return connects === 0 && Array.isArray(value.disconnect) && value.disconnect.length > 0;
}

/**
 * Lifecycle rule (create and update of received invoices and expenses): a
 * document with «Pagat per» is paid, on the day she paid it (the emission
 * date when none is given), without partial payments. Taking «Pagat per» off
 * a document that had it forgets its reimbursement; an empty «Pagat per» on
 * one that never had it (every save of a diet sends one) leaves its
 * reimbursement alone: a diet keeps it in the same fields.
 */
function applyPaidByUser(data, existing = null) {
  if (!data || !Object.prototype.hasOwnProperty.call(data, 'paid_by_user')) return;
  if (relationId(data.paid_by_user)) {
    data.paid = true;
    data.paid_date =
      dayOf(data.paid_date) || dayOf(existing && existing.paid_date) || dayOf(data.emitted) || dayOf(existing && existing.emitted);
    data.partial_payments = [];
  } else if (isClearing(data.paid_by_user) && existing && relationId(existing.paid_by_user)) {
    data.reimbursed_date = null;
    data.reimbursed_in_payroll = false;
    data.reimbursed_bank_account = null;
  }
}

const isDiet = (doc, kind) =>
  kind === 'received-expenses' && relationId(doc.document_type) === DIET_DOCUMENT_TYPE;

/**
 * Who a document is owed to, or null: «Pagat per», else, on a diet, the user
 * of its contact. `diet` tells which one.
 */
function ownerOf(doc, kind) {
  if (doc.paid_by_user && relationId(doc.paid_by_user)) return { user: doc.paid_by_user, diet: false };
  const contactUser = doc.contact && doc.contact.users_permissions_user;
  if (isDiet(doc, kind) && contactUser && relationId(contactUser)) return { user: contactUser, diet: true };
  return null;
}

/**
 * A document as «Reemborsaments» shows it, or null when nobody is owed it.
 * `paid_on` is when she paid (a diet: its date); `amount` what she is owed (a
 * diet paid in part: what is left).
 */
function reimbursementOf(doc, kind) {
  const owner = ownerOf(doc, kind);
  if (!owner) return null;
  const { user, diet } = owner;
  const reimbursedOn = diet ? (doc.paid ? dayOf(doc.reimbursed_date) || dayOf(doc.paid_date) : null) : dayOf(doc.reimbursed_date);
  const split = diet && !doc.paid ? splitPayments(doc) : null;
  const amount = round2(split ? split.pending : Number(doc.total) || 0);
  const paidOn = diet ? dayOf(doc.emitted) : dayOf(doc.paid_date) || dayOf(doc.emitted);
  const bank = diet ? doc.bank_account : doc.reimbursed_bank_account;
  const firstLine = Array.isArray(doc.lines) && doc.lines.length ? doc.lines[0] : null;
  return {
    kind,
    id: doc.id,
    code: doc.code || null,
    diet,
    user: { id: relationId(user), name: personName(user) },
    contact: (doc.contact && doc.contact.name) || null,
    concept: doc.document_concept || (firstLine && firstLine.concept) || null,
    emitted: dayOf(doc.emitted),
    paid_on: paidOn,
    amount,
    total: round2(Number(doc.total) || 0),
    reimbursed: Boolean(reimbursedOn),
    reimbursed_date: reimbursedOn,
    reimbursed_in_payroll: Boolean(doc.reimbursed_in_payroll),
    bank_account: bank && bank.id ? { id: bank.id, name: bank.name || null } : null,
    partial: Boolean(split),
    to: `/document/${doc.id}/${kind}`,
  };
}

const USER_SELECT = { select: ['id', 'username', 'email'] };
const listPopulate = (kind) => ({
  paid_by_user: USER_SELECT,
  contact: { select: ['id', 'name'], populate: { users_permissions_user: USER_SELECT } },
  bank_account: { select: ['id', 'name'] },
  reimbursed_bank_account: { select: ['id', 'name'] },
  lines: true,
  ...(kind === 'received-expenses' ? { document_type: { select: ['id'] } } : {}),
});

const whereOwed = (kind) =>
  kind === 'received-expenses'
    ? {
        $or: [
          { paid_by_user: { id: { $notNull: true } } },
          { document_type: { id: DIET_DOCUMENT_TYPE }, contact: { users_permissions_user: { id: { $notNull: true } } } },
        ],
      }
    : { paid_by_user: { id: { $notNull: true } } };

/**
 * GET /treasuries/reimbursements: what is owed to people, as a list.
 * Filters: `from`/`to` (when she paid), `state` (pending, reimbursed, all;
 * pending by default), `user` (id).
 */
async function listReimbursements(query = {}) {
  const from = isDay(query.from) ? query.from : null;
  const to = isDay(query.to) ? query.to : null;
  const state = ['pending', 'reimbursed', 'all'].includes(query.state) ? query.state : 'pending';
  const userId = Number(query.user) || null;
  const rows = [];
  for (const [kind, uid] of Object.entries(KINDS)) {
    const docs = await strapi.db.query(uid).findMany({ where: whereOwed(kind), populate: listPopulate(kind) });
    for (const doc of docs) {
      const row = reimbursementOf(doc, kind);
      if (!row) continue;
      if (userId && row.user.id !== userId) continue;
      if (state === 'pending' && row.reimbursed) continue;
      if (state === 'reimbursed' && !row.reimbursed) continue;
      if (from && (!row.paid_on || row.paid_on < from)) continue;
      if (to && (!row.paid_on || row.paid_on > to)) continue;
      rows.push(row);
    }
  }
  rows.sort(
    (a, b) =>
      a.user.name.localeCompare(b.user.name, 'ca') ||
      String(a.paid_on || '').localeCompare(String(b.paid_on || '')) ||
      a.id - b.id,
  );
  return rows;
}

const documentsOf = (list) => {
  const out = [];
  const seen = new Set();
  for (const d of Array.isArray(list) ? list : []) {
    const id = Number(d && d.id);
    if (!d || !KINDS[d.kind] || !Number.isInteger(id) || id <= 0) continue;
    const key = `${d.kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: d.kind, id });
  }
  return out;
};

/** Sets a to-one relation straight in its link table (no lifecycle, as «Salda»). */
async function setLink(uid, field, id, targetId) {
  const { joinTable } = strapi.db.metadata.get(uid).attributes[field] || {};
  if (!joinTable) return;
  const knex = strapi.db.connection;
  const own = joinTable.joinColumn.name;
  const other = joinTable.inverseJoinColumn.name;
  await knex(joinTable.name).where({ [own]: id }).del();
  if (targetId) await knex(joinTable.name).insert({ [own]: id, [other]: targetId });
}

async function loadOwed(kind, id) {
  const doc = await strapi.db.query(KINDS[kind]).findOne({ where: { id }, populate: listPopulate(kind) });
  return doc ? { doc, row: reimbursementOf(doc, kind) } : null;
}

async function writeRaw(uid, id, values, fields) {
  const { tableName } = strapi.db.metadata.get(uid);
  const before = changeLog.isTracked(uid) ? await changeLog.rowWith(uid, { id }, fields).catch(() => null) : null;
  await strapi.db.connection(tableName).where({ id }).update(values);
  await changeLog.logRawUpdate(uid, before, fields);
}

/**
 * POST /treasuries/reimbursements/mark { documents: [{ kind, id }], date,
 * bank_account, in_payroll }: reimbursed on `date`, from `bank_account` (none
 * in the payroll: the payroll's account). A diet is paid then too. Straight to
 * the tables, as «Salda»: a locked document is reimbursed too. What is not
 * owed, already reimbursed, or a diet paid in part, is skipped.
 */
async function markReimbursed(body = {}) {
  const date = body.date;
  if (!isDay(date)) throw new ReimbursementError('Cal la data del reemborsament (AAAA-MM-DD).');
  // what was paid, as «Salda» and a pending document in Tresoreria (issues/415)
  if (date > moment().format(DAY)) throw new ReimbursementError('La data del reemborsament no pot ser futura.');
  const documents = documentsOf(body.documents);
  if (!documents.length) throw new ReimbursementError('Tria algun document.');
  const inPayroll = body.in_payroll === true;
  const bankId = inPayroll ? null : relationId(body.bank_account) || null;
  if (bankId) {
    const bank = await strapi.db.query('api::bank-account.bank-account').findOne({ where: { id: bankId } });
    if (!bank) throw new ReimbursementError('El compte bancari no existeix.');
  }
  const marked = [];
  const skipped = [];
  let total = 0;
  for (const { kind, id } of documents) {
    const uid = KINDS[kind];
    const found = await loadOwed(kind, id);
    const row = found && found.row;
    // nor before she paid it
    if (!row || row.reimbursed || row.partial || (row.paid_on && date < row.paid_on)) {
      skipped.push({ kind, id });
      continue;
    }
    if (row.diet) {
      await writeRaw(
        uid,
        id,
        { paid: true, paid_date: date, reimbursed_date: date, reimbursed_in_payroll: inPayroll },
        SCALARS,
      );
      if (bankId) await setLink(uid, 'bank_account', id, bankId);
    } else {
      await writeRaw(uid, id, { reimbursed_date: date, reimbursed_in_payroll: inPayroll }, SCALARS);
      await setLink(uid, 'reimbursed_bank_account', id, bankId);
    }
    marked.push({ kind, id });
    total += row.amount;
  }
  return { date, in_payroll: inPayroll, count: marked.length, total: round2(total), marked, skipped };
}

const VALIDATION = 'api::treasury-validation.treasury-validation';

/**
 * Whether Tresoreria or «Conciliació» validated the reimbursement of a
 * document (`<kind>:<id>:reimbursement`; a diet's own line, `<kind>:<id>`).
 */
async function isValidated(kind, id, diet) {
  const subTypes = [{ sub_type: 'reimbursement' }, ...(diet ? [{ sub_type: { $null: true } }] : [])];
  const found = await strapi.db.query(VALIDATION).findOne({ where: { entity_type: kind, entity_id: id, $or: subTypes } });
  return Boolean(found);
}

/**
 * POST /treasuries/reimbursements/unmark { documents }: pending again. A diet
 * reimbursed here is unpaid again; one paid from its own form isn't touched.
 * One validated in Tresoreria (perhaps with a bank movement) is skipped: its
 * validation is taken off there, which also makes it pending again
 * (`undoSettledReimbursement`, which passes `validated: true`).
 */
async function unmarkReimbursed(body = {}, { validated = false } = {}) {
  const documents = documentsOf(body.documents);
  if (!documents.length) throw new ReimbursementError('Tria algun document.');
  const unmarked = [];
  const skipped = [];
  for (const { kind, id } of documents) {
    const uid = KINDS[kind];
    const found = await loadOwed(kind, id);
    const row = found && found.row;
    if (!row || !row.reimbursed || (row.diet && !found.doc.reimbursed_date)) {
      skipped.push({ kind, id });
      continue;
    }
    if (!validated && (await isValidated(kind, id, row.diet))) {
      skipped.push({ kind, id, reason: 'validated' });
      continue;
    }
    if (row.diet) {
      await writeRaw(uid, id, { paid: false, paid_date: null, reimbursed_date: null, reimbursed_in_payroll: false }, SCALARS);
    } else {
      await writeRaw(uid, id, { reimbursed_date: null, reimbursed_in_payroll: false }, SCALARS);
      await setLink(uid, 'reimbursed_bank_account', id, null);
    }
    unmarked.push({ kind, id });
  }
  return { count: unmarked.length, unmarked, skipped };
}

/**
 * Tresoreria: validating a pending «Reemborsament a <persona>» line, or
 * accepting it for a bank movement in «Conciliació», reimburses its documents
 * on that day (as a pending document is paid, issues/415) and validates each
 * one (`<kind>:<id>:reimbursement`). The validation keeps `settlement.
 * reimbursement`, so unvalidating it (`undoSettledReimbursement`) makes them
 * pending again. All of them or none: one already reimbursed, or no longer
 * owed, refuses the whole line. Never in part.
 *
 * @param {object} p
 * @param {{ kind, id }[]} p.documents the line's documents
 * @param {string} p.date YYYY-MM-DD, not after today
 * @param {number} [p.amount] refused unless it is the whole line (a bank movement)
 * @param {number} [p.bankAccountId] the bank movement's account
 */
async function settleReimbursement({ documents, date, amount, userId, bankMovementId, bankAccountId, today }) {
  if (!isDay(date)) throw new ReimbursementError(`Data no vàlida: ${date}`);
  if (date > (today || moment().format(DAY))) throw new ReimbursementError('La data del reemborsament no pot ser futura');
  const docs = documentsOf(documents);
  if (!docs.length) throw new ReimbursementError('El reemborsament no té documents');
  let pending = 0;
  for (const { kind, id } of docs) {
    const found = await loadOwed(kind, id);
    const row = found && found.row;
    if (!row || row.reimbursed || row.partial) {
      throw new ReimbursementError('Un dels documents del reemborsament ja no està pendent: torna a carregar la pàgina');
    }
    pending += row.amount;
  }
  pending = round2(pending);
  if (amount !== undefined && amount !== null && Math.abs(Math.abs(Number(amount)) - pending) >= 0.005) {
    throw new ReimbursementError('Un reemborsament no es pot pagar en part: marca els documents a Reemborsaments');
  }
  const out = await markReimbursed({ documents: docs, date, bank_account: bankAccountId || null });
  const keys = [];
  for (const { kind, id } of out.marked) {
    await strapi.db.query(VALIDATION).create({
      data: {
        entity_type: kind,
        entity_id: id,
        sub_type: 'reimbursement',
        validated_by: userId || null,
        bank_movement: bankMovementId || null,
        settlement: { reimbursement: true, date },
        publishedAt: new Date(),
      },
    });
    keys.push(`${kind}:${id}:reimbursement`);
  }
  return { validation_key: keys[0] || null, validation_keys: keys, paid: true, partial_payment_id: null };
}

/**
 * Unvalidating a reimbursement settled from Tresoreria: its document is
 * pending again, while it is still reimbursed on that day.
 * @returns {Promise<boolean>} whether it was put back
 */
async function undoSettledReimbursement(validation) {
  const s = validation && validation.settlement;
  if (!s || !s.reimbursement || !KINDS[validation.entity_type]) return false;
  const found = await loadOwed(validation.entity_type, Number(validation.entity_id));
  if (!found || !found.row || found.row.reimbursed_date !== s.date) return false;
  const out = await unmarkReimbursed(
    { documents: [{ kind: validation.entity_type, id: Number(validation.entity_id) }] },
    { validated: true },
  );
  return out.count > 0;
}

// --- Tresoreria -------------------------------------------------------------

/**
 * The Tresoreria movement of a document paid by a person, built from the
 * document's own row (`base`): out of the bank when she is reimbursed (pending:
 * the last day of the month she paid), for her. `payroll` tells it goes with
 * the bestretes (reimbursed «dins de la nòmina»). Null when nobody paid it.
 */
function reimbursementMovement(base, doc, { kind, validationKey, validationMap, defaultBankName, payrollBankName }) {
  if (!doc.paid_by_user || !relationId(doc.paid_by_user)) return null;
  const reimbursedOn = dayOf(doc.reimbursed_date);
  const paidOn = dayOf(doc.paid_date) || dayOf(doc.emitted);
  const day = reimbursedOn || (paidOn ? endOfMonth(paidOn) : null);
  const name = personName(doc.paid_by_user);
  const userId = relationId(doc.paid_by_user);
  const inPayroll = Boolean(reimbursedOn && doc.reimbursed_in_payroll);
  const bank = doc.reimbursed_bank_account && doc.reimbursed_bank_account.name;
  const key = validationKey(kind, doc.id, 'reimbursement');
  const row = {
    ...base,
    type: reimbursedOn ? 'Reemborsament pagat' : 'Reemborsament pendent',
    date_edit: null,
    concept: `${doc.code || ''}${base.contact && base.contact !== '-' ? ` · ${base.contact}` : ''}`.trim(),
    date: day ? moment(day, DAY) : moment(),
    date_error: !day,
    paid: Boolean(reimbursedOn),
    contact: name,
    bank_account: inPayroll ? payrollBankName : bank || defaultBankName,
    reimbursement_user_id: userId,
    validation_key: key,
    is_validated: validationMap[key] || false,
  };
  delete row.settle;
  // pending: validating it reimburses it (settleReimbursement)
  if (!reimbursedOn) row.settle = { kind: 'reimbursement', id: `${kind}.${doc.id}`, documents: [{ kind, id: doc.id }] };
  if (!inPayroll) return { row, payroll: false };
  return {
    // alone when there are no bestretes to join (payroll-groups.js)
    row: {
      ...row,
      type: 'Nòmina pagada',
      concept: `Reemborsament a ${name} amb la nòmina: ${row.concept}`,
      reimbursement: true,
      payroll_month: day.substring(0, 7),
      payroll_part: 'net',
    },
    payroll: true,
  };
}

/**
 * A diet reimbursed «dins de la nòmina» goes with the bestretes: its row as a
 * payroll net row. Null for anything else.
 */
function dietPayrollMovement(row, doc, payrollBankName) {
  const reimbursedOn = dayOf(doc.reimbursed_date);
  if (!doc.reimbursed_in_payroll || !reimbursedOn || !doc.paid || (doc.paid_by_user && relationId(doc.paid_by_user))) {
    return null;
  }
  const out = {
    ...row,
    type: 'Nòmina pagada',
    date: moment(reimbursedOn, DAY),
    paid: true,
    bank_account: payrollBankName,
    reimbursement: true,
    payroll_month: reimbursedOn.substring(0, 7),
    payroll_part: 'net',
  };
  delete out.settle;
  return out;
}

/**
 * One line per person, type, bank account, date and state: «Reemborsament a
 * <persona> (N documents)», linked to «Reemborsaments». One document keeps its
 * own line.
 */
function groupReimbursementRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = [
      row.reimbursement_user_id,
      row.type,
      row.bank_account || '',
      row.date && row.date.isValid && row.date.isValid() ? row.date.format(DAY) : '',
      row.paid ? 1 : 0,
    ].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const out = [];
  for (const members of groups.values()) {
    const first = members[0];
    const link = `/tresoreria?pestanya=reemborsaments&persona=${first.reimbursement_user_id}`;
    if (members.length === 1) {
      out.push({ ...first, concept: `Reemborsament a ${first.contact}: ${first.concept}` });
      continue;
    }
    const keys = members.map((m) => m.validation_key).filter(Boolean);
    const settle = first.settle
      ? { kind: 'reimbursement', id: first.settle.id, documents: members.flatMap((m) => (m.settle ? m.settle.documents : [])) }
      : null;
    out.push({
      project_name: '',
      project_id: 0,
      type: first.type,
      concept: `Reemborsament a ${first.contact} (${members.length} documents)`,
      total_amount: round2(members.reduce((sum, m) => sum + (m.total_amount || 0), 0)),
      signed_vat: round2(members.reduce((sum, m) => sum + (m.signed_vat || 0), 0)),
      date: first.date,
      date_error: members.some((m) => m.date_error),
      paid: first.paid,
      real: true,
      contact: first.contact,
      to: link,
      bank_account: first.bank_account,
      reimbursement_user_id: first.reimbursement_user_id,
      reimbursement_count: members.length,
      ...(settle ? { settle } : {}),
      validation_key: keys[0] || null,
      validation_keys: keys,
      is_validated: members.every((m) => m.is_validated),
    });
  }
  return out;
}

module.exports = {
  DIET_DOCUMENT_TYPE,
  KINDS,
  ReimbursementError,
  applyPaidByUser,
  isClearing,
  ownerOf,
  reimbursementOf,
  listReimbursements,
  markReimbursed,
  unmarkReimbursed,
  settleReimbursement,
  undoSettledReimbursement,
  reimbursementMovement,
  dietPayrollMovement,
  groupReimbursementRows,
  endOfMonth,
};
