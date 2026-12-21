'use strict';
/* global strapi */
const { getMe } = require('./me-settings');

/**
 * Permission matrix + seed rows (P6.1 + P6.3). Ported from the v3
 * config/functions/bootstrap.js importSeedData() — the authoritative
 * public/authenticated permission list.
 *
 * v5 differences:
 *  - Permission rows have NO `enabled` column: a row EXISTS = granted.
 *    So setPermissions() creates the rows the matrix wants (idempotent).
 *  - v3 controller names were lowercased in the matrix ("findone",
 *    "createcsv"); v5 action names are the real handler names ("findOne",
 *    "createCSV"). Matching is case-insensitive against the plugin's
 *    registered actions (getActions()).
 *  - v3 API slugs were sometimes plural ("orders"); v5 API names are the
 *    singular folders ("order"). The lookup normalizes both.
 */

// v3 controller slug -> v5 API name (only where they differ).
const API_NAME_MAP = {
  contacts: 'contact',
  orders: 'order',
  regions: 'region',
  incidences: 'incidence',
  pickups: 'pickup',
  justifications: 'justification',
  'bank-accounts': 'bank-account',
  'orders-imports': 'orders-import',
  'project-phases': 'project-phase',
  'project-original-phases': 'project-original-phase',
  'estimated-hours': 'estimated-hour',
  logos: 'logo',
};

/**
 * Grants the listed controller actions to a role (type: 'public'|'authenticated').
 * Uses the plugin's official updateRole() (the admin Roles-UI mechanism), which
 * diffs old vs new actions and syncs the permission rows correctly.
 *
 * @param {string} roleType
 * @param {Record<string,string[]>} controllers controller slug -> action names
 */
async function setPermissions(roleType, controllers) {
  const up = strapi.service('plugin::users-permissions.users-permissions');
  const roleService = strapi.service('plugin::users-permissions.role');

  const role = await strapi.query('plugin::users-permissions.role').findOne({ where: { type: roleType } });
  if (!role) {
    strapi.log.warn(`[bootstrap-permissions] role "${roleType}" not found — skipping`);
    return;
  }

  // All registered actions, keyed case-insensitively by "<controller>.<action>".
  // getActions() sections are ALREADY prefixed: 'api::<apiName>' or 'plugin::<pluginName>'.
  const registered = await up.getActions();
  // lookup: lowercased "controller.action" -> { typeName, controllerName, actionName }
  const lookup = new Map();
  for (const [typeName, content] of Object.entries(registered || {})) {
    const ctls = content?.controllers || {};
    for (const [controllerName, actions] of Object.entries(ctls)) {
      for (const actionName of Object.keys(actions)) {
        const hit = { typeName, controllerName, actionName };
        lookup.set(`${controllerName}.${actionName}`.toLowerCase(), hit);
        // Also index fully qualified. Plugin controllers can share a generic
        // name -- the upload plugin's is literally "content-api" -- so the
        // matrix can say 'plugin::upload.content-api' and bind to exactly one
        // action instead of whichever plugin registered that name first.
        lookup.set(`${typeName}.${controllerName}.${actionName}`.toLowerCase(), hit);
      }
    }
  }

  // Build the nested updateRole payload:
  // { '<typeName>': { controllers: { '<controller>': { '<action>': { enabled: true } } } } }
  const permissionsPayload = {};
  let granted = 0;
  const unmatched = [];
  for (const [v3Controller, actions] of Object.entries(controllers)) {
    const apiName = API_NAME_MAP[v3Controller] || v3Controller;
    for (const v3Action of actions) {
      const hit = lookup.get(`${apiName}.${v3Action}`.toLowerCase());
      if (!hit) {
        unmatched.push(`${apiName}.${v3Action}`);
        continue;
      }
      permissionsPayload[hit.typeName] = permissionsPayload[hit.typeName] || {
        controllers: {},
      };
      const ctl =
        permissionsPayload[hit.typeName].controllers[hit.controllerName] ||
        (permissionsPayload[hit.typeName].controllers[hit.controllerName] = {});
      ctl[hit.actionName] = { enabled: true };
      granted++;
    }
  }

  await roleService.updateRole(role.id, { permissions: permissionsPayload });

  if (unmatched.length) {
    strapi.log.warn(
      `[bootstrap-permissions] ${roleType}: ${unmatched.length} unmatched actions: ${unmatched.join(', ')}`,
    );
  }
  strapi.log.info(`[bootstrap-permissions] ${roleType}: granted ${granted} permissions`);
}

