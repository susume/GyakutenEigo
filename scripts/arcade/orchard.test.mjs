import assert from "node:assert/strict";
import test from "node:test";
import { fort } from "../../apps/web/public/arcade/fort.js";
import {
  buildable,
  ground,
  flight,
  health,
  waveCount,
  plan,
  reach,
  period,
  prepTime,
} from "../../apps/web/public/arcade/orchard-rules.js";
const api = { hit() {}, sound() {}, burst() {} };
function play(w, ...inputs) {
  for (const k of inputs) fort.action(w, k, api);
}
function finishWave(w) {
  for (let i = 0; i < 5400 && w.live && !w.over; i++) fort.tick(w, api, 1 / 90);
  assert.ok(w.over || !w.live);
}
test("Touch previews cost nothing, branch locks and sales use actual spend", () => {
  const w = fort.start();
  play(w, "Digit1");
  assert.ok(fort.hover(w, [285, 218], "touch"));
  assert.equal(w.gold, 125);
  assert.ok(!JSON.stringify(w).includes("cursor"));
  play(w, "Enter", "KeyB");
  const t = w.guns[0];
  assert.equal(t.branch, 1);
  assert.equal(w.gold, 32);
  assert.ok(reach(t) > reach({ ...t, branch: 0 }));
  assert.ok(period(t) > period({ ...t, branch: 0 }));
  w.gold = 100;
  play(w, "KeyB");
  assert.equal(w.gold, 100);
  play(w, "KeyU", "KeyX");
  assert.equal(w.gold, 30 + Math.floor(163 * 0.7));
});
test("Manual first start, perfect pay, pausable countdown and single rush payment", () => {
  const w = fort.start();
  play(w, "Digit1", [285, 218], "KeyU");
  fort.tick(w, api, 30);
  assert.equal(w.live, false);
  play(w, "Space", "Space");
  finishWave(w);
  assert.equal(w.hp, 12);
  assert.equal(w.gold, 32 + 8 + 42 + 6);
  assert.equal(w.fast, false);
  assert.equal(w.timer, prepTime);
  w.gate = { timed: true };
  fort.tick(w, api, 4);
  assert.equal(w.timer, prepTime);
  w.gate = null;
  const late = structuredClone(w);
  play(w, "Space", "Space");
  assert.equal(w.gold, 96);
  fort.tick(late, api, prepTime);
  assert.equal(late.gold, 88);
  assert.equal(late.live, true);
});
test("Flyers skip the bends, ignore ground splash and cost two hearts", () => {
  const w = fort.start();
  assert.ok(flight.length < ground.length);
  play(w, "Digit3", [285, 218], "Space");
  w.left = 0;
  const u = { kind: 5, d: 302, hp: 20, max: 20 };
  w.units.push(u);
  fort.tick(w, api, 0.01);
  assert.equal(u.hp, 20);
  assert.equal(w.lasers.length, 0);
  u.d = flight.length - 1;
  fort.tick(w, api, 0.02);
  assert.equal(w.hp, 10);
  assert.equal(w.perfect, 0);
  assert.equal(w.gold, 50 + 42);
});
test("Sniper strips shields, stuns and resumes legacy saves without saving projectiles", () => {
  const w = fort.start();
  w.guns[2] = { kind: 3, paid: 133, branch: 1, lv: 2, cd: 0 };
  w.units.push({ kind: 6, d: 300, hp: 90, max: 90, shield: 80 });
  w.live = true;
  w.left = 0;
  w.lasers = [{}];
  fort.restore(w);
  fort.tick(w, api, 0.01);
  assert.deepEqual(w.guns[2].pos, [282, 210]);
  assert.equal(w.units[0].shield, 0);
  assert.ok(w.units[0].stun > 0);
  assert.ok(w.units[0].hp < 90);
  assert.ok(w.lasers.length);
  assert.equal(JSON.parse(JSON.stringify(w)).lasers, undefined);
});
test("Support aim picks a healer and Weaken helps Zap penetrate armour", () => {
  const w = fort.start();
  w.gold = 300;
  play(
    w,
    "Digit2",
    [282, 210],
    "KeyB",
    "KeyT",
    "KeyT",
    "KeyT",
    "Digit1",
    [285, 153],
    "Space",
  );
  w.left = 0;
  const armour = { kind: 2, d: 309, hp: 100, max: 100 },
    medic = { kind: 4, d: 285, hp: 80, max: 80, pulse: 1 };
  w.units = [armour, medic];
  fort.tick(w, api, 0.01);
  assert.ok(medic.mark > 0);
  assert.equal(armour.hp, 99);
  w.units = [armour];
  w.guns[0].cd = w.guns[1].cd = 0;
  fort.tick(w, api, 0.01);
  assert.ok(armour.mark > 0);
  assert.ok(armour.hp <= 84);
});
test("Classic can be won from starting funds, Endless continues with rising health", () => {
  for (const mode of [0, 2]) {
    const w = fort.start();
    w.mode = mode;
    const moves = [
      ["Digit1", [285, 218]],
      ["Digit3", [285, 153]],
      ["Digit4", [475, 220]],
      [[285, 218], "KeyU"],
      ["Digit2", [112, 202]],
      [[112, 202], "KeyU"],
      [[475, 220], "KeyB"],
      [[285, 153], "KeyB"],
      [[285, 218], "KeyU"],
      [[112, 202], "KeyU"],
      [[285, 218], "KeyU"],
      [[475, 220], "KeyU"],
      [[112, 202], "KeyU"],
      [[475, 220], "KeyU"],
    ];
    for (let wave = 1; wave <= 12; wave++) {
      assert.equal(w.wave, wave);
      while (moves.length) {
        const before = w.gold;
        play(w, ...moves[0]);
        if (before === w.gold) break;
        moves.shift();
      }
      play(w, "Space");
      assert.equal(w.left, waveCount(w));
      finishWave(w);
      assert.ok(w.hp > 0);
    }
    if (!mode) assert.equal(w.over, "Orchard saved!");
    else {
      assert.equal(w.wave, 13);
      assert.ok(!w.over);
      assert.ok(health(w) > health({ wave: 12 }));
      assert.equal(plan(w), plan({ wave: 9 }));
    }
  }
  assert.ok(health({ wave: 1, mode: 1 }) > health({ wave: 1 }));
});
test("The return lane has room for towers on both banks and ends at the same gate as flyers", () => {
  const w = fort.start();
  assert.equal(fort.height, 684);
  assert.deepEqual(ground.at(-1), [1, 535]);
  assert.deepEqual(flight.at(-1), ground.at(-1));
  assert.ok(!buildable(w, 348, 535));
  assert.ok(!buildable(w, 650, 438));
  assert.ok(!buildable(w, 30, 463));
  play(w, "Digit1", [348, 445], "Digit2", [348, 605], "Space");
  assert.equal(w.gold, 25);
  w.left = 0;
  w.units = [{ kind: 0, hp: 48, max: 48, d: ground.length - 348 }];
  fort.tick(w, api, 0.01);
  assert.equal(w.lasers.length, 2);
});
test("Only old towers crossing the new bend move and keep their investments", () => {
  const w = fort.start();
  delete w.mapVersion;
  const gun = { kind: 1, lv: 3, paid: 173, branch: 1, priority: 2, cd: 0 };
  w.guns = { 0: { ...gun, pos: [651, 420] }, 1: { ...gun, pos: [570, 420] } };
  fort.restore(w);
  fort.restore(w);
  assert.deepEqual(w.guns[0], { ...gun, pos: [651, 610] });
  assert.deepEqual(w.guns[1], { ...gun, pos: [570, 420] });
  for (const g of Object.values(w.guns))
    assert.ok(buildable(fort.start(), ...g.pos));
});
