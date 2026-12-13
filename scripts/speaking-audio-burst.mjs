import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import express from "express";
import { createSpeakingProviders } from "../apps/server/dist/speakingProviders.js";
import { registerSpeakingRoutes } from "../apps/server/dist/routes/speakingRoutes.js";
import { createSpeakingProviderWorkload } from "../apps/server/dist/speakingWorkload.js";

// Loopback only. Exercise the raw audio HTTP route and both provider queues
// without credentials, real recordings, a database or external AI calls.
const count = 40;
const audio = Buffer.alloc(96 * 1024);
const delay = Number(process.argv[2] ?? 1000);
const streamed = process.argv.includes("--stream");
assert(Number.isInteger(delay) && delay >= 0 && delay <= 10000);
const app = express();
app.use(express.json());
const workload = createSpeakingProviderWorkload();
const providers = createSpeakingProviders({ NODE_ENV: "test", SPEAKING_MOCK_MODE: "true" });
registerSpeakingRoutes(app, {
  environment: "test",
  requireTeacher(req, _res, next) { req.user = { id: "owner", role: "teacher" }; next(); },
  now: () => new Date().toISOString(), id: randomUUID, providers, workload,
  transcriber: { async transcribe(input) {
    assert.equal(input.audio.length, audio.length);
    await sleep(delay);
    return { text: "Could I try a blue shirt?", confidence: 1 };
  } },
  conversationProvider: { async respond() { await sleep(delay); return "What size do you need?"; } }
});
const server = app.listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const post = async (path, body, token, requestId) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/speaking/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": Buffer.isBuffer(body) ? "audio/webm" : "application/json",
      ...(token && { "X-Speaking-Token": token }),
      ...(requestId && { "X-Speaking-Turn-Id": requestId })
    },
    body: Buffer.isBuffer(body) ? (streamed ? new Blob([body]).stream() : body) : JSON.stringify(body ?? {}),
    duplex: "half"
  });
  const result = await response.json();
  if (!requestId) assert(response.ok, JSON.stringify(result));
  return result;
};
try {
  const { activity } = await post("activities", {
    title: "Shopping", scenario: "Buy a shirt.", aiRole: "Shop assistant", studentRole: "Customer",
    level: "elementary", difficulty: "normal", nativeLanguage: "ja", durationSeconds: 180,
    identifierMode: "nickname", targetExpressions: [], rubric: [
      { id: "communication", name: "Communication", description: "Ask for a shirt.", enabled: true }
    ]
  });
  const { session } = await post(`activities/${activity.id}/sessions`);
  const path = `sessions/${session.id}`;
  await post(path + "/start-session");
  const students = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const { token, participant } = await post("join", { code: session.joinCode, identifier: "Student " + index });
    await post(path + "/start", {}, token);
    return { token, participant, requestId: randomUUID() };
  }));
  const submit = student => post(path + "/turn", audio, student.token, student.requestId);
  const start = performance.now();
  const results = await Promise.all(students.map(async student => {
    const result = await submit(student);
    if (result.aiTurn) {
      assert.equal(result.aiTurn.participantId, student.participant.id);
      assert.equal(result.studentTurn.participantId, student.participant.id);
    }
    return { student, result, ms: Math.round(performance.now() - start) };
  }));
  const accepted = results.filter(r => r.result.aiTurn).sort((a, b) => a.ms - b.ms);
  const failures = results.filter(r => !r.result.aiTurn).reduce((totals, { result }) => {
    const code = result.code ?? "other";
    totals[code] = (totals[code] ?? 0) + 1;
    return totals;
  }, {});
  const metrics = workload.snapshot();
  for (const { student, result } of accepted.slice(0, 3)) {
    const replay = await submit(student);
    assert.equal(replay.aiTurn.id, result.aiTurn.id);
    assert.equal(replay.studentTurn.id, result.studentTurn.id);
  }
  assert.equal(workload.snapshot().completed, metrics.completed);
  const diagnostics = await fetch(`http://127.0.0.1:${server.address().port}/api/speaking/diagnostics/workload`);
  const { metrics: { uploads } } = await diagnostics.json();
  assert.equal(uploads.count, 0);
  assert.equal(uploads.bytes, 0);
  assert.ok(uploads.peakBytes <= uploads.maxBytes);
  console.log(JSON.stringify({ count, streamed, simulatedMsPerStage: delay, replies: accepted.length, failures,
    firstMs: accepted[0]?.ms, medianMs: accepted[Math.ceil(accepted.length * .5) - 1]?.ms,
    p95Ms: accepted[Math.ceil(accepted.length * .95) - 1]?.ms, peakActive: metrics.peakActive,
    peakQueued: metrics.peakQueueDepth, queueTimeouts: metrics.timeouts, providerCalls: metrics.completed }));
  if (accepted.length !== count) process.exitCode = 1;
} finally {
  app.emit("speaking:shutdown");
  server.close();
}
