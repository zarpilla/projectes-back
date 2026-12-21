'use strict';

// task names go into the digest mail as text, not HTML (issues/383)
const { escapeHtml } = require('../../../services/email-body');
/* global strapi */

/**
 * task controller (v5). Ported from v3 api/task/controllers/task.js.
 * Custom endpoint: email — the daily task digest (cron 3am).
 *
 * Data-access migration: strapi.query -> strapi.db.query;
 * strapi.plugins['email'] -> strapi.plugin('email').
 */
const moment = require('moment');
const _ = require('lodash');
const { createCoreController } = require('@strapi/strapi').factories;
const { adaptCtxQuery } = require('../../../services/query-adapter');
const { doneStateId } = require('../services/done-state');
const { taskAlerts, iso } = require('../services/alerts');
const { taskEmailAllowed } = require('../services/email-gate');
const { getMe, frontUrlOf } = require('../../../services/me-settings');
const { nextTaskData } = require('../services/recurrence');
const { newlyAssigned, removedFrom, notifyAssigned, dropAssigned } = require('../services/notify');
const notifications = require('../../../services/notifications');

const TASK_UID = 'api::task.task';
const POPULATE_FULL = {
  users_permissions_users: true,
  project: true,
  activity_type: true,
  task_state: true,
  task_topic: true,
  created: true,
  checklist: { populate: { user: true } },
};

// The v3 default populate ('*', v3-compat middleware) stops at the first level, so the
// checklist came without its person: the task modal showed «Ningú» and saving the task
// emptied them. Reads and writes of tasks populate the checklist's person too.
const TASK_POPULATE = {
  task_state: true,
  // «Temes de tasca» (issues/461)
  task_topic: true,
  users_permissions_users: true,
  project: true,
  activity_type: true,
  documents: true,
  created: true,
  task_comments: true,
  // only the name: the user record carries cost and salary fields
  checklist: { populate: { user: { fields: ['username'] } } },
};
function deepDefaultPopulate(ctx) {
  if (ctx.query.populate === '*' || ctx.query.populate === undefined) {
    ctx.query = { ...ctx.query, populate: TASK_POPULATE };
  }
}

const loadTask = (where) => strapi.db.query(TASK_UID).findOne({ where, populate: POPULATE_FULL });

/**
 * After a save: tell the newly assigned people, and when a recurring task reaches
 * the done state create its next occurrence (once).
 */
async function afterTaskSave(before, after, actor) {
  if (!after) return;
  try {
    const beforeUsers = before ? before.users_permissions_users : [];
    // queued (services/notify.js): sent a few minutes later if still assigned
    await notifyAssigned(after, newlyAssigned(beforeUsers, after.users_permissions_users, actor && actor.id), actor);
    await dropAssigned(after, removedFrom(beforeUsers, after.users_permissions_users));
  } catch (error) {
    strapi.log.error(`task ${after.id} assignment email: ${error.message}`);
  }
  // the card's red dot (issues/462): a task given to her by someone else; who
  // saves it has seen it, who leaves it has nothing to see
  const actorId = actor && actor.id;
  const beforeIds = new Set(((before && before.users_permissions_users) || []).map((u) => u.id));
  const afterIds = new Set((after.users_permissions_users || []).map((u) => u.id));
  const given = [...afterIds].filter((id) => !beforeIds.has(id) && id !== actorId);
  if (!after.archived && given.length) {
    await notifications.notify('task', after.id, given, { actor: actorId, event: 'assigned', text: after.name });
  }
  for (const id of beforeIds) if (!afterIds.has(id)) await notifications.clear('task', after.id, id);
  if (before && actorId) await notifications.clear('task', after.id, actorId);
  if (!after.recurrence || after.recurrence_spawned || after.archived) return;
  const states = await strapi.db.query('api::task-state.task-state').findMany({ select: ['id', 'order'] });
  const doneId = doneStateId(states);
  if (doneId === null || !after.task_state || after.task_state.id !== doneId) return;
  const first = states.reduce((a, b) => ((b.order ?? 0) < (a.order ?? 0) ? b : a));
  await strapi.db.query(TASK_UID).update({ where: { id: after.id }, data: { recurrence_spawned: true } });
  await strapi.documents(TASK_UID).create({ data: nextTaskData(after, first.id) });
}

