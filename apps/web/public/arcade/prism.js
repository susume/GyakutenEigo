import { arena } from "./ring.js";
import { rect, txt, star, colors, poly } from "./studio.js";
const W = 10,
  H = 15,
  S = 30;
function layout(w) {
  const h = w.viewHeight || 480,
    tall = h >= 750;
  const size = tall ? Math.floor((h * 0.59 - 16) / H) : S;
  const x = tall ? 360 - (size * W) / 2 : 18,
    y = tall ? h - size * H - 10 : 15;
  return {
    h,
    tall,
    size,
    x,
    y,
    left: tall ? x / 2 : 408,
    right: tall ? 720 - x / 2 : 632,
    top: tall ? y + 62 : 354,
  };
}
const rivals = ["Pepper", "Boulder", "Flash", "Onyx", "Blaze", "Storm"];
const specials = {
  Pepper: ["NO GUIDE", 2],
  Boulder: ["RAISE ROW", 0],
  Flash: ["FAST FALL", 2],
  Onyx: ["HIDE NEXT", 2],
  Blaze: ["LOCK HOLD", 2],
  Storm: ["LOCK ROTATION", 1],
};
function specialDue(w) {
  return w.strikes % 3 === 0;
}
function active(w, rival) {
  return w.specialLeft > 0 && w.rival === rival;
}
function canRaise(w) {
  // Leave the spawn area clear, including space for rotating a bar.
  return !w.board.slice(0, 5 * W).some(Boolean);
}
function specialNotice(w) {
  if (w.ko || w.defeat || w.gate?.won) return "";
  const [name] = specials[w.rival];
  if (w.specialLeft)
    return (
      name + " · " + w.specialLeft + (w.specialLeft === 1 ? " DROP" : " DROPS")
    );
  if (w.effect?.special) return w.effect.special;
  if (!specialDue(w)) return "";
  if (w.rival === "Boulder" && !canRaise(w)) return "ROW CANCELLED";
  return w.guard >= 10 ? name + " · BLOCKED" : "NEXT HIT · " + name;
}
function specialAttack(w, guarded) {
  if (guarded) return "SPECIAL BLOCKED";
  if (w.rival === "Boulder") {
    if (!canRaise(w)) return "ROW CANCELLED";
    w.board.copyWithin(0, W);
    w.board.fill(8, -W);
    const gap = W * (H - 1) + Math.floor(Math.random() * (W - 1));
    w.board[gap] = w.board[gap + 1] = 0;
    return "ROW ADDED";
  }
  w.specialLeft = specials[w.rival][1];
}
function opponent(w) {
  w.specialLeft = 0;
  const stage = w.level - 1;
  w.rival = rivals[stage % rivals.length];
  w.enemyMax = w.enemy = 36 + stage * 12;
  w.delay = Math.max(3, 6 - Math.floor(stage / 2));
  w.turns = w.delay;
  w.strikes = 0;
}
function init(w) {
  w.hp = 100;
  w.guard = 0;
  w.wins = 0;
  w.rows = 0;
  w.level = 1;
  w.untilQuiz = 0;
  opponent(w);
}
function attackPower(w) {
  return (9 + 2 * (w.level - 1)) * ((w.strikes + 1) % 3 === 0 ? 2 : 1);
}
function duel(w, rows, a) {
  const heavy = attackPower(w);
  // Resolve the player's move first. Winning a round cancels any counter.
  let power = rows * 24 + Math.max(0, rows - 1) * 12;
  if (power && w.boost) {
    power *= 2;
    w.boost = false;
  }
  w.guard = Math.min(36, w.guard + rows * 10);
  w.enemy = Math.max(0, w.enemy - power);
  w.rows += rows;
  w.turns--;
  let hit = 0,
    blocked = 0,
    special = "";
  if (!w.enemy) {
    w.wins++;
    w.score += w.level * 500;
    w.ko = 1.25;
    a.sound(320, 0.28, 1300);
  } else if (w.turns === 0) {
    const guarded = w.guard >= 10;
    blocked = Math.min(heavy, w.guard);
    hit = heavy - blocked;
    w.guard -= blocked;
    w.hp = Math.max(0, w.hp - hit);
    if (w.hp && specialDue(w)) special = specialAttack(w, guarded) || "";
    w.strikes++;
    w.turns = w.delay;
    if (hit) a.hit();
    else a.sound(480, 0.16, 990);
    if (!w.hp) w.defeat = true;
  }
  if (power || hit || blocked)
    w.effect = { power, rows, hit, blocked, special, time: 0 };
}
function ask(w, won) {
  w.untilQuiz = 0;
  w.gate = won
    ? {
        fight: true,
        won,
        title: "K.O.!  " + w.rival + " defeated",
        why:
          "Answer to face " +
          rivals[w.wins % rivals.length] +
          ". Pick a bonus for the next fight.",
        options: [
          ["Recover", "Restore 35 extra HP"],
          ["Power punch", "Double your next hit"],
          ["Shield", "Start with 30 guard"],
        ],
      }
    : {
        fight: true,
        title: "Corner break",
        why: "Answer to choose a fight bonus. Your opponent is paused.",
        options: [
          ["Slow fall", "Slow the next 6 pieces"],
          ["First aid", "Restore 20 HP"],
          [
            "Guard",
            w.specialLeft ? "End special + 18 guard" : "Block 18 damage",
          ],
        ],
      };
}