/** The full public/authenticated matrix (ported verbatim from v3 importSeedData). */
async function importSeedPermissions() {
  // updateRole() REPLACES a role's permission set, so the users-permissions
  // actions Strapi grants Public by default are wiped unless they are listed
  // here — without them POST /api/auth/local answers 403 and nobody can log in.
  // Same six the v3 public role had (v3 `users-permissions_permission`, role 2),
  // plus `refresh`: v5 runs jwtManagement 'refresh', and the frontend renews
  // its expired access token with no Bearer header, i.e. as Public.
  await setPermissions('public', {
    logos: ['find'],
    auth: ['callback', 'connect', 'forgotPassword', 'resetPassword', 'refresh'],
    user: ['me'],
  });

  await setPermissions('authenticated', {
    // Present in the v3 authenticated role but missing from this matrix until
    // P9 smoke-tested every screen: without them /api/months, /api/tickets,
    // /api/time-counters, /api/diets, the grant endpoints and the config and
    // home-menu single types all answer 403 to a logged-in user.
    // (v3's `<type>.count` actions have no v5 equivalent — the frontend's
    // `/count` calls are served from the list endpoint's meta.pagination.total.)
    config: ['find'],
    // issues/462: her own notifications (the menu's red counters)
    notification: ['counts', 'mine', 'markRead'],
    // issues/307: the read cache's stats and «Buida la memòria cau» (isAdmin on the routes)
    'read-cache': ['stats', 'clear'],
    // «Còpia de seguretat»: last night's database dump (isAdmin on the routes)
    backup: ['latest', 'download'],
    // the API keys of the integrations API, from Administració › Usuàries
    // (isAdmin on the routes); the API itself is public, behind the api-key policy
    integration: ['listApiKeys', 'createApiKey', 'revokeApiKey'],
    // «Desbloqueja» a received document whose «Modificable» is off (isAdmin on the route)
    'document-unlock': ['unlock'],
    // Comunitat energètica (api/energy; who may call them: app-access-rules)
    energy: [
      'listPartners',
      'getPartner',
      'createPartner',
      'updatePartner',
      'createSupply',
      'updateSupply',
      'deleteSupply',
      'listInstallations',
      'createInstallation',
      'updateInstallation',
      'deleteInstallation',
      'distribution',
      'setDistribution',
      'addCoefficient',
      'updateCoefficient',
      'deleteCoefficient',
    ],
    diet: ['find', 'findOne'],
    'emitted-grant': ['find', 'findOne'],
    'home-menu': ['find'],
    month: ['find'],
    'received-grant': ['find', 'findOne'],
    ticket: ['find', 'findOne'],
    'time-counter': ['create', 'find', 'findOne', 'update', 'delete'],
    activity: [
      'create',
      'find',
      'update',
      'delete',
      'importCalendar',
      'move',
      'totalByDay',
      'getForCalendar',
    ],
    // issues/159: the auxiliary tables edited from Administració (writes guarded
    // by isAdmin on the route or by services/app-access-rules.js)
    'activity-type': ['create', 'find', 'findOne', 'update', 'delete', 'getBasic'],
    'emitted-invoice': [
      'create',
      'find',
      'findBasic',
      'findOne',
      'update',
      'delete',
      'payVatIds',
      'pdf',
      'sendInvoiceByEmail',
      'pendingProvider',
      // issues/001: same audience as `update`.
      'updatePaymentMethod',
    ],
    'received-invoice': ['create', 'find', 'list', 'findBasic', 'findOne', 'update', 'delete', 'upload'],
    // issues/493: the inbox of invoices sent by e-mail (full access only, as received-invoice)
    'invoice-inbox': ['find', 'findOne', 'update', 'delete', 'settings', 'saveSettings', 'reparse'],
    // Read-only: rows are written by services/change-log.js (issues/001).
    // `history`: one record's page for the forms (issues/161); like find, only
    // `projects`/`admin` pass the app permissions (not in app-access-rules).
    'document-change-log': ['find', 'findOne', 'history'],
    'received-income': ['create', 'find', 'findBasic', 'findOne', 'update', 'delete'],
    'received-expense': ['create', 'find', 'list', 'findBasic', 'findOne', 'update', 'delete', 'upload'],
    payroll: ['create', 'find', 'list', 'findOne', 'update', 'delete', 'createAll'],
    project: [
      'create',
      'find',
      'findOne',
      'update',
      'delete',
      'findWithBasicInfo',
      'findWithActivities',
      'findEstimatedTotalsByDay',
      'findNames',
      'findWithPhases',
      'findWithPhasesBoth',
      'payExpense',
      'payIncome',
      'findWithEconomicDetail',
      'findEconomicReport',
      'planningSummary',
      'findChildren',
      'calculateProject2',
      'findOneExtended',
      'findDedications',
      'findRealDedications',
      'verifyStoredTotals',
      'refreshStoredTotals',
      'reset',
      'updatePhases',
      'createPhasesForAllProjects',
    ],
    quote: ['create', 'find', 'findOne', 'update', 'delete'],
    contacts: ['create', 'find', 'findOne', 'update', 'delete', 'basic', 'withorders', 'orders', 'unify', 'forOrders', 'nifMatches', 'summary', 'capital'],
    // Taules auxiliars (issues/140): the writes are admin-only by the router's isAdmin policy
    'festive-type': ['find', 'findOne', 'create', 'update', 'delete'],
    festive: ['create', 'find', 'findOne', 'update', 'delete'],
    'daily-dedication': ['create', 'find', 'findOne', 'update', 'delete'],
    'document-type': ['find', 'findOne', 'create', 'update', 'delete'],
    // Taules auxiliars › Regions / Estats de tasca (issues/458): writes admin-only (isAdmin policy)
    regions: ['find', 'findOne', 'create', 'update', 'delete'],
    task: ['create', 'find', 'findOne', 'update', 'delete', 'hours', 'alerts', 'dayOrder'],
    'task-comment': ['create', 'find', 'findOne', 'update', 'delete'],
    'task-template': ['create', 'find', 'findOne', 'update', 'delete'],
    'task-state': ['find', 'findOne', 'create', 'update', 'delete'],
    // Taules auxiliars › Temes de tasca (issues/461): writes admin-only (isAdmin policy)
    'task-topic': ['find', 'findOne', 'create', 'update', 'delete'],
    // Taules auxiliars › Hores de jornada laboral (issues/475): writes admin-only (isAdmin policy)
    'work-schedule': ['find', 'findOne', 'create', 'update', 'delete'],
    treasury: ['create', 'find', 'forecast', 'invoicingForecast', 'irpf', 'irpfSettle', 'vat', 'vatModels', 'vatModelsClassify', 'vatModelsFile', 'vatModelsUnfile', 'vatModelsReceipt', 'vatModelsFinalProrrata', 'vatModelsAeatFile', 'updateMovementDates', 'reimbursements', 'reimbursementsMark', 'reimbursementsUnmark', 'findOne', 'update', 'delete'],
    'treasury-validation': ['toggle', 'settle', 'find', 'findByKey', 'delete'],
    'kanban-view': ['create', 'find', 'findOne', 'update', 'delete'],
    justifications: ['create', 'find', 'findOne', 'update', 'delete'],
    'workday-log': ['create', 'find', 'findOne', 'update', 'delete'],
    product: ['find', 'findOne', 'create', 'update', 'delete'],
    'user-festive': ['find', 'create', 'findOne', 'update', 'delete'],
    orders: [
      'create',
      'find',
      'findOne',
      'update',
      'delete',
      'createCSV',
      'invoice',
      'forInvoicing',
      'infoAll',
      'pdfmultiple',
      'checkMultidelivery',
      'collectionPointRoutes',
      'table',
      'totals',
      'tableCount',
      'tableStatusCounts',
      'history',
    ],
    'orders-imports': ['create', 'find', 'findOne', 'update'],
    'delivery-type': ['find', 'findOne', 'create', 'update', 'delete'],
    pickups: ['find', 'findOne', 'create', 'update', 'delete'],
    // «Rutes i punts › Rutes» (issues/141): orders_admin writes (app-access-rules); never deleted
    route: ['find', 'findOne', 'create', 'update'],
    // Taules auxiliars › Tarifes de ruta (issues/139): writes admin-only (isAdmin policy)
    'route-rate': ['find', 'findOne', 'create', 'update', 'delete'],
    // Taules auxiliars › Avisos de dipòsit (issues/313)
    'route-pickup-notice': ['find', 'findOne', 'create', 'update', 'delete'],
    // Taules auxiliars › Categories d'incidència (issues/431): writes admin-only (isAdmin policy)
    'incidence-category': ['find', 'findOne', 'create', 'update', 'delete'],
    // a delivery point's own routes (issues/351): writes office-only (isAdminOrOffice policy)
    'point-route': ['find', 'findOne', 'create', 'update', 'delete'],
    // «Consulta i autorització nou punt d'entrega» (issues/357)
    // pending: the menu's counter for the office (issues/490)
    'delivery-point-request': ['find', 'findOne', 'create', 'update', 'delete', 'pending'],
    // the automatic monthly invoicing and the members' notices (issues/430)
    'auto-invoicing-run': ['find', 'findOne', 'status', 'preview', 'runNow', 'quarterProject', 'createQuarterProject'],
    'member-notice': ['find', 'update'],
    // «Impuls comercialització» (issues/489): writes office-only (app-access-rules + controller)
    'commercial-impulse': ['settings', 'updateSettings', 'points'],
    city: ['find', 'findOne', 'create', 'update', 'delete', 'postcodes'],
    // update: the time slot of a town in a route (issues/314)
    'city-route': ['find', 'findOne', 'create', 'update', 'delete', 'basic'],
    'form-submission': ['create', 'find', 'findOne'],
    // update: the reason and the substitute route of a closure (issues/355)
    'route-festive': ['find', 'findOne', 'create', 'update', 'delete'],
    'project-phases': ['find', 'findOne', 'create', 'update', 'delete'],
    'project-original-phases': ['find', 'findOne', 'create', 'update', 'delete', 'findWithHours'],
    'estimated-hours': ['find', 'findOne', 'create', 'update', 'delete'],
    'phase-income': ['find', 'findAssigned'],
    'phase-expense': ['find', 'findAssigned'],
    // single-type: no findOne route in v5. `update` is admin only (isAdmin on
    // the route); without it «Verifactu» in the app could not save (ticket 159).
    verifactu: ['find', 'update'],
    'verifactu-declaration': ['find', 'findOne', 'create'],
    'verifactu-chain': ['find', 'findOne', 'create', 'update', 'delete'],
    'face-queue': ['find', 'findOne', 'create', 'update', 'delete', 'checkStatus', 'verifySetup'],
    'pivot-table-view': ['find', 'findOne', 'create', 'update', 'delete'],
    'bank-accounts': ['find', 'findOne', 'create', 'update', 'delete'],
    // «Tresoreria › Conciliació» (issues/413)
    'bank-movement': ['find', 'findOne', 'import', 'reconciliation', 'auto', 'candidates', 'accept', 'createRecord', 'transfer', 'ignore', 'undo'],
    'bank-import': ['find', 'findOne'],
    'bank-rule': ['find', 'findOne', 'create', 'update', 'delete'],
    incidences: ['create', 'find', 'findOne', 'update', 'delete', 'infoAll'],
    'vat-type': ['find', 'findOne', 'create', 'update', 'delete'],
    // «Logos» (Administració): the supporters shown on the login page and the menu
    logos: ['find', 'findOne', 'create', 'update', 'delete'],
    'contact-type': ['create', 'find', 'findOne', 'update', 'delete'],
    'dedication-type': ['create', 'find', 'findOne', 'update', 'delete'],
    'expense-type': ['create', 'find', 'findOne', 'update', 'delete'],
    'income-type': ['create', 'find', 'findOne', 'update', 'delete'],
    'legal-form': ['create', 'find', 'findOne', 'update', 'delete'],
    'payment-method': ['create', 'find', 'findOne', 'update', 'delete'],
    'project-state': ['create', 'find', 'findOne', 'update', 'delete'],
    'project-likelihood': ['create', 'find', 'findOne', 'update', 'delete'],
    'project-type': ['create', 'find', 'findOne', 'update', 'delete'],
    'project-scope': ['create', 'find', 'findOne', 'update', 'delete'],
    sector: ['create', 'find', 'findOne', 'update', 'delete'],
    serie: ['create', 'find', 'findOne', 'update', 'delete'],
    // «Sèries de projecte»: the project form reads them, the admin edits them
    'project-serie': ['create', 'find', 'findOne', 'update', 'delete'],
    'social-entity': ['create', 'find', 'findOne', 'update', 'delete'],
    strategy: ['create', 'find', 'findOne', 'update', 'delete'],
    year: ['create', 'find', 'findOne', 'update', 'delete'],
    'entity-metadata': ['adminEntities'],
    // AEAT and FACe certificates, admin only (isAdmin on the routes, ticket 159)
    certificate: ['status', 'replace', 'remove'],
    me: ['find', 'update', 'dir3SearchNif', 'dir3SearchName', 'ticketsLogin', 'docsLogin'],
    // users-permissions plugin actions for authenticated users
    // (merged into the SAME call because updateRole REPLACES the role's set)
    // home/updateHome: the person's own Inici (services/user-home.js)
    // tours/updateTours: the guided tours they have seen (services/user-tours.js)
    // defaultPickup(s)/updateDefaultPickup: the member's default warehouse (issues/361)
    user: [
      'find', 'findOne', 'create', 'update', 'count', 'me', 'home', 'updateHome', 'tours', 'updateTours',
      'defaultPickup', 'updateDefaultPickup', 'defaultPickups',
    ],
    // POST /api/auth/logout revokes the refresh session (needs a Bearer token).
    auth: ['logout'],
    // v3 "userspermissions: getroles" -> the roles read action
    role: ['find'],
    // Core upload plugin -> POST /api/upload.
    //
    // Every tenant's v3 database has exactly one upload permission enabled for
    // authenticated (upload.upload.upload); find/findOne/destroy/count/search/
    // getsettings/updatesettings are all enabled=0, and public has none. It was
    // granted through the admin UI and never written into the v3 seed, so the
    // matrix ported from that seed did not carry it and /api/upload answered
    // 403 on v5. Granting only `upload` keeps v3 parity.
    'plugin::upload.content-api': ['upload'],
  });
}

