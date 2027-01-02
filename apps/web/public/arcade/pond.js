import { clamp, disk, frog, line, lotus, rect, star, txt } from "./studio.js";

const Y = (row) => 113 + 64 * row;
const mod = (a, n) => ((a % n) + n) % n;
const goals = [120, 360, 600];
const hopTime = 0.19;
const seasons = [
  ["#128caa", "#20baca", "#76cc69", "#a3df63", "#eac178"],
  ["#4566be", "#539dda", "#6dbc95", "#b3d87b", "#efad75"],
  ["#354291", "#456ac2", "#59ac9a", "#79cc90", "#c79ac5"],
];
function start() {
  return {
    x: 360,
    row: 10,
    level: 1,
    time: 0,
    lives: 3,
    score: 0,
    best: 0,
    checkpoint: false,
    top: 10,
    flies: 0,
    combo: 0,
    grace: 0,
    flash: 0,
    hop: null,
    next: null,
  };
}
// One repeating pattern per lane. The same geometry drives drawing and landing.
export function lane(level, row) {
  if (
    row === 10 ||
    row === 5 ||
    row === 0 ||
    (row === 3 && level < 3) ||
    (row === 7 && level === 1)
  )
    return null;
  const water = row < 5;
  const seed = level * 17 + row * 31;
  const speed =
    (row % 2 === level % 2 ? 1 : -1) *
    (water ? 46 + (seed % 27) : 76 + (seed % 51)) *
    Math.min(1.85, 1 + (level - 1) * 0.085);
  const gap = water
    ? 320 + (seed % 3) * 18
    : 330 + (seed % 81) - Math.min(72, level * 6);
  const half = water ? 74 - Math.min(24, (level - 1) * 3) : 31 + 5 * (seed % 3);
  // Leave a clear route for the first two hops while learning the controls.
  const offset =
    level === 1 && row === 9
      ? 70
      : level === 1 && row === 8
        ? 255
        : (seed * 47) % gap;
  return { water, speed, gap, half, offset };
}
function first(l, t) {
  return mod(l.offset + l.speed * t, l.gap) - l.gap;
}
function distance(l, t, x) {
  return mod(x - first(l, t) + l.gap / 2, l.gap) - l.gap / 2;
}
function move(w, key, a) {
  if (w.over || w.gate || w.grace > 0.45 || w.clear > 0) return;
  if (Array.isArray(key)) {
    const x = key[0] - w.x,
      y = key[1] - Y(w.row);
    key =
      Math.abs(x) > Math.abs(y)
        ? x < 0
          ? "ArrowLeft"
          : "ArrowRight"
        : y > 0
          ? "ArrowDown"
          : "ArrowUp";
  }
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key))
    return;
  if (w.hop) {
    w.next = key;
    return;
  }
  const row = clamp(
    w.row + (key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0),
    0,
    10,
  );
  const x = clamp(
    w.x + (key === "ArrowLeft" ? -60 : key === "ArrowRight" ? 60 : 0),
    26,
    694,
  );
  if (row === w.row && w.x === x) return;
  w.hop = { x, row, age: 0 };
  a.sound(340, 0.11, 680, 0.045);
}
function lose(w, a, why) {
  a.burst(w.x, Y(w.row), "#fff2b3", why, 16, 42);
  a.hit();
  a.sound(310, 0.3, 86);
  w.lives--;
  w.gate = {
    pondEvent: "heart",
    title: w.lives
      ? "Heart lost · ハートを失った"
      : "Last heart · 最後のハート",
  };
  w.combo = 0;
  w.hop = w.next = null;
  if (!w.lives) {
    w.over = "Out of hearts";
    return;
  }
  w.x = 360;
  w.row = w.checkpoint ? 5 : 10;
  w.grace = 0.9;
}
function collect(w, a) {
  const ix = [8, 5, 2].indexOf(w.row);
  if (ix < 0 || w.flies & (1 << ix)) return;
  if (Math.abs(w.x - flyX(w, ix)) > 34) return;
  w.flies |= 1 << ix;
  w.combo++;
  const points = w.combo * 50;
  w.score += points;
  a.burst(w.x, Y(w.row) - 18, "#ffe760", "+" + points);
  a.sound(690, 0.17, 1090);
}
function flyX(w, i) {
  if (i === 2) {
    const l = lane(w.level, 2);
    return mod(l.offset + l.speed * w.time + 70, 2 * l.gap) - 70;
  }
  return 180 + 120 * ((w.level * 3 + i * 2) % 4);
}
function tick(w, a, dt) {
  if (w.over || w.gate) return;
  if (w.clear > 0) {
    w.clear -= dt;
    if (w.clear <= 0) {
      w.level++;
      w.x = 360;
      w.row = 10;
      w.top = 10;
      w.time = 0;
      w.flies = 0;
      w.combo = 0;
      w.checkpoint = false;
      w.flash = 0;
    }
    return;
  }
  w.time += dt;
  w.grace = Math.max(0, w.grace - dt);
  w.flash = Math.max(0, w.flash - dt);
  const h = w.hop;
  if (h) {
    h.age += dt;
    if (h.age < hopTime) return;
    w.x = h.x;
    w.row = h.row;
    w.hop = null;
  }
  const l = lane(w.level, w.row);
  if (l) {
    if (l.water) {
      if (!h) w.x += l.speed * dt;
      if (
        w.x < 15 ||
        w.x > 705 ||
        Math.abs(distance(l, w.time, w.x)) > l.half - 5
      )
        return lose(w, a, "Splash!");
    } else if (Math.abs(distance(l, w.time, w.x)) < l.half + 10)
      return lose(w, a, "Ouch!");
  }
  if (w.row < w.top) {
    w.score += 10;
    w.top = w.row;
    if (w.row === 5) {
      w.checkpoint = true;
      w.flash = 1.15;
      a.sound(570, 0.22, 950);
    }
  }
  collect(w, a);
  if (w.row === 0 && goals.some((x) => Math.abs(w.x - x) <= 48)) {
    w.bonus = 200 + (w.flies === 7 ? 300 : 0);
    w.score += w.bonus;
    w.clear = 1.4;
    w.gate = {
      pondEvent: "clear",
      title: "Pond " + w.level + " cleared! · クリア！",
    };
    w.next = null;
    if (w.flies === 7) w.lives = Math.min(3, w.lives + 1);
    a.burst(w.x, Y(0), "#fff29a", "", 32, 80);
    [523, 659, 784, 1047].forEach((n, i) =>
      a.sound(n, 0.16, n, 0.05, "triangle", i * 0.09),
    );
    return;
  }
  if (!w.hop && w.next) {
    const key = w.next;
    w.next = null;
    move(w, key, a);
  }
}
function log(c, x, y, half) {
  const left = x - half;
  disk(c, "#064e7455", x, y + 10, half + 7, 21);
  rect(c, "#b6fff0aa", left - 5, y + 12, half * 2 + 10, 9, 5);
  rect(c, "#60393b", left, y - 22, 2 * half, 46, 15);
  rect(c, "#ac572e", left + 3, y - 20, 2 * half - 6, 38, 14);
  rect(c, "#e89141", left + 5, y - 19, 2 * half - 10, 26, 12);
  rect(c, "#ffbf65", left + 12, y - 16, half, 5, 3);
  for (let i = 0; i < 3; i++)
    rect(
      c,
      "#904727",
      left + half * (0.25 + i * 0.51),
      y - 6 + i * 7,
      half * 0.34,
      4,
      2,
    );
  disk(c, "#623137", left + 10, y, 12, 22);
  disk(c, "#ffd084", left + 10, y, 9, 18);
  disk(c, "#a35736", left + 10, y, 6, 12);
  disk(c, "#ffd084", left + 10, y, 3, 7);
  for (let i = 0; i < 4; i++)
    disk(c, "#599c43", x + half - 21 - i * 10, y - 15, 9, 7 - (i % 2) * 3);
}
function bug(c, x, y, l, t, row) {
  c.save();
  c.translate(x, y);
  c.scale((Math.sign(l.speed) * l.half) / 38, 1);
  disk(c, "#60343953", 0, 16, 41, 12);
  const col = row % 2 ? "#f44849" : "#8355d1";
  for (let i = -1; i <= 1; i++)
    for (const s of [-1, 1]) {
      const dx = i * 16 - 8;
      line(
        c,
        "#382643",
        5,
        dx,
        10 * s,
        dx + Math.cos(t * 18 + i * 3) * 5,
        22 * s,
      );
    }
  for (const side of [-1, 1]) line(c, "#382643", 3, 28, 0, 40, side * 17);
  disk(c, "#281e41", 21, 0, 17, 18);
  disk(c, "white", 27, -6, 5);
  disk(c, "#241f44", 29, -6, 2.8);
  disk(c, "#33203f", -8, -2, 31, 23);
  disk(c, col, -8, -3, 28, 20);
  line(c, "#502043", 3, -36, -2, 18, -2);
  for (let i = 0; i < 3; i++)
    for (let j of [-1, 1]) disk(c, "#362246", i * 16 - 24, j * 9 - 2, 4.5);
  disk(c, "#ffffff80", -15, -16, 10, 3);
  c.restore();
}
function glow(c, x, y, t) {
  const r = 2 * Math.sin(t * 5);
  disk(c, "#ffea5570", x, y, 21 + r);
  disk(c, "#ffe9a2", x - 8, y - 7, 7, 4 + r);
  disk(c, "#ffe9a2", x + 8, y - 7, 7, 4 + r);
  disk(c, "#734431", x, y, 10);
  disk(c, "#ffc534", x, y, 8);
  star(c, x, y, 7, "#fffeda");
}
function paint(c, w) {
  const [deep, water, grass, leaf, path] = seasons[(w.level - 1) % 3];
  rect(c, deep, 0, 0, 720, 800);
  for (let row = 0; row <= 10; row++) {
    const y = Y(row),
      l = lane(w.level, row);
    if (!l) {
      rect(c, grass, 0, y - 32, 720, 64);
      rect(c, leaf, 0, y - 29, 720, 51);
      for (let i = 0; i < 28; i++) {
        const x = (i * 97 + row * 23) % 720,
          b = y - 17 + ((i * 29) % 40);
        line(c, "#277c5766", 3, x - 4, b - 4, x, b, x + 4, b - 6);
        if (i % 6 === 0) {
          disk(c, "#fff6dc", x, b, 6);
          disk(c, "#ffc33a", x, b, 3);
        }
      }
      if (!row) for (const x of goals) lotus(c, x, y + 6, 1.08);
      if (row === 5) {
        line(c, "#663a36", 5, 44, y - 23, 44, y + 20);
        rect(c, w.checkpoint ? "#006b5c" : "#273156", 45, y - 23, 111, 31, 6);
        txt(c, w.checkpoint ? "SAVED ✓" : "HALFWAY", 101, y - 7, 17);
      }
      continue;
    }
    if (l.water) {
      rect(c, row % 2 ? water : deep, 0, y - 32, 720, 64);
      for (let i = 0; i < 15; i++) {
        let a = mod(i * 137 + l.speed * w.time * 0.6, 770) - 40;
        rect(
          c,
          "#c5ffff77",
          a,
          y - 25 + ((i * 13) % 52),
          13 + (i % 4) * 8,
          4,
          2,
        );
      }
    } else {
      rect(c, path, 0, y - 32, 720, 64);
      rect(c, "#894b4135", 0, y - 32, 720, 3);
      for (let i = 0; i < 21; i++)
        disk(c, "#89434a30", (i * 93) % 720, y - 23 + ((i * 37) % 50), 7, 3);
    }
    for (let i = 0; i < 8; i++) {
      const x = i * 94 + 32,
        d = Math.sign(l.speed);
      line(
        c,
        l.water ? "#ffffff70" : "#744e5555",
        4,
        x - d * 7,
        y - 7,
        x,
        y,
        x - d * 7,
        y + 7,
      );
    }
    for (let x = first(l, w.time); x < 720 + l.half; x += l.gap) {
      if (l.water) log(c, x, y, l.half);
      else bug(c, x, y, l, w.time, row);
    }
  }
  [8, 5, 2].forEach((r, i) => {
    if (!(w.flies & (1 << i))) glow(c, flyX(w, i), Y(r), w.time);
  });
  const h = w.hop,
    f = h ? clamp(h.age / hopTime, 0, 1) : 0,
    jump = Math.sin(f * Math.PI);
  const x = w.x + ((h?.x ?? w.x) - w.x) * f,
    y = Y(w.row + ((h?.row ?? w.row) - w.row) * f);
  disk(c, "#14324b66", x, y + 18, 25 - jump * 5, 8);
  frog(c, x, y - 4 - 27 * jump, 1.08 + 0.11 * jump, jump, w.time % 3.7 < 0.11);
  rect(c, "#182345", 0, 0, 720, 78);
  txt(c, "POND " + w.level, 20, 38, 27, "#a7ffe4", "left");
  for (let i = 0; i < 3; i++)
    txt(c, "♥", 182 + i * 33, 38, 34, i < w.lives ? "#ff6982" : "#4d5578");
  for (let i = 0; i < 3; i++) {
    disk(c, "#37456a", 323 + i * 38, 38, 15);
    star(c, 323 + i * 38, 38, 13, w.flies & (1 << i) ? "#ffda4f" : "#7482a1");
  }
  txt(c, "SCORE", 489, 38, 21, "#a7ffe4");
  txt(c, String(w.score), 694, 38, 30, "#fff", "right");
  if (w.clear > 0 || w.flash > 0 || w.grace > 0.45) {
    rect(c, "#1c254bec", 135, 485, 450, 58, 20);
    txt(
      c,
      w.clear > 0
        ? (w.flies === 7 ? "Perfect pond!" : "Across!") + " +" + w.bonus
        : w.grace > 0.45
          ? "Try again!"
          : "Checkpoint!",
      360,
      514,
      29,
      "#fff2bb",
    );
  }
}
export const pond = {
  title: "Pond Hop",
  genre: "RIVER CROSSING",
  height: 800,
  eventQuiz: true,
  help: "Hop to a pink lotus. Dodge beetles and ride the logs. Tap toward a destination or use the arrows. Reach the flag to save your place. Catch all 3 fireflies for a bonus and a heart! Answer a question after each crossing or lost heart.",
  buttons: [
    ["ArrowLeft", "←"],
    ["ArrowUp", "↑"],
    ["ArrowDown", "↓"],
    ["ArrowRight", "→"],
  ],
  start,
  restore(w) {
    w.next = null;
    // Retire old timed questions without discarding progress or new event questions.
    if (w.gate?.timed) w.gate = null;
    delete w.quizSeconds;
    // A save on an old log tip may now be over water. Return to safe footing.
    const l = lane(w.level, w.row);
    if (l?.water && !w.hop && !w.over) {
      const offset = distance(l, w.time, w.x);
      if (Math.abs(offset) > l.half - 5) {
        const center = w.x - offset;
        w.x = center >= 26 && center <= 694 ? center : 360;
        if (w.x !== center) w.row = w.checkpoint ? 5 : 10;
      }
    }
  },
  revive(w) {
    w.lives = 1;
    w.row = w.checkpoint ? 5 : 10;
    w.x = 360;
    w.hop = w.next = null;
    w.grace = 0.9;
  },
  action: move,
  tick,
  paint,
  status: (w) =>
    "Pond " + w.level + " · " + w.score + " points · " + w.lives + " hearts",
};
