'use strict';
/* global strapi */

/**
 * Runs a task once the current save is in the database, without making the
 * request wait for it. For the e-mails a lifecycle sends: awaited inside the
 * lifecycle, the SMTP exchange ran inside the document service's transaction,
 * so the request waited for it and the row stayed locked meanwhile. On
 * 2026-12-15 the tenant's SMTP server took 4–6 s per message: saving an
 * incidence took 5–11 s and the saves of the same incidence queued behind each
 * other.
 *
 * Inside a transaction the task runs after the commit, and never if it is
 * rolled back (Strapi's own events do the same, document-service/events.js);
 * outside one, on the next turn of the event loop. A task that fails is only
 * logged.
 */

const pending = new Set();

function afterCommit(task, label = 'after-commit task') {
  let settle;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  pending.add(done);
  done.then(() => pending.delete(done));

  const run = () => {
    Promise.resolve()
      .then(task)
      .catch((error) => console.error(`Error in ${label}:`, error))
      .finally(settle);
  };

  const db = typeof strapi !== 'undefined' ? strapi.db : null;
  if (db && typeof db.inTransaction === 'function' && db.inTransaction()) {
    // nested: joins the open transaction, whose commit runs the callbacks
    Promise.resolve(
      db.transaction(({ onCommit, onRollback }) => {
        onCommit(run);
        onRollback(settle);
      }),
    ).catch((error) => {
      console.error(`Error scheduling ${label}:`, error);
      settle();
    });
  } else {
    setImmediate(run);
  }
}

/** Resolves when every task scheduled so far has run (for tests). */
afterCommit.whenIdle = async () => {
  while (pending.size) await Promise.all([...pending]);
};

module.exports = afterCommit;
