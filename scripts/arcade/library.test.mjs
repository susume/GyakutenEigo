import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  refill,
  resumeWorld,
  badges,
  completed,
  recordAnswer,
} from "../../apps/web/public/arcade/library.js";
import { games } from "../../apps/web/public/arcade/games.js";
import { readFile } from "node:fs/promises";
const sample = () => ({ attempts: 0, correct: 0, streaks: [0, 0], tickets: 0 });
test("stable slots, on-demand modules, teacher and server IDs", async () => {
  assert.deepEqual(
    catalog.slice(0, 6).map((g) => g.id),
    ["keep", "reef", "tiles", "race", "trail", "island"],
  );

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
  for (const pace of ["intensive", "balanced", "relaxed"]) {
    assert.ok(server.includes(pace) && teacher.includes(pace));
  }
});
test("per-item mastery tracks the assignment pace and minimum", () => {
  const s = sample(),
    unit = { pace: "intensive", goal: 100, minCorrect: 7 };
  for (const i of [0, 1, 0, 1]) recordAnswer(s, i, true, unit);
  assert.equal(completed({ goal: 80 }, s), true);
  assert.equal(completed(unit, s), false);
  for (const i of [0, 1]) recordAnswer(s, i, true, unit);
  assert.equal(completed(unit, s), false);
  recordAnswer(s, 1, true, unit);
  assert.equal(completed(unit, s), true);
  assert.ok(badges(s, unit).includes("Unit mastered"));
  recordAnswer(s, 1, false, unit);
  assert.equal(completed(unit, s), false);
  assert.equal(s.run, 0);
  assert.deepEqual(s.streaks, [3, 0]);
  assert.equal(s.bestRun, 7);
});
test("six game economies scale with pace and apply bonuses once every three correct answers", async () => {
  for (const [pace, rewards, bonus] of [
    ["intensive", [1, 1, 3, 10, 10, 6], 1],
    ["balanced", [2, 2, 5, 20, 20, 12], 2],
    ["relaxed", [4, 4, 8, 40, 40, 24], 3],
  ]) {
    for (const [i, g] of catalog.slice(0, 6).entries()) {
      const mod = await import("../../apps/web/public/arcade/" + g.id + ".js");
      const w = mod[g.id].start(),
        s = sample();
      s.games = [];
      s.games[i] = w;
      const score = () =>
        [w.bows, w.lures, w.undos, w.charge, w.stars, w.stock?.[4]][i] || 0;
      const before = score();
      for (const j of [0, 1]) recordAnswer(s, j, true, { pace }, i);
      assert.equal(score(), before);
      recordAnswer(s, 0, true, { pace }, i);
      assert.equal(w.fuel, 3 * rewards[i]);
      assert.equal(score(), before + bonus);
      recordAnswer(s, 0, false, { pace }, i);
      assert.equal(w.fuel, 3 * rewards[i]);
    }
  }
});
test("existing tickets, saved answers and cross-unit progress stay distinct", () => {
  const state = { games: [{ fuel: 0 }], played: 1, reserve: 1, tickets: 1 };
  assert.ok(refill(state, {}, 0));
  assert.equal(state.games[0].fuel, 2);
  assert.ok(resumeWorld(state, { played: 2, games: [{ wave: 10, fuel: 44 }] }));
  assert.deepEqual(state.games[0], { wave: 10, fuel: 2 });
  state.games[0].fuel = 0;
  assert.ok(refill(state, {}, 0));
  assert.equal(state.games[0].fuel, 1);
  state.games[0].fuel = 0;
  assert.equal(refill(state, {}, 0), false);
});
