import assert from "node:assert/strict";
import test from "node:test";
import { maxReportBytes, ProbeError } from "../src/probeContract.mjs";
import { parseReportJson } from "../src/validation/reportJson.mjs";

const parse = (text) => parseReportJson(Buffer.from(text, "utf8"));
const invalid = (error) => error instanceof ProbeError && error.code === "invalid_report" && error.status === 400;
const oversized = (error) => error instanceof ProbeError && error.code === "payload_too_large" && error.status === 413;

test("wire parsing preserves text, escaped punctuation and independent object keys", () => {
  const source = String.raw`{"s":"🌍 [:] { \\ \" \n","items":[{"label":1},{"label":2}],"emoji":"\ud83c\udf0d"}`;
  assert.deepEqual(parse(source), JSON.parse(source));
});

test("wire parsing rejects duplicate decoded members at every level", () => {
  for (const source of ['{"x":0,"x":1}', String.raw`{"rows":[{"name":"x","na\u006de":"y"}]}`,
    String.raw`{"🌍":1,"\ud83c\udf0d":2}`]) {
    assert.throws(() => parse(source), invalid);
  }
});

test("positive integer tokens and zero must be exact safe unsigned integers", () => {
  assert.deepEqual(parse('{"n":[0,1,9007199254740991]}'), { n: [0, 1, Number.MAX_SAFE_INTEGER] });
  for (const token of ["01", "-0", "-1", "+1", "1.0", "2e0", "1.00000000000000001", "9007199254740992", "10000000000000000"]) {
    assert.throws(() => parse(`{"n":${token}}`), invalid, token);
  }
});

test("containers count from one for the root; braces inside text are ordinary characters", () => {
  const nest = (levels) => '{"row":' + "[".repeat(levels - 1) + JSON.stringify("{".repeat(24))
    + "]".repeat(levels - 1) + "}";
  assert.doesNotThrow(() => parse(nest(15)));
  assert.doesNotThrow(() => parse(nest(16)));
  assert.throws(() => parse(nest(17)), invalid);
});

test("reject malformed UTF-8 and unpaired Unicode surrogates", () => {
  const invalidEncoding = Buffer.concat([Buffer.from('{"s":"'), Buffer.from([0xc3]), Buffer.from('"}')]);
  assert.throws(() => parseReportJson(invalidEncoding), invalid);
  assert.throws(() => parse(String.raw`{"\udc00":12}`), invalid);
  assert.throws(() => parse(String.raw`{"s":"\ud800"}`), invalid);
});

test("only a complete JSON object is a report body", () => {
  for (const source of ["", " ", "null", "[]", "123", "{}{}", '{"x":1,}', '{"x":', '{"s":"unterminated}', '{"x" : [}']) {
    assert.throws(() => parse(source), invalid);
  }
});

test("raw byte ceiling is inclusive and checked before decoding", () => {
  const prefix = '{"s":"ö"}';
  const exact = prefix + " ".repeat(maxReportBytes - Buffer.byteLength(prefix));
  assert.deepEqual(parse(exact.slice(0, -1)), { s: "ö" });
  assert.deepEqual(parse(exact), { s: "ö" });
  assert.throws(() => parse(exact + " "), oversized);
  assert.throws(() => parseReportJson(Buffer.alloc(maxReportBytes + 1, 0xff)), oversized);
});
