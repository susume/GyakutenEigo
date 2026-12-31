import test from "node:test";
import assert from "node:assert/strict";
import { race } from "../../apps/web/public/arcade/race.js";
import { trail, platforms } from "../../apps/web/public/arcade/trail.js";
import { island } from "../../apps/web/public/arcade/island.js";

test("three full circuits, finite turbo, saved records and course rollover", () => {
  let w = race.start();
  for (let i = 0; i < 3; i++) {
    assert.equal(w.track, i);
    const initialCharge = w.charge;
    assert.ok(initialCharge >= 1);
    race.step(w, new Set(), new Set(["Space"]), 1 / 120);
    assert.equal(w.charge, initialCharge - 1);
    for (let frame = 0; frame < 20000 && !race.finished(w); frame++) {
      const keys = new Set(
        w.x > 0.05 ? ["ArrowLeft"] : w.x < -0.05 ? ["ArrowRight"] : [],
      );
      race.step(w, keys, new Set(), 1 / 120);
      if (frame === 600) w = JSON.parse(JSON.stringify(w));
    }
    assert.ok(race.finished(w));
    assert.ok(w.best[i] > 0);
    race.next(w);
  }
  assert.equal(w.track, 0);
  assert.ok(w.best.every(Boolean));
});

test("each Sky Post course can be completed with ordinary running and jumps", () => {
  const w = trail.start();
  for (let i = 0; i < 5; i++) {
    const map = platforms(i);
    for (let frame = 0; frame < 10000 && !w.cleared; frame++) {
      const index = map.findLastIndex((p) => p.x <= w.x);
      const p = map[index];
      const jump =
        w.ground &&
        ((p.enemy && w.x < p.x + 60) ||
          (p.x + p.width - w.x < 95 && index < 12));
      trail.step(
        w,
        new Set(["ArrowRight"]),
        new Set(jump ? ["Space"] : []),
        1 / 120,
      );
    }
    assert.ok(w.cleared, "stage " + i);
    trail.next(w);
  }
  assert.equal(w.level, 0);
  assert.ok(w.stars > 0);
});

test("mining, crafting and rotation preserve the saved island and consume inventory", () => {
  const w = island.start();
  assert.equal(island.tool(w, "KeyC"), false);
  const before = structuredClone(w.maps);
  island.tool(w, "KeyB");
  assert.equal(island.place(w, 400, 280), true);
  assert.equal(w.stock[0], 7);
  island.tool(w, "KeyM");
  assert.equal(island.place(w, 400, 263), true);
  assert.deepEqual(w.maps, before);
  w.stock[4] = 1;
  assert.equal(island.tool(w, "KeyC"), true);
  assert.equal(w.stock[2], 2);
  assert.equal(w.stock[4], 0);
  assert.equal(w.stock[5], 1);
  for (let i = 0; i < 4; i++) island.tool(w, "KeyQ");
  assert.equal(w.angle, 0);
  assert.ok(JSON.stringify(w).length < 8000);
});
