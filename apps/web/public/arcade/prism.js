import { arena } from "./ring.js";
import { rect, line, txt, disk, star, colors, bg, poly } from "./studio.js";
const W = 10,
  H = 15,
  S = 30;
function layout(w) {
  const h = w.viewHeight || 480,
    tall = h >= 750;
  const size = tall ? Math.floor((h * 0.59 - 16) / H) : S;
  return {
    h,
    tall,
    size,
    x: tall ? 360 - (size * W) / 2 : 18,
    y: tall ? h - size * H - 10 : 15,
  };
}
const rivals = ["Pepper", "Boulder", "Flash", "Onyx", "Blaze", "Storm"];
function opponent(w) {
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
function duel(w, rows, matched, chain, a) {
  const heavy = attackPower(w);
  // Resolve the player's move first. Winning a round cancels any counter.
  let power =
    rows * 24 +
    Math.ceil(matched * 1.5) +
    Math.max(0, chain - 1) * 8 +
    Math.max(0, rows - 1) * 12;
  if (power && w.boost) {
    power *= 2;
    w.boost = false;
  }
  w.guard = Math.min(36, w.guard + Math.floor(matched / 4) * 6 + rows * 10);
  w.enemy = Math.max(0, w.enemy - power);
  w.rows += rows;
  w.turns--;
  let hit = 0,
    blocked = 0;
  if (!w.enemy) {
    w.wins++;
    w.score += w.level * 500;
    w.ko = 1.25;
    a.sound(320, 0.28, 1300);
  } else if (w.turns === 0) {
    blocked = Math.min(heavy, w.guard);
    hit = heavy - blocked;
    w.guard -= blocked;
    w.hp = Math.max(0, w.hp - hit);
    w.strikes++;
    w.turns = w.delay;
    if (hit) a.hit();
    else a.sound(480, 0.16, 990);
    if (!w.hp) w.defeat = true;
  }
  if (power || hit || blocked)
    w.effect = { power, rows, chain, hit, blocked, time: 0 };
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
          ["Shatter", "Remove the bottom two rows"],
          ["First aid", "Restore 20 HP"],
          ["Guard", "Block 18 damage"],
        ],
      };
}

