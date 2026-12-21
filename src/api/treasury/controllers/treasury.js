'use strict';
/* global strapi */

const moment = require('moment');
const _ = require('lodash');
const { buildEstimatedForecastByYear, lineVatPct } = require('../../project/services/projectFinancials');
const zeroPad = (num, places) => String(num).padStart(places, '0');
// The document type in a forecast label: « (Rebut)», or «, Rebut» inside the
// partial/pending brackets. Documents may have none (the Quipu import left 103
// received expenses of webcoop untyped): then the label goes without it.
const typeSuffix = (doc, sep = ' (') => {
  const name = doc && doc.document_type && doc.document_type.name;
  if (!name) return '';
  return sep === ' (' ? ` (${name})` : `${sep}${name}`;
};
// "Nòmina 2026-03-anna". A payroll can point at a user who was deleted (v3 let
// them be deleted; issues/050): populate gives null and the forecast answered
// 500 for the whole tenant. Such payrolls still count, without a name.
const payrollConcept = (payroll) => {
  const year = payroll.year && payroll.year.year ? payroll.year.year : '';
  const month = payroll.month && payroll.month.month ? zeroPad(payroll.month.month, 2) : '';
  const user = payroll.users_permissions_user && payroll.users_permissions_user.username
    ? payroll.users_permissions_user.username
    : '';
  return `Nòmina ${year}-${month}-${user}`;
};

/**
 * treasury controller (v5). Ported from v3 api/treasury/controllers/treasury.js (1,212 LOC).
 * The forecast endpoint is ~90% pure JS computation; only the data-fetching layer
 * (11 strapi.query calls) was converted to strapi.db.query. All computation preserved verbatim.
 */
const { createCoreController } = require('@strapi/strapi').factories;
const { adaptCtxQuery } = require('../../../services/query-adapter');
const { getMe } = require('../../../services/me-settings');
const { getReadCache } = require('../../../services/read-cache');
const { queryTables } = require('../../../services/query-tables');
const { COLUMNS: PROJECT_TOTALS_COLUMNS } = require('../../project/services/project-totals');
const { FILTER_RELATIONS, filterProjects, parseIdList, namedRef, forecastProjectOption } = require('../services/project-filter');

// What a project's periodification gives to or takes from each year, planned
// and real: { year: { incomes, expenses, real_incomes, real_expenses } }, only
// the years with an amount (Previsió econòmica › Resum periodificacions, issues/467).
const PERIODIFICATION_AMOUNTS = ['incomes', 'expenses', 'real_incomes', 'real_expenses'];
const periodificationByYear = (p) => {
  const byYear = {};
  for (const pp of p.periodification || []) {
    if (!pp || !pp.year) continue;
    for (const k of PERIODIFICATION_AMOUNTS) {
      const amount = Number(pp[k]) || 0;
      if (!amount) continue;
      const y = byYear[String(pp.year)] || (byYear[String(pp.year)] = { incomes: 0, expenses: 0, real_incomes: 0, real_expenses: 0 });
      y[k] += amount;
    }
  }
  return byYear;
};
const { payrollNetBankAccountName } = require('../services/payroll-bank');
const { groupPayrollRows } = require('../services/payroll-groups');
const { groupInvoiceIrpfRows, irpfQuarterOf } = require('../services/irpf-invoice-groups');
const { irpfSummary, irpfMovement, quarterPaymentDate } = require('../services/irpf-summary');
const { settleIrpf, IrpfSettleError } = require('../services/irpf-settle');
const { vatSummary } = require('../services/vat-summary');
const { computeVatModels, fileReturn, unfileReturn, attachReceipt, setFinalProrrata, buildFile, VatReturnError, VatReturnNotFound, AeatFileError } = require('../services/vat-returns');
const { classifyDocuments, VatClassifyError } = require('../services/vat-classify');
const { addExpectedVat, applyExpectedVatPct, vatPaymentDate } = require('../services/vat-forecast');
const { loadPhaseDocumentLinks, phaseDocumentLinkTables, withPhaseDocuments } = require('../services/phase-documents');
const { pendingInvoicingRows, invoicedByMonth, PROJECT_POPULATE } = require('../services/invoicing-forecast');
const { updateMovementDates, MovementDateError } = require('../services/movement-dates');
const { splitPayments } = require('../../../services/partial-payments');
const {
  listReimbursements,
  markReimbursed,
  unmarkReimbursed,
  ReimbursementError,
  reimbursementMovement,
  dietPayrollMovement,
  groupReimbursementRows,
} = require('../services/reimbursements');

// The deductible part of a document's supported VAT: its year's «% IVA
// deduïble»; a year without one is 100 % (it was 0 %, issues/338), as in the
// project totals and «Salda».
const getDeductiblePct = (years, emitted) => {
  const year = years.find(
    (y) => y.year.toString() === moment(emitted, 'YYYY-MM-DD').format('YYYY').toString(),
  );
  return year && year.deductible_vat_pct !== null && year.deductible_vat_pct !== undefined
    ? year.deductible_vat_pct / 100.0
    : 1.0;
};

const getBankAccountName = (bankAccount, defaultBankAccount) => {
  if (bankAccount && bankAccount.name) {
    return bankAccount.name;
  }
  if (defaultBankAccount && defaultBankAccount.name) {
    return defaultBankAccount.name;
  }
  return null;
};

// Helper to generate validation key
// the kind of a document's movement whose date «Moviments bancaris» can
// change: only while it isn't paid and its «Modificable» is on (issues/370).
// Emitted invoices have no «Modificable» any more.
const dateEdit = (doc, kind) =>
  doc.paid || doc.paid_date || (doc.updatable === false && kind !== 'emitted-invoices') ? null : kind;

const getValidationKey = (entityType, entityId, subType = null) => {
  if (subType) {
    return `${entityType}:${entityId}:${subType}`;
  }
  return `${entityType}:${entityId}`;
};

// A document collected or paid in several goes (issues/412): one executed
// movement per partial payment, on its date, with its share of the amount and
// of the VAT, validated on its own; and what is still pending, on the
// document's expected date (`pendingDate`), whose date «Moviments bancaris»
// can change while the document is «Modificable», and which is not validated
// (it hasn't moved through the bank yet). A document without partial payments
// is the one movement `row`.
//
// What is pending carries `settle` (the document's kind and id): its
// validation check marks the document collected or paid (issues/415). A draft
// invoice isn't an invoice yet and has none. The contact's NIF is there for
// «Conciliació», which looks for it in the bank's concept (issues/413).
const pushDocumentMovements = (treasury, row, doc, { kind, sign, labels, pendingDate, validationMap }) => {
  const settle = doc.state === 'draft' ? null : { kind, id: doc.id };
  row = { ...row, contact_nif: (doc.contact && doc.contact.nif) || null };
  const split = splitPayments(doc);
  if (!split) {
    treasury.push(row.paid ? row : { ...row, settle });
    return;
  }
  const total = Number(doc.total) || 0;
  const vatShare = (amount) => (total ? (row.signed_vat * amount) / total : 0);
  for (const payment of split.payments) {
    const validationKey = getValidationKey(kind, doc.id, `payment-${payment.id}`);
    treasury.push({
      ...row,
      type: labels.partial,
      date_edit: null,
      total_amount: sign * payment.amount,
      date: moment(payment.date, 'YYYY-MM-DD'),
      date_error: false,
      paid: true,
      signed_vat: vatShare(payment.amount),
      partial_payment_id: payment.id,
      validation_key: validationKey,
      is_validated: validationMap[validationKey] || false,
    });
  }
  if (split.pending) {
    treasury.push({
      ...row,
      type: labels.pending,
      date_edit: dateEdit(doc, kind),
      total_amount: sign * split.pending,
      date: pendingDate ? moment(pendingDate, 'YYYY-MM-DD') : row.date,
      date_error: !pendingDate,
      paid: false,
      signed_vat: vatShare(split.pending),
      validation_key: null,
      is_validated: false,
      settle,
    });
  }
};

// running balances per account and in total
const { walkBalances, sortRows, round2 } = require('../services/balances');
const { treasuryDisplayDate } = require('../services/display-date');


