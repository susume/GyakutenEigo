import test from "node:test";
import assert from "node:assert/strict";
import { grove, jet } from "../../apps/web/public/arcade/combat.js";
import { prism, clear } from "../../apps/web/public/arcade/prism.js";
import { fort } from "../../apps/web/public/arcade/fort.js";
import { bistro } from "../../apps/web/public/arcade/bistro.js";
import { pond, lane } from "../../apps/web/public/arcade/pond.js";
const api = {
  target: null,
  held: new Set(),
  sound() {},
  burst() {},
  hit() {},
};
import {
  advanceQuizClock,
  canContinue,
  continueRun,
  chooseQuestion,
} from "../../apps/web/public/arcade/session.js";
for (const game of [prism, bistro, fort]) {
  test(
    game.title +
      " asks once per 45 active seconds, preserves time and pauses during a question",
    () => {
      const w = game.start();
      advanceQuizClock(game, w, 44.99);
      assert.ok(!w.gate);
      const saved = structuredClone(w);
      game.restore(saved);
      advanceQuizClock(game, saved, 0.01);
      assert.deepEqual(saved.gate, { timed: true, title: "English break" });
      advanceQuizClock(game, saved, 50);
      assert.equal(saved.quizSeconds, 0);
      game.restore(saved);
      assert.ok(saved.gate.timed);
      saved.gate = null;
      for (let i = 0; i < 45 * 60; i++) advanceQuizClock(game, saved, 1 / 60);
      assert.ok(saved.gate.timed);
    },
  );
}
for (const game of [grove, jet])
  test(game.title + " asks at level-up without quiz perks", () => {
    const w = game.start();
    w.born = 12;
    if (game === grove) {
      game.tick(w, api, 1 / 90);
      assert.equal(w.enemies[0].kind, 3);
      w.enemies[0].hp = 0;
    }
    game.tick(w, api, 1 / 90);
    assert.equal(w.level, 2);
    assert.ok(w.gate.levelQuiz);
    const { hp, score, shield, cool } = w;
    game.chooseWeapon(w, 0);
    assert.deepEqual(
      [w.hp, w.score, w.shield, w.cool],
      [hp, score, shield, cool],
    );
    assert.equal(
      w.skills.reduce((a, b) => a + b),
      0,
    );
    w.gate = null;
    advanceQuizClock(game, w, 100);
    assert.equal(w.gate, null);
  });