const sendEmail = async (data, frontUrl, me) => {
  if (!data) return;

  const emailFrom =
    strapi.config.get('plugin.email.config.settings.defaultFrom', '') || process.env.EMAIL_FROM || '';

  let text = '';
  let hasFinalWarnings = false;

  // Regular expired tasks (updated in the last 15 days)
  if (data.rows.filter((r) => r.type === 'expired' && !r.shouldStop).length > 0) {
    text += `Hi ha <a target='_blank' href='${frontUrl}tasques'>tasques o checklists</a> amb la data límit superada:<br><br>`;
    data.rows
      .filter((r) => r.type === 'expired' && !r.shouldStop)
      .forEach((r) => {
        text += ` - ${escapeHtml(r.name)}: ${moment(r.date, 'YYYY-MM-DD').format('DD/MM/YYYY')}<br>`;
      });
    text += '<br><br>';
  }

  // Final warning for tasks expired > 15 days without updates
  if (data.rows.filter((r) => r.type === 'expired' && r.shouldStop).length > 0) {
    hasFinalWarnings = true;
    text += `<strong>ÚLTIM AVÍS:</strong> Les següents tasques o checklists porten més de 15 dies amb la data límit superada i no s'han actualitzat. Deixareu de rebre notificacions sobre aquestes tasques:<br><br>`;
    data.rows
      .filter((r) => r.type === 'expired' && r.shouldStop)
      .forEach((r) => {
        text += ` - ${escapeHtml(r.name)}: ${moment(r.date, 'YYYY-MM-DD').format('DD/MM/YYYY')}<br>`;
      });
    text += '<br><br>';
  }

  if (data.rows.filter((r) => r.type === 'new').length > 0) {
    text += `Hi ha canvis en <a target='_blank' href='${frontUrl}tasques'>tasques o checklists</a>:<br><br>`;
    data.rows
      .filter((r) => r.type === 'new')
      .forEach((r) => {
        text += ` - ${escapeHtml(r.name)}<br>`;
      });
    text += '<br><br>';
  }

  if (taskEmailAllowed(data.email, { me })) {
    const subject = hasFinalWarnings
      ? '[ESSTRAPIS] Resum de tasques - ÚLTIM AVÍS'
      : '[ESSTRAPIS] Resum de tasques';

    await strapi.plugin('email').service('email').send({
      to: data.email,
      from: emailFrom,
      subject,
      html: text,
    });
  }
  return text;
};