// Each shape has a stable visual ID. Only occupancy matters for row clears.
const shapes = [
  [
    [-1, 0],
    [0, 0],
    [0, 1],
    [1, 1],
  ],
  [
    [-1, 0],
    [0, 0],
    [1, 0],
    [2, 0],
  ],
  [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ],
  [
    [0, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ],
  [
    [-1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ],
  [
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ],
  [
    [0, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
  ],
];
const palette = [...colors, "#a4ed68", "#92a1bc"];
function shape(id) {
  return shapes[id - 1].map(([x, y]) => [x, y, id]);
}
function roll(w) {
  if (!w.bag?.length) w.bag = shapes.map((_, i) => i + 1);
  const [id] = w.bag.splice(Math.floor(Math.random() * w.bag.length), 1);
  return shape(id);
}
function rotate(w) {
  const id = w.p[0][2];
  if (id === 3) return;
  // Pivot around the middle of the bar or the centre of a three-wide base.
  const p = w.p.map(([x, y]) => [1 - y, id === 2 ? x : x + 1, id]);
  const minY = Math.min(...p.map((cell) => cell[1]));
  const maxY = Math.max(...p.map((cell) => cell[1]));
  const y = Math.max(-minY, Math.min(w.y, H - 1 - maxY));
  for (const dx of [0, -1, 1, -2, 2]) {
    if (fits(w, w.x + dx, y, p)) {
      w.x += dx;
      w.y = y;
      w.p = p;
      return true;
    }
  }
}
function fits(w, x, y, p = w.p) {
  return p.every(
    ([i, j]) =>
      x + i >= 0 &&
      x + i < W &&
      y + j >= 0 &&
      y + j < H &&
      !w.board[(y + j) * W + x + i],
  );
}
export function clear(board) {
  const cells = [];
  let to = H;
  for (let y = H - 1; y >= 0; y--) {
    const start = y * W;
    if (board.slice(start, start + W).every(Boolean)) {
      for (let x = 0; x < W; x++) cells.push(start + x);
    } else {
      to--;
      if (to !== y) board.copyWithin(to * W, start, start + W);
    }
  }
  board.fill(0, 0, to * W);
  return cells;
}
function push(w) {
  w.x = 4;
  w.y = 0;
  w.timer = 0;
  w.p = w.next;
  w.next = roll(w);
  if (!fits(w, w.x, w.y)) w.over = "Board full · Knockout";
}
function land(w, a) {
  for (const [x, y, v] of w.p) w.board[(w.y + y) * W + x + w.x] = v;
  const cells = clear(w.board),
    rows = cells.length / W;
  const { x: bx, y: by, size } = layout(w);
  if (rows) {
    w.score += cells.length * 25 * rows;
    w.cleared += cells.length;
    for (const i of cells)
      a.burst(
        bx + ((i % W) + 0.5) * size,
        by + (Math.floor(i / W) + 0.5) * size,
        "#fff5b7",
        "",
        5,
      );
  }
  w.untilQuiz++;
  w.pieces++;
  w.swapped = false;
  if (rows) {
    a.sound(450, 0.22, 1350);
    if (rows > 1) a.burst(bx + size * 5, by + 170, "#fff69d", rows + " ROWS");
  } else a.sound(130, 0.08, 85);
  if (w.slow) w.slow--;
  if (w.specialLeft) w.specialLeft--;
  duel(w, rows, a);
  if (w.ko || w.defeat) return;
  push(w);
  if (!w.over && w.untilQuiz >= [0, 4, 6, 9][a.pace]) {
    if (w.effect) w.pending = true;
    else ask(w, false);
  }
}
function block(c, x, y, n, ghost = false) {
  const col = palette[n - 1];
  c.globalAlpha = ghost ? 0.26 : 1;
  rect(c, col, x + 1, y + 1, 28, 28, 4);
  poly(
    c,
    "#ffffff52",
    x + 3,
    y + 5,
    x + 25,
    y + 3,
    x + 17,
    y + 12,
    x + 4,
    y + 16,
  );
  poly(
    c,
    "#24164052",
    x + 27,
    y + 9,
    x + 26,
    y + 26,
    x + 5,
    y + 25,
    x + 18,
    y + 20,
  );
  c.globalAlpha = 1;
}
export const prism = {
  title: "Prism Drop",
  genre: "PUZZLE FIGHTER",
  portrait: true,
  help: "Fill a row for 24 damage and 10 guard. Have 10 guard when a rival strikes to block their special. Next shows the upcoming shape. Hold (C) saves or swaps once per drop. ← → move, ↑ rotates, Space drops.",
  buttons: [
    ["ArrowLeft", "◀"],
    ["ArrowUp", (w) => (active(w, "Storm") ? "Frozen" : "Rotate")],
    ["ArrowRight", "▶"],
    ["Space", "Drop"],
    [
      "KeyC",
      (w) =>
        active(w, "Blaze")
          ? "Locked"
          : w.swapped
            ? "Held"
            : w.hold
              ? "Swap"
              : "Hold",
    ],
  ],
  restore(w) {
    if (w.enemy == null) init(w);
    if (w.board.length === 112) {
      const old = w.board;
      w.board = Array(W * H).fill(0);
      old.forEach((cell, i) => {
        w.board[(1 + Math.floor(i / 8)) * W + 1 + (i % 8)] = cell;
      });
      w.x++;
      w.y++;
    }
    if (!w.bag) {
      // Upgrade pre-shape runs once. Keep the stack, score and fight progress.
      w.next = roll(w);
      if (w.hold) w.hold = roll(w);
      if (w.gate && !w.gate.won) {
        const saved = w.gate;
        ask(w, false);
        w.gate = { ...saved, ...w.gate };
      }
      push(w);
    }
  },
  start() {
    const w = {
      score: 0,
      level: 1,
      board: Array(W * H).fill(0),
      cleared: 0,

      pieces: 0,
      slow: 0,
    };
    init(w);
    w.next = roll(w);
    push(w);
    return w;
  },
  status: (w) =>
    "Fight " +
    w.level +
    " · " +
    w.wins +
    (w.wins === 1 ? " KO · " : " KOs · ") +
    w.rows +
    (w.rows === 1 ? " row · " : " rows · ") +
    w.score +
    " points",
  action(w, k, a) {
    if (w.ko || w.defeat || w.pending || w.over || w.gate) return;
    if (Array.isArray(k)) {
      const { left, top } = layout(w);
      if (Math.abs(k[0] - left) <= 66 && Math.abs(k[1] - (top + 9)) <= 45)
        k = "KeyC";
    }
    if (k === "KeyC") {
      if (w.swapped || active(w, "Blaze")) return;
      const next = w.hold ?? w.next;
      if (!fits(w, 4, 0, next)) {
        a.sound(140);
        return;
      }
      const waiting = shape(w.p[0][2]);
      if (w.hold) {
        w.p = next;
        w.x = 4;
        w.y = 0;
        w.timer = 0;
      } else push(w);
      w.hold = waiting;
      w.swapped = true;
      a.sound(340, 0.1, 620);
      return;
    }
    if (Array.isArray(k)) {
      const { x: X, y: Y, size: S } = layout(w);
      if (k[1] < Y || k[1] >= Y + H * S || k[0] < X || k[0] >= X + W * S)
        return;
      const dx = Math.floor((k[0] - X) / S) - w.x;
      if (!dx) k = "ArrowUp";
      else {
        for (
          let i = 0;
          i < Math.abs(dx) && fits(w, w.x + Math.sign(dx), w.y);
          i++
        )
          w.x += Math.sign(dx);
        return;
      }
    }
    const dx = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0;
    if (dx && fits(w, w.x + dx, w.y)) w.x += dx;
    if (k === "ArrowUp" && !active(w, "Storm") && rotate(w))
      a.sound(220, 0.04, 350);
    if (k === "Space") {
      while (fits(w, w.x, w.y + 1)) w.y++;
      land(w, a);
    }
  },
  tick(w, a, d) {
    if (w.gate || w.over) return;
    if (w.effect) {
      w.effect.time += d;
      if (w.effect.time > 1.05) delete w.effect;
    }
    if (w.ko) {
      w.ko -= d;
      if (w.ko <= 0) {
        w.ko = 0;
        ask(w, true);
      }
      return;
    }
    if (w.defeat || w.pending) {
      if (!w.effect) {
        if (w.defeat) w.over = "Knocked out by " + w.rival;
        else {
          w.pending = false;
          ask(w, false);
        }
      }
      return;
    }
    w.timer += d;
    if (
      w.timer >
      (a.held.has("ArrowDown")
        ? 0.055
        : Math.max(0.36, 1.04 - w.level * 0.038) *
          (w.slow ? 2 : active(w, "Flash") ? 0.6 : 1))
    ) {
      w.timer = 0;
      if (fits(w, w.x, w.y + 1)) w.y++;
      else land(w, a);
    }
  },
  reward(w, i, b = 0) {
    if (w.gate.won) {
      w.level++;
      opponent(w);
      w.hp = Math.min(100, w.hp + 15 + (i === 0 ? 35 : 0) + b * 3);
      w.guard = i === 2 ? 30 : 0;
      w.boost = i === 1;
      w.board.fill(0);
      w.swapped = false;
      push(w);
    } else if (i === 0) w.slow = 6 + b;
    else if (i === 1) w.hp = Math.min(100, w.hp + 20 + b * 4);
    else {
      w.guard = Math.min(36, w.guard + 18 + b * 4);
      w.specialLeft = 0;
    }
    w.score += 100 * (1 + b);
  },
  paint(c, w, t) {
    const { x, y, h, size, tall, left, right, top } = layout(w);
    rect(c, "#0e0d25", 0, 0, 720, h);
    for (let i = 0; i < 62; i++)
      star(c, (i * 137) % 720, (i * 431) % h, 2 + Math.sin(t + i), "#9885d84d");
    const scale = tall ? Math.min(1.75, (y - 14) / 300) : 0.94;
    c.save();
    c.translate(tall ? 360 - scale * 200 : 333, tall ? 4 : 17);
    c.scale(scale, scale);
    arena(c, w, t, attackPower(w), specialNotice(w));
    c.restore();
    c.save();
    c.translate(x, y);
    c.scale(size / S, size / S);
    const X = 0,
      Y = 0;
    rect(c, "#9363e6", X - 6, Y - 6, W * S + 12, H * S + 12, 9);
    rect(c, "#0e1030", X - 3, Y - 3, W * S + 6, H * S + 6, 7);
    for (let i = 0; i < W * H; i++) {
      const x = X + (i % W) * S,
        y = Y + Math.floor(i / W) * S;
      if (w.board[i]) block(c, x, y, w.board[i]);
      else rect(c, "#1d2044", x + 1, y + 1, 28, 28, 5);
    }
    if (!w.ko && !w.defeat && !w.gate?.won) {
      let ghost = w.y;
      while (fits(w, w.x, ghost + 1)) ghost++;
      for (const [i, j, v] of w.p) {
        if (!active(w, "Pepper"))
          block(c, X + (w.x + i) * S, Y + (ghost + j) * S, v, true);
        block(c, X + (w.x + i) * S, Y + (w.y + j) * S, v);
      }
    }
    c.restore();
    function preview(piece, cx, cy, label) {
      rect(c, "#29244c", cx - 66, cy - 36, 132, 90, 14);
      txt(c, label, cx, cy - 15, 18, "#aae8ff");
      if (!piece)
        txt(c, label === "NEXT" ? "?" : "—", cx, cy + 20, 24, "#958fc3");
      else {
        const left = Math.min(...piece.map((p) => p[0])),
          right = Math.max(...piece.map((p) => p[0]));
        const bottom = Math.max(...piece.map((p) => p[1]));
        c.save();
        c.translate(cx, cy + 22);
        c.scale(0.8, 0.8);
        for (const [i, j, v] of piece)
          block(
            c,
            (i - (left + right + 1) / 2) * 30,
            (j - (bottom + 1) / 2) * 30,
            v,
          );
        c.restore();
      }
    }
    preview(
      w.hold,
      left,
      top,
      active(w, "Blaze")
        ? "LOCKED"
        : w.swapped
          ? "HELD"
          : w.hold
            ? "SWAP"
            : "HOLD",
    );
    preview(active(w, "Onyx") ? null : w.next, right, top, "NEXT");
    if (tall) {
      txt(c, "ROWS", left, top + 115, 19, "#c2b3ff");
      txt(c, w.rows, left, top + 150, 31);
      txt(c, "KOs", right, top + 115, 19, "#c2b3ff");
      txt(c, w.wins, right, top + 150, 31);
      txt(c, "ROW", left, top + 245, 20, "#ffe08a");
      txt(c, "24 DMG", left, top + 275, 19);
      txt(c, "ROW", right, top + 245, 19, "#80ffda");
      txt(c, "+10 DEF", right, top + 275, 19);
    } else {
      txt(c, w.wins + (w.wins === 1 ? " KO" : " KOs"), 520, 351, 18, "#ffdb69");
      txt(c, w.rows + (w.rows === 1 ? " row" : " rows"), 520, 379, 16);
      txt(c, "Each row gives 24 damage + 10 guard", 520, 442, 16, "#d0d5ff");
    }
  },
};
