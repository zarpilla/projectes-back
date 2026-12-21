'use strict';

/**
 * issues/476 (2026-12-03, Damià, demo-sccl): the «Hores» permission opened
 * only Hores dedicades, Registre jornades and Dedicació. A worker (`hours`
 * without `projects`/`admin`) now also opens Dedicació real, Previsió
 * dedicació, Saldo hores and Hores anuals, always on her own data only, and
 * enters her own diets in Despeses («Dieta» type only).
 *
 * Decisions (Jordi, 2026-12-04): in the Gantts she sees only her own row; she
 * gets Despeses limited to her own diets. With `projects` or `admin` nothing
 * changes: everybody's data.
 *
 * Runs the app-permissions middleware with a fake ctx, as app-permissions.test.js.
 */

const ME = 100;
const OTHER = 200;
const MY_CONTACT = 7;
const OTHER_CONTACT = 8;
const DIET = 4;
const INVOICE_TYPE = 2;

const EXPENSE = 'api::received-expense.received-expense';

// the projects and series of the diets (review of issues/476)
const OPEN = { id: 9, is_mother: false, project_state: { can_assign_documents: true } };
const CLOSED = { id: 10, is_mother: false, project_state: { can_assign_documents: false } };
const MOTHER = { id: 11, is_mother: true, project_state: { can_assign_documents: true } };
const PROJECTS = [OPEN, CLOSED, MOTHER, { id: 12, is_mother: false, project_state: null }];
const SERIES = [
  { id: 7, name: '2026', rectificative: false },
  { id: 8, name: '2025', rectificative: false },
  { id: 13, name: 'R2026', rectificative: true },
  { id: 14, name: 'Dietes', rectificative: false },
];

function makeStrapi({
  permissions,
  expenses = {},
  userFestives = {},
  dedications = [],
  linkedFiles = [],
  projects = PROJECTS,
  series = SERIES,
}) {
  const query = (uid) => ({
    findOne: jest.fn(async ({ where }) => {
      if (uid === 'plugin::users-permissions.user') {
        return { id: where.id, permissions: (permissions[where.id] || []).map((permission) => ({ permission })) };
      }
      if (uid === EXPENSE) return expenses[where.id] || null;
      if (uid === 'api::user-festive.user-festive') return userFestives[where.id] || null;
      return null;
    }),
    findMany: jest.fn(async ({ where }) => {
      if (uid === 'api::contact.contact') {
        const user = where.users_permissions_user.id;
        return user === ME ? [{ id: MY_CONTACT }] : user === OTHER ? [{ id: OTHER_CONTACT }] : [];
      }
      if (uid === 'api::daily-dedication.daily-dedication') {
        const day = where.from.$lte;
        return dedications.filter((d) => d.user === where.users_permissions_user.id && d.from <= day && d.to >= day);
      }
      if (uid === 'api::project.project') return projects.filter((p) => where.id.$in.includes(p.id));
      if (uid === 'api::serie.serie') return series;
      return [];
    }),
  });
  const connection = jest.fn(() => ({
    whereIn: (column, ids) => ({
      select: async () => ids.filter((id) => linkedFiles.includes(id)).map((id) => ({ file_id: id })),
    }),
  }));
  return { db: { query: jest.fn(query), connection }, contentTypes: {}, components: {} };
}

function makeCtx({ handler, method = 'GET', userId = ME, query = {}, body, params = {} }) {
  return {
    method,
    query,
    params,
    request: { body },
    state: {
      user: { id: userId },
      route: { handler, info: { apiName: handler.split('::')[1].split('.')[0] } },
    },
  };
}

let middleware;

function setup(options) {
  jest.resetModules();
  const strapi = makeStrapi(options);
  middleware = require('../src/middlewares/app-permissions')({}, { strapi });
  return strapi;
}

async function run(ctx, answer) {
  const next = jest.fn(async () => {
    if (answer !== undefined) ctx.body = typeof answer === 'function' ? answer() : answer;
  });
  await middleware(ctx, next);
  return next;
}

async function allowed(handler, opts = {}, answer) {
  const ctx = makeCtx({ handler, ...opts });
  const next = await run(ctx, answer);
  expect(next).toHaveBeenCalled();
  return ctx;
}

