'use strict';

/**
 * issues/466 (2026-11-26): Tresoreria dated a bestreta by its «Salari net»
 * date, whatever «Pagament» said. The net date now follows «Pagament».
 */

jest.mock('../src/services/me-settings', () => ({ getMe: async () => ({}) }));

describe('payroll net date (issues/466)', () => {
  let stored;
  beforeEach(() => {
    jest.resetModules();
    stored = { id: 7, net_base: 1200, paid: false, paid_date: null, net_date: '2026-03-31', partial_payments: null };
    global.strapi = { db: { query: () => ({ findOne: async () => stored }) } };
  });
  afterEach(() => {
    delete global.strapi;
  });

  const update = async (data) => {
    const lifecycles = require('../src/api/payroll/content-types/payroll/lifecycles');
    await lifecycles.beforeUpdate({ params: { where: { id: 7 }, data } });
    return data.net_date;
  };

  it('marking it paid takes the date of «Pagament»', async () => {
    expect(await update({ paid: true, paid_date: '2026-04-07', net_date: '2026-03-31', net_base: 1200 })).toBe('2026-04-07');
  });

  it('changing the date of one already paid moves it too, alone in the write', async () => {
    Object.assign(stored, { paid: true, paid_date: '2026-03-31' });
    expect(await update({ paid_date: '2026-04-07' })).toBe('2026-04-07');
  });

  it('saving one already paid, «Pagament» untouched, leaves its dates', async () => {
    Object.assign(stored, { paid: true, paid_date: '2026-03-31', net_date: '2026-04-02' });
    expect(await update({ paid: true, paid_date: '2026-03-31', net_date: '2026-04-02', net_base: 1200 })).toBe('2026-04-02');
  });

  it('unpaid, or paid without a date: nothing', async () => {
    expect(await update({ paid: false, paid_date: null })).toBeUndefined();
    expect(await update({ paid: true })).toBeUndefined();
  });

  it('paid in several goes: the net date stays', async () => {
    stored.partial_payments = [{ id: 'a', date: '2026-04-01', amount: 500 }];
    expect(await update({ paid: true, paid_date: '2026-04-30' })).toBeUndefined();
  });

  it('created already paid', async () => {
    const lifecycles = require('../src/api/payroll/content-types/payroll/lifecycles');
    const data = { paid: true, paid_date: '2026-04-07', net_date: '2026-03-31', net_base: 10 };
    await lifecycles.beforeCreate({ params: { data } });
    expect(data.net_date).toBe('2026-04-07');
  });
});
