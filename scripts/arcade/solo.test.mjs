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
      if (game === grove) {
        game.tick(w, api, 1 / 90);
        assert.equal(w.enemies[0].kind, 3);
        w.enemies[0].hp = 0;
      }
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
test("Prism clears only complete rows and keeps gaps intact", () => {
  const board = Array(150).fill(0);
  board.fill(1, 120, 129);
  board[115] = 2;
  assert.deepEqual(clear(board), []);
  board.fill(2, 130, 140);
  board.fill(3, 140);
  assert.equal(clear(board).length, 20);
  assert.equal(board[135], 2);
  assert.equal(board[149], 0);
  assert.equal(board[148], 1);
});
test("Six drops unlock slow fall on balanced pace", () => {
  const w = prism.start();
  for (let i = 0; i < 6; i++) {
    w.board.fill(0);
    prism.action(w, "Space", api);
  }
  assert.equal(w.hp, 91);
  assert.ok(w.pending);
  settleFight(w);
  const next = reward(prism, w);
  assert.equal(next.slow, 6);
  assert.deepEqual(next.board, w.board);
});
function settleFight(w) {
  for (let i = 0; i < 130; i++) prism.tick(w, api, 1 / 90);
}
function finishRow(w) {
  w.board.splice(140, 10, 1, 2, 3, 0, 0, 0, 0, 2, 3, 1);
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
test("Prism winning hit cancels counter and survives saving before the quiz", () => {
  let w = prism.start();
  w.turns = 1;
  w.hp = 5;
  w.enemy = 24;
  finishRow(w);
  assert.deepEqual([w.wins, w.hp, w.enemy, w.strikes], [1, 5, 0, 0]);
  w = JSON.parse(JSON.stringify(w));
  prism.restore(w);
  settleFight(w);
  assert.ok(w.gate.won);
  prism.reward(w, 1, 0);
  w.gate = null;
  assert.deepEqual([w.level, w.enemy, w.hp, w.guard], [2, 48, 20, 0]);
  assert.ok(w.board.every((v) => !v));
  finishRow(w);
  assert.equal(w.enemy, 0);
  assert.equal(w.boost, false);
  settleFight(w);
  w = reward(prism, w);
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
  for (let y = 11; y < 15; y++) {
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
  assert.equal(w.board[148], 5);
  assert.equal(w.score, 500);
  assert.equal(w.x, 4);
  assert.equal(w.y, 1);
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
      if (w.pending) settleFight(w);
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
      game.reward(w, 0);
      assert.equal(w.ranks[0], 2);
      assert.ok(w.flash > 0 && w.upgrade.includes("Laser"));
      game.reward(w, 1);
      game.reward(w, 0);
      assert.equal(w.ranks[0], 2);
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
  prism.action(w, [408, 354], api);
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
  for (let i = 0; i < 2; i++)
    bistro.action(w, [w.clients[w.selected].order[0] * 180 + 90, 360], api);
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
test("Skywatch spends four two-star lives, removes upgrades and preserves the encounter through a continue", () => {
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
  jet.continueRun(w);
  assert.equal(w.gate.remaining, 3);
  w.gate.remaining = 2;
  const saved = JSON.parse(JSON.stringify(w));
  jet.restore(saved);
  jet.reward(saved, 0);
  assert.equal(saved.lives, 0);
  saved.gate.remaining = 0;
  saved.gate.earned = true;
  jet.reward(saved, 0);
  assert.deepEqual(
    [saved.hp, saved.lives, saved.level, saved.round, saved.xp, saved.score],
    [2, 4, 8, 4, 5, 600],
  );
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
  const board = Array(150).fill(0);
  board[40] = 1;
  const high = specialFight("Boulder", { board });
  assert.equal(high.board[40], 1);
  assert.equal(high.effect.special, "ROW CANCELLED");
  assert.equal(specialFight("Boulder", { guard: 10 }).board.includes(8), false);
});
test("Blaze locks hold and Storm locks rotation for the advertised placements", () => {
  const w = specialFight("Blaze");
  for (let i = 0; i < 2; i++) {
    prism.action(w, i ? "KeyC" : [408, 354], api);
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
test("Flash increases fall speed and slow fall takes priority", () => {
  const w = specialFight("Flash");
  prism.tick(w, api, 0.7);
  assert.equal(w.y, 1);
  w.slow = 6;
  prism.tick(w, api, 0.7);
  assert.equal(w.y, 1);
});
test("Prism saves a paused special through quizzes and Guard ends it", () => {
  const w = specialFight("Onyx", { untilQuiz: 5 });
  settleFight(w);
  assert.ok(w.gate);
  const saved = structuredClone(w);
  prism.restore(saved);
  prism.tick(saved, api, 30);
  prism.action(saved, "Space", api);
  assert.equal(saved.specialLeft, 2);
  assert.deepEqual(saved.next, w.next);
  prism.reward(saved, 2);
  assert.equal(saved.specialLeft, 0);
  assert.equal(saved.guard, 18);
});