module.exports = createCoreController('api::task.task', ({ strapi }) => ({
  // v3 query-param compatibility (P9): translate _limit/_start/_sort/_q/_where
  // and flat field operators to native v5 params before core handling.
  // v5-native queries pass through untouched.
  async find(ctx) {
    adaptCtxQuery(ctx);
    deepDefaultPopulate(ctx);
    return super.find(ctx);
  },

  async findOne(ctx) {
    deepDefaultPopulate(ctx);
    return super.findOne(ctx);
  },

  async create(ctx) {
    deepDefaultPopulate(ctx);
    const response = await super.create(ctx);
    const id = response && response.data && response.data.id;
    if (id) await afterTaskSave(null, await loadTask({ id }), ctx.state.user);
    return response;
  },

  async update(ctx) {
    const documentId = ctx.params.id;
    const before = await loadTask({ documentId });
    deepDefaultPopulate(ctx);
    const response = await super.update(ctx);
    await afterTaskSave(before, await loadTask({ documentId }), ctx.state.user);
    return response;
  },

  /**
   * PUT /api/tasks/day-order { ids: [3, 1, 7] } (issues/482): the order of the
   * tasks of one day in the Llista, sorted by «Data límit», as the person drags
   * them. Shared by everyone, as the tasks are. Written straight to the column so
   * the tasks keep their «Actualitzada» date: moving them is not a change the
   * daily digest or the stale mark should see.
   */
  async dayOrder(ctx) {
    const ids = (ctx.request.body && ctx.request.body.ids) || [];
    const valid = Array.isArray(ids) && ids.length > 0 && ids.length <= 500 &&
      ids.every((id) => Number.isInteger(id) && id > 0) && new Set(ids).size === ids.length;
    if (!valid) return ctx.badRequest('ids: a list of distinct task ids');
    await strapi.db.connection.transaction(async (trx) => {
      for (const [index, id] of ids.entries()) {
        await trx('tasks').where({ id }).update({ day_order: index + 1 });
      }
    });
    return { ids };
  },

  /**
   * GET /api/tasks/alerts?seen=<ISO>&today=<YYYY-MM-DD>
   * The Tasques menu dot of the logged-in person (issues/307): `{ overdue,
   * fresh }`. `overdue` from services/alerts.js, `today` her day (the
   * browser's); `fresh` the tasks with a red dot on their card, her task
   * notifications (issues/462), no longer what came after `seen`. Her own
   * data only: never cached per route (the read cache keys by role).
   */
  async alerts(ctx) {
    const me = ctx.state.user && ctx.state.user.id;
    if (!me) return ctx.unauthorized();
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(ctx.query.today || ''))
      ? ctx.query.today
      : moment().format('YYYY-MM-DD');
    const seenAt = iso(ctx.query.seen);
    const [tasks, states, pending] = await Promise.all([
      strapi.db.query(TASK_UID).findMany({
        // a checklist item of hers can sit on a task of someone else
        where: {
          archived: false,
          $or: [{ users_permissions_users: { id: me } }, { checklist: { user: { id: me } } }],
        },
        select: ['id', 'due_date', 'archived', 'createdAt'],
        populate: {
          task_state: { select: ['id'] },
          created: { select: ['id'] },
          users_permissions_users: { select: ['id'] },
          checklist: { populate: { user: { select: ['id'] } } },
        },
      }),
      // ordered as the front asked them: the done state is the last by order
      strapi.db.query('api::task-state.task-state').findMany({ select: ['id', 'order'], orderBy: { order: 'asc' } }),
      // what is new for her: the tasks with a red dot (issues/462)
      notifications.counts(me),
    ]);
    const { overdue } = taskAlerts({ tasks, states, me, seenAt, today });
    return { overdue, fresh: pending.task };
  },

  /**
   * GET /api/tasks/hours?ids=1,2,3 → { "1": 4.5, "3": 2 }
   * Hours logged in Hores dedicades against each task.
   */
  async hours(ctx) {
    const ids = String(ctx.query.ids || '')
      .split(',')
      .map((x) => Number(x))
      .filter((x) => Number.isInteger(x) && x > 0);
    if (!ids.length) return {};
    const activities = await strapi.db.query('api::activity.activity').findMany({
      where: { task: { id: { $in: ids } } },
      select: ['hours'],
      populate: { task: { select: ['id'] } },
    });
    const totals = {};
    for (const a of activities) {
      if (!a.task) continue;
      totals[a.task.id] = Math.round(((totals[a.task.id] || 0) + Number(a.hours || 0)) * 100) / 100;
    }
    return totals;
  },

  /**
   * GET /api/tasks/email
   * Builds and sends the per-user task digest email. Called by the 3am cron.
   */
  async email(ctx) {
    const messages = [];
    const fifteenDaysAgo = moment().subtract(15, 'days');

    const states = await strapi.db.query('api::task-state.task-state').findMany({ select: ['id', 'order'] });
    const doneId = doneStateId(states);
    const where = { archived: false };
    if (doneId !== null) where.task_state = { $ne: doneId };

    const tasks = await strapi.db.query('api::task.task').findMany({
      where,
      populate: {
        users_permissions_users: true,
        project: true,
        checklist: { populate: { user: true, created: true } },
        created: true,
      },
    });

    const expired = tasks.filter((t) => t.due_date <= moment().format('YYYY-MM-DD'));

    // Process expired tasks
    expired.forEach((e) => {
      (e.users_permissions_users || []).forEach((u) => {
        const wasRecentlyUpdated = moment(e.updatedAt).isAfter(fifteenDaysAgo);
        messages.push({
          id: e.id,
          name: e.name,
          project: e.project ? e.project.name : '',
          username: u.username,
          email: u.email,
          type: 'expired',
          scope: 'task',
          date: e.due_date,
          shouldStop: !wasRecentlyUpdated,
        });
      });
    });

    // Process checklists with overdue items
    const checklists = tasks.filter(
      (t) =>
        t.checklist &&
        t.checklist.length &&
        t.checklist.find(
          (c) => c.done === false && c.due_date && c.due_date <= moment().format('YYYY-MM-DD'),
        ),
    );

    checklists.forEach((e) => {
      const wasRecentlyUpdated = moment(e.updatedAt).isAfter(fifteenDaysAgo);

      (e.users_permissions_users || []).forEach((u) => {
        messages.push({
          id: e.id,
          name: e.name,
          project: e.project ? e.project.name : '',
          username: u.username,
          email: u.email,
          type: 'expired',
          scope: 'task-checklist',
          date: e.due_date,
          shouldStop: !wasRecentlyUpdated,
        });
      });

      e.checklist.forEach((c) => {
        if (c.done === false && c.due_date <= moment().format('YYYY-MM-DD')) {
          messages.push({
            id: e.id,
            name: e.name,
            project: e.project ? e.project.name : '',
            username: c.user ? c.user.username : '',
            email: c.user ? c.user.email : '',
            type: 'expired',
            scope: 'checklist',
            date: c.due_date,
            shouldStop: !wasRecentlyUpdated,
          });
        }
      });
    });

    // New tasks (updated in the last day, notifying other users)
    const onedayBefore = moment().add(-1, 'days');
    const newTasks = tasks.filter((t) => moment(t.updatedAt).isAfter(onedayBefore));

    newTasks.forEach((e) => {
      (e.users_permissions_users || []).forEach((u) => {
        if (e.created && e.created.username && u.username !== e.created.username) {
          messages.push({
            id: e.id,
            name: e.name,
            project: e.project ? e.project.name : '',
            username: u.username,
            email: u.email,
            type: 'new',
            scope: 'task',
            date: e.due_date,
            shouldStop: false,
          });
        }
      });
    });

    const newChecklists = tasks.filter(
      (t) =>
        t.checklist &&
        t.checklist.length &&
        t.checklist.find(
          (c) =>
            c.done === false &&
            moment(c.created_date).isAfter(onedayBefore) &&
            c.created &&
            c.created.username &&
            c.user &&
            c.user.username &&
            c.created.username !== c.user.username,
        ),
    );

    newChecklists.forEach((e) => {
      e.checklist.forEach((c) => {
        if (
          c.done === false &&
          moment(c.created_date).isAfter(onedayBefore) &&
          c.created &&
          c.created.username &&
          c.user &&
          c.user.username &&
          c.created.username !== c.user.username
        ) {
          messages.push({
            id: e.id,
            name: e.name,
            project: e.project ? e.project.name : '',
            username: c.user.username,
            email: c.user.email,
            type: 'new',
            scope: 'checklist',
            date: c.due_date,
            shouldStop: false,
          });
        }
      });
    });

    const emails = _(messages)
      .groupBy('email')
      .map((rows, email) => ({ email, rows: _.uniqBy(rows, 'id') }))
      .value();

    const config = await strapi.documents('api::config.config').findFirst();
    // Configuració general · "Avisos de tasques per correu"
    const me = await getMe();

    const sentEmails = [];
    if (emails.length) {
      for (const email of emails) {
        const msg = await sendEmail(email, frontUrlOf(me, config), me);
        sentEmails.push(msg);
      }
    }

    return { expired, checklists, messages, newTasks, newChecklists, emails, sentEmails };
  },
}));