function roll(w) {
  // Start with pairs. Later bars add one gem but still only two colours per piece.
  const first = 1 + Math.floor(Math.random() * 3);
  const piece = [
    [0, 0, first],
    [1, 0, 1 + Math.floor(Math.random() * 3)],
  ];
  if (w.level >= 4 && Math.random() < 0.32) piece.push([-1, 0, first]);
  return piece;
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
  const remove = new Set(),
    seen = new Set();
  for (let y = 0; y < H; y++)
    if (board.slice(y * W, y * W + W).every(Boolean))
      for (let x = 0; x < W; x++) remove.add(y * W + x);
  for (let i = 0; i < W * H; i++) {
    if (!board[i] || seen.has(i)) continue;
    const match = [i];
    seen.add(i);
    for (const j of match)
      for (const k of [j - 1, j + 1, j - W, j + W]) {
        if (
          board[k] === board[i] &&
          !seen.has(k) &&
          Math.abs((k % W) - (j % W)) <= 1
        ) {
          match.push(k);
          seen.add(k);
        }
      }
    if (match.length >= 4) match.forEach((k) => remove.add(k));
  }
  for (const i of remove) board[i] = 0;
  if (remove.size)
    for (let x = 0; x < W; x++) {
      let to = H - 1;
      for (let y = H - 1; y >= 0; y--)
        if (board[y * W + x]) board[to-- * W + x] = board[y * W + x];
      while (to >= 0) board[to-- * W + x] = 0;
    }
  return [...remove];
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
  let chain = 0,
    rows = 0,
    matched = 0;
  const { x: bx, y: by, size } = layout(w);
  for (;;) {
    let full = 0;
    for (let i = 0; i < H; i++)
      if (w.board.slice(i * W, (i + 1) * W).every(Boolean)) full++;
    const cells = clear(w.board);
    rows += full;
    matched += cells.length - full * W;
    if (!cells.length) break;
    chain++;
    w.score += cells.length * 25 * chain;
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
  if (chain) {
    a.sound(450, 0.22, 1350);
    w.bestChain = Math.max(w.bestChain, chain);
    if (chain > 1)
      a.burst(bx + size * 5, by + 170, "#fff69d", chain + "× COMBO");
  } else a.sound(130, 0.08, 85);
  if (w.slow) w.slow--;
  duel(w, rows, matched, chain, a);
  if (w.ko || w.defeat) return;
  push(w);
  if (!w.over && w.untilQuiz >= [0, 4, 6, 9][a.pace]) {
    if (w.effect) w.pending = true;
    else ask(w, false);
  }
}
function gem(c, x, y, n, ghost = false) {
  const col = colors[n - 1];
  c.globalAlpha = ghost ? 0.26 : 1;
  rect(c, col, x + 1, y + 1, 28, 28, 7);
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
  if (n === 1) star(c, x + 15, y + 15, 9, "#842142");
  if (n === 2) disk(c, "#087274", x + 15, y + 15, 6);
  if (n === 3) poly(c, "#8f4e0b", x + 15, y + 7, x + 8, y + 21, x + 22, y + 21);
  if (n === 4) rect(c, "#54299b", x + 10, y + 10, 10, 10, 2);
  if (n === 5) line(c, "#1c5579", 4, x + 10, y + 19, x + 20, y + 10);
  c.globalAlpha = 1;
}
export const prism = {
  title: "Prism Drop",
  genre: "PUZZLE FIGHTER",
  portrait: true,
  help: "Fill a row to punch for 24 damage. Match 4 connected gems of one colour for a jab and guard. The countdown shows drops until you get hit. Arrows move, ↑ rotates, Space drops.",
  buttons: [
    ["ArrowLeft", "◀"],
    ["ArrowUp", "Rotate"],
    ["ArrowRight", "▶"],
    ["Space", "Drop"],
    ["KeyC", (w) => (w.swapped ? "Used" : w.hold ? "Swap" : "Hold")],
  ],
  restore(w) {
    if (w.enemy == null) init(w);
    if (w.board.length !== 112) return;
    const old = w.board;
    w.board = Array(W * H).fill(0);
    old.forEach((cell, i) => {
      w.board[(1 + Math.floor(i / 8)) * W + 1 + (i % 8)] = cell;
    });
    w.x++;
    w.y++;
  },
  start() {
    const w = {
      score: 0,
      level: 1,
      board: Array(W * H).fill(0),
      cleared: 0,
      bestChain: 0,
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
    if (k === "KeyC") {
      if (w.swapped) return;
      const next = w.hold ?? w.next;
      if (!fits(w, 4, 0, next)) {
        a.sound(140);
        return;
      }
      // Store the unrotated piece so it always fits the top row.
      const waiting = w.p.map(([, , v], i) => [[0, 1, -1][i], 0, v]);
      if (w.p.length > 3) {
        return;
      }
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
    if (k === "ArrowUp") {
      const p = w.p.map(([x, y, v]) => [-y, x, v]);
      for (const n of [0, -1, 1])
        if (fits(w, w.x + n, Math.max(1, w.y), p)) {
          w.p = p;
          w.x += n;
          w.y = Math.max(1, w.y);
          a.sound(220, 0.04, 350);
          break;
        }
    }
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
        : Math.max(0.36, 1.04 - w.level * 0.038) * (w.slow ? 2 : 1))
    ) {
      w.timer = 0;
      if (fits(w, w.x, w.y + 1)) w.y++;
      else land(w, a);
    }
  },
  reward(w, i, b = 0) {
    if (w.gate?.fight) {
      if (w.gate.won) {
        w.level++;
        opponent(w);
        w.hp = Math.min(100, w.hp + 15 + (i === 0 ? 35 : 0) + b * 3);
        w.guard = i === 2 ? 30 : 0;
        w.boost = i === 1;
        w.board.fill(0);
        w.swapped = false;
        push(w);
      } else if (i === 0) {
        const n = (2 + b) * W;
        w.board = Array(n).fill(0).concat(w.board.slice(0, -n));
      } else if (i === 1) w.hp = Math.min(100, w.hp + 20 + b * 4);
      else w.guard = Math.min(36, w.guard + 18 + b * 4);
      w.score += 100 * (1 + b);
      return;
    }
    // Finish any quiz already open in an earlier save using its original rewards.
    if (i === 0) {
      const n = (2 + b) * W;
      w.board = Array(n).fill(0).concat(w.board.slice(0, -n));
    }
    if (i === 1) w.slow = 6 + b;
    if (i === 2) {
      const common = [1, 2, 3, 4, 5].sort(
        (a, b) =>
          w.board.filter((v) => v === b).length -
          w.board.filter((v) => v === a).length,
      )[0];
      for (let x = 0; x < W; x++) {
        let to = H - 1;
        for (let y = H - 1; y >= 0; y--) {
          const n = w.board[y * W + x];
          if (n && n !== common) w.board[to-- * W + x] = n;
        }
        while (to >= 0) w.board[to-- * W + x] = 0;
      }
    }
    w.score += 100 * (1 + b);
  },
  paint(c, w, t) {
    const { x, y, h, size, tall } = layout(w);
    rect(c, "#0e0d25", 0, 0, 720, h);
    for (let i = 0; i < 62; i++)
      star(c, (i * 137) % 720, (i * 431) % h, 2 + Math.sin(t + i), "#9885d84d");
    const scale = tall ? Math.min(1.75, (y - 14) / 300) : 0.94;
    c.save();
    c.translate(tall ? 360 - scale * 200 : 333, tall ? 4 : 17);
    c.scale(scale, scale);
    arena(c, w, t, attackPower(w));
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
      if (w.board[i]) gem(c, x, y, w.board[i]);
      else rect(c, "#1d2044", x + 1, y + 1, 28, 28, 5);
    }
    if (!w.ko && !w.defeat && !w.gate?.won) {
      let ghost = w.y;
      while (fits(w, w.x, ghost + 1)) ghost++;
      for (const [i, j, v] of w.p) {
        gem(c, X + (w.x + i) * S, Y + (ghost + j) * S, v, true);
        gem(c, X + (w.x + i) * S, Y + (w.y + j) * S, v);
      }
    }
    c.restore();
    function preview(piece, cx, cy, label) {
      rect(c, "#29244c", cx - 66, cy - 36, 132, 90, 14);
      txt(c, label, cx, cy - 15, 18, "#aae8ff");
      if (!piece) txt(c, "—", cx, cy + 20, 24, "#958fc3");
      else {
        const left = Math.min(...piece.map((p) => p[0])),
          right = Math.max(...piece.map((p) => p[0]));
        for (const [i, j, v] of piece)
          gem(c, cx - 15 + (i - (left + right) / 2) * 30, cy + 6 + j * 30, v);
      }
    }
    const left = tall ? x / 2 : 408,
      right = tall ? 720 - x / 2 : 632,
      top = tall ? y + 62 : 354;
    preview(w.hold, left, top, w.swapped ? "HELD" : "HOLD");
    preview(w.next, right, top, "NEXT");
    if (tall) {
      txt(c, "ROWS", left, top + 115, 19, "#c2b3ff");
      txt(c, w.rows, left, top + 150, 31);
      txt(c, "KOs", right, top + 115, 19, "#c2b3ff");
      txt(c, w.wins, right, top + 150, 31);
      txt(c, "ROW", left, top + 245, 20, "#ffe08a");
      txt(c, "24 DMG", left, top + 275, 19);
      txt(c, "4 GEMS", right, top + 245, 19, "#80ffda");
      txt(c, "+6 DEF", right, top + 275, 19);
    } else {
      txt(c, w.wins + (w.wins === 1 ? " KO" : " KOs"), 520, 351, 18, "#ffdb69");
      txt(c, w.rows + (w.rows === 1 ? " row" : " rows"), 520, 379, 16);
      txt(
        c,
        "Row = 24 damage   ·   Match 4 = jab + guard",
        520,
        442,
        16,
        "#d0d5ff",
      );
    }
  },
};