test("Defend a wave and advance without a quiz", () => {
  const w = fort.start();
  for (const input of ["Digit1", [282, 210], "Digit2", [100, 200], "Space"])
    fort.action(w, input, api);
  for (let i = 0; i < 90 * 45 && w.live && !w.gate && !w.over; i++)
    fort.tick(w, api, 1 / 90);
  assert.ok(!w.gate);
  assert.equal(w.wave, 2);
});
test("Serve five orders and unlock a third recipe", () => {
  const w = bistro.start();
  w.stock = [6, 6, 0, 0, 0, 0];
  for (let i = 0; i < 5; i++)
    bistro.action(w, [w.clients[w.selected].order[0] * 240 + 120, 370], api);
  assert.ok(!w.gate);
  assert.equal(w.menu, 3);
  assert.equal(w.day, 2);
});
test("Prism clears only complete rows and keeps gaps intact", () => {
  const board = Array(200).fill(0);
  board.fill(1, 170, 179);
  board[165] = 2;
  assert.deepEqual(clear(board), []);
  board.fill(2, 180, 190);
  board.fill(3, 190);
  assert.equal(clear(board).length, 20);
  assert.equal(board[185], 2);
  assert.equal(board[199], 0);
  assert.equal(board[198], 1);
});
test("Six drops trigger only the enemy hit", () => {
  const w = prism.start();
  for (let i = 0; i < 6; i++) {
    w.board.fill(0);
    prism.action(w, "Space", api);
  }
  assert.equal(w.hp, 91);
  assert.ok(!w.gate);
});
function settleFight(w) {
  for (let i = 0; i < 130; i++) prism.tick(w, api, 1 / 90);
}
function finishRow(w) {
  w.board.splice(190, 10, 1, 2, 3, 0, 0, 0, 0, 2, 3, 1);
  w.p = [
    [-1, 0, 2],
    [0, 0, 2],
    [1, 0, 2],
    [2, 0, 2],
  ];
  prism.action(w, "Space", api);
}
test("Prism rows punch and build guard", () => {
  const w = prism.start();
  finishRow(w);
  assert.deepEqual([w.rows, w.enemy, w.guard, w.hp], [1, 12, 10, 100]);
});
test("Prism winning hit cancels counter and survives saving before the next fight", () => {
  let w = prism.start();
  w.turns = 1;
  w.hp = 5;
  w.enemy = 24;
  finishRow(w);
  assert.deepEqual([w.wins, w.hp, w.enemy, w.strikes], [1, 5, 0, 0]);
  w = JSON.parse(JSON.stringify(w));
  prism.restore(w);
  settleFight(w);
  assert.ok(!w.gate);
  assert.deepEqual([w.level, w.enemy, w.hp, w.guard], [2, 48, 20, 0]);
  assert.ok(w.board.every((v) => !v));
  finishRow(w);
  assert.equal(w.enemy, 24);
  finishRow(w);
  settleFight(w);
  assert.deepEqual([w.level, w.enemy, w.delay], [3, 60, 5]);
});
test("A solid square alone cannot attack or block", () => {
  const w = prism.start();
  w.turns = 1;
  w.p = [
    [0, 0, 3],
    [1, 0, 3],
    [0, 1, 3],
    [1, 1, 3],
  ];
  prism.action(w, "Space", api);
  assert.equal(w.board.filter(Boolean).length, 4);
  assert.deepEqual([w.enemy, w.hp, w.guard], [36, 91, 0]);
});
test("A vertical bar can clear four rows together", () => {
  const w = prism.start();
  w.enemy = 200;
  w.p = [
    [-1, 0, 2],
    [0, 0, 2],
    [1, 0, 2],
    [2, 0, 2],
  ];
  prism.action(w, "ArrowUp", api);
  for (let y = 16; y < 20; y++) {
    w.board.fill(1, y * 10, y * 10 + 10);
    w.board[y * 10 + 5] = 0;
  }
  prism.action(w, "Space", api);
  assert.deepEqual([w.rows, w.enemy, w.guard], [4, 68, 36]);
  assert.ok(w.board.every((v) => !v));
});
test("Prism every third attack doubles and can end the run", () => {
  const w = prism.start();
  w.strikes = 2;
  w.turns = 1;
  w.hp = 18;
  prism.action(w, "Space", api);
  settleFight(w);
  assert.equal(w.hp, 0);
  assert.match(w.over, /Knocked out/);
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
  assert.equal(w.board[198], 5);
  assert.equal(w.score, 500);
  assert.equal(w.x, 4);
  assert.equal(w.y, 6);
});
test("Every bag uses all seven shapes and Next predicts the active piece", () => {
  const w = prism.start();
  for (let round = 0; round < 3; round++) {
    const ids = new Set();
    for (let i = 0; i < 7; i++) {
      const id = w.p[0][2];
      ids.add(id);
      assert.equal(w.p.length, 4);
      assert.ok(w.p.every((p) => p[2] === id));
      const original = structuredClone(w.p);
      prism.tick(w, api, 0.9);
      assert.equal(w.y, 0);
      for (let r = 0; r < 4; r++) prism.action(w, "ArrowUp", api);
      assert.deepEqual(w.p, original);
      const next = structuredClone(w.next);
      w.board.fill(0);
      prism.action(w, "Space", api);
      assert.deepEqual(w.p, next);

      w.gate = null;
    }
    assert.equal(ids.size, 7);
  }
});
test("Old pair saves convert once and keep the fight and board", () => {
  const w = prism.start();
  delete w.bag;
  w.p =
    w.hold =
    w.next =
      [
        [0, 0, 1],
        [1, 0, 2],
      ];
  w.hp = 51;
  w.board[148] = 3;
  prism.restore(w);
  assert.deepEqual(
    [w.hp, w.board[148], w.p.length, w.hold.length, w.next.length],
    [51, 3, 4, 4, 4],
  );
  const saved = structuredClone(w);
  prism.restore(w);
  assert.deepEqual(w, saved);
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
        const saved = structuredClone(w);
        game.restore(saved);
        game.chooseWeapon(saved, 0);
        assert.equal(saved.weapon, w.offer[0].weapon);
        game.chooseWeapon(w, 2);
        assert.equal(w.weapon, weapon);
      }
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
        ["Add Homing Missiles", "Add Dark Energy", "Upgrade Laser"],
      );
      game.chooseWeapon(w, 1);
      assert.equal(w.weapon, 3);
      assert.equal(w.skills[1], 0);
    },
  );
