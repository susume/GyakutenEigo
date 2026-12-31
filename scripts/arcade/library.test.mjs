import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  missions,
  badges,
  completed,
  recordAnswer,
} from "../../apps/web/public/arcade/library.js";
import { games } from "../../apps/web/public/arcade/games.js";
import { readFile } from "node:fs/promises";
const sample = () => ({ attempts: 0, correct: 0, streaks: [0, 0], tickets: 0 });
test("stable slots, on-demand modules, teacher and server IDs", async () => {
  assert.deepEqual(
    catalog.map((g) => g.id),
    ["keep", "reef", "tiles", "race", "trail", "island"],
  );
  assert.equal(missions.length, 10);
  const read = (path) =>
    readFile(new URL("../../apps/" + path, import.meta.url), "utf8");
  const worker = await read("web/public/arcade/sw.js");
  const server = await read("server/src/arcade.ts");
  const teacher = await read(
    "web/src/features/quizstrike/teacher/ArcadePanel.tsx",
  );
  for (const [i, g] of catalog.entries()) {
    const mod = await import("../../apps/web/public/arcade/" + g.id + ".js");
    assert.equal(mod[g.id].title, g.title);
    if (i < 3) assert.equal(games[i], mod[g.id]);
    assert.ok(worker.includes('"' + g.id + '"'));
  }
  for (const m of missions) {
    assert.ok(server.includes(m.id + ":") && teacher.includes(m.id + ":"));
    assert.equal(new URL(m.url).protocol, "https:");
    assert.ok(!worker.includes(m.url));
  }
});
test("practice and optional missions share mastery but only mission answers earn unlock progress", () => {
  const s = sample(),
    q = { progress: 0 },
    unit = { minCorrect: 5, goal: 100 };
  recordAnswer(s, 1, false, q);
  assert.equal(q.progress, 0);
  recordAnswer(s, 0, true);
  for (let i of [0, 1, 1]) recordAnswer(s, i, true, q);
  assert.equal(q.progress, 3);
  assert.deepEqual(s.streaks, [2, 2]);
  assert.equal(completed(unit, s), false);
  recordAnswer(s, 0, true, q);
  assert.equal(q.progress, 3);
  assert.equal(s.tickets, 10);
  assert.equal(completed(unit, s), true);
  assert.ok(badges(s).includes("Five in a row"));
  recordAnswer(s, 1, false);
  assert.equal(s.run, 0);
  assert.equal(s.bestRun, 5);
  assert.equal(completed(unit, s), false);
});
