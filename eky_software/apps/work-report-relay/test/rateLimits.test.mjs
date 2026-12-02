import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Timestamp } from "firebase-admin/firestore";
import { ProbeError, RateLimitError } from "../src/probeContract.mjs";
import { reserveRateBudget } from "../src/infrastructure/firebase/rateLimits.mjs";

const uid = "example/user-a";
const uidSubject = `uid_${createHash("sha256").update(uid).digest("hex")}`;
const company = "companies/example-company";

const companyRef = {
  collection: (collection) => ({ doc: (id) => `${company}/${collection}/${id}` })
};

function counterPath(group, window, startMs, subject) {
  return `${company}/workReportRateLimits/${group}_${window}_${startMs}_${subject}`;
}

function counter(count, windowEndMs) {
  return { count, windowEndMs, expiresAt: Timestamp.fromMillis(windowEndMs + 172_800_000) };
}

function reservationInput(stored = new Map()) {
  const readBatches = [];
  const writes = new Map();
  return {
    readBatches,
    writes,
    tx: {
      async getAll(...paths) {
        readBatches.push(paths);
        return paths.map((path) => ({ exists: stored.has(path), data: () => stored.get(path) }));
      },
      set(path, document) {
        writes.set(path, document);
      }
    }
  };
}

function rejectsWithRetryAfter(retryAfterSeconds) {
  return (error) => {
    assert.ok(error instanceof RateLimitError);
    assert.equal(error.status, 429);
    assert.equal(error.code, "rate_limited");
    assert.equal(error.retryAfterSeconds, retryAfterSeconds);
    return true;
  };
}

test("reserves both read scopes in a single batch with fixed window expiration", async () => {
  const now = Date.parse("2026-11-25T13:05:34.567Z");
  const minuteStart = Date.parse("2026-11-25T13:05:00Z");
  const hourStart = Date.parse("2026-11-25T13:00:00Z");
  const uidMinute = counterPath("read", "minute", minuteStart, uidSubject);
  const companyMinute = counterPath("read", "minute", minuteStart, "company");
  const uidHour = counterPath("read", "hour", hourStart, uidSubject);
  const companyHour = counterPath("read", "hour", hourStart, "company");
  const fixture = reservationInput(new Map([
    [uidMinute, counter(59, minuteStart + 60_000)],
    [companyHour, counter(1199, hourStart + 3_600_000)]
  ]));

  await reserveRateBudget(fixture.tx, companyRef, uid, "read", now);

  assert.equal(fixture.readBatches.length, 1);
  assert.deepEqual(new Set(fixture.readBatches[0]), new Set([uidMinute, companyMinute, uidHour, companyHour]));
  assert.deepEqual(fixture.writes, new Map([
    [uidMinute, counter(60, minuteStart + 60_000)],
    [companyMinute, counter(1, minuteStart + 60_000)],
    [uidHour, counter(1, hourStart + 3_600_000)],
    [companyHour, counter(1200, hourStart + 3_600_000)]
  ]));
});

test("all approved scopes deny a reservation at their limit", async (t) => {
  const start = Date.parse("2026-11-25T00:00:00Z");
  const cases = [
    ["read", "minute", 60_000, 60, 120],
    ["read", "hour", 3_600_000, 600, 1200],
    ["submit", "minute", 60_000, 10, 20],
    ["submit", "hour", 3_600_000, 60, 120],
    ["create", "day", 86_400_000, 20, 40]
  ];
  for (const [group, window, duration, uidLimit, companyLimit] of cases) {
    await t.test(`${group} ${window}`, async () => {
      for (const [subject, limit] of [[uidSubject, uidLimit], ["company", companyLimit]]) {
        const path = counterPath(group, window, start, subject);
        const fixture = reservationInput(new Map([[path, counter(limit, start + duration)]]));
        await assert.rejects(reserveRateBudget(fixture.tx, companyRef, uid, group, start),
          rejectsWithRetryAfter(duration / 1000));
        assert.equal(fixture.writes.size, 0);
      }
    });
  }
});

test("denial waits until the latest exhausted window ends and rounds up", async () => {
  const start = Date.parse("2026-11-25T00:00:00Z");
  const fixture = reservationInput(new Map([
    [counterPath("submit", "minute", start, uidSubject), counter(10, start + 60_000)],
    [counterPath("submit", "hour", start, "company"), counter(120, start + 3_600_000)]
  ]));

  await assert.rejects(reserveRateBudget(fixture.tx, companyRef, uid, "submit", start + 59_999),
    rejectsWithRetryAfter(3_541));
  assert.equal(fixture.writes.size, 0);
});

test("the UTC boundary selects fresh windows while previous counters still exist", async () => {
  const midnight = Date.parse("2026-11-25T00:00:00Z");
  const durations = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };
  const previous = new Map([
    [counterPath("submit", "minute", midnight - durations.minute, uidSubject), counter(10, midnight)],
    [counterPath("submit", "hour", midnight - durations.hour, "company"), counter(120, midnight)],
    [counterPath("create", "day", midnight - durations.day, "company"), counter(40, midnight)]
  ]);
  for (const [group, windows] of [["submit", ["minute", "hour"]], ["create", ["day"]]]) {
    const before = reservationInput(previous);
    await assert.rejects(reserveRateBudget(before.tx, companyRef, uid, group, midnight - 1),
      rejectsWithRetryAfter(1));
    assert.equal(before.writes.size, 0);

    const after = reservationInput(previous);
    await reserveRateBudget(after.tx, companyRef, uid, group, midnight);
    const expected = new Map();
    for (const window of windows) {
      for (const subject of [uidSubject, "company"]) {
        expected.set(counterPath(group, window, midnight, subject), counter(1, midnight + durations[window]));
      }
    }
    assert.equal(after.readBatches.length, 1);
    assert.deepEqual(new Set(after.readBatches[0]), new Set(expected.keys()));
    assert.deepEqual(after.writes, expected);
  }
});

test("malformed persisted counters fail closed before any reservation", async () => {
  const start = Date.parse("2026-11-25T00:00:00Z");
  const validMinute = counter(1, start + 60_000);
  const invalidMinutes = [
    {},
    { ...validMinute, count: "1" },
    { ...validMinute, count: 1.5 },
    { ...validMinute, count: 0 },
    { ...validMinute, count: 61 },
    { ...validMinute, windowEndMs: start + 59_999 },
    { ...validMinute, expiresAt: validMinute.expiresAt.toMillis() },
    { ...validMinute, expiresAt: new Timestamp(validMinute.expiresAt.seconds, 1_000) },
    { ...validMinute, unexpected: true }
  ];

  for (const malformed of invalidMinutes) {
    const fixture = reservationInput(new Map([
      [counterPath("read", "minute", start, uidSubject), malformed],
      [counterPath("read", "hour", start, "company"), counter(1200, start + 3_600_000)]
    ]));
    await assert.rejects(reserveRateBudget(fixture.tx, companyRef, uid, "read", start), (error) => {
      assert.ok(error instanceof ProbeError);
      assert.equal(error.status, 503);
      assert.equal(error.code, "service_unavailable");
      return true;
    });
    assert.equal(fixture.writes.size, 0);
  }
});