test("Every Grove wave requires exactly one boss, including every third wave", () => {
  for (let round = 1; round <= 12; round++) {
    const w = grove.start();
    w.round = round;
    w.born = 9 + Math.min(26, round * 3);
    for (let j = 0; j < 10; j++) grove.tick(w, api, 1 / 90);
    assert.equal(w.round, round);
    assert.equal(w.enemies.length, 1);
    assert.equal(w.enemies[0].kind, 3);
    w.enemies[0].hp = 0;
    grove.tick(w, api, 1 / 90);
    assert.equal(w.round, round + 1);
  }
});
test("Grove translates old saves only once and tracks touch movement beyond one screen", () => {
  const w = grove.start();
  delete w.forest;
  w.x = 360;
  w.y = 260;
  w.loot = [{ x: 210, y: 140, n: 1 }];
  grove.restore(w);
  grove.restore(w);
  assert.equal(w.x, 3600);
  assert.equal(w.loot[0].x, w.x - 150);
  w.spawn = 100;
  for (let j = 0; j < 320; j++)
    grove.tick(w, { ...api, target: [700, 260] }, 1 / 90);
  assert.ok(w.x > 4500);
  assert.equal(grove.camera(w)[0], w.x - 500);
  w.x = 2880;
  w.y = 1920;
  w.hp = 3;
  grove.tick(w, api, 1 / 90);
  grove.tick(w, api, 1 / 90);
  assert.equal(w.hp, 4);
});
for (const game of [grove, jet]) {
  test(
    game.title +
      " keeps rank per weapon, displays upgrades and limits stacked damage",
    () => {
      const w = game.start();
      w.offer = [
        { weapon: 0, perk: 2 },
        { weapon: 1, perk: 0 },
      ];
      game.chooseWeapon(w, 0);
      assert.equal(w.ranks[0], 2);
      assert.ok(w.flash > 0 && w.upgrade.includes("Laser"));
      game.chooseWeapon(w, 1);
      game.chooseWeapon(w, 0);
      assert.equal(w.ranks[0], 3);
      for (let id = 0; id < 5; id++) {
        const state = game.start();
        Object.assign(state, {
          weapon: id,
          skills: [3, 3, 3, 0, 0, 0],
          spawn: 100,
        });
        const boss = {
          kind: 3,
          x: state.x,
          y: state.y - 190,
          max: 10000,
          hp: 10000,
          phase: 0,
          fire: 99,
        };
        state.enemies = [boss];
        for (let j = 0; j < 900; j++) {
          boss.x = state.x;
          boss.y = state.y - 190;
          game.tick(state, api, 1 / 90);
        }
        const dps = (boss.max - boss.hp) / 10;
        assert.ok(dps > 5 && dps < 30, game.title + " " + id + " " + dps);
      }
    },
  );
}
test("Prism hold is limited to one swap per placement", () => {
  const w = prism.start(),
    first = structuredClone(w.p),
    expected = w.next;
  prism.action(w, "ArrowUp", api);
  prism.action(w, [408, 422], api);
  assert.deepEqual(w.hold, first);
  assert.deepEqual(w.p, expected);
  const second = w.p;
  prism.action(w, "KeyC", api);
  assert.equal(w.p, second);
  prism.action(w, "Space", api);
  prism.action(w, "KeyC", api);
  assert.deepEqual(w.p, first);
});
test("Café combos expire and gold orders have shorter timers", () => {
  const w = bistro.start();
  w.stock.fill(3);
  for (let i = 0; i < 2; i++)
    bistro.action(w, [w.clients[w.selected].order[0] * 240 + 120, 370], api);
  assert.equal(w.combo, 2);
  assert.ok(w.clients.some((g) => g.gold && g.max < 20));
  bistro.tick(w, api, 5.1);
  assert.equal(w.combo, 0);
});
test("Tower target modes cycle independently", () => {
  const w = fort.start();
  for (const k of [
    "Digit1",
    [282, 210],
    "KeyT",
    "Digit2",
    [100, 200],
    "KeyT",
    "KeyT",
  ])
    fort.action(w, k, api);
  assert.equal(w.guns[0].priority, 1);
  assert.equal(w.guns[1].priority, 2);
});
test("Skywatch spends four two-star lives, reduces ranks and waits for an optional Continue", () => {
  const w = jet.start();
  Object.assign(w, {
    level: 8,
    round: 4,
    spawn: 90,
    ranks: [5, 3, 2, 1, 1],
    skills: [3, 3, 3, 2, 0, 1],
    xp: 5,
    score: 600,
  });
  const hit = () => {
    w.shield = 0;
    w.hazards = [{ x: w.x, y: w.y, vx: 0, vy: 0 }];
    jet.tick(w, api, 1 / 90);
  };
  for (let i = 4; i > 0; i--) {
    assert.equal(w.lives, i);
    assert.equal(w.hp, 2);
    hit();
    assert.equal(w.hp, 1);
    assert.equal(w.lives, i);
    hit();
    assert.equal(w.lives, i - 1);
    assert.equal(w.ranks[0], i);
    assert.equal(w.ranks[4], 1);
    if (i > 1) assert.ok(w.shield > 0 && !w.over);
  }
  assert.ok(w.over);
  assert.deepEqual(w.skills, [0, 0, 0, 2, 0, 1]);
  assert.ok(!w.gate);
  w.gate = { revive: true, remaining: 2 };
  jet.restore(w);
  assert.ok(!w.gate && w.over);
});
test("Skywatch converts legacy health and prevents wave healing", () => {
  const w = jet.start();
  delete w.lives;
  w.max = 9;
  w.hp = 6;
  jet.restore(w);
  assert.deepEqual([w.max, w.hp, w.lives], [2, 2, 4]);
  w.hp = 1;
  w.born = 12;
  jet.tick(w, api, 1 / 90);
  assert.equal(w.round, 2);
  assert.equal(w.hp, 1);
  assert.ok(w.offer.every((o) => o.perk !== 4 && o.perk !== 6));
});
test("Expanded Grove re-centres previous forest saves only once and supports both zooms", () => {
  const w = grove.start();
  Object.assign(w, {
    forest: true,
    x: 1080,
    y: 800,
    viewHeight: 1020,
    loot: [{ x: 1110, y: 820, n: 1 }],
  });
  grove.restore(w);
  grove.restore(w);
  assert.deepEqual(
    [w.x, w.y, w.loot[0].x, w.loot[0].y],
    [3600, 2400, 3630, 2420],
  );
  assert.equal(grove.camera(w)[0], 3100);
  grove.action(w, "KeyZ", api);
  assert.deepEqual(grove.camera(w), [3240, 1870]);
  w.x = 7176;
  w.y = 4774;
  assert.deepEqual(grove.camera(w), [6480, 3780]);
});

