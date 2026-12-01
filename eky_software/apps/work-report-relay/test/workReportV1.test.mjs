import assert from "node:assert/strict";
import test from "node:test";
import { readWorkReportV1 } from "../src/validation/workReportV1.mjs";

const base = {
  schemaVersion: 1,
  reportId: "ddb54180-db61-47cc-b4cd-384ed0742e23",
  title: "Koeraportti",
  site: { name: "Mallikohde" },
  entries: [],
  officeMessage: "Työ valmis.",
};
const entry = { workDate: "2028-02-29", workHoursHundredths: 100 };
const material = { name: "Listaa", unit: "jm", quantityHundredths: 150 };
const validate = report => readWorkReportV1(Buffer.from(JSON.stringify(report)));
const accept = report => assert.deepEqual(validate(report), report);
const reject = report => assert.throws(() => validate(report), { code: "invalid_report", status: 400 });

test("a message, a description, time or materials can each carry the report", () => {
  accept(base);
  for (const details of [
    { description: "  Vaihdettu.\n\nValmis.  " },
    { workHoursHundredths: 1 },
    { materials: [material] },
  ]) {
    const { officeMessage, ...report } = base;
    accept({ ...report, site: { address: "Koeosoite" }, entries: [{ workDate: entry.workDate, ...details }] });
  }
  reject({ ...base, officeMessage: " \t\n\u00a0\u0085\uFEFF" });
  reject({ ...base, site: { organizationName: "Yhtiö" } });
  reject({ ...base, entries: [{ workDate: entry.workDate, description: "\t", materials: [] }] });
});

test("field presence and limits preserve text and count UTF-16 code units", () => {
  accept({ ...base, title: "🔧".repeat(100), authorName: " A ", officeMessage: "x".repeat(10_000),
    site: { name: "", address: "a".repeat(500), organizationName: "" } });
  for (const change of [
    { title: "🔧".repeat(100) + "x" }, { title: " \u00a0" },
    { site: { name: "a".repeat(501) } }, { authorName: "A".repeat(201) },
    { authorName: "A\u2028B" }, { authorName: "" }, { authorName: null },
    { officeMessage: null }, { officeMessage: "x".repeat(10_001) },
    { site: { name: "A", extra: true } }, { schemaVersion: 2 }, { reportId: "123" },
    { companyId: "extra" }, { entries: {} }, { entries: [null] },
    { entries: [{ ...entry, workMinutes: 60 }] }, { entries: [{ ...entry, materials: null }] },
    { entries: [{ ...entry, materials: [{ ...material, quantity: "1.50" }] }] },
  ]) reject({ ...base, ...change });
});

test("work dates are real calendar days without an artificial past or future window", () => {
  for (const workDate of ["0001-01-01", "2000-02-29", "2026-04-30", "9999-12-31"]) {
    accept({ ...base, entries: [{ ...entry, workDate }] });
  }
  for (const workDate of ["0000-01-01", "1900-02-29", "2026-04-31", "2026-13-01",
    "2026-00-01", "2026-01-00", "2026-4-03", "2026-01-01T00:00:00Z", null]) {
    reject({ ...base, entries: [{ ...entry, workDate }] });
  }
});

test("hundredths have per-row inclusive bounds and never coerce strings to numbers", () => {
  for (const [workHoursHundredths, quantityHundredths] of [[1, 1], [2399, 99_999_998], [2400, 99_999_999]]) {
    const row = { ...entry, workHoursHundredths, materials: [{ ...material, quantityHundredths }] };
    accept({ ...base, entries: [row, row] });
  }
  for (const workHoursHundredths of [0, -1, 2401, "725", 7.25, null]) {
    reject({ ...base, entries: [{ ...entry, workHoursHundredths }] });
  }
  for (const quantityHundredths of [0, -1, 100_000_000, "100", 1.5, null]) {
    reject({ ...base, entries: [{ ...entry, materials: [{ ...material, quantityHundredths }] }] });
  }
});

test("custom units follow the invoicing character set and length", () => {
  for (const unit of ["h", "erä", "m²", "suursäk.", "m-2"]) {
    accept({ ...base, entries: [{ ...entry, materials: [{ ...material, unit }] }] });
  }
  for (const unit of ["", "a".repeat(9), " kg", "kg ", "m/2", "a\nb"]) {
    reject({ ...base, entries: [{ ...entry, materials: [{ ...material, unit }] }] });
  }
});

test("description and material name obey their 5000-code-unit limit", () => {
  const report = (description, name) => ({ ...base, entries: [{
    workDate: entry.workDate, description, materials: [{ ...material, name }],
  }] });
  const exact = "🔧".repeat(2500);
  for (const value of ["x".repeat(4999), exact]) accept(report(value, value));
  reject(report(exact + "x", exact));
  reject(report(exact, exact + "x"));
  reject(report("Asennus", " \t"));
});

test("entry and material row limits apply to the whole report", () => {
  for (const count of [199, 200]) accept({ ...base, entries: Array(count).fill(entry) });
  reject({ ...base, entries: Array(201).fill(entry) });
  const rows = count => ({ ...entry, materials: Array(count).fill(material) });
  for (const count of [249, 250]) accept({ ...base, entries: [rows(250), rows(count)] });
  reject({ ...base, entries: [rows(250), rows(251)] });
});
