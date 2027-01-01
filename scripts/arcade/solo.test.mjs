import test from "node:test";
import assert from "node:assert/strict";
import { grove, jet } from "../../apps/web/public/arcade/combat.js";
import { prism, clear } from "../../apps/web/public/arcade/prism.js";
import { fort } from "../../apps/web/public/arcade/fort.js";
import { bistro } from "../../apps/web/public/arcade/bistro.js";
const api = {
  pace: 2,
  target: null,
  held: new Set(),
  sound() {},
  burst() {},
  hit() {},
};
function reward(game, w) {
  assert.ok(w.gate);
  const saved = JSON.parse(JSON.stringify(w));
  game.reward(saved, 0, saved.gate.bonus, api.pace);
  saved.gate = null;
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved);
  return saved;
}
for (const game of [grove, jet])
  test(
    game.title + " awards a power after surviving a wave even without loot",
    () => {
      const w = game.start();
      w.born = 12;
      game.tick(w, api, 1 / 90);
      const next = reward(game, w);
      assert.equal(next.level, 2);
      assert.equal(
        next.skills.reduce((a, b) => a + b),
        1,
      );
    },
  );
test("Defend a wave and claim gold without a streak", () => {
  const w = fort.start();
  for (const input of ["Digit1", [282, 210], "Digit2", "Space"])
    fort.action(w, input, api);
  for (let i = 0; i < 90 * 45 && !w.gate && !w.over; i++)
    fort.tick(w, api, 1 / 90);
  const next = reward(fort, w);
  assert.equal(next.gold, w.gold + 75);
  assert.equal(next.wave, 2);
});
test("Serve five orders and unlock a third recipe", () => {
  const w = bistro.start();
  w.stock = [6, 6, 0, 0];
  for (let i = 0; i < 5; i++)
    bistro.action(w, [w.clients[w.selected].order[0] * 180 + 90, 360], api);
  const next = reward(bistro, w);
  assert.equal(next.menu, 3);
  assert.equal(next.day, 2);
});
test("Gems only join across shared edges", () => {
  const board = Array(112).fill(0);
  board.fill(1, 6, 10);
  assert.equal(clear(board).length, 0);
  board.fill(1, 4, 6);
  assert.equal(clear(board).length, 4);
});
test("Six drops unlock shatter on balanced pace", () => {
  const w = prism.start();
  for (let i = 0; i < 6; i++) {
    w.board.fill(0);
    prism.action(w, "Space", api);
  }
  assert.equal(reward(prism, w).board.length, 112);
});
