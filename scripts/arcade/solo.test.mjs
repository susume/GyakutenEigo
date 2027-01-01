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
  for (const input of ["Digit1", [282, 210], "Digit2", [100, 200], "Space"])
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
  const board = Array(150).fill(0);
  board.fill(1, 8, 12);
  assert.equal(clear(board).length, 0);
  board.fill(1, 6, 8);
  assert.equal(clear(board).length, 4);
});
test("Six drops unlock shatter on balanced pace", () => {
  const w = prism.start();
  for (let i = 0; i < 6; i++) {
    w.board.fill(0);
    prism.action(w, "Space", api);
  }
  assert.equal(reward(prism, w).board.length, 150);
});
test("Free placement, range upgrades, collisions, sale and original tower positions", () => {
  const w = fort.start(),
    act = (k) => fort.action(w, k, api);
  act("Digit1");
  for (const p of [
    [202, 201],
    [350, 335],
    [4, 120],
    [300, 15],
    [704, 356],
  ])
    act(p);
  assert.equal(w.gold, 125);
  act([273, 251]);
  assert.deepEqual(w.guns[0].pos, [273, 251]);
  act("Digit2");
  act([309, 251]);
  assert.equal(w.gold, 80);
  act([273, 251]);
  act("KeyU");
  assert.equal(w.guns[0].lv, 2);
  assert.equal(w.gold, 32);
  act("KeyX");
  assert.equal(w.gold, 97);
  assert.deepEqual(w.guns, {});
  w.guns[5] = { kind: 2, lv: 1, paid: 75, cd: 0, angle: 0 };
  act([475, 339]);
  act("KeyU");
  assert.equal(w.guns[5].lv, 2);
});
test("Original stacks shift one row down and one column right, once", () => {
  const w = prism.start();
  w.x = 3;
  w.y = 0;
  w.board = Array(112).fill(0);
  w.board[111] = 5;
  w.score = 500;
  prism.restore(w);
  prism.restore(w);
  assert.equal(w.board[148], 5);
  assert.equal(w.score, 500);
  assert.equal(w.x, 4);
  assert.equal(w.y, 1);
});
test("New runs use only pairs in three colours and grant time to plan", () => {
  const w = prism.start();
  for (let i = 0; i < 30; i++) {
    assert.equal(w.p.length, 2);
    assert.ok(w.p.every((p) => p[2] >= 1 && p[2] <= 3));
    prism.tick(w, api, 0.9);
    assert.equal(w.y, 0);
    w.board.fill(0);
    prism.action(w, "Space", api);
    w.gate = null;
  }
});
for (const game of [jet, grove]) {
  test(
    game.title + " saves two distinct alternatives and a keep option",
    () => {
      for (let weapon = 0; weapon < 5; weapon++) {
        const w = game.start();
        w.weapon = weapon;
        w.xp = 4;
        w.spawn = 0;
        game.tick(w, api, 1 / 90);
        assert.equal(new Set(w.offer.map((x) => x.weapon)).size, 3);
        assert.equal(w.offer[2].weapon, weapon);
        assert.ok(
          w.shots.length > 0 && w.shots.every((x) => x.type === weapon),
        );
        assert.equal(reward(game, w).weapon, w.offer[0].weapon);
        game.reward(w, 2);
        assert.equal(w.weapon, weapon);
      }
      const old = game.start();
      delete old.weapon;
      old.offer = [1, 2, 3];
      game.reward(old, 0);
      assert.equal(old.skills[1], 1);
    },
  );
  test(
    game.title + " raises enemy health and XP cost beyond level seven",
    () => {
      const health = [];
      for (const level of [1, 8, 12]) {
        const w = game.start();
        w.level = level;
        w.spawn = 0;
        w.xp = 20;
        game.tick(w, api, 1 / 90);
        health.push(w.enemies[0].hp);
        assert.equal(!!w.gate, level <= 8);
      }
      assert.ok(health[2] > health[1] && health[1] > health[0]);
    },
  );
}
for (const game of [jet, grove])
  test(
    game.title + " refreshes old weapon names without rerolling saved choices",
    () => {
      const w = game.start();
      w.gate = { earned: true, options: [] };
      w.offer = [
        { weapon: 2, perk: 0 },
        { weapon: 3, perk: 1 },
        { weapon: 0, perk: 2 },
      ];
      game.restore(w);
      assert.deepEqual(
        w.gate.options.map((x) => x[0]),
        ["Homing Missiles", "Dark Energy", "Keep Laser"],
      );
      game.reward(w, 1);
      assert.equal(w.weapon, 3);
      assert.equal(w.skills[1], 1);
    },
  );
