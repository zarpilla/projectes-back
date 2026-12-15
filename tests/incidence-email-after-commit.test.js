'use strict';

/**
 * 2026-12-15: saving an incidence on diligencia took 5–11 s. The lifecycle
 * awaited the notification e-mail inside the document service's transaction,
 * and the tenant's SMTP server was taking 4–6 s per message: the request
 * waited for it and the row stayed locked, so saves of the same incidence
 * queued behind each other. Now the e-mail goes out after the commit and the
 * save does not wait for it; a rolled-back save sends nothing.
 *
 * The transaction is the real Strapi transaction context (AsyncLocalStorage
 * + commit callbacks) around a fake knex transactor, wired the way
 * Database#transaction wires it.
 */

const path = require('path');
const { transactionCtx } = require('@strapi/database/dist/transaction-context');

const SRC = path.join(__dirname, '..', 'src');

/** Database#transaction from @strapi/database, over a fake transactor. */
function fakeDb(extra) {
  const trxLog = [];
  const db = {
    inTransaction: () => !!transactionCtx.get(),
    async transaction(cb) {
      const outer = !transactionCtx.get();
      const trx = outer
        ? { commit: async () => trxLog.push('commit'), rollback: async () => trxLog.push('rollback') }
        : transactionCtx.get();
      return transactionCtx.run(trx, async () => {
        try {
          const res = await cb({
            trx,
            onCommit: transactionCtx.onCommit,
            onRollback: transactionCtx.onRollback,
          });
          if (outer) await transactionCtx.commit(trx);
          return res;
        } catch (error) {
          if (outer) await transactionCtx.rollback(trx);
          throw error;
        }
      });
    },
    ...extra,
  };
  return { db, trxLog };
}

/** A tenant whose SMTP server answers only when `release()` is called. */
function load() {
  jest.resetModules();
  let release;
  const smtp = new Promise((resolve) => {
    release = resolve;
  });
  const sent = [];
  const send = jest.fn(async (mail) => {
    await smtp;
    sent.push(mail);
  });
  const { db, trxLog } = fakeDb({
    query: () => ({
      findOne: async () => ({
        id: 5,
        state: 'open',
        description: 'Caixa trencada',
        order: { id: 77, owner: { id: 10, email: 'member@coop.cat' } },
        incidence_response: [],
      }),
    }),
  });
  global.strapi = {
    db,
    documents: (uid) => ({
      findFirst: async () => (uid === 'api::me.me' ? { name: 'Coop', contact_form_email: 'office@coop.cat' } : {}),
    }),
    config: { get: () => 'noreply@coop.cat' },
    plugin: () => ({ service: () => ({ send }) }),
  };
  const lifecycles = require(path.join(SRC, 'api', 'incidence', 'content-types', 'incidence', 'lifecycles'));
  const afterCommit = require(path.join(SRC, 'services', 'after-commit'));
  return { lifecycles, afterCommit, send, sent, trxLog, release: () => release() };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  delete global.strapi;
  jest.restoreAllMocks();
});

describe('incidence e-mails are sent after the save, not during it', () => {
  it('a save commits and returns while the SMTP server is still answering', async () => {
    const t = load();
    const event = { params: { where: { id: 5 } }, state: {}, result: { id: 5 } };
    await global.strapi.db.transaction(async () => {
      await t.lifecycles.beforeUpdate(event);
      await t.lifecycles.afterUpdate(event);
      // still inside the transaction: nothing sent yet
      expect(t.send).not.toHaveBeenCalled();
    });
    expect(t.trxLog).toEqual(['commit']);
    await tick();
    expect(t.send).toHaveBeenCalledTimes(1); // started after the commit…
    expect(t.sent).toHaveLength(0); // …and the save did not wait for it
    t.release();
    await t.afterCommit.whenIdle();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].to).toEqual(['member@coop.cat']);
  });

  it('a new incidence is mailed after its save commits', async () => {
    const t = load();
    t.release();
    await global.strapi.db.transaction(async () => {
      await t.lifecycles.afterCreate({ result: { id: 5 } });
      expect(t.send).not.toHaveBeenCalled();
    });
    await t.afterCommit.whenIdle();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].subject).toContain('creada');
  });

  it('a save that is rolled back sends nothing', async () => {
    const t = load();
    t.release();
    await expect(
      global.strapi.db.transaction(async () => {
        await t.lifecycles.afterCreate({ result: { id: 5 } });
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(t.trxLog).toEqual(['rollback']);
    await t.afterCommit.whenIdle();
    expect(t.send).not.toHaveBeenCalled();
  });

  it('outside a transaction the e-mail still goes out, after the call returns', async () => {
    const t = load();
    t.release();
    await t.lifecycles.afterCreate({ result: { id: 5 } });
    expect(t.send).not.toHaveBeenCalled();
    await t.afterCommit.whenIdle();
    expect(t.sent).toHaveLength(1);
  });

  it('an SMTP error is logged and does not reach the save', async () => {
    const t = load();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    t.send.mockImplementation(async () => {
      throw new Error('535 auth failed');
    });
    await global.strapi.db.transaction(async () => {
      await t.lifecycles.afterCreate({ result: { id: 5 } });
    });
    await t.afterCommit.whenIdle();
    expect(t.trxLog).toEqual(['commit']);
    expect(error).toHaveBeenCalledWith('Error in incidence creation email:', expect.any(Error));
  });
});
