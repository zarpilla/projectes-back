'use strict';
/* global strapi */

/**
 * activity lifecycles (v5). Ported from v3 api/activity/models/activity.js.
 * Computes cost_by_hour from the covering daily-dedication; marks projects dirty.
 */
const { scheduleRefresh } = require('../../../project/services/totalsRefreshScheduler');
const { relationId } = require('../../../../services/relation-input');

module.exports = {
  async beforeCreate(event) {
    stampAuthor(event.params.data, true);
    await calculatePrice(0, event.params.data);
  },
  async afterCreate(event) {
    // A v5 db lifecycle result carries no relations: read the project back
    // (issues/012 — the project was never marked and its real hours went stale).
    const result = event.result;
    if (result && result.id) {
      scheduleRefresh(await activityProjectId(result.id));
    }
  },
  async beforeUpdate(event) {
    stampAuthor(event.params.data, false);
    await calculatePrice(event.params.where.id, event.params.data);
    // Remember the project before the write, to refresh it too if the
    // activity moves to another one.
    event.state = event.state || {};
    event.state.previousProjectId = await activityProjectId(event.params.where.id);
  },
  async afterUpdate(event) {
    const result = event.result;
    const projectId = result && result.id ? await activityProjectId(result.id) : undefined;
    if (projectId) scheduleRefresh(projectId);
    const previousProjectId = event.state && event.state.previousProjectId;
    if (previousProjectId && previousProjectId !== projectId) {
      scheduleRefresh(previousProjectId);
    }
    await moveLinkedWorkdayLogs(result, event.params.data);
  },
  async beforeDelete(event) {
    const where = event.params.where;
    if (where && where.id) {
      scheduleRefresh(await activityProjectId(where.id));
    }
  },
};

/**
 * A workday-log slot linked to an activity is the same work seen as a time
 * range (issues/492: one slot = one activity). When the activity moves to
 * another day (dragged in the month calendar), its slot moves with it, so the
 * workday register and the dedicated hours keep agreeing; given to another
 * person, the slot goes to that person's register too.
 */
async function moveLinkedWorkdayLogs(result, data) {
  if (!result || !result.id || !data) return;
  const day = dayOf(data.date);
  const person = personOf(data.users_permissions_user);
  if (!day && !person) return;
  const query = strapi.db.query('api::workday-log.workday-log');
  const logs = await query.findMany({
    where: { activity: { id: result.id } },
    select: ['id', 'date'],
    populate: { users_permissions_user: { select: ['id'] } },
  });
  const ids = day ? logs.filter((l) => l.date !== day).map((l) => l.id) : [];
  if (ids.length) {
    await query.updateMany({ where: { id: { $in: ids } }, data: { date: day } });
  }
  if (!person) return;
  for (const log of logs) {
    const owner = log.users_permissions_user && log.users_permissions_user.id;
    if (owner && owner !== person) {
      await query.update({ where: { id: log.id }, data: { users_permissions_user: person } });
    }
  }
}

/** 'YYYY-MM-DD' of a date sent as a day, a datetime or a Date; null without one. */
function dayOf(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const day = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** The person's id from an id, { id } or { connect / set: [...] }; null otherwise. */
function personOf(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || typeof value === 'string') return Number(value) || null;
  if (value.id) return Number(value.id) || null;
  const list = value.set || value.connect;
  const first = Array.isArray(list) ? list[0] : null;
  return first ? personOf(first) : null;
}

async function activityProjectId(id) {
  if (!id) return undefined;
  const activity = await strapi.db
    .query('api::activity.activity')
    .findOne({ where: { id }, select: ['id'], populate: { project: { select: ['id'] } } });
  return activity && activity.project ? activity.project.id : undefined;
}

/**
 * Every activity is written as the logged-in app user (REST create/update,
 * the move endpoint's direct db.update) or by the system with nobody behind
 * it (crons, workers). Strapi's own created_by_id only names admin-panel
 * users, and the change-log does not track activities, so nothing said who
 * entered a dedication or touched it last. Stamp the requesting user on the
 * row itself — private schema attributes, filled here server-side only, so
 * clients can neither see nor forge them. Same user source as the change-log's
 * currentUser: without one, nothing is stamped and an update keeps the
 * previous stamp.
 */
function requestUser() {
  const ctx = strapi.requestContext && strapi.requestContext.get();
  return (ctx && ctx.state && ctx.state.user) || null;
}

function stampAuthor(data, isCreate) {
  if (!data) return;
  const user = requestUser();
  if (!user) return;
  // "private" only hides attributes on output: the content API still accepts
  // them as input, so a REST update could rewrite the original author.
  if (!isCreate) {
    delete data.created_by_user_id;
    delete data.created_by_username;
  }
  const id = user.id || null;
  const username = user.username || user.email || null;
  data.updated_by_user_id = id;
  data.updated_by_username = username;
  if (isCreate) {
    data.created_by_user_id = id;
    data.created_by_username = username;
  }
}

async function calculatePrice(id, data) {
  if (data && !data.cost_by_hour && data.users_permissions_user) {
    const dedications = await strapi.db
      .query('api::daily-dedication.daily-dedication')
      .findMany({ where: { users_permissions_user: relationId(data.users_permissions_user) } });
    if (dedications.length) {
      const dedication = dedications.find((d) => d.from <= data.date && d.to >= data.date);
      if (dedication) {
        data.cost_by_hour = dedication.costByHour || 0;
      }
    }
  }
}