// What the forecast reads, kept in memory without any filter: the query-string
// filters (states, types, likelihoods, account, year, periodification) are
// applied to it on every request, as before (issues/309). The read cache drops
// each piece when one of the tables it read changes (issues/307). Prod
// resilience took 10 s, most of it loading and mapping these rows.
// Frozen and shared, never copied; not re-verified (a check would redo the
// whole load). Each piece declares the tables its query reads, so their MySQL
// stamps are read before its first load (issues/307).
//
// No piece holds a project's stored totals or its `dirty` flag (issues/328):
// they live in project_totals, rewritten by every hours entry and by the
// totals cron. The projects are read with an explicit `select`, so the project
// lifecycles don't add them, and the documents keep only their projects' id
// and name.
const forecastTables = new Map();
const forecastData = (name, [uid, populate], loader) => {
  if (!forecastTables.has(name)) forecastTables.set(name, [...queryTables(strapi, uid, populate)]);
  return getReadCache().get(`treasury.forecast:${name}`, loader, {
    frozen: true,
    verifyRate: 0,
    tables: forecastTables.get(name),
  });
};

// a document's project as the forecast reads it (see above)
const PROJECT_REF = { select: ['id', 'name'] };

// Every column of a project (named, so the stored totals aren't added).
const projectColumnsWithoutTotals = () => {
  const { attributes } = strapi.db.metadata.get('api::project.project');
  const skip = new Set(PROJECT_TOTALS_COLUMNS);
  return Object.keys(attributes).filter(
    (name) => !['relation', 'component', 'dynamiczone', 'media'].includes(attributes[name].type) && !skip.has(name),
  );
};

