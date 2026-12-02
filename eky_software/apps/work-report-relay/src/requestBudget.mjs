import { AsyncLocalStorage } from "node:async_hooks";
import { performance } from "node:perf_hooks";
import { ProbeError } from "./probeContract.mjs";

const deadlines = new AsyncLocalStorage();
const requestBudgetMs = 15_000;

export function checkRequestBudget() {
  const budget = deadlines.getStore();
  if (budget !== undefined && (budget.expired || performance.now() >= budget.deadline)) {
    throw new ProbeError("service_unavailable");
  }
}

export function withinRequestBudget(operation, durationMs = requestBudgetMs) {
  const budget = { deadline: performance.now() + durationMs, expired: false };
  return deadlines.run(budget, async () => {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          // Close the budget before publishing the timeout to the caller.
          budget.expired = true;
          reject(new ProbeError("service_unavailable"));
        }, durationMs);
      });
      const result = await Promise.race([operation(), timeout]);
      checkRequestBudget();
      return result;
    } finally {
      clearTimeout(timer);
    }
  });
}

export function requestTransaction(db, operation, options) {
  checkRequestBudget();
  return db.runTransaction(async tx => {
    checkRequestBudget();
    // Each SDK read starts an RPC. After a slow read returns, the same callback
    // must not issue the next RPC using an already expired request budget.
    const result = await operation({
      get(...args) { checkRequestBudget(); return tx.get(...args); },
      getAll(...refs) { checkRequestBudget(); return tx.getAll(...refs); },
      create: (...args) => tx.create(...args),
      set: (...args) => tx.set(...args),
      update: (...args) => tx.update(...args)
    });
    // The SDK starts its commit only after this callback returns. A commit
    // already sent when the request expires still has an unknown outcome.
    checkRequestBudget();
    return result;
  }, options);
}
