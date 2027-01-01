import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  emptyGames,
  resumeWorld,
  badges,
  completed,
  recordAnswer,
} from "../../apps/web/public/arcade/library.js";

import { readFile } from "node:fs/promises";
const sample = () => ({ attempts: 0, correct: 0, streaks: [0, 0], tickets: 0 });
test("stable slots, on-demand modules, teacher and server IDs", async () => {
  assert.deepEqual(
    catalog.map((g) => g.id),
    ["grove", "fort", "bistro", "prism", "jet"],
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
    assert.equal(g.slot, i + 6);
    assert.ok(server.includes(g.id));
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
test("Newer worlds keep all five games in their original slots", () => {
  const state = { games: emptyGames(), played: 1 };
  const world = {
    played: 2,
    games: Array.from({ length: 11 }, (_, score) => ({ score })),
  };
  assert.ok(resumeWorld(state, world));
  assert.deepEqual(state.games.slice(0, 6), Array(6).fill(null));
  assert.deepEqual(state.games.slice(6), world.games.slice(6));
  assert.equal(resumeWorld(state, world), false);
});
test("Retired games are not offered offline", async () => {
  const sw = await readFile(
    new URL("../../apps/web/public/arcade/sw.js", import.meta.url),
    "utf8",
  );
  for (const id of ["keep", "reef", "tiles", "race", "trail", "island"])
    assert.ok(!sw.includes('"' + id + '"'));
});