function specialFight(rival, extra = {}) {
  const w = prism.start();
  Object.assign(w, { rival, turns: 1 }, extra);
  prism.action(w, "Space", api);
  return w;
}
test("Prism specials only trigger on strikes 1, 4, 7 and repeat by drops", () => {
  for (const rival of ["Pepper", "Flash", "Onyx", "Blaze", "Storm"]) {
    const w = specialFight(rival);
    assert.equal(w.specialLeft, rival === "Storm" ? 1 : 2);
    const left = w.specialLeft;
    prism.tick(w, api, 0.4);
    assert.equal(w.specialLeft, left);
    for (let i = 0; i < left; i++) prism.action(w, "Space", api);
    assert.equal(w.specialLeft, 0);
  }
  for (let strikes = 0; strikes < 7; strikes++)
    assert.equal(
      specialFight("Pepper", { strikes }).specialLeft,
      strikes % 3 === 0 ? 2 : 0,
    );
});
test("Prism guard counters a special on the final drop even when damage gets through", () => {
  const w = prism.start();
  Object.assign(w, { turns: 1, rival: "Storm", level: 6 });
  finishRow(w);
  assert.equal(w.specialLeft, 0);
  assert.equal(w.hp, 91);
  assert.equal(w.effect.special, "SPECIAL BLOCKED");
});
test("Boulder adds one grey row with two adjoining holes and never pushes a high stack", () => {
  const w = specialFight("Boulder");
  assert.equal(w.board.filter((v) => v === 8).length, 8);
  assert.ok(w.board.slice(-10).join("").includes("00"));
  assert.equal(w.board.filter(Boolean).length, 12);
  const board = Array(200).fill(0);
  board[40] = 1;
  const high = specialFight("Boulder", { board });
  assert.equal(high.board[40], 1);
  assert.equal(high.effect.special, "ROW CANCELLED");
  assert.equal(specialFight("Boulder", { guard: 10 }).board.includes(8), false);
});
test("Blaze locks hold and Storm locks rotation for the advertised placements", () => {
  const w = specialFight("Blaze");
  for (let i = 0; i < 2; i++) {
    prism.action(w, i ? "KeyC" : [408, 422], api);
    assert.equal(w.hold, undefined);
    prism.action(w, "Space", api);
  }
  prism.action(w, "KeyC", api);
  assert.ok(w.hold);
  const bar = [
    [-1, 0, 2],
    [0, 0, 2],
    [1, 0, 2],
    [2, 0, 2],
  ];
  const storm = specialFight("Storm", { next: bar });
  prism.action(storm, "ArrowUp", api);
  prism.action(storm, [139, 140], api);
  assert.deepEqual(storm.p, bar);
  storm.next = bar;
  prism.action(storm, "Space", api);
  prism.action(storm, "ArrowUp", api);
  assert.notDeepEqual(storm.p, bar);
});
test("Flash increases fall speed", () => {
  const w = specialFight("Flash");
  prism.tick(w, api, 0.7);
  assert.equal(w.y, 1);
});
test("Prism saves a paused special through a timed quiz without free guard", () => {
  const w = specialFight("Onyx");
  advanceQuizClock(prism, w, 45);
  settleFight(w);
  assert.ok(w.gate);
  const saved = structuredClone(w);
  prism.restore(saved);
  prism.tick(saved, api, 30);
  prism.action(saved, "Space", api);
  assert.equal(saved.specialLeft, 2);
  assert.deepEqual(saved.next, w.next);
  assert.equal(saved.guard, 0);
});

