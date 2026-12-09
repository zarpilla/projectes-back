'use strict';

/**
 * issues/441 (2026-11-16, La Diligència): the drafts of «Facturar» and of the
 * automatic monthly run came without «Venciment» (`paybefore`) nor «Previsió
 * de cobrament» (`estimated_payment`), so the office edited every invoice of
 * the month by hand. Both are now the invoice date plus the days set in
 * Configuració › Logística (`me.orders_options.invoice_payment_days`), 15 when
 * empty.
 */

const path = require('path');

const { paymentDueDay } = require('../src/api/order/services/order-invoices');

describe('paymentDueDay (issues/441)', () => {
  it('adds the configured days to the invoice date', () => {
    expect(paymentDueDay('2026-10-31', 30)).toBe('2026-11-30');
    expect(paymentDueDay('2026-10-31', '10')).toBe('2026-11-10');
    expect(paymentDueDay('2026-10-31', 0)).toBe('2026-10-31');
  });

  it('takes 15 days when the setting is empty or wrong', () => {
    expect(paymentDueDay('2026-10-31', null)).toBe('2026-11-15');
    expect(paymentDueDay('2026-10-31', undefined)).toBe('2026-11-15');
    expect(paymentDueDay('2026-10-31', '')).toBe('2026-11-15');
    expect(paymentDueDay('2026-10-31', -3)).toBe('2026-11-15');
    expect(paymentDueDay('2026-10-31', 'abc')).toBe('2026-11-15');
  });

  it('reads a Date as the day in the tenant time zone', () => {
    // 23:30 UTC on 31 December is already 1 January in Madrid
    expect(paymentDueDay(new Date('2026-12-31T23:30:00Z'), 15)).toBe('2027-01-16');
  });
});

describe('«Facturar» dates the drafts from the settings (issues/441)', () => {
  const CONTROLLER = path.join(__dirname, '..', 'src', 'api', 'order', 'controllers', 'order.js');
  let created;

  const run = async (ordersOptions) => {
    jest.resetModules();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    created = [];
    const ct = { uid: 'api::order.order', modelName: 'order', apiName: 'order', kind: 'collectionType', attributes: {} };
    const orders = [1, 2].map((id) => ({
      id,
      status: 'delivered',
      owner: { id: 7 },
      route: { name: 'R1' },
      estimated_delivery_date: `2026-10-0${id}`,
      price: 10,
    }));
    global.strapi = {
      contentType: () => ct,
      contentTypes: { 'api::order.order': ct },
      log: { warn: () => {}, info: () => {} },
      documents: (uid) => ({
        findFirst: async () => (uid === 'api::me.me' ? { name: 'Coop', orders_options: ordersOptions } : null),
      }),
      service: () => ({
        create: async ({ data }) => {
          const invoice = { id: 100, code: 'ESBORRANY', total_base: 20, ...data };
          created.push(invoice);
          return invoice;
        },
      }),
      db: {
        query: (uid) => ({
          findMany: async () => {
            if (uid === 'api::serie.serie') return [{ id: 16, name: new Date().getFullYear() }];
            if (uid === 'api::payment-method.payment-method') return [{ id: 3 }];
            if (uid === 'api::contact.contact') return [{ id: 9, name: 'Acme', users_permissions_user: { id: 7 } }];
            if (uid === 'api::order.order') return orders;
            return [];
          },
          findOne: async () => ({ id: 30, name: 'P', project_phases: [{ id: 2, incomes: [] }] }),
          create: async ({ data }) => data,
          update: async (args) => args.data,
        }),
        connection: Object.assign(() => ({ where: () => ({ update: async () => 1 }) }), {
          raw: async (q, bindings) => ({ affectedRows: (bindings || []).length }),
        }),
      },
    };
    const ctrl = require(CONTROLLER)({ strapi: global.strapi });
    await ctrl.invoice({ request: { body: { orders: [1, 2], project: 30 } }, send: () => {} });
  };

  afterEach(() => {
    delete global.strapi;
    jest.restoreAllMocks();
  });

  it('due date and payment forecast = invoice date + the configured days', async () => {
    await run({ invoice_payment_days: 30 });
    expect(created).toHaveLength(1);
    const expected = paymentDueDay(created[0].emitted, 30);
    expect(created[0].paybefore).toBe(expected);
    expect(created[0].estimated_payment).toBe(expected);
  });

  it('15 days when the setting is not filled in', async () => {
    await run({ next_day_limit_hour: 14 });
    const expected = paymentDueDay(created[0].emitted, 15);
    expect(created[0].paybefore).toBe(expected);
    expect(created[0].estimated_payment).toBe(expected);
  });
});

describe('the monthly run passes the setting on (issues/441)', () => {
  afterEach(() => {
    delete global.strapi;
  });

  it('createOrderInvoices gets invoice_payment_days', async () => {
    jest.resetModules();
    let args = null;
    jest.doMock('../src/services/me-settings', () => ({
      getMe: async () => ({ name: 'La Diligència', orders_options: { invoice_payment_days: 20 } }),
    }));
    jest.doMock('../src/api/order/services/order-invoices', () => ({
      orderLine: (o) => ({ concept: `Comanda ${o.id}`, base: o.price, quantity: 1 }),
      invoicingProject: async (id) => ({ project: { id }, phase: { id: 50 } }),
      createOrderInvoices: async (a) => {
        args = a;
        return a.groups.map((g, i) => ({ owner: g.owner, invoice: { id: 700 + i, total: 12.1 }, contactOrders: g.orders }));
      },
    }));
    const PROJECT = {
      id: 2, name: '4T 2026 - Logística', auto_invoicing: true, date_start: '2026-10-01', date_end: '2026-12-31', project_phases: [{ id: 9 }],
    };
    const orders = [{ id: 1, owner: { id: 1, username: 'u1' }, estimated_delivery_date: '2026-10-05', status: 'delivered', price: 10 }];
    global.strapi = {
      log: { info: () => {}, warn: () => {}, error: () => {} },
      db: {
        query: (uid) => ({
          findMany: async (q = {}) => {
            if (uid === 'api::project.project') return [PROJECT];
            if (uid === 'api::order.order') {
              const day = (q.where || {}).estimated_delivery_date || {};
              return orders.filter((o) => (!day.$gte || o.estimated_delivery_date >= day.$gte) && o.estimated_delivery_date <= day.$lte);
            }
            if (uid === 'api::serie.serie') return [{ id: 4, name: '2026' }];
            if (uid === 'api::contact.contact') return [{ id: 11, name: 'Formatges', users_permissions_user: { id: 1 } }];
            if (uid === 'api::payment-method.payment-method') return [{ id: 1 }];
            return [];
          },
          findOne: async () => null,
          count: async () => 1,
          create: async ({ data }) => ({ id: 1, ...data }),
          update: async ({ data }) => data,
        }),
      },
      documents: () => ({ findFirst: async () => ({ mode: 'off' }) }),
      config: { get: () => 'noreply@example.org' },
      plugin: () => ({ service: () => ({ send: async () => {} }) }),
    };
    await require('../src/services/monthly-invoicing/run').run({ month: '2026-10', trigger: 'cron' });
    expect(args).not.toBeNull();
    expect(args.paymentDays).toBe(20);
    expect(args.emitted).toBe('2026-10-31');
  });
});
