import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { FieldPath } from 'firebase-admin/firestore';
import { maxPageItems, ProbeError, reportIdPattern } from '../../probeContract.mjs';
import { emulatorOperator } from './probeMaintenance.mjs';
import { readStoredReport } from './readReportPage.mjs';
import { hasValidUsedReportId } from './reportRetention.mjs';

const maxInventoryDocuments = 4_000;

function canonicalFields(_key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

// Inspect an operator-selected, quiescent demo company at one read time. The
// read budget is shared across reports and used IDs, including marker-only IDs.
export async function inspectEmulatorCompany(authorization, companyId, documentBudget) {
  const { db } = await emulatorOperator(authorization, companyId);
  if (!Number.isSafeInteger(documentBudget) || documentBudget < 1 || documentBudget > maxInventoryDocuments) {
    throw new ProbeError('invalid_request');
  }
  const company = db.collection('companies').doc(companyId);
  return db.runTransaction(async tx => {
    let remaining = documentBudget;
    const reportsWithoutMarker = new Set();
    const inventory = { version: 1, companyId };
    for (const name of ['reports', 'usedReportIds']) {
      const hash = createHash('sha256');
      const ordered = company.collection(name).orderBy(FieldPath.documentId());
      let last, count = 0;
      while (true) {
        const size = Math.min(maxPageItems, remaining + 1);
        const query = last ? ordered.startAfter(last.id) : ordered;
        const page = await tx.get(query.limit(size));
        if (page.size > remaining) throw new Error('inventory_limit_reached');
        for (const doc of page.docs) {
          if (!reportIdPattern.test(doc.id)) throw new ProbeError('stored_report_invalid');
          let record = [doc.id];
          if (name === 'reports') {
            const { report, receipt, expiry } = readStoredReport(doc);
            if (expiry.needsFinalization) throw new Error('inventory_expiry_unconfirmed');
            record = [doc.id, report, receipt, expiry.deadline.seconds, expiry.deadline.nanoseconds];
            reportsWithoutMarker.add(doc.id);
          } else if (!hasValidUsedReportId(doc)) {
            throw new ProbeError('stored_report_invalid');
          } else {
            reportsWithoutMarker.delete(doc.id);
          }
          hash.update(JSON.stringify(record, canonicalFields) + '\n');
        }
        count += page.size;
        remaining -= page.size;
        if (page.size < size) break;
        last = page.docs.at(-1);
      }
      inventory[name] = { count, sha256: hash.digest('hex') };
    }
    if (reportsWithoutMarker.size) throw new ProbeError('stored_report_invalid');
    return inventory;
  }, { readOnly: true });
}

// The reference must come from an independent, trusted pre-restore inventory.
// An internally consistent restored pair cannot reveal a lost marker-only ID.
export async function verifyEmulatorRestoration(authorization, companyId, documentBudget, reference) {
  const restored = await inspectEmulatorCompany(authorization, companyId, documentBudget);
  if (!isDeepStrictEqual(reference, restored)) throw new Error('restore_inventory_mismatch');
}