for (const game of [jet, grove]) {
  test(
    game.title +
      " scales volleys at ranks 3 and 5 without multiplying side damage",
    () => {
      for (const [stars, step] of [
        [1, 0],
        [2, 1],
        [3, 2],
        [4, 2],
        [5, 3],
        [20, 3],
      ]) {
        for (let weapon = 0; weapon < 5; weapon++) {
          const w = game.start();
          w.weapon = weapon;
          w.ranks[weapon] = stars;
          w.spawn = 100;
          w.fire = 0;
          w.enemies = [
            { kind: 0, x: w.x, y: w.y - 180, hp: 30, max: 30, fire: 99 },
          ];
          const cues = [];
          game.tick(w, { ...api, cue: (...cue) => cues.push(cue) }, 1 / 90);
          const ring = weapon === 4 && game === grove;
          const count = ring ? 8 : weapon === 1 ? 3 : 1;
          const extra =
            ring || weapon === 1 || weapon === 2
              ? 2 * Math.max(0, step - 1)
              : 0;
          assert.equal(w.shots.length, count + extra);
          assert.ok(w.shots.every((b) => b.step === step));
          assert.ok(
            w.shots.reduce((sum, b) => sum + (b.share ?? 1), 0) <=
              count + 1.001,
          );
          assert.deepEqual(cues[0], ["fire", weapon, step]);
        }
      }
    },
  );
  test(
    game.title + " displays the next weapon milestone without a quiz bonus",
    () => {
      const w = game.start();
      w.ranks[0] = 2;
      w.xp = 4;
      game.tick(w, api, 1 / 90);
      assert.match(w.gate.options[2][1], /Wide beam/);
      game.chooseWeapon(w, 2);
      assert.match(w.upgrade, /Wide beam/);
      assert.equal(w.ranks[0], 3);
    },
  );
}
test("Skywatch losing a plane downgrades the next missile volley", () => {
  const w = jet.start();
  Object.assign(w, { weapon: 2, hp: 0, spawn: 100 });
  w.ranks[2] = 5;
  jet.tick(w, api, 1 / 90);
  assert.equal(w.ranks[2], 4);
  w.fire = 0;
  jet.tick(w, api, 1 / 90);
  assert.equal(w.shots.length, 3);
});
for (const game of [grove, jet]) {
  test(
    game.title +
      " keeps Spread Shot's inner angles and damage while adding outer shots",
    () => {
      const fans = [1, 3, 5].map((stars) => {
        const w = game.start();
        w.weapon = 1;
        w.ranks[1] = stars;
        w.spawn = 100;
        w.enemies = [
          { kind: 0, x: w.x, y: w.y - 190, hp: 100, max: 100, fire: 100 },
        ];
        game.tick(w, api, 1 / 90);
        return w.shots.map((b) => [b.vx, b.vy, b.share ?? 1]);
      });
      assert.deepEqual(fans[1].slice(0, 3), fans[0]);
      assert.deepEqual(fans[2].slice(0, 5), fans[1]);
    },
  );
}