module.exports = createCoreController('api::treasury.treasury', ({ strapi }) => ({
  // v3 query-param compatibility (P9): translate _limit/_start/_sort/_q/_where
  // and flat field operators to native v5 params before core handling.
  // v5-native queries pass through untouched.
  async find(ctx) {
    adaptCtxQuery(ctx);
    return super.find(ctx);
  },

  async forecast(ctx) {
    const year = ctx.query.year;
    const bankAccountFilterIds = ctx.query.bank_account_id;
    const periodification = ctx.query.periodification; // "no", "real", or "prevista"
    // IRPF rows: due or settled (issues/419)
    const todayDay = moment().format('YYYY-MM-DD');

    const treasury = [];
    // «IRPF Factura» lines, grouped per model 111 declaration (issues/485)
    const irpfInvoiceRows = [];
    // const treasuryData = [];
    const projectExpenses = [];
    const projectIncomes = [];

    const VALIDATION = 'api::treasury-validation.treasury-validation';
    // the contact of a capital contribution's annotation (issues/436)
    const TREASURY_POPULATE = { bank_account: true, project: PROJECT_REF, contact: { select: ['id', 'name'] } };
    const DOCUMENT_POPULATE = { bank_account: true, project: PROJECT_REF, projects: PROJECT_REF, contact: true };
    // who paid it and her reimbursement (issues/510): only the name of the person
    const RECEIVED_POPULATE = {
      ...DOCUMENT_POPULATE,
      paid_by_user: { select: ['id', 'username'] },
      reimbursed_bank_account: true,
    };
    const TYPED_DOCUMENT_POPULATE = { ...DOCUMENT_POPULATE, document_type: true };
    const RECEIVED_EXPENSE_POPULATE = { ...RECEIVED_POPULATE, document_type: true };
    // the person's name only: kept in memory, never the whole user (password hash)
    const PAYROLL_POPULATE = { bank_account: true, year: true, month: true, users_permissions_user: { select: ['id', 'username'] } };

    // Fetch ALL projects (we'll filter in JavaScript)
    const PROJECT_FORECAST_POPULATE = {
      project_phases: {
        populate: {
          expenses: {
            populate: {
              provider: true,
              expense_type: true,
              bank_account: true,
            },
          },
          incomes: {
            populate: { client: true, income_type: true, bank_account: true },
          },
          // each line's invoice / expense / income are set per request from
          // the document pieces (services/phase-documents.js, issues/328)
        },
      },
      periodification: true,
      // Returned to the frontend as `projects`: TreasuryAnnotationInput reads
      // `p.mother.id` whenever `p.mother !== null`. v5 omits an unpopulated
      // relation (undefined, not null), so the render threw and froze the
      // "Afegir moviment" form with its Enviar button disabled.
      mother: true,
      // v3 exposed these as FK columns on the row; v5 omits an unpopulated
      // relation entirely, so the state/type/likelihood filters below would
      // see `undefined` for every project and match nothing.
      ...Object.fromEntries(FILTER_RELATIONS.map((r) => [r, true])),
      // Previsió econòmica › Resum per projectes groups by it (issues/368)
      project_scope: true,
    };

    // read before any load starts: a throw here leaves no load unawaited
    const linkTables = phaseDocumentLinkTables(strapi).map((r) => r.table);

    // Every piece at once (issues/328): when several have to be loaded again
    // (after a deploy, after writes), the request waits for the slowest one,
    // not for all of them one after the other.
    const [
      validations,
      treasuries,
      emitted,
      received,
      receivedIncomes,
      receivedExpenses,
      payrolls,
      projectsWithoutDocuments,
      phaseDocumentLinks,
      years,
      bankAccounts,
      me,
    ] = await Promise.all([
      forecastData('validations', [VALIDATION], () => strapi.db.query(VALIDATION).findMany({})),
      forecastData('treasuries', ['api::treasury.treasury', TREASURY_POPULATE], () =>
        strapi.db.query('api::treasury.treasury').findMany({ populate: TREASURY_POPULATE }),
      ),
      forecastData('emitted', ['api::emitted-invoice.emitted-invoice', DOCUMENT_POPULATE], () =>
        strapi.db.query('api::emitted-invoice.emitted-invoice').findMany({ populate: DOCUMENT_POPULATE }),
      ),
      forecastData('received', ['api::received-invoice.received-invoice', RECEIVED_POPULATE], () =>
        strapi.db.query('api::received-invoice.received-invoice').findMany({ populate: RECEIVED_POPULATE }),
      ),
      forecastData('receivedIncomes', ['api::received-income.received-income', TYPED_DOCUMENT_POPULATE], () =>
        strapi.db.query('api::received-income.received-income').findMany({ populate: TYPED_DOCUMENT_POPULATE }),
      ),
      forecastData('receivedExpenses', ['api::received-expense.received-expense', RECEIVED_EXPENSE_POPULATE], () =>
        strapi.db.query('api::received-expense.received-expense').findMany({ populate: RECEIVED_EXPENSE_POPULATE }),
      ),
      forecastData('payrolls', ['api::payroll.payroll', PAYROLL_POPULATE], () =>
        strapi.db.query('api::payroll.payroll').findMany({ populate: PAYROLL_POPULATE }),
      ),
      forecastData('projects', ['api::project.project', PROJECT_FORECAST_POPULATE], () =>
        strapi.db.query('api::project.project').findMany({
          select: projectColumnsWithoutTotals(),
          populate: PROJECT_FORECAST_POPULATE,
        }),
      ),
      getReadCache().get('treasury.forecast:phaseDocumentLinks', () => loadPhaseDocumentLinks(strapi), {
        frozen: true,
        verifyRate: 0,
        tables: linkTables,
      }),
      forecastData('years', ['api::year.year'], () => strapi.db.query('api::year.year').findMany({})),
      forecastData('bankAccounts', ['api::bank-account.bank-account'], () =>
        strapi.db.query('api::bank-account.bank-account').findMany({}),
      ),
      // getMe() populates every first-level relation and component
      forecastData('me', ['api::me.me', '*'], () => getMe()),
    ]);

    // Create a map for quick lookup: validationKey -> true
    const validationMap = {};
    validations.forEach((v) => {
      const key = getValidationKey(v.entity_type, v.entity_id, v.sub_type);
      validationMap[key] = true;
    });

    const allProjectsRaw = withPhaseDocuments(projectsWithoutDocuments, phaseDocumentLinks, {
      received,
      receivedExpenses,
      emitted,
      receivedIncomes,
    });

    // Filter out mother projects (is_mother === true) for unpaid items processing
    // This ensures we only process real projects, not container/mother projects
    const allProjects = allProjectsRaw.filter((p) => p.is_mother !== true);

    // Filter projects by state, type and likelihood — see services/project-filter.js
    // for the parameter grammar and the v3/v5 relation-shape difference.
    let selectedStates = parseIdList(ctx.query.project_states);
    // Legacy filter shortcuts (only honored when project_states is not sent)
    if (selectedStates === null && ctx.query.filter) {
      if (ctx.query.filter === 'approved') {
        selectedStates = [1, 2];
      } else if (ctx.query.filter === 'requested') {
        selectedStates = [3];
      }
    }

    const projectFilters = {
      states: selectedStates,
      types: parseIdList(ctx.query.project_types),
      likelihoods: parseIdList(ctx.query.project_likelihoods),
    };
    const projectsInFilter = filterProjects(allProjects, projectFilters);
    // A trashed project plans nothing: its budget lines are neither expected
    // payments, nor «IVA previst», nor Previsió econòmica (issues/236). The
    // documents already paid or charged on it are real movements and stay.
    const projects = projectsInFilter.filter((p) => p.trashed !== true);

    // Set of project ids that pass the filter, used to also scope the realized
    // rows (emitted/received invoices & incomes/expenses, treasury operations).
    // A realized document is kept only if at least one of its linked projects
    // (single `.project` or many `.projects`) is in this set. Documents with no
    // project link are kept (they are not project-scoped data).
    // Mother projects count here: a document booked directly on a mother is a
    // real movement, so it belongs in IVA and Tresoreria (issues/268). Only the
    // PLAN above leaves mothers out («mother = children only», issues/169).
    const allowedProjectIds = new Set(filterProjects(allProjectsRaw, projectFilters).map((p) => p.id));
    const projectInFilter = (doc) => {
      const ids = [];
      if (doc.project && doc.project.id) ids.push(doc.project.id);
      if (Array.isArray(doc.projects)) {
        for (const pr of doc.projects) {
          if (pr && pr.id) ids.push(pr.id);
        }
      }
      if (ids.length === 0) return true; // not project-scoped -> keep
      return ids.some((id) => allowedProjectIds.has(id));
    };


    // Economic forecast ("prevista") per year, derived from the project PLAN
    // (project_phases + prevista periodification) — exactly the way
    // ProjectForm's RESUM FINANCER computes it. Reuses the shared
    // projectFinancials engine so this can't drift from the form.
    const fallback_deductible_vat_pct =
      me.options && me.options.deductible_vat_pct ? me.options.deductible_vat_pct : 100.0;
    const deductibleVatPctByYear = new Map(
      (years || [])
        .filter((y) => y && y.year)
        .map((y) => [String(y.year), parseFloat(y.deductible_vat_pct || 100)]),
    );
    const forecast_by_year = buildEstimatedForecastByYear(
      projects,
      deductibleVatPctByYear,
      fallback_deductible_vat_pct,
      periodification,
    );
    // Previsió econòmica › Resum per projectes (issues/368): the same sums per
    // project, only when asked (Tresoreria doesn't read them)
    const forecast_by_project = ['1', 'true'].includes(String(ctx.query.by_project))
      ? projects.map((p) => ({
          id: p.id,
          name: p.name,
          project_type: namedRef(p.project_type),
          project_scope: namedRef(p.project_scope),
          project_state: namedRef(p.project_state),
          periodification: periodificationByYear(p),
          years: buildEstimatedForecastByYear([p], deductibleVatPctByYear, fallback_deductible_vat_pct, periodification),
        }))
      : undefined;

    // Full payroll cost per year (net + IRPF + SS + other), paid or not.
    // Accumulated in the payrolls loop below.
    const forecast_payrolls_by_year = {};

    // vat
    const vat = {
      paid: 0,
      received: 0,
      deductible_vat_pct: 0,
      deductible_vat_pct_sum: 0,
      deductible_vat_pct_n: 0,
      // deductible part of the supported VAT; deductible_vat is the balance
      deductible_paid: 0,
      deductible_vat: 0,
      documents: [],
    };
    const vat_expected = { paid: 0, received: 0, documents: [] };
    const vat_expected_by_quarter = {};

    // Process filtered projects to find unpaid incomes and expenses
    for (let p of projects) {
      for (let ph of p.project_phases || []) {
        for (let e of ph.expenses || []) {
          if (!e.paid) {
            // the line's own VAT, else its type's, else 21, as in the project
            // totals (issues/143)
            const vat_pct = lineVatPct(e, e.expense_type);
            const lineVat = ((e.total_amount || 0) * vat_pct) / 100;
            // to cents: the export showed 8535.6062 / −990.1320000000001 (issues/277)
            const totalWithVat = round2((e.total_amount || 0) + lineVat);

            const expense = {
              expenseId: e.id,
              project_name: p.name,
              project_id: p.id,
              type: 'Despesa esperada',
              // its date can be changed at «Moviments bancaris» (issues/370)
              date_edit: 'phase-expense',
              date_edit_id: e.id,
              concept: e.concept,
              total_amount: -1 * totalWithVat,
              date: moment(e.date, 'YYYY-MM-DD') || moment(),
              date_error: e.date === null,
              paid: false,
              contact: e.provider && e.provider.name ? e.provider.name : '-',
              bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
            };
            treasury.push(expense);

            const date_est = e.date_estimate_document || e.date;
            if (date_est && lineVat) {
              const vatAmount = lineVat;
              addExpectedVat(vat_expected, vat_expected_by_quarter, {
                kind: 'paid',
                amount: vatAmount,
                date: date_est,
                document: {
                  id: e.id,
                  project_id: p.id,
                  project_name: p.name,
                  concept: e.concept || '-',
                  type: 'phase-expense',
                  total: e.total_amount,
                  total_vat: vatAmount,
                  vat_pct,
                  date: date_est,
                  expense_type: e.expense_type ? e.expense_type.name : '-',
                  provider: e.provider && e.provider.name ? e.provider.name : '-',
                },
              });
            }
          }
          if (e.invoice && e.invoice.id) {
            projectExpenses.push({
              type: 'invoice',
              id: e.invoice.id,
              code: e.invoice.code,
              concept: e.concept,
            });
          }
          if (e.grant && e.grant.id) {
            projectExpenses.push({
              type: 'grant',
              id: e.grant.id,
              code: e.grant.code,
              concept: e.concept,
            });
          }
          if (e.ticket && e.ticket.id) {
            projectExpenses.push({
              type: 'ticket',
              id: e.ticket.id,
              code: e.ticket.code,
              concept: e.concept,
            });
          }
          if (e.diet && e.diet.id) {
            projectExpenses.push({
              type: 'diet',
              id: e.diet.id,
              code: e.diet.code,
              concept: e.concept,
            });
          }
          if (e.expense && e.expense.id) {
            projectExpenses.push({
              type: 'expense',
              id: e.expense.id,
              code: e.expense.code,
              concept: e.concept,
            });
          }
        }
        for (let i of ph.incomes || []) {
          if (!i.paid) {
            // the line's own VAT, else its type's, else 21, as in the project
            // totals (issues/143)
            const vat_pct = lineVatPct(i, i.income_type);
            const lineVat = ((i.total_amount || 0) * vat_pct) / 100;
            // to cents: the export showed 8535.6062 / −990.1320000000001 (issues/277)
            const totalWithVat = round2((i.total_amount || 0) + lineVat);

            const income = {
              incomeId: i.id,
              project_name: p.name,
              project_id: p.id,
              type: 'Ingrés esperat',
              date_edit: 'phase-income',
              date_edit_id: i.id,
              concept: i.concept,
              total_amount: totalWithVat,
              date: moment(i.date, 'YYYY-MM-DD') || moment(),
              date_error: i.date === null,
              paid: false,
              contact: i.client && i.client.name ? i.client.name : '-',
              bank_account: getBankAccountName(i.bank_account, me.bank_account_default),
            };
            treasury.push(income);

            const date_est = i.date_estimate_document || i.date;

            if (date_est && lineVat) {
              const vatAmount = lineVat;
              addExpectedVat(vat_expected, vat_expected_by_quarter, {
                kind: 'received',
                amount: vatAmount,
                date: date_est,
                document: {
                  id: i.id,
                  project_id: p.id,
                  project_name: p.name,
                  concept: i.concept || '-',
                  type: 'phase-income',
                  total: i.total_amount,
                  total_vat: vatAmount,
                  vat_pct,
                  date: date_est,
                  income_type: i.income_type ? i.income_type.name : '-',
                  client: i.client && i.client.name ? i.client.name : '-',
                },
              });
            }
          }
          if (i.invoice && i.invoice.id) {
            projectIncomes.push({
              type: 'invoice',
              id: i.invoice.id,
              code: i.invoice.code,
              concept: i.concept,
            });
          }
          if (i.grant && i.grant.id) {
            projectIncomes.push({
              type: 'grant',
              id: i.grant.id,
              code: i.grant.code,
              concept: i.concept,
            });
          }
          if (i.income && i.income.id) {
            projectIncomes.push({
              type: 'income',
              id: i.income.id,
              code: i.income.code,
              concept: i.concept,
            });
          }
        }
      }
    }

    treasuries.forEach((e) => {
      if (!projectInFilter(e)) return;
      let expense;
      const validationKey = getValidationKey('treasuries', e.id);

      // New: Handle is_real_balance entries (user sets exact balance for a specific date)
      if (e.is_real_balance) {
        expense = {
          project_name: e.project?.name,
          project_id: e.project?.id,
          treasury_id: e.id,
          type: 'Saldo real ajustat',
          concept: e.comment || 'Ajust per saldo real',
          total_amount: 0, // Will be calculated during subtotal processing
          desired_balance: e.total, // The exact balance that should exist at this date
          date: moment(e.date, 'YYYY-MM-DD') || moment(),
          date_error: e.date === null,
          paid: true,
          contact: '-',
          bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
          is_real_balance_adjustment: true,
          validation_key: validationKey,
          is_validated: validationMap[validationKey] || false,
        };
      }
      // Special case: treasury with total=0 but balance>0 indicates real money in account for that day
      else if (e.total === 0 && e.balance && parseFloat(e.balance) > 0) {
        expense = {
          project_name: e.project?.name,
          project_id: e.project?.id,
          treasury_id: e.id,
          type: 'Saldo bancari',
          concept: e.comment || 'Saldo real del compte',
          total_amount: 0,
          account_balance: parseFloat(e.balance),
          date: moment(e.date, 'YYYY-MM-DD') || moment(),
          date_error: e.date === null,
          paid: true,
          contact: '-',
          bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
          is_balance_annotation: true,
          validation_key: validationKey,
          is_validated: validationMap[validationKey] || false,
        };
      } else {
        expense = {
          project_name: e.project?.name,
          project_id: e.project?.id,
          treasury_id: e.id,
          // a capital contribution's annotation is edited from the contact (issues/436)
          type: e.capital_contribution_id
            ? 'Aportació de capital'
            : e.comment === 'IVA Saldat'
              ? e.comment
              : 'Operació de tresoreria',
          concept: e.comment,
          total_amount: e.total,
          date: moment(e.date, 'YYYY-MM-DD') || moment(),
          date_error: e.date === null,
          paid: true,
          contact: e.capital_contribution_id && e.contact ? e.contact.name : '-',
          contact_id: e.capital_contribution_id && e.contact ? e.contact.id : undefined,
          bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
          validation_key: validationKey,
          is_validated: validationMap[validationKey] || false,
        };
      }

      treasury.push(expense);
    });

    // Create "Today" entries for each bank account
    bankAccounts.forEach((bankAccount) => {
      const today = {
        project_name: '-',
        project_id: 0,
        type: 'Avui',
        concept: `-`,
        total_amount: 0,
        date: moment(),
        date_error: false,
        paid: null,
        contact: '-',
        bank_account: bankAccount.name,
      };
      treasury.push(today);
    });

    // Create "Start of Year" entries for each bank account
    bankAccounts.forEach((bankAccount) => {
      const startOfYear = {
        project_name: '-',
        project_id: 0,
        type: 'Inici Any',
        concept: `-`,
        total_amount: 0,
        date: moment(year, 'YYYY').startOf('year'),
        date_error: false,
        paid: null,
        contact: '-',
        bank_account: bankAccount.name,
      };
      treasury.push(startOfYear);
    });

    // emitted
    for (let i of emitted) {
      if (!projectInFilter(i)) continue;
      const date = i.paid_date
        ? moment(i.paid_date, 'YYYY-MM-DD')
        : i.estimated_payment
          ? moment(i.estimated_payment, 'YYYY-MM-DD')
          : i.paybefore
            ? moment(i.paybefore, 'YYYY-MM-DD')
            : moment(i.emitted, 'YYYY-MM-DD');

      // Find the original project income concept by looking up this invoice in projectIncomes
      const projectIncome = projectIncomes.find((pi) => pi.type === 'invoice' && pi.id === i.id);
      const conceptProject = projectIncome ? projectIncome.concept : '';

      const validationKey = getValidationKey('emitted-invoices', i.id);
      const income = {
        project_name:
          i.project && i.project.name
            ? i.project.name
            : i.projects && i.projects.length && i.projects[0] && i.projects[0].name
              ? i.projects[0].name
              : '',
        project_id: i.project
          ? i.project.id
          : i.projects && i.projects.length && i.projects[0] && i.projects[0].id
            ? i.projects[0].id
            : 0,
        type: i.paid ? 'Factura cobrada' : 'Factura emesa',
        date_edit: dateEdit(i, 'emitted-invoices'),
        date_edit_id: i.id,
        concept: i.code,
        total_amount: i.total ? i.total : 0,
        date: date,
        date_error: (i.paid_date || i.estimated_payment || i.paybefore || i.emitted) === null,
        real: true,
        pdf: i.pdf,
        paid: i.paid,
        contact: i.contact && i.contact.name ? i.contact.name : '?',
        to: `/document/${i.id}/emitted-invoices`,
        bank_account: getBankAccountName(i.bank_account, me.bank_account_default),
        conceptProject,
        // Signed VAT (positive for income documents) so the forecast totals can
        // strip the VAT portion from the gross total_amount on the client.
        signed_vat: i.total_vat ? i.total_vat : 0,
        validation_key: validationKey,
        is_validated: validationMap[validationKey] || false,
      };

      pushDocumentMovements(treasury, income, i, {
        kind: 'emitted-invoices',
        sign: 1,
        labels: { partial: 'Factura cobrada (parcial)', pending: 'Factura emesa (pendent)' },
        pendingDate: i.estimated_payment || i.paybefore || i.emitted,
        validationMap,
      });
      // a draft is not an invoice yet: its VAT isn't due (issues/339); it stays
      // in Tresoreria above as expected income
      if (i.total_vat && i.state !== 'draft') {
        if (!i.vat_paid_date) {
          vat.received += i.total_vat;
          vat.deductible_vat += -1 * i.total_vat;
          const theoreticalPct = getDeductiblePct(years, i.emitted) * 100;
          vat.documents.push({
            id: i.id,
            code: i.code,
            type: 'emitted-invoices',
            total_vat: i.total_vat,
            total_base: i.total_base,
            total: i.total,
            date: i.emitted,
            deductible_vat_pct: i.deductible_vat_pct || null,
            theoretical_deductible_vat_pct: theoreticalPct,
          });
        }
      }
    }
    for (let i of receivedIncomes) {
      if (!projectInFilter(i)) continue;
      const date = i.paid_date
        ? moment(i.paid_date, 'YYYY-MM-DD')
        : i.estimated_payment
          ? moment(i.estimated_payment, 'YYYY-MM-DD')
          : i.paybefore
            ? moment(i.paybefore, 'YYYY-MM-DD')
            : moment(i.emitted, 'YYYY-MM-DD');

      // Find the original project income concept by looking up this income in projectIncomes
      const projectIncome = projectIncomes.find((pi) => pi.type === 'income' && pi.id === i.id);
      const conceptProject = projectIncome ? projectIncome.concept : '';

      const validationKey = getValidationKey('received-incomes', i.id);
      const income = {
        project_name:
          i.project && i.project.name
            ? i.project.name
            : i.projects && i.projects.length && i.projects[0] && i.projects[0].name
              ? i.projects[0].name
              : '',
        project_id: i.project
          ? i.project.id
          : i.projects && i.projects.length && i.projects[0] && i.projects[0].id
            ? i.projects[0].id
            : 0,
        type: `${i.paid ? 'Ingrés cobrat' : 'Ingrés emès'}${typeSuffix(i)}`,
        date_edit: dateEdit(i, 'received-incomes'),
        date_edit_id: i.id,
        concept: i.code,
        total_amount: i.total ? i.total : 0,
        date: date,
        date_error: (i.paid_date || i.estimated_payment || i.paybefore || i.emitted) === null,
        real: true,
        pdf: i.pdf,
        paid: i.paid,
        contact: i.contact && i.contact.name ? i.contact.name : '?',
        to: `/document/${i.id}/received-incomes`,
        bank_account: getBankAccountName(i.bank_account, me.bank_account_default),
        conceptProject,
        // Signed VAT (positive for income documents) so the forecast totals can
        // strip the VAT portion from the gross total_amount on the client.
        signed_vat: i.total_vat ? i.total_vat : 0,
        validation_key: validationKey,
        is_validated: validationMap[validationKey] || false,
      };
      pushDocumentMovements(treasury, income, i, {
        kind: 'received-incomes',
        sign: 1,
        labels: {
          partial: `Ingrés cobrat (parcial${typeSuffix(i, ', ')})`,
          pending: `Ingrés emès (pendent${typeSuffix(i, ', ')})`,
        },
        pendingDate: i.estimated_payment || i.paybefore || i.emitted,
        validationMap,
      });
      if (i.total_vat) {
        if (!i.vat_paid_date) {
          vat.received += i.total_vat;
          vat.deductible_vat += -1 * i.total_vat;
          const theoreticalPct = getDeductiblePct(years, i.emitted) * 100;
          vat.documents.push({
            id: i.id,
            code: i.code,
            type: 'received-incomes',
            total_vat: i.total_vat,
            total_base: i.total_base,
            total: i.total,
            date: i.emitted,
            deductible_vat_pct: i.deductible_vat_pct || null,
            theoretical_deductible_vat_pct: theoreticalPct,
          });
        }
      }
    }
    // paid by people (issues/510): one line per person, date and account
    // below; reimbursed «dins de la nòmina», with the bestretes
    const reimbursementRows = [];
    const payrollRows = [];
    const payrollBankName = payrollNetBankAccountName(null, me);
    const reimbursementOptions = {
      validationKey: getValidationKey,
      validationMap,
      defaultBankName: getBankAccountName(null, me.bank_account_default),
      payrollBankName,
    };

    // received
    for (let e of received) {
      if (!projectInFilter(e)) continue;
      const date = e.paid_date
        ? moment(e.paid_date, 'YYYY-MM-DD')
        : e.paybefore
          ? moment(e.paybefore, 'YYYY-MM-DD')
          : moment(e.emitted, 'YYYY-MM-DD');

      // Find the original project expense concept by looking up this invoice in projectExpenses
      const projectExpense = projectExpenses.find((pe) => pe.type === 'invoice' && pe.id === e.id);
      const conceptProject = projectExpense ? projectExpense.concept : '';

      const validationKey = getValidationKey('received-invoices', e.id);
      const expense = {
        project_name:
          e.project && e.project.name
            ? e.project.name
            : e.projects && e.projects.length && e.projects[0] && e.projects[0].name
              ? e.projects[0].name
              : '',
        project_id: e.project
          ? e.project.id
          : e.projects && e.projects.length && e.projects[0] && e.projects[0].id
            ? e.projects[0].id
            : 0,
        type: e.paid ? 'Factura pagada' : 'Factura rebuda',
        date_edit: dateEdit(e, 'received-invoices'),
        date_edit_id: e.id,
        concept: e.code,
        total_amount: e.total ? -1 * e.total : 0,
        date: date,
        date_error: false,
        paid: e.paid,
        real: true,
        pdf: e.pdf,
        contact: e.contact && e.contact.name ? e.contact.name : '-',
        to: `/document/${e.id}/received-invoices`,
        bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
        conceptProject,
        // Signed VAT (negative for expense documents) so the forecast totals can
        // strip the VAT portion from the gross total_amount on the client.
        signed_vat: e.total_vat ? -1 * e.total_vat : 0,
        validation_key: validationKey,
        is_validated: validationMap[validationKey] || false,
      };
      // paid by a person (issues/510): out of the bank when she is reimbursed
      const reimbursement = reimbursementMovement(expense, e, { kind: 'received-invoices', ...reimbursementOptions });
      if (reimbursement) (reimbursement.payroll ? payrollRows : reimbursementRows).push(reimbursement.row);
      else pushDocumentMovements(treasury, expense, e, {
        kind: 'received-invoices',
        sign: -1,
        labels: { partial: 'Factura pagada (parcial)', pending: 'Factura rebuda (pendent)' },
        pendingDate: e.paybefore || e.emitted,
        validationMap,
      });
      if (e.total_irpf) {
        const irpfValidationKey = getValidationKey('received-invoices', e.id, 'irpf');
        const expense2 = {
          project_name:
            e.project && e.project.name
              ? e.project.name
              : e.projects && e.projects.length && e.projects[0] && e.projects[0].name
                ? e.projects[0].name
                : '',
          project_id: e.project
            ? e.project.id
            : e.projects && e.projects.length && e.projects[0] && e.projects[0].id
              ? e.projects[0].id
              : 0,
          type: 'IRPF Factura',
          concept: e.code,
          total_amount: -1 * e.total_irpf,
          // on its settlement, or due (the next model 111 once late, issues/419)
          date: moment(irpfMovement(e.emitted ? quarterPaymentDate(e.emitted) : null, e.irpf_paid_date, todayDay).date, 'YYYY-MM-DD'),
          date_error: e.emitted === null,
          paid: !!e.irpf_paid_date,
          contact: e.contact && e.contact.name ? e.contact.name : '-',
          to: `/document/${e.id}/received-invoices`,
          bank_account: me.bank_account_irpf && me.bank_account_irpf.name ? me.bank_account_irpf.name : null,
          validation_key: irpfValidationKey,
          is_validated: validationMap[irpfValidationKey] || false,
        };
        // one line per model 111 declaration (issues/485)
        irpfInvoiceRows.push({ ...expense2, irpf_quarter: irpfQuarterOf(e.emitted) });
      }
      if (e.total_vat) {
        if (!e.vat_paid_date) {
          vat.paid += e.total_vat;
          vat.deductible_paid += getDeductiblePct(years, e.emitted) * e.total_vat;
          vat.deductible_vat += getDeductiblePct(years, e.emitted) * e.total_vat;
          vat.deductible_vat_pct_sum += getDeductiblePct(years, e.emitted);
          vat.deductible_vat_pct_n++;
          const theoreticalPct = getDeductiblePct(years, e.emitted) * 100;
          vat.documents.push({
            id: e.id,
            code: e.code,
            type: 'received-invoices',
            total_vat: e.total_vat,
            total_base: e.total_base,
            total: e.total,
            date: e.emitted,
            deductible_vat_pct: e.deductible_vat_pct || null,
            theoretical_deductible_vat_pct: theoreticalPct,
          });
        }
      }
    }
    for (let e of receivedExpenses) {
      if (!projectInFilter(e)) continue;
      const date = e.paid_date
        ? moment(e.paid_date, 'YYYY-MM-DD')
        : e.paybefore
          ? moment(e.paybefore, 'YYYY-MM-DD')
          : moment(e.emitted, 'YYYY-MM-DD');

      // Find the original project expense concept by looking up this expense in projectExpenses
      const projectExpense = projectExpenses.find((pe) => pe.type === 'expense' && pe.id === e.id);
      const conceptProject = projectExpense ? projectExpense.concept : '';

      const validationKey = getValidationKey('received-expenses', e.id);
      const expense = {
        project_name:
          e.project && e.project.name
            ? e.project.name
            : e.projects && e.projects.length && e.projects[0] && e.projects[0].name
              ? e.projects[0].name
              : '',
        project_id: e.project
          ? e.project.id
          : e.projects && e.projects.length && e.projects[0] && e.projects[0].id
            ? e.projects[0].id
            : 0,
        type: `${e.paid ? 'Despesa pagada' : 'Despesa rebuda'}${typeSuffix(e)}`,
        date_edit: dateEdit(e, 'received-expenses'),
        date_edit_id: e.id,
        concept: e.code,
        total_amount: e.total ? -1 * e.total : 0,
        date: date,
        date_error: false,
        paid: e.paid,
        real: true,
        pdf: e.pdf,
        contact: e.contact && e.contact.name ? e.contact.name : '-',
        to: `/document/${e.id}/received-expenses`,
        bank_account: getBankAccountName(e.bank_account, me.bank_account_default),
        conceptProject,
        // Signed VAT (negative for expense documents) so the forecast totals can
        // strip the VAT portion from the gross total_amount on the client.
        signed_vat: e.total_vat ? -1 * e.total_vat : 0,
        validation_key: validationKey,
        is_validated: validationMap[validationKey] || false,
      };
      // paid by a person, or a diet reimbursed with the payroll (issues/510)
      const reimbursement = reimbursementMovement(expense, e, { kind: 'received-expenses', ...reimbursementOptions });
      const dietInPayroll = reimbursement ? null : dietPayrollMovement(expense, e, payrollBankName);
      if (reimbursement) (reimbursement.payroll ? payrollRows : reimbursementRows).push(reimbursement.row);
      else if (dietInPayroll) payrollRows.push(dietInPayroll);
      else pushDocumentMovements(treasury, expense, e, {
        kind: 'received-expenses',
        sign: -1,
        labels: {
          partial: `Despesa pagada (parcial${typeSuffix(e, ', ')})`,
          pending: `Despesa rebuda (pendent${typeSuffix(e, ', ')})`,
        },
        pendingDate: e.paybefore || e.emitted,
        validationMap,
      });
      if (e.total_irpf) {
        const irpfValidationKey = getValidationKey('received-expenses', e.id, 'irpf');
        const expense2 = {
          project_name:
            e.project && e.project.name
              ? e.project.name
              : e.projects && e.projects.length && e.projects[0] && e.projects[0].name
                ? e.projects[0].name
                : '',
          project_id: e.project
            ? e.project.id
            : e.projects && e.projects.length && e.projects[0] && e.projects[0].id
              ? e.projects[0].id
              : 0,
          type: 'IRPF Factura',
          concept: e.code,
          total_amount: -1 * e.total_irpf,
          // on its settlement, or due (the next model 111 once late, issues/419)
          date: moment(irpfMovement(e.emitted ? quarterPaymentDate(e.emitted) : null, e.irpf_paid_date, todayDay).date, 'YYYY-MM-DD'),
          date_error: e.emitted === null,
          paid: !!e.irpf_paid_date,
          contact: e.contact && e.contact.name ? e.contact.name : '-',
          to: `/document/${e.id}/received-expenses`,
          bank_account: me.bank_account_irpf && me.bank_account_irpf.name ? me.bank_account_irpf.name : null,
          validation_key: irpfValidationKey,
          is_validated: validationMap[irpfValidationKey] || false,
        };
        // one line per model 111 declaration (issues/485)
        irpfInvoiceRows.push({ ...expense2, irpf_quarter: irpfQuarterOf(e.emitted) });
      }
      if (e.total_vat) {
        // treasury.push(vat);
        if (!e.vat_paid_date) {
          // Supported VAT, as on received invoices (issues/209).
          vat.paid += e.total_vat;
          vat.deductible_paid += getDeductiblePct(years, e.emitted) * e.total_vat;
          vat.deductible_vat += getDeductiblePct(years, e.emitted) * e.total_vat;
          vat.deductible_vat_pct_sum += getDeductiblePct(years, e.emitted);
          vat.deductible_vat_pct_n++;
          const theoreticalPct = getDeductiblePct(years, e.emitted) * 100;
          vat.documents.push({
            id: e.id,
            code: e.code,
            type: 'received-expenses',
            total_vat: e.total_vat,
            total_base: e.total_base,
            total: e.total,
            date: e.emitted,
            deductible_vat_pct: e.deductible_vat_pct || null,
            theoretical_deductible_vat_pct: theoreticalPct,
          });
        }
      }
    }

    // NOTE: periodification no longer feeds the treasury (cashflow) rows in
    // this forecast endpoint. It is applied only to the economic forecast
    // ("prevista") totals via buildEstimatedForecastByYear above, gated by the
    // `periodification` ("no"/"prevista"/"real") parameter. The treasury rows
    // therefore reflect real/expected cash movements only.

    // grouped per month, bank account and date below (issues/347); declared
    // above, with the reimbursements in the payroll (issues/510)
    for (let e of payrolls) {
      // a payroll without year or month stays on its own line
      const payroll_month = e.year && e.year.year && e.month && e.month.month
        ? `${e.year.year}-${zeroPad(e.month.month, 2)}`
        : `payroll:${e.id}`;
      const date = e.paid_date
        ? moment(e.paid_date, 'YYYY-MM-DD')
        : moment.max([e.emitted ? moment(e.emitted, 'YYYY-MM-DD') : moment(), moment()]);

      // Accumulate the full payroll cost (net + IRPF + SS + other) into the
      // economic forecast for the payroll's year. Paid or unpaid, both count
      // — these are the "Nómines totals de l'any".
      if (e.year && e.year.year) {
        const payrollYear = String(e.year.year);
        forecast_payrolls_by_year[payrollYear] =
          (forecast_payrolls_by_year[payrollYear] || 0) +
          (e.net_base || 0) +
          (e.irpf_base || 0) +
          (e.ss_base || 0) +
          (e.other_base || 0);
      }

      const validationKey = getValidationKey('payrolls', e.id);
      const expense = {
        project_name: '',
        project_id: 0,
        type: e.paid ? 'Nòmina pagada' : 'Nòmina esperada',
        concept: payrollConcept(e),
        total_amount: e.net_base ? -1 * e.net_base : 0,
        date: moment(e.net_date, 'YYYY-MM-DD'),
        date_error: (e.paid_date || e.emitted) === null,
        paid: e.paid,
        contact:
          e.users_permissions_user && e.users_permissions_user.username
            ? e.users_permissions_user.username
            : '',
        to: `/document/${e.id}/payrolls`,
        bank_account: payrollNetBankAccountName(e, me),
        validation_key: validationKey,
        is_validated: validationMap[validationKey] || false,
      };
      // paid in several goes (issues/460): one executed movement per payment,
      // validated on its own, and the rest still expected on the net date
      const netSplit = splitPayments(e, 'net_base');
      if (!netSplit) {
        payrollRows.push({ ...expense, payroll_month, payroll_part: 'net' });
      } else {
        for (const payment of netSplit.payments) {
          const paymentKey = getValidationKey('payrolls', e.id, `payment-${payment.id}`);
          payrollRows.push({
            ...expense,
            type: 'Nòmina pagada (parcial)',
            total_amount: -1 * payment.amount,
            date: moment(payment.date, 'YYYY-MM-DD'),
            date_error: false,
            paid: true,
            partial_payment_id: payment.id,
            validation_key: paymentKey,
            is_validated: validationMap[paymentKey] || false,
            payroll_month,
            payroll_part: 'net',
          });
        }
        if (netSplit.pending) {
          payrollRows.push({
            ...expense,
            type: 'Nòmina esperada (pendent)',
            total_amount: -1 * netSplit.pending,
            paid: false,
            validation_key: null,
            is_validated: false,
            payroll_month,
            payroll_part: 'net',
          });
        }
      }

      if (e.irpf_base) {
        const irpfValidationKey = getValidationKey('payrolls', e.id, 'irpf');
        const expense2 = {
          project_name: '',
          project_id: 0,
          type: 'IRPF Nòmina',
          concept: payrollConcept(e),
          total_amount: e.irpf_base ? -1 * e.irpf_base : 0,
          // on its settlement, or due on its IRPF date (the next model 111 once late, issues/419)
          date: moment(irpfMovement(e.irpf_date || null, e.irpf_paid_date, todayDay).date, 'YYYY-MM-DD'),
          date_error: e.irpf_date === null && !e.irpf_paid_date,
          paid: !!e.irpf_paid_date,
          contact:
            e.users_permissions_user && e.users_permissions_user.username
              ? e.users_permissions_user.username
              : '',
          to: `/document/${e.id}/payrolls`,
          bank_account: me.bank_account_irpf && me.bank_account_irpf.name ? me.bank_account_irpf.name : null,
          validation_key: irpfValidationKey,
          is_validated: validationMap[irpfValidationKey] || false,
        };
        payrollRows.push({ ...expense2, payroll_month, payroll_part: 'irpf' });
      }

      if (e.other_base) {
        const otherValidationKey = getValidationKey('payrolls', e.id, 'other');
        const expense4 = {
          project_name: '',
          project_id: 0,
          type: 'Altres Nòmina',
          concept: payrollConcept(e),
          total_amount: e.other_base ? -1 * e.other_base : 0,
          date: moment(e.other_date, 'YYYY-MM-DD'),
          date_error: e.other_date === null,
          paid: e.paid,
          contact:
            e.users_permissions_user && e.users_permissions_user.username
              ? e.users_permissions_user.username
              : '',
          to: `/document/${e.id}/payrolls`,
          bank_account:
            me.bank_account_payroll && me.bank_account_payroll.name ? me.bank_account_payroll.name : null,
          validation_key: otherValidationKey,
          is_validated: validationMap[otherValidationKey] || false,
        };
        payrollRows.push({ ...expense4, payroll_month, payroll_part: 'other' });
      }

      if (e.ss_base) {
        const ssValidationKey = getValidationKey('payrolls', e.id, 'ss');
        const expense3 = {
          project_name: '',
          project_id: 0,
          type: e.paid ? 'SS pagat' : 'SS esperat',
          concept: payrollConcept(e),
          total_amount: e.ss_base ? -1 * e.ss_base : 0,
          date: moment(e.ss_date, 'YYYY-MM-DD'),
          date_error: e.ss_date === null,
          paid: e.paid,
          contact:
            e.users_permissions_user && e.users_permissions_user.username
              ? e.users_permissions_user.username
              : '',
          to: `/document/${e.id}/payrolls`,
          bank_account: me.bank_account_ss && me.bank_account_ss.name ? me.bank_account_ss.name : null,
          validation_key: ssValidationKey,
          is_validated: validationMap[ssValidationKey] || false,
        };
        payrollRows.push({ ...expense3, payroll_month, payroll_part: 'ss' });
      }
    }
    treasury.push(...groupPayrollRows(payrollRows));
    treasury.push(...groupReimbursementRows(reimbursementRows));
    treasury.push(...groupInvoiceIrpfRows(irpfInvoiceRows));

    // Group VAT documents by quarter for executed VAT
    const vatByQuarter = {};

    for (let doc of vat.documents) {
      const docDate = moment(doc.date, 'YYYY-MM-DD');
      const quarter = docDate.quarter();
      const year = docDate.year();
      const key = `${year}-Q${quarter}`;

      if (!vatByQuarter[key]) {
        vatByQuarter[key] = {
          year,
          quarter,
          paid: 0,
          received: 0,
          deductible_paid: 0,
          deductible_vat: 0,
          deductible_vat_pct_sum: 0,
          deductible_vat_pct_n: 0,
          documents: [],
        };
      }

      if (doc.type === 'received-invoices' || doc.type === 'received-expenses') {
        const deductiblePct = getDeductiblePct(years, doc.date);
        vatByQuarter[key].paid += doc.total_vat;
        vatByQuarter[key].deductible_paid += deductiblePct * doc.total_vat;
        vatByQuarter[key].deductible_vat += deductiblePct * doc.total_vat;
        vatByQuarter[key].deductible_vat_pct_sum += deductiblePct;
        vatByQuarter[key].deductible_vat_pct_n++;
      } else if (doc.type === 'emitted-invoices' || doc.type === 'received-incomes') {
        vatByQuarter[key].received += doc.total_vat;
        vatByQuarter[key].deductible_vat += -1 * doc.total_vat;
      }

      vatByQuarter[key].documents.push(doc);
    }

    // Add executed VAT entries to treasury with cumulative balance
    // Sort quarters chronologically
    const sortedVatQuarters = Object.keys(vatByQuarter)
      .map((key) => ({ key, ...vatByQuarter[key] }))
      .sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        return a.quarter - b.quarter;
      });

    let cumulativeVatBalance = 0;

    for (let qData of sortedVatQuarters) {
      const quarterBalance = qData.deductible_vat;
      cumulativeVatBalance += quarterBalance;

      // Only create treasury entry if cumulative balance is negative (payment required)
      if (cumulativeVatBalance < 0) {
        // the quarter's model 303 deadline (issues/337)
        const paymentDate = vatPaymentDate(qData.year, qData.quarter);

        // Determine if it's paid (before today) or expected (today or future)
        const isPaid = paymentDate.isBefore(moment(), 'day');

        treasury.push({
          project_name: '',
          project_id: 0,
          type: 'IVA executat pendent de saldar',
          concept: `IVA executat ${qData.year} T${qData.quarter} (acumulat)`,
          total_amount: round2(cumulativeVatBalance),
          date: paymentDate,
          date_error: false,
          paid: isPaid,
          contact: '',
          to: null,
          bank_account: me.bank_account_vat && me.bank_account_vat.name ? me.bank_account_vat.name : null,
        });

        // Reset cumulative balance after payment
        cumulativeVatBalance = 0;
      }
      // If positive, balance carries forward to next quarter (no entry created)
    }

    // Add expected VAT entries to treasury with cumulative balance
    // Each quarter deducts its year's %, Configuració's only as fallback (issues/221)
    applyExpectedVatPct(
      vat_expected,
      vat_expected_by_quarter,
      deductibleVatPctByYear,
      fallback_deductible_vat_pct,
    );
    // Sort quarters chronologically
    const sortedExpectedVatQuarters = Object.keys(vat_expected_by_quarter)
      .map((key) => ({ key, ...vat_expected_by_quarter[key] }))
      .sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        return a.quarter - b.quarter;
      });

    let cumulativeExpectedVatBalance = 0;

    for (let qData of sortedExpectedVatQuarters) {
      const quarterBalance = qData.received - qData.deductible_paid;
      cumulativeExpectedVatBalance += quarterBalance;

      // Only create treasury entry if cumulative balance is positive (payment required)
      if (cumulativeExpectedVatBalance > 0) {
        // the quarter's model 303 deadline (issues/337)
        const paymentDate = vatPaymentDate(qData.year, qData.quarter);

        treasury.push({
          project_name: '',
          project_id: 0,
          type: 'IVA previst pendent de saldar',
          concept: `IVA previst ${qData.year} T${qData.quarter} (acumulat)`,
          total_amount: round2(-1 * cumulativeExpectedVatBalance),
          date: paymentDate,
          date_error: false,
          paid: false,
          contact: '',
          to: null,
          bank_account: me.bank_account_vat && me.bank_account_vat.name ? me.bank_account_vat.name : null,
        });

        // Reset cumulative balance after payment
        cumulativeExpectedVatBalance = 0;
      }
      // If positive, balance carries forward to next quarter (no entry created)
    }

    // sort and show
    const treasury2 = treasury.map((t) => {
      return { ...t, datef: t.date.format('YYYYMMDD') };
    });

    const treasuryData = sortRows(treasury2);

    // running balance per bank account and in total (services/balances); the
    // rows without an account count in the default one, or in the only one
    // when there is no default (issues/316)
    const defaultAccount =
      (me.bank_account_default && me.bank_account_default.name) ||
      (bankAccounts.length === 1 ? bankAccounts[0].name : null);
    const treasuryDataX = walkBalances(treasuryData, { defaultAccount }).map((t) => ({
      ...t,
      datex: treasuryDisplayDate(t.datef),
    }));

    // Weighted by VAT, so «suportat × % deduïble» is the VAT deducted; the plain
    // average of the documents' % said 97,96 % for a 97,42 % deduction (issues/255).
    vat.deductible_vat_pct = vat.paid
      ? (vat.deductible_paid / vat.paid) * 100
      : vat.deductible_vat_pct_n
        ? (vat.deductible_vat_pct_sum / vat.deductible_vat_pct_n) * 100
        : 0;
    vat.deductible_vat_pct = parseFloat(vat.deductible_vat_pct.toFixed(2));

    vat.documents = vat.documents.sort((a, b) => {
      if (a.date < b.date) return -1;
      if (a.date > b.date) return 1;
      return 0;
    });

    // Apply bank account filter if specified
    let filteredTreasuryDataX = treasuryDataX;
    if (bankAccountFilterIds && bankAccountFilterIds.trim() !== '') {
      // Parse bank account IDs (can be comma-separated for multiple selection)
      const bankAccountIdArray = bankAccountFilterIds
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== '');

      if (bankAccountIdArray.length > 0) {
        // Find the bank account names by IDs for filtering
        const selectedBankAccountNames = bankAccounts
          .filter((ba) => bankAccountIdArray.includes(ba.id.toString()))
          .map((ba) => ba.name);

        if (selectedBankAccountNames.length > 0) {
          // Filter entries: include if bank_account matches OR if bank_account is null/undefined
          filteredTreasuryDataX = treasuryDataX.filter(
            (t) =>
              selectedBankAccountNames.includes(t.bank_account) || !t.bank_account || t.bank_account === null,
          );

          // Recalculate the balances over the selected accounts only: one
          // balance per account, the total as their sum (services/balances)
          filteredTreasuryDataX = walkBalances(filteredTreasuryDataX, { defaultAccount });
        }
      }
    }

    return {
      treasury: filteredTreasuryDataX,
      // Only what the screens read (issues/309): the project search of
      // Tresoreria and the project list of «Afegir moviment»
      // (TreasuryAnnotationInput: id, name, state, mother). The whole projects
      // with every budget line were 7 of the 11 MB of the response.
      projects: projects.map(forecastProjectOption),
      vat,
      vat_expected,
      vat_expected_by_quarter,
      vat_by_quarter: vatByQuarter,
      forecast_by_year,
      forecast_payrolls_by_year,
      ...(forecast_by_project ? { forecast_by_project } : {}),
    };
  },

  // Informes › Previsió facturació: the planned incomes still to invoice (all
  // project states; the report filters them) and the invoiced base per month
  // over the last 12 months.
  /**
   * GET /api/treasuries/irpf?year=YYYY — the IRPF page (issues/348): the
   * withholdings paid to Hisenda that year, per quarter and per document.
   */
  // POST /treasuries/movement-dates { changes: [{ kind, id, date }] } (issues/370)
  async updateMovementDates(ctx) {
    const body = ctx.request.body || {};
    try {
      ctx.body = await updateMovementDates(body.changes);
    } catch (e) {
      if (e instanceof MovementDateError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  async irpf(ctx) {
    const year = parseInt(ctx.query.year, 10) || moment().year();
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const withIrpf = { total_irpf: { $ne: 0, $notNull: true } };
    const documentSelect = ['id', 'code', 'emitted', 'total_base', 'total_irpf', 'irpf_paid_date'];
    const payrollSelect = ['id', 'emitted', 'paid', 'total_base', 'irpf_base', 'irpf_date', 'irpf_paid_date'];
    const payrollPopulate = { year: true, month: true, users_permissions_user: { select: ['id', 'username'] } };
    const query = (uid, where, populate, select = documentSelect) => strapi.db.query(uid).findMany({ select, where, populate });
    const invoiceUid = 'api::received-invoice.received-invoice';
    const expenseUid = 'api::received-expense.received-expense';
    const contact = { contact: { select: ['id', 'name'] } };
    const typedContact = { ...contact, document_type: { select: ['id', 'name'] } };
    const [receivedInvoices, receivedExpenses, payrolls, earlierInvoices, earlierExpenses, earlierPayrolls] = await Promise.all([
      query(invoiceUid, { ...withIrpf, emitted: { $gte: from, $lte: to } }, contact),
      query(expenseUid, { ...withIrpf, emitted: { $gte: from, $lte: to } }, typedContact),
      query('api::payroll.payroll', { year: { year }, irpf_base: { $ne: 0, $notNull: true } }, payrollPopulate, payrollSelect),
      // not settled from the years before (issues/419)
      query(invoiceUid, { ...withIrpf, emitted: { $lt: from }, irpf_paid_date: { $null: true } }, contact),
      query(expenseUid, { ...withIrpf, emitted: { $lt: from }, irpf_paid_date: { $null: true } }, typedContact),
      query(
        'api::payroll.payroll',
        { year: { year: { $lt: year } }, irpf_base: { $ne: 0, $notNull: true }, irpf_paid_date: { $null: true } },
        payrollPopulate,
        payrollSelect,
      ),
    ]);
    ctx.body = irpfSummary({ receivedInvoices, receivedExpenses, payrolls }, year, moment().format('YYYY-MM-DD'), {
      receivedInvoices: earlierInvoices,
      receivedExpenses: earlierExpenses,
      payrolls: earlierPayrolls,
    });
  },

  /**
   * POST /api/treasuries/irpf/settle — «Salda» on the IRPF page (issues/419):
   * { receivedInvoices, receivedExpenses, payrolls: [id], irpf_paid_date }.
   */
  async irpfSettle(ctx) {
    try {
      ctx.body = await settleIrpf(ctx.request.body || {});
    } catch (e) {
      if (e instanceof IrpfSettleError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  /**
   * «Reemborsaments» (issues/510): what the cooperative owes to the people
   * who paid its invoices and expenses, and their diets.
   */
  async reimbursements(ctx) {
    ctx.body = await listReimbursements(ctx.query || {});
  },

  async reimbursementsMark(ctx) {
    try {
      ctx.body = await markReimbursed(ctx.request.body || {});
    } catch (e) {
      if (e instanceof ReimbursementError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  async reimbursementsUnmark(ctx) {
    try {
      ctx.body = await unmarkReimbursed(ctx.request.body || {});
    } catch (e) {
      if (e instanceof ReimbursementError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  /**
   * GET /api/treasuries/vat?year=YYYY — IVA › «Saldo i documents» (issues/418):
   * the documents with VAT of the year, settled or not, per quarter.
   */
  async vat(ctx) {
    const year = parseInt(ctx.query.year, 10) || moment().year();
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const withVat = { total_vat: { $ne: 0, $notNull: true } };
    const select = ['id', 'code', 'emitted', 'total', 'total_base', 'total_vat', 'vat_paid_date', 'deductible_vat_pct'];
    const contact = { contact: { select: ['id', 'name'] } };
    const lists = {
      emittedInvoices: ['api::emitted-invoice.emitted-invoice', [...select, 'state'], contact],
      receivedIncomes: ['api::received-income.received-income', select, contact],
      receivedInvoices: ['api::received-invoice.received-invoice', select, contact],
      receivedExpenses: ['api::received-expense.received-expense', select, { ...contact, document_type: { select: ['id', 'name'] } }],
    };
    const keys = Object.keys(lists);
    const load = (where) =>
      Promise.all(keys.map((k) => strapi.db.query(lists[k][0]).findMany({ select: lists[k][1], where, populate: lists[k][2] })));
    const [ofYear, earlier, years] = await Promise.all([
      load({ ...withVat, emitted: { $gte: from, $lte: to } }),
      load({ ...withVat, emitted: { $lt: from }, vat_paid_date: { $null: true } }),
      strapi.db.query('api::year.year').findMany({ select: ['id', 'year', 'deductible_vat_pct'] }),
    ]);
    const byKey = (lists2) => Object.fromEntries(keys.map((k, i) => [k, lists2[i]]));
    ctx.body = vatSummary(byKey(ofYear), years, year, byKey(earlier));
  },

  /**
   * GET /api/treasuries/vat-models?year=YYYY — IVA › Models 303 i 390 (Beta):
   * the boxes of the VAT return per quarter and for the year.
   */
  async vatModels(ctx) {
    const year = parseInt(ctx.query.year, 10) || moment().year();
    ctx.body = await computeVatModels(year);
  },

  // POST /treasuries/vat-models/returns { model, year, period, declaration_type, filed_date, receipt, notes }
  async vatModelsFile(ctx) {
    try {
      ctx.body = await fileReturn(ctx.request.body || {}, ctx.state.user);
    } catch (e) {
      if (e instanceof VatReturnError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  // DELETE /treasuries/vat-models/returns/:id
  async vatModelsUnfile(ctx) {
    try {
      ctx.body = await unfileReturn(ctx.params.id);
    } catch (e) {
      if (e instanceof VatReturnError) return ctx.notFound(e.message);
      throw e;
    }
  },

  // PUT /treasuries/vat-models/returns/:id/receipt { file } — the AEAT's PDF of a filed return (null takes it away)
  async vatModelsReceipt(ctx) {
    try {
      ctx.body = await attachReceipt(ctx.params.id, (ctx.request.body || {}).file);
    } catch (e) {
      if (e instanceof VatReturnNotFound) return ctx.notFound(e.message);
      if (e instanceof VatReturnError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  // POST /treasuries/vat-models/final-prorrata { year, pct }
  async vatModelsFinalProrrata(ctx) {
    const body = ctx.request.body || {};
    try {
      ctx.body = await setFinalProrrata(body.year, body.pct);
    } catch (e) {
      if (e instanceof VatReturnError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  // GET /treasuries/vat-models/aeat-file?model=303&year=&period=1T&declaration_type=I&iban=
  async vatModelsAeatFile(ctx) {
    try {
      const { name, content } = await buildFile(ctx.query || {});
      ctx.set('Content-Type', 'text/plain; charset=ISO-8859-1');
      ctx.set('Content-Disposition', `attachment; filename="${name}"`);
      ctx.body = Buffer.from(content, 'latin1');
    } catch (e) {
      if (e instanceof VatReturnError || e instanceof AeatFileError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  // POST /treasuries/vat-models/classify { items: [{ kind, id, value, rate? }] }
  async vatModelsClassify(ctx) {
    try {
      ctx.body = await classifyDocuments((ctx.request.body || {}).items);
    } catch (e) {
      if (e instanceof VatClassifyError) return ctx.badRequest(e.message);
      throw e;
    }
  },

  async invoicingForecast(ctx) {
    // without the trashed projects (issues/236)
    const projects = (await strapi.db.query('api::project.project').findMany({ populate: PROJECT_POPULATE })).filter(
      (p) => p.trashed !== true,
    );
    const from = moment().subtract(12, 'months').startOf('month').format('YYYY-MM-DD');
    const invoices = await strapi.db.query('api::emitted-invoice.emitted-invoice').findMany({
      select: ['id', 'emitted', 'total_base'],
      where: { emitted: { $gte: from } },
    });
    ctx.body = {
      today: moment().format('YYYY-MM-DD'),
      rows: pendingInvoicingRows(projects),
      invoiced_by_month: invoicedByMonth(invoices, from),
    };
  },
}));
