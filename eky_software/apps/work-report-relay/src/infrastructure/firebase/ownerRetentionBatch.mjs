import { ownerAttemptLifetimeSeconds } from "../../ownerConfirmation.mjs";
import { digestPattern } from "../../pairIntent.mjs";
import { checkRequestBudget } from "../../requestBudget.mjs";
import { ownerAttemptCollection, ownerIntentCollection } from "./ownerAttemptStore.mjs";

export const ownerRetentionBatchSize = 100;

export function createOwnerRetentionBatch(projectId, openTransaction) {
  const parent = `projects/${projectId}/databases/(default)/documents`;
  const attemptPrefix = parent + "/" + ownerAttemptCollection + "/";
  const intentPrefix = parent + "/" + ownerIntentCollection + "/";

  return async function redactBatch(startedAt, signal) {
    const second = Math.floor(startedAt / 1000);
    if (!Number.isSafeInteger(second) || second < 0) throw new Error("invalid_owner_retention_clock");
    checkRequestBudget();
    const call = openTransaction(signal);
    const { transaction } = await call("beginTransaction", { options: { readWrite: {} } });
    if (typeof transaction !== "string" || !transaction) throw new Error("invalid_retention_transaction");
    try {
      checkRequestBudget();
      const page = await call("runQuery", { transaction, structuredQuery: {
        from: [{ collectionId: ownerAttemptCollection }],
        select: { fields: [{ fieldPath: "intentDigest" }] },
        where: { fieldFilter: { field: { fieldPath: "startSecond" }, op: "LESS_THAN_OR_EQUAL",
          value: { integerValue: String(second - ownerAttemptLifetimeSeconds) } } },
        limit: ownerRetentionBatchSize
      } });
      if (!Array.isArray(page) || !page.length || page.some(row =>
        !row || row.error || (!row.document && typeof row.readTime !== "string" && row.done !== true))) {
        throw new Error("invalid_retention_page");
      }
      const attempts = page.filter(row => row.document).map(row => row.document);
      if (attempts.length > ownerRetentionBatchSize) throw new Error("invalid_retention_page");
      if (!attempts.length) {
        // The query read time proves the empty result. Release its read locks explicitly.
        if (!page.some(row => typeof row.readTime === "string" && Number.isFinite(Date.parse(row.readTime)))) {
          throw new Error("invalid_retention_empty_page");
        }
        checkRequestBudget();
        await call("rollback", { transaction });
        return 0;
      }
      const replacements = new Set();
      const linked = new Map();
      for (const attempt of attempts) {
        const name = attempt.name;
        if (!name.startsWith(attemptPrefix)) throw new Error("invalid_retention_path");
        const id = name.slice(attemptPrefix.length);
        if (!id || id.includes("/") || replacements.has(name)) throw new Error("invalid_retention_path");
        replacements.add(name);
        const digest = attempt.fields?.intentDigest?.stringValue;
        if (typeof digest === "string" && digestPattern.test(digest)) linked.set(id, intentPrefix + digest);
      }
      const documents = [...new Set(linked.values())];
      if (documents.length) {
        checkRequestBudget();
        const results = await call("batchGet", { documents, transaction, mask: { fieldPaths: ["attemptId"] } });
        const expected = new Set(documents);
        for (const result of results) {
          const name = result.found?.name ?? result.missing;
          if (!expected.delete(name)) throw new Error("invalid_retention_result");
          if (linked.get(result.found?.fields?.attemptId?.stringValue) === name) replacements.add(name);
        }
        if (expected.size) throw new Error("incomplete_retention_result");
      }
      // A replacement without a field mask removes even unknown legacy fields.
      // The existence precondition preserves reservations without permitting creation.
      const writes = [...replacements].map(name => ({ update: { name, fields: {} }, currentDocument: { exists: true } }));
      checkRequestBudget();
      const receipt = await call("commit", { transaction, writes });
      const results = receipt?.writeResults ?? [];
      if (typeof receipt?.commitTime !== "string" || !Number.isFinite(Date.parse(receipt.commitTime)) ||
          !Array.isArray(results) || results.length !== writes.length ||
          results.some(result => typeof result?.updateTime !== "string")) {
        throw new Error("invalid_retention_commit");
      }
      return attempts.length;
    } catch (error) {
      // Release a still-open transaction. An already committed write remains durable.
      try { await call("rollback", { transaction }, true); } catch { /* The server can already have closed it. */ }
      throw error;
    }
  };
}