test("Older practice saves can answer questions added after the save", () => {
  const unit = {
    questions: Array.from({ length: 3 }, () => ({ choices: ["A", "B"] })),
  };
  const state = { streaks: [2, 1] };
  const q = chooseQuestion(unit, state, -1);
  assert.equal(q.index, 2);
  assert.deepEqual(state.streaks, [2, 1, 0]);
  assert.deepEqual(q.order.sort(), [0, 1]);
});
for (const game of [jet, grove]) {
  test(
    game.title +
      " repairs missing offers and restores earned selections without another level",
    () => {
      const w = game.start();
      w.xp = 4;
      game.tick(w, api, 1 / 90);
      w.gate.earned = true;
      delete w.offer;
      game.restore(w);
      const offer = structuredClone(w.offer);
      game.restore(w);
      assert.deepEqual(w.offer, offer);
      assert.equal(w.level, 2);
      assert.equal(w.gate.earned, true);
      assert.equal(w.gate.options.length, 3);
      game.chooseWeapon(w, 2);
      assert.equal(w.ranks[0], 2);
    },
  );
  test(
    game.title +
      " keeps the prior weapon if an old save only needs the question",
    () => {
      const w = game.start();
      w.gate = { levelQuiz: true, title: "Level 2" };
      w.level = 2;
      w.weapon = 3;
      game.restore(w);
      assert.equal(w.weapon, 3);
      assert.equal(w.gate.options, undefined);
      assert.equal(w.level, 2);
    },
  );
}

for (const game of [jet, grove]) {
  test(
    game.title + " stacks five weapons, fires each and keeps all after a loss",
    () => {
      const w = game.start();
      w.offer = [0, 1, 2, 3, 4].map((weapon) => ({ weapon }));
      for (const id of [1, 2, 3, 4, 1, 0, 1]) game.chooseWeapon(w, id);
      assert.deepEqual(w.loadout, [0, 1, 2, 3, 4]);
      assert.deepEqual(w.ranks, [2, 3, 1, 1, 1]);
      w.spawn = 50;
      w.enemies = [
        { kind: 0, x: w.x, y: w.y - 160, hp: 900, max: 900, fire: 99 },
      ];
      game.tick(w, api, 1 / 90);
      assert.equal(new Set(w.shots.map((s) => s.type)).size, 5);
      const saved = structuredClone(w);
      game.restore(saved);
      saved.hp = game === jet ? 1 : 4;
      saved.shield = 0;
      saved.hazards = [{ x: saved.x, y: saved.y, vx: 0, vy: 0 }];
      game.tick(saved, api, 1 / 90);
      assert.deepEqual(saved.ranks, [1, 2, 1, 1, 1]);
      assert.deepEqual(saved.loadout, w.loadout);
    },
  );
}
test("Prism expands 15 rows to 20 once, keeping the active piece aligned with the stack", () => {
  const w = prism.start();
  w.board = Array(150).fill(0);
  w.board[149] = 3;
  w.y = 3;
  prism.restore(w);
  prism.restore(w);
  assert.equal(w.board.length, 200);
  assert.equal(w.board[199], 3);
  assert.equal(w.y, 8);
});
test("Restock pauses the café and only one correct answer pays out once", () => {
  const w = bistro.start();
  w.stock = [2, 0, 3, 0, 0, 2];
  w.quizSeconds = 44;
  w.clients[0].order = [0];
  bistro.action(w, [360, 380], api);
  assert.ok(w.gate.restock);
  const wait = w.clients[0].wait;
  bistro.tick(w, api, 40);
  bistro.completeRestock(w);
  assert.equal(w.clients[0].wait, wait);
  assert.deepEqual(w.stock, [2, 0, 3, 0, 0, 2]);
  const copy = structuredClone(w);
  bistro.restore(copy);
  copy.gate.earned = true;
  bistro.completeRestock(copy);
  bistro.completeRestock(copy);
  assert.deepEqual(copy.stock, [3, 1, 4, 1, 1, 3]);
  assert.equal(copy.quizSeconds, 0);
});
test("All ten days can be served with no automatic stock or day-boundary refill", () => {
  const w = bistro.start();
  let count = 0;
  while (!w.over && count++ < 500) {
    const n = w.clients[w.selected].order[0];
    if (!w.stock[n]) {
      bistro.action(w, "KeyR", api);
      w.gate.earned = true;
      bistro.completeRestock(w);
      w.gate = null;
    }
    const stock = [...w.stock];
    stock[n]--;
    bistro.action(w, [120 + (n % 3) * 240, 380 + Math.floor(n / 3) * 128], api);
    assert.deepEqual(w.stock, stock);
  }
  assert.equal(w.menu, 6);
  assert.equal(w.day, 10);
  assert.match(w.over, /Ten days/);
});
test("Old café saves keep stock when unlocking pizza and fries", () => {
  const w = bistro.start();
  w.day = 6;
  w.menu = 4;
  w.stock = [3, 0, 2, 1];
  bistro.restore(w);
  bistro.restore(w);
  assert.deepEqual(w.stock, [3, 0, 2, 1, 0, 0]);
  assert.equal(w.menu, 6);
});

