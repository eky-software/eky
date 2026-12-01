const diagnosticStages = new Set(["settings", "credential", "beginTransaction", "runQuery", "batchGet", "commit", "rollback"]);

/** Cloud Run IAM authenticates the caller before this private entry runs. */
export function ownerRetentionHandler(runRetention, warn = event => console.warn(JSON.stringify(event))) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.originalUrl !== "/") return res.status(404).end();
    if (req.method !== "POST") return res.set("Allow", "POST").status(405).end();
    if (req.headers["transfer-encoding"] !== undefined ||
        (req.headers["content-length"] !== undefined && req.headers["content-length"] !== "0") ||
        (req.rawBody?.length ?? 0) !== 0) return res.status(400).end();
    let stage = "settings";
    try {
      await runRetention(next => { stage = diagnosticStages.has(next) ? next : "unknown"; });
    } catch (error) {
      // A full pass can reach its batch limit after a successful commit.
      const lastStage = error?.status === "incomplete" && error.code === "batch_limit" ? "batchLimit" : stage;
      warn({event: "ownerAttemptCleanup.failed", stage: lastStage});
      return res.status(503).end();
    }
    return res.status(204).end();
  };
}
