import { maxReportBytes, ProbeError, reportIdPattern } from "../probeContract.mjs";
import { parseReportJson } from "./reportJson.mjs";

const reportFields = ["schemaVersion", "reportId", "authorName", "title", "site", "entries", "officeMessage"];
const siteFields = ["name", "address", "organizationName"];
const entryFields = ["workDate", "description", "workHoursHundredths", "materials"];
const materialFields = ["name", "quantityHundredths", "unit"];
const maxEntries = 200;
const maxMaterials = 500;
const maxHoursHundredths = 2400;
const maxQuantityHundredths = 99_999_999;

function requireValid(condition) {
  if (!condition) throw new ProbeError("invalid_report");
}

function checkFields(record, allowed) {
  requireValid(record !== null && typeof record === "object" && !Array.isArray(record));
  requireValid(Object.keys(record).every(key => allowed.includes(key)));
}

function checkText(value, maxLength) {
  requireValid(typeof value === "string" && value.isWellFormed() && value.length <= maxLength);
}

function hasText(value) {
  return typeof value === "string" && /[^\p{White_Space}\uFEFF]/u.test(value);
}

function checkHundredths(value, max) {
  requireValid(Number.isSafeInteger(value) && value >= 1 && value <= max);
}

function checkWorkDate(value) {
  requireValid(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
    !value.startsWith("0000"));
  // UTC round-trip rejects dates that JavaScript rolls forward to the next month.
  const date = new Date(value + "T00:00:00.000Z");
  requireValid(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value);
}

function checkMaterial(material) {
  checkFields(material, materialFields);
  checkText(material.name, 5000);
  requireValid(hasText(material.name));
  checkHundredths(material.quantityHundredths, maxQuantityHundredths);
  checkText(material.unit, 8);
  requireValid(material.unit.length > 0 && !/[^\p{L}\p{N}.\-]/u.test(material.unit));
}

function checkEntries(entries) {
  requireValid(Array.isArray(entries) && entries.length <= maxEntries);
  let materialCount = 0;
  for (const entry of entries) {
    checkFields(entry, entryFields);
    checkWorkDate(entry.workDate);
    if (entry.description !== undefined) checkText(entry.description, 5000);
    if (entry.workHoursHundredths !== undefined) checkHundredths(entry.workHoursHundredths, maxHoursHundredths);
    if (entry.materials !== undefined) {
      requireValid(Array.isArray(entry.materials));
      materialCount += entry.materials.length;
      requireValid(materialCount <= maxMaterials);
      entry.materials.forEach(checkMaterial);
    }
    requireValid(hasText(entry.description) || entry.workHoursHundredths !== undefined || entry.materials?.length > 0);
  }
}

export function readWorkReportV1(rawBody) {
  return validateWorkReportV1(parseReportJson(rawBody));
}

export function validateWorkReportV1(report) {
  checkFields(report, reportFields);
  requireValid(report.schemaVersion === 1 && typeof report.reportId === "string" && reportIdPattern.test(report.reportId));
  checkText(report.title, 200);
  requireValid(hasText(report.title));
  if (report.authorName !== undefined) {
    checkText(report.authorName, 200);
    requireValid(hasText(report.authorName) && !/[\n\r\v\f\u0085\u2028\u2029]/u.test(report.authorName));
  }
  checkFields(report.site, siteFields);
  for (const key of Object.keys(report.site)) checkText(report.site[key], 500);
  requireValid(hasText(report.site.name) || hasText(report.site.address));
  checkEntries(report.entries);
  if (report.officeMessage !== undefined) checkText(report.officeMessage, 10_000);
  requireValid(report.entries.length > 0 || hasText(report.officeMessage));

  // Key order does not change the compact UTF-8 byte count. Preserve every
  // field, string and row as supplied for storage and retry comparison.
  if (Buffer.byteLength(JSON.stringify(report), "utf8") > maxReportBytes) throw new ProbeError("payload_too_large");
  return report;
}
