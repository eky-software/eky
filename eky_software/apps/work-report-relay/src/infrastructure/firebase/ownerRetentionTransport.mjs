import { checkRequestBudget } from "../../requestBudget.mjs";

// A batch shares one runtime token. Rollback reuses it and has its own short
// deadline even if the request budget expired during a Firestore operation.
export function ownerRetentionTransport(projectId, credential, send = fetch, markStage = () => {}) {
  const root = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  return function openTransaction(signal = AbortSignal.timeout(15000)) {
    let token;
    return async (method, body, recovery = false) => {
      const rollback = method === "rollback";
      const deadline = rollback ? AbortSignal.timeout(3000) : signal;
      if (!rollback) {
        deadline.throwIfAborted();
        checkRequestBudget();
        if (!token) {
          markStage("credential");
          token = (await credential.getAccessToken()).access_token;
        }
        deadline.throwIfAborted();
        checkRequestBudget();
      }
      if (!token) throw new Error("owner_retention_credential_missing");
      if (!recovery) markStage(method);
      const response = await send(root + ":" + method, {
        method: "POST", redirect: "error", signal: deadline,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("owner_retention_rpc_failed");
      }
      return response.json();
    };
  };
}