async function refused(handler, opts = {}) {
  const ctx = makeCtx({ handler, ...opts });
  await expect(run(ctx)).rejects.toMatchObject({ name: 'ForbiddenError' });
}

const WORKER = { [ME]: ['hours'] };

const gantt = () => ({
  leaders: [
    { id: ME, username: 'jo' },
    { id: OTHER, username: 'altra' },
  ],
  periods: [{ key: '2026-01' }],
  cells: { [ME]: { '2026-01': { hours: 10 } }, [OTHER]: { '2026-01': { hours: 99 } } },
  dedications: [
    { user_id: ME, project_name: 'A', hours: 10 },
    { user_id: OTHER, project_name: 'Secret', hours: 99 },
  ],
});

describe('issues/476: the hours reports for a worker', () => {
  it.each([
    'api::project.project.findDedications',
    'api::project.project.findRealDedications',
    'api::activity.activity.totalByDay',
    'api::user-festive.user-festive.find',
  ])('opens %s', async (handler) => {
    setup({ permissions: WORKER });
    await allowed(handler);
  });

  it.each(['api::project.project.findDedications', 'api::project.project.findRealDedications'])(
    '%s gives her only her own row, cells and Excel rows',
    async (handler) => {
      setup({ permissions: WORKER });
      const ctx = await allowed(handler, {}, gantt);
      expect(ctx.body.leaders.map((l) => l.id)).toEqual([ME]);
      expect(Object.keys(ctx.body.cells)).toEqual([String(ME)]);
      expect(ctx.body.dedications.map((d) => d.project_name)).toEqual(['A']);
      expect(ctx.body.periods).toHaveLength(1);
    },
  );

  it('keeps every row for projects and admin', async () => {
    for (const permission of ['projects', 'admin']) {
      setup({ permissions: { [ME]: ['hours', permission] } });
      const ctx = await allowed('api::project.project.findDedications', {}, gantt);
      expect(ctx.body.leaders).toHaveLength(2);
      expect(ctx.body.dedications).toHaveLength(2);
    }
  });

  it('narrows Hores anuals / Saldo hores (total-by-day) to her hours', async () => {
    setup({ permissions: WORKER });
    const ctx = await allowed('api::activity.activity.totalByDay', {
      query: { _where: { 'users_permissions_user.id': OTHER } },
    });
    expect(ctx.query._where._and[0]).toEqual({ 'users_permissions_user.id': ME });
  });

  it('reads the holiday maximums of everyone and hers, not the others\'', async () => {
    setup({
      permissions: WORKER,
      userFestives: { 1: { id: 1, users_permissions_user: null }, 2: { id: 2, users_permissions_user: { id: OTHER } } },
    });
    const ctx = await allowed('api::user-festive.user-festive.find');
    expect(JSON.stringify(ctx.query._where._and[0])).toContain(String(ME));
    await allowed('api::user-festive.user-festive.findOne', { params: { id: '1' } });
    await refused('api::user-festive.user-festive.findOne', { params: { id: '2' } });
    await refused('api::user-festive.user-festive.create', { method: 'POST', body: { data: {} } });
  });

  it('is still refused to members and drivers', async () => {
    for (const permission of ['orders', 'orders_delivery']) {
      setup({ permissions: { [ME]: [permission] } });
      await refused('api::project.project.findDedications');
      await refused('api::project.project.findRealDedications');
    }
  });
});