function pondSteps(w, n) {
  for (let i = 0; i < n; i++) pond.tick(w, api, 1 / 90);
}

test("Pond Hop requires a question at the end of a playable crossing", () => {
  const w = pond.start();
  advanceQuizClock(pond, w, 120);
  assert.ok(!w.gate);
  for (let i = 0; i < 10; i++) {
    // Rest on the little island until the next beetle has passed.
    if (i === 3) pondSteps(w, 297);
    pond.action(w, "ArrowUp", api);
    pondSteps(w, 18);
    assert.equal(w.row, 9 - i);
    if (i === 4) assert.ok(w.checkpoint);
  }
  assert.ok(w.clear > 0);
  assert.equal(w.gate.pondEvent, "clear");
  pondSteps(w, 180);
  assert.equal(w.level, 1);
  w.gate = null;
  pondSteps(w, 130);
  assert.ok(!w.gate);
  assert.equal(w.level, 2);
  assert.equal(w.row, 10);
  assert.equal(w.lives, 3);
  assert.equal(w.quizSeconds, undefined);
  assert.ok(!w.checkpoint);
});

test("Pond Hop carries a rider, freezes for a question and respawns at halfway", () => {
  const l = lane(1, 4);
  const w = { ...pond.start(), row: 4, x: l.offset + l.gap, checkpoint: true };
  const origin = w.x;
  pondSteps(w, 9);
  assert.ok(Math.abs(w.x - origin - l.speed / 10) < 1e-6);
  advanceQuizClock(pond, w, 45);
  assert.ok(!w.gate);
  w.x -= l.gap / 2;
  pondSteps(w, 1);
  assert.deepEqual([w.row, w.lives], [5, 2]);
  assert.equal(w.gate.pondEvent, "heart");
  const frozen = structuredClone(w);
  pondSteps(w, 180);
  assert.deepEqual(w, frozen);
  pond.restore(w);
  assert.equal(w.gate.pondEvent, "heart");
});

test("Pond Hop awards a perfect crossing once, caps hearts and saves a midair hop", () => {
  const w = { ...pond.start(), row: 1, lives: 2, flies: 7 };
  pond.action(w, [360, 113], api);
  pondSteps(w, 6);
  const saved = JSON.parse(JSON.stringify(w));
  pond.restore(saved);
  pondSteps(saved, 12);
  assert.equal(saved.lives, 3);
  assert.equal(saved.bonus, 500);
  const total = saved.score;
  pondSteps(saved, 60);
  assert.equal(saved.score, total);
});

test("Pond Hop asks after every beetle collision including the final heart", () => {
  const w = pond.start();
  for (const remaining of [2, 1, 0]) {
    Object.assign(w, { row: 9, x: lane(1, 9).offset, time: 0, gate: null });
    pondSteps(w, 1);
    assert.equal(w.lives, remaining);
    assert.equal(Boolean(w.over), remaining === 0);
    assert.equal(w.gate.pondEvent, "heart");
    const copy = structuredClone(w);
    pond.restore(copy);
    pond.action(copy, "ArrowUp", api);
    pondSteps(copy, 90);
    assert.deepEqual(copy, w);
  }
});

test("Pond Hop shortens logs and migrates a saved rider off a retired log tip", () => {
  const l = lane(1, 4);
  assert.equal(l.half, 74);
  assert.equal(lane(20, 4).half, 50);
  const w = {
    ...pond.start(),
    row: 4,
    x: l.offset + l.gap - 90,
    quizSeconds: 43,
    gate: { timed: true },
  };
  pond.restore(w);
  assert.ok(!w.gate);
  assert.equal(w.quizSeconds, undefined);
  pondSteps(w, 1);
  assert.equal(w.lives, 3);
  assert.equal(w.row, 4);
});

