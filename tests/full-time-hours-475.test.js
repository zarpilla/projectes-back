'use strict';

/**
 * issues/475 (2026-12-04, Eduxarxa): not everyone's full-time day is 8 h. The
 * entity sets its default (Configuració general) and, mixed, other schedules
 * in «Hores de jornada laboral»; each jornada period keeps its full-time
 * hours. This guards:
 * - the salary of a period: weekly hours / (full-time hours × 5);
 * - the cost per hour: the year's hours («Anys», those of the default day) in
 *   proportion to the period's full-time hours;
 * - the hours a period keeps on save, and that a schedule's hours never change;
 * - the admin table.
 */

const path = require('path');

afterEach(() => {
  delete global.strapi;
});

describe('salary of a period (payroll-salary)', () => {
  beforeEach(() => jest.resetModules());

  it('7 h a day on a 7 h full-time day is the whole salary', () => {
    const { periodMonthlySalary } = require('../src/services/payroll-salary');
    expect(periodMonthlySalary({ hours: 7, monthly_salary: 2000, full_time_hours: 7 })).toBe(2000);
    // it was 7/8 of it
    expect(periodMonthlySalary({ hours: 7, monthly_salary: 2000 })).toBe(1750);
  });

  it('a period saved before (no full-time hours) is still on 8 h', () => {
    const { periodMonthlySalary } = require('../src/services/payroll-salary');
    expect(periodMonthlySalary({ hours: 6, monthly_salary: 2000 })).toBe(1500);
    expect(periodMonthlySalary({ hoursperday: '9,9,9,9,0,0,0', monthly_salary: 2000 })).toBe(1800);
  });
});

describe('cost per hour (dedication-cost)', () => {
  beforeEach(() => jest.resetModules());

  it("takes the year's hours in proportion to the period's full-time day", () => {
    const { costByHourOf } = require('../src/services/dedication-cost');
    // 2000 € × 12 ÷ 1760 h
    expect(costByHourOf({ monthly_salary: 2000 }, 1760, 8)).toBe(13.64);
    // 7 h with the default 8 h: 1760 × 7/8 = 1540 h
    expect(costByHourOf({ monthly_salary: 2000, full_time_hours: 7 }, 1760, 8)).toBe(15.58);
    // an entity whose default is 7 h enters its own hours in Anys: nothing scales
    expect(costByHourOf({ monthly_salary: 2000, full_time_hours: 7 }, 1540, 7)).toBe(15.58);
  });
});

describe('the full-time hours a period keeps', () => {
  let me;
  beforeEach(() => {
    jest.resetModules();
    me = { options: { full_time_hours: 7.5 } };
    global.strapi = {
      db: {
        query: (uid) => ({
          findOne: async ({ where }) => {
            if (uid === 'api::me.me') return me;
            if (uid === 'api::work-schedule.work-schedule') return where.id === 3 ? { hours: 7 } : null;
            return null;
          },
        }),
      },
    };
  });

  it('a new period takes the default of Configuració general', async () => {
    const { fillFullTime } = require('../src/services/full-time-hours');
    expect((await fillFullTime({ hours: 6 }, true)).full_time_hours).toBe(7.5);
    me = { options: {} };
    expect((await fillFullTime({ hours: 6 }, true)).full_time_hours).toBe(8);
  });

  it('a period with a schedule takes its hours, on create and update', async () => {
    const { fillFullTime } = require('../src/services/full-time-hours');
    expect((await fillFullTime({ work_schedule: 3 }, true)).full_time_hours).toBe(7);
    expect((await fillFullTime({ work_schedule: { connect: [{ id: 3 }] } }, false)).full_time_hours).toBe(7);
  });

  it('an update without a schedule leaves the saved hours alone', async () => {
    const { fillFullTime } = require('../src/services/full-time-hours');
    expect(await fillFullTime({ monthly_salary: 1900 }, false)).toEqual({ monthly_salary: 1900 });
  });
});

describe('«Hores de jornada laboral» rows', () => {
  let rows;
  let periods;
  beforeEach(() => {
    jest.resetModules();
    rows = [{ id: 3, name: 'Jornada 7 h', hours: '7.00' }];
    periods = 0;
    global.strapi = {
      db: {
        query: (uid) => ({
          findMany: async () => rows,
          count: async () => (uid === 'api::daily-dedication.daily-dedication' ? periods : 0),
        }),
      },
    };
  });
  const hooks = () => require('../src/api/work-schedule/content-types/work-schedule/lifecycles');

  it("can be renamed but its hours can't change", async () => {
    await expect(hooks().beforeUpdate({ params: { where: { id: 3 }, data: { name: 'Set hores' } } })).resolves.toBeUndefined();
    await expect(hooks().beforeUpdate({ params: { where: { id: 3 }, data: { name: 'x', hours: 7 } } })).resolves.toBeUndefined();
    await expect(hooks().beforeUpdate({ params: { where: { id: 3 }, data: { hours: 6 } } })).rejects.toThrow(
      /no es poden canviar/,
    );
  });

  it("can't be deleted while a period uses it", async () => {
    periods = 2;
    await expect(hooks().beforeDelete({ params: { where: { id: 3 } } })).rejects.toThrow(/2 períodes/);
    periods = 0;
    await expect(hooks().beforeDelete({ params: { where: { id: 3 } } })).resolves.toBeUndefined();
  });
});

describe('admin metadata', () => {
  beforeEach(() => {
    jest.resetModules();
    global.strapi = {
      dirs: { app: { root: path.join(__dirname, '..') } },
      db: { query: () => ({ findOne: async () => ({ permissions: [{ permission: 'admin' }] }) }) },
    };
  });

  it('lists «Hores de jornada laboral», hours locked once created', async () => {
    const controller = require('../src/api/entity-metadata/controllers/entity-metadata');
    const body = await controller.adminEntities({ state: { user: { id: 1 } } });
    const ws = body.entities.find((e) => e.name === 'work-schedule');
    expect(ws.apiPath).toBe('work-schedules');
    expect(ws.displayName).toBe('Hores de jornada laboral');
    expect(ws.attributes.hours.lockedOnEdit).toBe(true);
    expect(ws.attributes.name.lockedOnEdit).toBeUndefined();
  });
});