describe('issues/476: her own diets in Despeses', () => {
  const myDiet = {
    id: 1,
    paid: false,
    contact: { id: MY_CONTACT },
    document_type: { id: DIET },
    documents: [{ id: 50 }],
    projects: [{ id: CLOSED.id }],
  };
  const myPaidDiet = { id: 2, paid: true, contact: { id: MY_CONTACT }, document_type: { id: DIET }, documents: [] };
  const otherDiet = { id: 3, paid: false, contact: { id: OTHER_CONTACT }, document_type: { id: DIET }, documents: [] };
  const myInvoice = { id: 4, paid: false, contact: { id: MY_CONTACT }, document_type: { id: INVOICE_TYPE }, documents: [] };
  const myPartlyPaidDiet = {
    id: 5,
    paid: false,
    partial_payments: [{ id: 'a1', date: '2026-03-20', amount: 10 }],
    contact: { id: MY_CONTACT },
    document_type: { id: DIET },
    documents: [],
  };
  // stored as JSON text by some databases
  const myPartlyPaidText = { ...myPartlyPaidDiet, id: 6, partial_payments: '[{"id":"b2","date":"2026-03-20","amount":5}]' };
  const myLockedDiet = { id: 7, paid: false, updatable: false, contact: { id: MY_CONTACT }, document_type: { id: DIET }, documents: [] };
  const expenses = { 1: myDiet, 2: myPaidDiet, 3: otherDiet, 4: myInvoice, 5: myPartlyPaidDiet, 6: myPartlyPaidText, 7: myLockedDiet };
  const dedications = [{ user: ME, from: '2026-01-01', to: '2026-12-31', pct_irpf: 15 }];

  it('lists only her diets', async () => {
    for (const handler of [`${EXPENSE}.list`, `${EXPENSE}.find`]) {
      setup({ permissions: WORKER, expenses });
      const ctx = await allowed(handler, { query: { _where: { emitted_gte: '2026-01-01' } } });
      expect(ctx.query._where._and[0]).toEqual({ 'contact.id_in': [MY_CONTACT], 'document_type.id': DIET });
      expect(ctx.query._where._and[1]).toEqual({ emitted_gte: '2026-01-01' });
    }
  });

  it('opens her diet, not someone else\'s nor her other expenses', async () => {
    setup({ permissions: WORKER, expenses });
    await allowed(`${EXPENSE}.findOne`, { params: { id: '1' } });
    await refused(`${EXPENSE}.findOne`, { params: { id: '3' } });
    await refused(`${EXPENSE}.findOne`, { params: { id: '4' } });
  });

  it('creates a diet: the type, her contact and the IRPF are the server\'s; the office fields are dropped', async () => {
    setup({ permissions: WORKER, expenses, dedications });
    const ctx = await allowed(`${EXPENSE}.create`, {
      method: 'POST',
      body: {
        data: {
          document_type: INVOICE_TYPE,
          contact: OTHER_CONTACT,
          emitted: '2026-03-10',
          paid: true,
          paid_date: '2026-03-10',
          comments_internal: 'x',
          updatable_admin: true,
          // who paid it and its reimbursement are the office's (issues/510)
          paid_by_user: 5,
          reimbursed_date: '2026-03-31',
          reimbursed_bank_account: 1,
          reimbursed_in_payroll: true,
          projects: [9],
          lines: [
            { concept: 'Viatge - sense IRPF', base: 0.19, quantity: 100, irpf: 40 },
            { concept: 'Viatge - amb IRPF', base: 0.07, quantity: 100, irpf: 0 },
          ],
        },
      },
    });
    const data = ctx.request.body.data;
    expect(data.document_type).toBe(DIET);
    expect(data.contact).toBe(MY_CONTACT);
    expect(data.projects).toEqual([9]);
    for (const field of [
      'paid',
      'paid_date',
      'comments_internal',
      'updatable_admin',
      'paid_by_user',
      'reimbursed_date',
      'reimbursed_bank_account',
      'reimbursed_in_payroll',
    ]) {
      expect(data).not.toHaveProperty(field);
    }
    expect(data.lines.map((l) => l.irpf)).toEqual([0, 15]);
  });

  it('asks for a linked contact when she has none', async () => {
    setup({ permissions: { 300: ['hours'] } });
    const ctx = makeCtx({ handler: `${EXPENSE}.create`, method: 'POST', userId: 300, body: { data: { lines: [] } } });
    await expect(run(ctx)).rejects.toMatchObject({ name: 'ValidationError' });
  });

  it('changes and deletes her diet until it is paid', async () => {
    setup({ permissions: WORKER, expenses, dedications });
    const ctx = await allowed(`${EXPENSE}.update`, {
      method: 'PUT',
      params: { id: '1' },
      body: { data: { contact: OTHER_CONTACT, emitted: '2026-05-01', lines: [{ concept: 'Dieta amb IRPF', irpf: 1 }] } },
    });
    expect(ctx.request.body.data.contact).toBe(MY_CONTACT);
    expect(ctx.request.body.data.lines[0].irpf).toBe(15);
    await allowed(`${EXPENSE}.delete`, { method: 'DELETE', params: { id: '1' } });
    await refused(`${EXPENSE}.update`, { method: 'PUT', params: { id: '2' }, body: { data: {} } });
    await refused(`${EXPENSE}.delete`, { method: 'DELETE', params: { id: '2' } });
    await refused(`${EXPENSE}.update`, { method: 'PUT', params: { id: '3' }, body: { data: {} } });
    await refused(`${EXPENSE}.delete`, { method: 'DELETE', params: { id: '4' } });
  });

  // review of issues/476: a diet paid in part (issues/412) or locked by the
  // office could still be changed, deleted and given receipts
  it.each([
    ['paid in part', '5'],
    ['paid in part, stored as text', '6'],
    ['locked by the office', '7'],
  ])('a diet %s is only hers to read', async (_, id) => {
    setup({ permissions: WORKER, expenses, dedications });
    await allowed(`${EXPENSE}.findOne`, { params: { id } });
    await refused(`${EXPENSE}.update`, { method: 'PUT', params: { id }, body: { data: { comments: 'x' } } });
    await refused(`${EXPENSE}.delete`, { method: 'DELETE', params: { id } });
    await refused('plugin::upload.content-api.upload', {
      method: 'POST',
      body: { ref: EXPENSE, refId: id, field: 'documents' },
    });
  });

  // review of issues/476: she could put her diet in any project and any series
  it('names only projects that admit documents, besides the ones already on the diet', async () => {
    setup({ permissions: WORKER, expenses, dedications });
    const create = (projects, extra = {}) => ({
      method: 'POST',
      body: { data: { serial: 7, emitted: '2026-02-01', projects, ...extra } },
    });
    await allowed(`${EXPENSE}.create`, create([OPEN.id]));
    await allowed(`${EXPENSE}.create`, create([{ id: OPEN.id, name: 'Obert' }]));
    await allowed(`${EXPENSE}.create`, create([]));
    for (const bad of [[CLOSED.id], [MOTHER.id], [12], [404], [OPEN.id, CLOSED.id]]) {
      const ctx = makeCtx({ handler: `${EXPENSE}.create`, ...create(bad) });
      await expect(run(ctx)).rejects.toMatchObject({ name: 'ValidationError' });
    }
    const legacy = makeCtx({ handler: `${EXPENSE}.create`, ...create(undefined, { project: CLOSED.id }) });
    await expect(run(legacy)).rejects.toMatchObject({ name: 'ValidationError' });
    await refused(`${EXPENSE}.create`, create(['x']));
    await refused(`${EXPENSE}.create`, create({ id: OPEN.id }));
    // the project already on her diet stays, even if it no longer admits documents
    await allowed(`${EXPENSE}.update`, { method: 'PUT', params: { id: '1' }, body: { data: { projects: [CLOSED.id, OPEN.id] } } });
    const ctx = makeCtx({ handler: `${EXPENSE}.update`, method: 'PUT', params: { id: '1' }, body: { data: { projects: [MOTHER.id] } } });
    await expect(run(ctx)).rejects.toMatchObject({ name: 'ValidationError' });
  });

  it('a new diet goes in the series of its year', async () => {
    const serialOf = async (data, series) => {
      setup({ permissions: WORKER, expenses, dedications, series });
      const ctx = await allowed(`${EXPENSE}.create`, { method: 'POST', body: { data } });
      return ctx.request.body.data.serial;
    };
    // the year of the diet, whatever she chose
    expect(await serialOf({ serial: 13, emitted: '2026-02-01' })).toBe(7);
    expect(await serialOf({ serial: 7, emitted: '2025-12-30' })).toBe(8);
    expect(await serialOf({ serial: { id: 14 }, emitted: '2026-02-01' })).toBe(7);
    // no series of that year: hers, if it isn't a rectificative one
    expect(await serialOf({ serial: 14, emitted: '2024-05-01' })).toBe(14);
    setup({ permissions: WORKER, expenses, dedications });
    for (const serial of [13, 404, null]) {
      const ctx = makeCtx({ handler: `${EXPENSE}.create`, method: 'POST', body: { data: { serial, emitted: '2024-05-01' } } });
      await expect(run(ctx)).rejects.toMatchObject({ name: 'ValidationError', message: expect.stringMatching(/sèrie de 2024/) });
    }
  });

  // review of issues/476: what she can't read, she can't search or filter by
  it('can\'t filter, sort or search her diets by the office\'s notes', async () => {
    setup({ permissions: WORKER, expenses });
    for (const query of [
      { _where: { comments_internal_contains: 'a' } },
      { _where: { _or: [{ 'comments_internal_contains': 'a' }] } },
      { filters: { comments_internal: { $startsWith: 'a' } } },
      { _sort: 'comments_internal:ASC' },
      { comments_internal_contains: 'a' },
    ]) {
      const ctx = makeCtx({ handler: `${EXPENSE}.list`, query });
      await expect(run(ctx)).rejects.toMatchObject({ name: 'ValidationError' });
    }
    const ctx = await allowed(`${EXPENSE}.list`, { query: { _q: 'Dinar' } });
    expect(ctx.query._q).toBeUndefined();
    const search = JSON.stringify(ctx.query._where);
    expect(search).toContain('comments_contains');
    expect(search).not.toContain('comments_internal');
  });

  // review of issues/476: a PUT without lines kept the totals she sent (the
  // lifecycle only recomputes them from the lines), and a PUT with the series
  // and no code numbered the diet again on every save
  it('a change can\'t set the totals nor renumber the diet', async () => {
    setup({ permissions: WORKER, expenses, dedications });
    const ctx = await allowed(`${EXPENSE}.update`, {
      method: 'PUT',
      params: { id: '1' },
      body: { data: { total: 5000, total_base: 5000, total_vat: 0, total_irpf: 0, serial: 7, code: 'D-9', number: 9, comments: 'Dinar' } },
    });
    const data = ctx.request.body.data;
    for (const field of ['total', 'total_base', 'total_vat', 'total_irpf', 'serial', 'code', 'number']) {
      expect(data).not.toHaveProperty(field);
    }
    expect(data.comments).toBe('Dinar');
  });

  it('a new diet keeps its series, to be numbered, and not the totals', async () => {
    setup({ permissions: WORKER, expenses, dedications });
    const ctx = await allowed(`${EXPENSE}.create`, {
      method: 'POST',
      body: {
        data: { serial: 7, emitted: '2026-02-01', total: 5000, total_irpf: 0, lines: [{ concept: 'Dieta amb IRPF', base: 10, quantity: 1 }] },
      },
    });
    expect(ctx.request.body.data.serial).toBe(7);
    expect(ctx.request.body.data).not.toHaveProperty('total');
    expect(ctx.request.body.data).not.toHaveProperty('total_irpf');
  });

  it('links only files she has just uploaded or that were already on the diet', async () => {
    setup({ permissions: WORKER, expenses, dedications, linkedFiles: [50, 60] });
    await allowed(`${EXPENSE}.update`, { method: 'PUT', params: { id: '1' }, body: { data: { documents: [50, 70] } } });
    await refused(`${EXPENSE}.update`, { method: 'PUT', params: { id: '1' }, body: { data: { documents: [50, 60] } } });
  });

  it('uploads receipts onto her unpaid diet only', async () => {
    setup({ permissions: WORKER, expenses });
    const upload = (refId) => ({
      method: 'POST',
      body: { ref: EXPENSE, refId: String(refId), field: 'documents' },
      params: {},
    });
    await allowed('plugin::upload.content-api.upload', upload(1));
    await refused('plugin::upload.content-api.upload', upload(2));
    await refused('plugin::upload.content-api.upload', upload(3));
    await refused('plugin::upload.content-api.upload', upload(4));
  });

  it.each([
    `${EXPENSE}.findBasic`,
    `${EXPENSE}.upload`,
    'api::received-invoice.received-invoice.find',
    'api::payroll.payroll.find',
    'api::phase-expense.phase-expense.findAssigned',
  ])('still refuses %s to a worker', async (handler) => {
    setup({ permissions: WORKER, expenses });
    await refused(handler);
  });

  it('leaves Despeses as it was for projects', async () => {
    setup({ permissions: { [ME]: ['hours', 'projects'] }, expenses });
    const ctx = await allowed(`${EXPENSE}.list`, { query: { _where: { emitted_gte: '2026-01-01' } } });
    expect(ctx.query).toEqual({ _where: { emitted_gte: '2026-01-01' } });
    await allowed(`${EXPENSE}.findOne`, { params: { id: '3' } });
  });
});
