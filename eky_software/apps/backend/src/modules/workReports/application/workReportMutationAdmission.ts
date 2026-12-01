export type WorkReportMutationSettlement = 'settled' | 'unknown';

interface ActiveWrite {
  completion: Promise<WorkReportMutationSettlement>;
  resolve(outcome: WorkReportMutationSettlement): void;
}

const maximumClosedMutations = 1_000;

export function workReportMutationKey(companyId: string, actorId: string, reportId: string, mutationId: string): string {
  return JSON.stringify([companyId, actorId, reportId, mutationId]);
}

export function createWorkReportMutationAdmission() {
  const active = new Map<string, ActiveWrite>();
  const closed = new Map<string, Promise<WorkReportMutationSettlement>>();
  const uncertain = new Set<string>();

  return {
    isRunning(key: string) {
      return active.has(key);
    },
    isUncertain(key: string) {
      return uncertain.has(key);
    },
    isClosed(key: string) {
      return closed.has(key) || uncertain.has(key);
    },
    begin(key: string): ((outcome: WorkReportMutationSettlement) => void) | undefined {
      if (active.has(key) || closed.has(key) || uncertain.has(key)) return undefined;

      let resolve!: ActiveWrite['resolve'];
      const completion = new Promise<WorkReportMutationSettlement>(settle => { resolve = settle; });
      const write = { completion, resolve };
      active.set(key, write);
      return outcome => {
        if (active.get(key) !== write) return;
        if (outcome === 'unknown') uncertain.add(key);
        active.delete(key);
        write.resolve(outcome);
      };
    },
    close(key: string): Promise<WorkReportMutationSettlement> | undefined {
      const existing = closed.get(key);
      if (existing !== undefined) return existing;
      if (closed.size >= maximumClosedMutations) return undefined;

      const result = active.get(key)?.completion ?? Promise.resolve(uncertain.has(key) ? 'unknown' : 'settled');
      closed.set(key, result);
      return result;
    },
  };
}
