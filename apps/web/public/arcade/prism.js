import { rect, line, txt, disk, star, colors, bg, poly } from "./studio.js";
const W = 10,
  H = 15,
  S = 30,
  X = 210,
  Y = 15;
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
  if (!fits(w, w.x, w.y)) w.over = "The vault filled up";
}
function land(w, a) {
  for (const [x, y, v] of w.p) w.board[(w.y + y) * W + x + w.x] = v;
  let chain = 0;
  for (;;) {
    const cells = clear(w.board);
    if (!cells.length) break;
    chain++;
    w.score += cells.length * 25 * chain;
    w.cleared += cells.length;
    for (const i of cells)
      a.burst(
        X + ((i % W) + 0.5) * S,
        Y + (Math.floor(i / W) + 0.5) * S,
        "#fff5b7",
        "",
        5,
      );
  }
  w.level = 1 + Math.floor(w.cleared / 22);
  w.pieces++;
  w.swapped = false;
  if (chain) {
    a.sound(450, 0.22, 1350);
    w.bestChain = Math.max(w.bestChain, chain);
    a.burst(360, 198, "#fff69d", chain + "× CLEAR!");
  } else a.sound(130, 0.08, 85);
  if (w.slow) w.slow--;
  push(w);
  if (!w.over && w.pieces % [0, 4, 6, 9][a.pace] === 0) {
    w.gate = {
      title: "Power up the vault",
      why: "Choose a tool for the next drop.",
      options: [
        ["Shatter", "Erase the bottom two rows"],
        ["Slow time", "Half speed for six drops"],
        ["Colour sweep", "Clear the most common colour"],
      ],
    };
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
  genre: "FALLING GEMS",
  help: "Start with pairs in three colours. Connect four matching gems or fill a row. Hold saves one piece. Swap once per drop. Arrows move, ↑ rotates, Space drops. Tap the board to rotate or move sideways.",
  buttons: [
    ["ArrowLeft", "◀"],
    ["ArrowUp", "Rotate"],
    ["ArrowRight", "▶"],
    ["Space", "Drop"],
    ["KeyC", (w) => (w.swapped ? "Used" : w.hold ? "Swap" : "Hold")],
  ],
  restore(w) {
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
    w.next = roll(w);
    push(w);
    return w;
  },
  status: (w) =>
    "Level " +
    w.level +
    " · " +
    w.cleared +
    " cleared · " +
    w.score +
    " points",
  action(w, k, a) {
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
      if (k[0] < X || k[0] >= X + W * S) return;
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
    bg(c, "#27195d", "#0c1637");
    for (let j = 0; j < 75; j++)
      star(
        c,
        (j * 191) % 720,
        (j * 43) % 480,
        2 + Math.sin(t + j) * 2,
        "#93aeed80",
      );
    rect(c, "#9363e6", X - 6, Y - 6, W * S + 12, H * S + 12, 9);
    rect(c, "#0e1030", X - 3, Y - 3, W * S + 6, H * S + 6, 7);
    for (let i = 0; i < W * H; i++) {
      const x = X + (i % W) * S,
        y = Y + Math.floor(i / W) * S;
      if (w.board[i]) gem(c, x, y, w.board[i]);
      else rect(c, "#1d2044", x + 1, y + 1, 28, 28, 5);
    }
    let ghost = w.y;
    while (fits(w, w.x, ghost + 1)) ghost++;
    for (const [i, j, v] of w.p) {
      gem(c, X + (w.x + i) * S, Y + (ghost + j) * S, v, true);
      gem(c, X + (w.x + i) * S, Y + (w.y + j) * S, v);
    }
    if (w.hold) {
      txt(
        c,
        w.swapped ? "HELD" : "SWAP",
        108,
        408,
        16,
        w.swapped ? "#a5baff" : "#82eed4",
      );
      for (const [i, j, v] of w.hold) gem(c, 88 + i * S, 424 + j * S, v);
    }
    txt(c, "NEXT", 596, 70, 19, "#82eed4");
    for (const [i, j, v] of w.next) gem(c, 573 + i * S, 105 + j * S, v);
    for (const [i, [title, value]] of [
      ["SCORE", w.score],
      ["LEVEL", w.level],
      ["BEST CHAIN", w.bestChain + "×"],
    ].entries()) {
      txt(c, title, 112, 92 + i * 122, 19, "#a5baff");
      txt(c, value, 112, 137 + i * 122, 34);
    }
    txt(c, "MATCH 4", 597, 243, 21, "#ffc35e");
    for (let n = 0; n < 4; n++) gem(c, 537 + n * S, 269, 2);
    txt(c, "OR FILL", 597, 341, 19);
    txt(c, "A ROW", 597, 368, 19);
    if (w.slow) txt(c, "SLOW ×" + w.slow, 597, 418, 22, "#ff98df");
  },
};