/** Seed rows (P6.3): verifactu settings, declarations, default bank account. */
async function importSeedRows() {
  const me = await getMe();

  // Verifactu settings single-type
  const verifactu = await strapi.documents('api::verifactu.verifactu').findFirst();
  if (!verifactu) {
    await strapi.db.query('api::verifactu.verifactu').create({
      data: {
        mode: 'no',
        software_developerName: '',
        software_developerIrsId: '',
        software_name: 'ESSTRAPIS',
        software_version: '2025.11.18',
        software_id: '01',
        software_number: me?.nif || '',
        software_useOnlyVerifactu: true,
        software_useMulti: true,
        software_useCurrentMulti: false,
        software_address: '',
        software_date: '18 de noviembre de 2025',
        software_location: '-',
        publishedAt: new Date(),
      },
    });
  } else if (verifactu.software_version !== '2025.11.18') {
    await strapi.db.query('api::verifactu.verifactu').update({
      where: { id: verifactu.id },
      data: { software_version: '2025.11.18', software_date: '18 de noviembre de 2025' },
    });
  }

  // Verifactu declarations (versioned rows)
  const declarationVersions = ['2025.06.28', '2025.08.02', '2025.11.18'];
  for (const version of declarationVersions) {
    const existing = await strapi.db
      .query('api::verifactu-declaration.verifactu-declaration')
      .findOne({ where: { version } });
    if (!existing) {
      await strapi.db.query('api::verifactu-declaration.verifactu-declaration').create({
        data: {
          version,
          url: 'https://github.com/zarpilla/projectes/tree/master/public/verifactu',
          publishedAt: new Date(),
        },
      });
    }
  }

  // Default bank account (only when none exist) + wire it into me
  const bankAccounts = await strapi.db.query('api::bank-account.bank-account').findMany({ limit: 1 });
  if (bankAccounts.length === 0) {
    const account = await strapi.db.query('api::bank-account.bank-account').create({
      data: { name: '-', publishedAt: new Date() },
    });
    if (me) {
      await strapi.db.query('api::me.me').update({
        where: { id: me.id },
        data: {
          bank_account_payroll: account.id,
          bank_account_ss: account.id,
          bank_account_irpf: account.id,
          bank_account_default: account.id,
          bank_account_vat: account.id,
        },
      });
    }
  }
}

module.exports = { importSeedPermissions, importSeedRows, setPermissions };
