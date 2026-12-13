import assert from "node:assert/strict";
import test from "node:test";
import { SpeakingUploadBudget, consumeSpeakingRateLimit } from "./speakingAdmission.js";

test("speaking admission allows a normal 40-student burst and reports remaining capacity", () => {
  const windows = new Map<string, { startedAtMs: number; count: number }>();
  const decisions = Array.from({ length: 40 }, () => consumeSpeakingRateLimit(windows, "join-valid:classroom", 60, 60_000, 10_000));
  assert.ok(decisions.every((decision) => decision.allowed));
  assert.equal(decisions.at(-1)?.remaining, 20);
  assert.equal(windows.get("join-valid:classroom")?.count, 40);
});

test("speaking admission rejects invalid-code abuse with a retry window", () => {
  const windows = new Map<string, { startedAtMs: number; count: number }>();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(consumeSpeakingRateLimit(windows, "join-invalid:127.0.0.1", 10, 60_000, 20_000).allowed, true);
  }
  const rejected = consumeSpeakingRateLimit(windows, "join-invalid:127.0.0.1", 10, 60_000, 20_500);
  assert.equal(rejected.allowed, false);
  assert.ok(rejected.retryAfterSeconds >= 59);
  assert.equal(rejected.remaining, 0);
  assert.equal(consumeSpeakingRateLimit(windows, "join-invalid:127.0.0.1", 10, 60_000, 80_001).allowed, true);
});

test("recordings share a byte budget and release it exactly once", () => {
  const budget = new SpeakingUploadBudget(60, 4_096);
  const small = Array.from({ length: 40 }, () => budget.reserve(256, false));
  assert.ok(small.every(Boolean));
  assert.equal(budget.snapshot().count, 40);
  for (const slot of small) { slot?.release(); slot?.release(); }
  assert.equal(budget.snapshot().bytes, 0);
  assert.equal(budget.snapshot().count, 0);
  const large = Array.from({ length: 16 }, (_, i) => budget.reserve(i % 2 ? NaN : 1, i % 2 === 0));
  assert.ok(large.every(Boolean));
  assert.equal(budget.reserve(1, false), undefined);
  assert.equal(budget.snapshot().bytes, 16 * 4_096);
  large[0]?.release();
  assert.ok(budget.reserve(4_096, false));
  const limited = new SpeakingUploadBudget(1, 4_096);
  assert.ok(limited.reserve(1, false));
  assert.equal(limited.reserve(1, false), undefined);
});

test("streamed recordings cannot grow beyond the recording or aggregate limit", () => {
  const budget = new SpeakingUploadBudget(60, 1024);
  const slots = Array.from({ length: 40 }, () => budget.reserve(0, false)!);
  for (const slot of slots) assert.ok(slot.grow(400));
  assert.equal(slots[0]!.grow(385), false);
  assert.ok(slots[0]!.grow(384));
  slots[1]!.release();
  assert.equal(slots[0]!.grow(241), false);
  assert.ok(slots[0]!.grow(240));
  for (const slot of slots) slot.release();
  assert.equal(budget.snapshot().bytes, 0);
});
