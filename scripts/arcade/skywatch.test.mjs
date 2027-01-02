import test from "node:test";
import assert from "node:assert/strict";
import { jet, skyHealth } from "../../apps/web/public/arcade/combat.js";
const api = { held: new Set(), burst() {}, hit() {}, sound() {} };
const tick = (w) => jet.tick(w, api, 1 / 90);
function winBoss(extra = {}) {
  const w = Object.assign(
    jet.start(),
    {
      level: 4,
      xp: 1,
      lives: 1,
      hp: 1,
      round: 3,
      born: 19,
      spawn: 5,
      hazards: [{ x: 320, y: 230, vx: 0, vy: 130 }],
      enemies: [{ kind: 3, x: 360, y: 110, fire: 2, phase: 0, hp: 0, max: 30 }],
    },
    extra,
  );
  tick(w);
  return w;
}
function collect(w) {
  for (let i = 0; i < 330 && w.cargo; i++) tick(w);
  assert.equal(w.cargo, undefined);
}
test("Skywatch keeps direct hits effective even with all five guns", () => {
  const w = jet.start();
  Object.assign(w, {
    loadout: [0, 1, 2, 3, 4],
    spawn: 100,
    shots: [{ type: 0, x: 360, y: 180, vx: 0, vy: 0 }],
    enemies: [{ kind: 0, x: 360, y: 180, hp: 2, max: 2, fire: 5, phase: 0 }],
  });
  tick(w);
  assert.equal(w.enemies[0].hp, 1);
});
test("HP rises gradually with caps for each aircraft and flagship", () => {
  for (const [kind, cap] of [3, 2, 8, 72].entries()) {
    let prev = 0;
    for (let r = 1; r <= 100; r++) {
      const hp = skyHealth(kind, r, 2 * r);
      assert.ok(hp >= prev && hp <= cap);
      prev = hp;
    }
    assert.equal(prev, cap);
  }
  assert.equal(skyHealth(0, 3, 5), 1);
  assert.equal(skyHealth(2, 6, 9), 4);
  assert.equal(skyHealth(3, 6, 9), 40);
});
test("Existing flights retain partial damage on the lower HP curve", () => {
  const w = jet.start();
  Object.assign(w, {
    level: 9,
    round: 6,
    enemies: [
      { kind: 2, hp: 6.5, max: 13 },
      { kind: 3, hp: 41.5, max: 83 },
    ],
  });
  jet.restore(w);
  jet.restore(w);
  assert.deepEqual(
    w.enemies.map((e) => [e.hp, e.max]),
    [
      [2, 4],
      [20, 40],
    ],
  );
});
test("Last-life flagship loot survives a reload, awards once and precedes the quiz", () => {
  const w = winBoss();
  assert.deepEqual(
    w.cargo.map((x) => x.kind),
    ["weapon", "weapon", "life", "repair", "level"],
  );
  assert.equal(w.hazards.length, 0);
  assert.equal(w.xp, 6);
  assert.ok(!w.gate);
  const ids = w.cargo.slice(0, 2).map((item) => item.weapon);
  assert.notEqual(ids[0], ids[1]);
  for (let i = 0; i < 100; i++) tick(w);
  const save = JSON.parse(JSON.stringify(w));
  jet.restore(save);
  assert.deepEqual(save.cargo, w.cargo);
  collect(save);
  assert.equal(save.level, 5);
  assert.ok(save.gate.levelQuiz);
  assert.equal(save.xp, 6);
  assert.equal(save.lives, 2);
  assert.equal(save.hp, 2);
  for (const id of ids) {
    assert.ok(save.loadout.includes(id));
    assert.equal(save.ranks[id], id === 0 ? 2 : 1);
  }
  const done = structuredClone(save);
  tick(save);
  assert.deepEqual(save, done);
});
test("A full rack earns two upgrades, full health and lives yield a shield and points", () => {
  const w = winBoss({ loadout: [0, 1, 2, 3, 4], lives: 5, hp: 2 });
  const weapon = w.cargo[0].weapon;
  assert.deepEqual(
    w.cargo.map((x) => x.kind),
    ["weapon", "weapon", "shield", "points", "level"],
  );
  collect(w);
  assert.equal(w.ranks[weapon], 2);
  assert.equal(w.ranks.filter((n) => n === 2).length, 2);
  assert.equal(w.loadout.length, 5);
  assert.equal(w.lives, 5);
  assert.equal(w.score, 1500);
  assert.ok(w.shield > 5);
});
test("Saved mid-collection rewards cannot grant a duplicate weapon", () => {
  const w = winBoss();
  w.x = 100;
  w.y = 165;
  for (let i = 0; i < 85; i++) tick(w);
  assert.equal(w.cargo.length, 4);
  const first = w.weapon,
    rank = w.ranks[first],
    second = w.cargo[0].weapon;
  const saved = structuredClone(w);
  jet.restore(saved);
  collect(saved);
  assert.equal(saved.ranks[first], rank);
  assert.ok(saved.loadout.includes(second));
});
test("A bonus level stacks with a natural level across a saved quiz", () => {
  const w = winBoss({ xp: 7 });
  collect(w);
  assert.equal(w.level, 5);
  assert.equal(w.xp, 2);
  assert.equal(w.gate.options.length, 3);
  const saved = structuredClone(w);
  jet.restore(saved);
  jet.chooseWeapon(saved, 0);
  saved.gate = null;
  tick(saved);
  assert.equal(saved.level, 6);
  assert.equal(saved.xp, 2);
  assert.ok(saved.gate.levelQuiz);
  assert.equal(saved.gate.options.length, 3);
  jet.chooseWeapon(saved, 2);
  saved.gate = null;
  tick(saved);
  assert.equal(saved.level, 6);
  assert.ok(!saved.gate && !saved.bonusLevel);
});
test("Collecting the level token first waits for the other four pickups", () => {
  const w = winBoss({ level: 15, xp: 0 });
  w.x = 620;
  w.y = 165;
  for (let i = 0; i < 85; i++) tick(w);
  assert.ok(w.bonusLevel && !w.gate);
  assert.equal(w.cargo.length, 4);
  const saved = structuredClone(w);
  jet.restore(saved);
  collect(saved);
  assert.equal(saved.level, 16);
  assert.equal(saved.xp, 5);
  assert.ok(saved.gate.levelQuiz);
});