for (const game of [grove, jet, bistro, prism, pond, fort]) {
  test(
    game.title +
      " requires three correct answers and resumes a saved loss once",
    () => {
      const w = game.start();
      Object.assign(w, {
        over: "Loss",
        score: 710,
        best: 950,
        started: true,
        continueCorrect: 2,
      });
      if (game === jet || game === grove)
        Object.assign(w, {
          level: 4,
          round: 2,
          xp: 2,
          hp: 0,
          ranks: [3, 2, 1, 1, 1],
          loadout: [0, 1],
          hazards: [{ x: w.x, y: w.y }],
        });
      if (game === jet) w.lives = 0;
      if (game === pond)
        Object.assign(w, {
          level: 4,
          checkpoint: true,
          lives: 0,
          gate: { pondEvent: "heart" },
          row: 1,
        });
      if (game === fort)
        Object.assign(w, {
          wave: 7,
          live: true,
          left: 6,
          hp: 0,
          gold: 19,
          guns: { 0: { kind: 1, lv: 2, branch: 0, cd: 0, pos: [285, 225] } },
        });
      if (game === bistro) {
        w.hearts = 0;
        w.served = 3;
        w.clients[0].wait = 0.01;
        w.stock[0] = 0;
      }
      if (game === prism) {
        w.defeat = true;
        w.hp = 0;
        w.enemy = 12;
        w.board[197] = 6;
      }
      const saved = JSON.parse(JSON.stringify(w));
      game.restore(saved);
      assert.ok(canContinue(game, saved));
      assert.equal(continueRun(game, saved), false);
      assert.equal(saved.over, "Loss");
      saved.continueCorrect++;
      assert.ok(continueRun(game, saved));
      assert.equal(continueRun(game, saved), false);
      assert.ok(!saved.gate && !saved.over && saved.continueCorrect == null);
      assert.deepEqual([saved.score, saved.best], [710, 950]);
      if (game === jet || game === grove) {
        assert.deepEqual(
          [saved.x, saved.y, saved.level, saved.xp, saved.round],
          [w.x, w.y, 4, 2, 2],
        );
        assert.deepEqual(saved.ranks, w.ranks);
        assert.deepEqual(saved.loadout, w.loadout);
        assert.ok(saved.shield > 0 && saved.hp === 2 && !saved.hazards.length);
        if (game === jet) assert.equal(saved.lives, 1);
      }
      if (game === pond)
        assert.deepEqual([saved.row, saved.lives, saved.level], [5, 1, 4]);
      if (game === fort) {
        assert.deepEqual(saved.guns, w.guns);
        assert.deepEqual(
          [saved.wave, saved.left, saved.gold, saved.hp],
          [7, 6, 19, 6],
        );
      }
      if (game === bistro) {
        assert.deepEqual(saved.stock, w.stock);
        assert.equal(saved.served, 3);
        assert.ok(saved.clients[0].wait >= 8);
      }
      if (game === prism) {
        assert.deepEqual(saved.p, w.next);
        assert.ok(!saved.defeat && saved.hp > 0);
        assert.equal(saved.enemy, 12);
        assert.equal(saved.board[197], 6);
      }
      game.tick(saved, api, 1 / 90);
      assert.ok(!saved.over);
    },
  );
}
test("Full-board Continue keeps the blocked shape, queue and lower stack", () => {
  const w = prism.start();
  const { p, next } = w;
  w.board.fill(1, 0, 50);
  w.board[195] = 4;
  w.over = "Board full · Knockout";
  w.continueCorrect = 3;
  assert.ok(continueRun(prism, w));
  assert.equal(w.p, p);
  assert.equal(w.next, next);
  assert.ok(!w.board.slice(0, 50).some(Boolean));
  assert.equal(w.board[195], 4);
  prism.action(w, "Space", api);
  assert.ok(!w.over);
});
test("Successful campaigns never offer revival", () => {
  for (const game of [fort, bistro]) {
    const w = game.start();
    w.over = "Victory";
    w.continueCorrect = 3;
    assert.equal(canContinue(game, w), false);
    assert.equal(continueRun(game, w), false);
  }
});
