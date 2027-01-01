// Original rooftop duel. All coordinates use the 400 by 300 fight panel.
import { disk, line, poly, rect, star, txt, clamp } from "./studio.js";
const ink = "#17152f",
  cream = "#fff5d0";
const fur = [
  "#65eddf",
  "#ff874f",
  "#b898ff",
  "#ffce50",
  "#8299db",
  "#ff5782",
  "#89c3ff",
];
const skies = [
  ["#41277c", "#fa667d"],
  ["#183668", "#31bbcf"],
  ["#522754", "#ec984c"],
];
function skyline(c, n, t) {
  const [night, dusk] = skies[n % 3];
  const g = c.createLinearGradient(0, 32, 0, 232);
  g.addColorStop(0, night);
  g.addColorStop(1, dusk);
  rect(c, g, 0, 0, 400, 300);
  disk(c, "#ffd89b25", 196, 146, 66);
  disk(c, "#fff3bb", 196, 146, 46);
  for (let i = 0; i < 5; i++)
    rect(c, dusk, 144, 151 + i * 8, 101, 1 + i * 0.65);
  for (let i = 0; i < 28; i++)
    star(
      c,
      (i * 173) % 400,
      58 + ((i * 47) % 86),
      1.8 + Math.sin(i + t * 2),
      "#fff6ca",
    );
  for (let i = 0; i < 18; i++) {
    const x = i * 24 - 6,
      y = 130 + ((i * 137 + n * 73) % 66);
    rect(c, "#352452", x, y, 25, 103);
    if (i % 3 === 0) line(c, "#352452", 2, x + 7, y, x + 7, y - 18);
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 6; k++)
        if ((i + 2 * j + k) % 4)
          rect(
            c,
            j === 2 ? "#fb99a2" : "#fae2a4",
            x + 4 + j * 6,
            y + 6 + k * 9,
            3,
            5,
          );
  }
  for (const x of [14, 386]) {
    rect(c, ink, x - 6, 149, 12, 93, 3);
    rect(c, "#ffd881", x - 3, 153, 6, 27, 2);
  }
  for (let j = 0; j < 3; j++)
    line(c, ink, 4, 0, 176 + j * 23, 400, 176 + j * 23);
  rect(c, "#251c48", 0, 228, 400, 72);
  line(c, "#fc94b9", 3, 0, 228, 400, 228);
  for (let i = 0; i < 12; i++)
    line(c, "#674371", 1, 200 + (i - 6) * 42, 230, 200 + (i - 6) * 84, 295);
}
function glove(c, x, y, col) {
  disk(c, ink, x, y, 16, 15);
  disk(c, col, x, y - 1, 13, 12);
  disk(c, "#ffffff74", x + 2, y - 7, 6, 3);
  disk(c, col, x - 8, y + 5, 6);
}
function fighter(c, x, y, dir, id, t, punch, stun, down, guard) {
  const color = fur[id],
    gloves = dir === 1 ? "#2ab7ff" : "#ff485f";
  c.save();
  c.translate(x, y);
  c.scale(dir, 1);
  disk(c, "#09082698", 0, 0, 44, 8);
  c.translate(punch * 55 - stun * 12, 0);
  c.rotate(-down * 1.36);
  const sway = Math.sin(t * 5 + id);
  for (const f of [-1, 1]) {
    line(c, ink, 15, 2, -31, f * 17, -8);
    rect(c, ink, f * 17 - 9, -12, 26, 13, 6);
    rect(c, cream, f * 17 - 6, -9, 19, 5, 3);
  }
  c.translate(0, -50 + sway * 2 - stun * 5);
  c.rotate(punch * 0.14 - stun * 0.22);
  rect(c, ink, -23, -17, 47, 43, 15);
  rect(c, color, -20, -15, 40, 31, 12);
  rect(c, gloves, -22, 12, 44, 9, 3);
  rect(c, cream, -6, 12, 12, 8, 2);
  // Ears and distinctive head markings for each challenger.
  for (const side of [-1, 1]) {
    const ex = side * 21;
    if (id === 0 || id === 3) {
      disk(c, ink, ex, -52, 11, 22);
      disk(c, color, ex, -52, 8, 19);
      disk(c, cream, ex, -57, 4, 11);
    } else if (id === 2 || id === 5) {
      disk(c, ink, ex, -43, 15);
      disk(c, color, ex, -43, 11);
      disk(c, "#492a52", ex, -43, 7);
    } else {
      poly(c, ink, ex * 1.6, -23, ex * 1.4, -62, ex * 0.23, -41);
      poly(c, color, ex * 1.41, -32, ex * 1.32, -55, ex * 0.56, -39);
    }
  }
  rect(c, ink, -34, -49, 70, 56, 21);
  rect(c, color, -31, -46, 64, 50, 19);
  disk(c, cream, 7, -9, 19, 11);
  if (id === 4 || id === 6) rect(c, ink, -30, -31, 62, 19, 9);
  if (id === 1 || id === 3 || id === 5)
    for (let i = 0; i < 3; i++)
      poly(c, ink, -11 + i * 10, -45, -4 + i * 10, -45, -6 + i * 10, -34);
  if (id === 0 || id === 6) {
    poly(
      c,
      gloves,
      -26,
      -39,
      -55,
      -48 + sway * 4,
      -47,
      -36,
      -60,
      -29,
      -29,
      -32,
    );
    rect(c, ink, -33, -43, 68, 12, 4);
    rect(c, gloves, -32, -41, 66, 8, 3);
    star(c, 9, -37, 7, cream);
  }
  for (const side of [-1, 1]) {
    const ex = 6 + side * 14,
      shade = id === 4 || id === 6 ? "white" : ink;
    if (stun > 0.45 || down > 0.1) {
      line(c, shade, 3, ex - 4, -26, ex + 4, -18);
      line(c, shade, 3, ex + 4, -26, ex - 4, -18);
    } else {
      disk(c, shade, ex, -21, 3.7, 6);
      line(c, shade, 3, ex - 6 * side, -25, ex + 5 * side, -29);
    }
  }
  poly(c, ink, 4, -12, 13, -12, 8, -8);
  line(c, ink, 2, 5, -5, 12, -6);
  const hand = 39 + 57 * punch;
  line(c, ink, 15, 13, 7, hand, -4 - 18 * punch);
  line(c, color, 9, 13, 7, hand, -4 - 18 * punch);
  glove(c, hand, -4 - 18 * punch, gloves);
  glove(c, -19, 6 - 11 * guard, gloves);
  if (guard) line(c, "#80ffff", 4, 54, -41, 61, -13, 54, 16);
  c.restore();
}
function bar(c, x, name, hp, max, color, reverse) {
  txt(c, name, x, 18, 15, "white", "left");
  txt(c, hp + " HP", x + 155, 18, 14, color, "right");
  rect(c, "#403451", x, 31, 155, 11, 4);
  const w = 155 * clamp(hp / max, 0, 1);
  if (w) rect(c, color, x + (reverse ? 155 - w : 0), 31, w, 11, 4);
}
function pulse(t) {
  return Math.sin(Math.PI * clamp(t, 0, 1));
}
export function arena(c, w, t, incoming, notice) {
  c.save();
  c.beginPath();
  c.roundRect(0, 0, 400, 300, 16);
  c.clip();
  skyline(c, w.level, t);
  const e = w.effect,
    age = e?.time ?? 2;
  const a = e?.power ? pulse(age / 0.36) : 0;
  const delay = e?.power ? 0.38 : 0;
  const b = e && (e.hit || e.blocked) ? pulse((age - delay) / 0.36) : 0;
  const ko = w.ko || w.gate?.won;
  fighter(
    c,
    89,
    236,
    1,
    0,
    t,
    a,
    b,
    w.defeat || w.hp === 0 ? clamp((age - delay) * 2, 0, 1) : 0,
    w.guard > 0 || !!e?.blocked,
  );
  fighter(
    c,
    311,
    236,
    -1,
    1 + ((w.level - 1) % 6),
    t,
    b,
    a,
    ko ? clamp((age - 0.12) * 2, 0, 1) : 0,
    false,
  );
  if (a > 0.55 || b > 0.55) {
    const x = a > b ? 243 : 157;
    for (let j = 0; j < 9; j++) {
      const r = j * 0.698;
      line(
        c,
        "#ffdc62",
        3,
        x + Math.cos(r) * 13,
        180 + Math.sin(r) * 13,
        x + Math.cos(r) * 39,
        180 + Math.sin(r) * 39,
      );
    }
    star(c, x, 180, 31, "#fff4a2");
    star(c, x, 180, 19, "white");
  }
  rect(c, "#15132ce8", 0, 0, 400, 53);
  bar(c, 10, "YOU", w.hp, 100, "#63f1df", false);
  bar(c, 235, w.rival, w.enemy, w.enemyMax, "#ff869f", true);
  txt(c, "VS", 200, 23, 20, "#ffdc57");
  txt(c, "#" + w.level, 200, 41, 12);
  rect(c, "#121527df", 8, 60, 119, 26, 9);
  txt(
    c,
    w.boost ? "2×   DEF " + w.guard : "GUARD " + w.guard,
    68,
    73,
    14,
    "#8fffea",
  );
  if (notice) {
    const blocked = notice.includes("BLOCK") || notice.includes("CANCEL");
    rect(
      c,
      blocked ? "#075f58" : w.specialLeft ? "#6433ab" : "#962441",
      134,
      59,
      258,
      29,
      9,
    );
    txt(c, notice, 263, 74, notice.length > 23 ? 14 : 16, "#fff");
  } else {
    rect(c, "#231431dc", 286, 60, 106, 26, 9);
    txt(c, w.score, 339, 73, 15, "#ffe397");
  }
  let message = "";
  if (ko) message = "K.O.!";
  else if (w.defeat || !w.hp) message = "K.O.!";
  else if (e?.power && age < delay + 0.28)
    message = (e.rows > 1 ? "MULTI" : "PUNCH") + " −" + e.power;
  else if (e?.hit) message = "HIT −" + e.hit;
  else if (e?.blocked) message = "BLOCK!";
  else if (e?.power) message = "−" + e.power + " HP";
  if (message) {
    const size = message === "K.O.!" ? 48 : 23;
    txt(c, message, 201, 116, size, ink);
    txt(c, message, 199, 113, size, "#fff288");
  }
  rect(c, w.turns === 1 ? "#97264b" : "#19162f", 0, 248, 400, 52);
  const heavy = (w.strikes + 1) % 3 === 0;
  const warning =
    (heavy ? "HEAVY " : "") +
    "HIT  −" +
    incoming +
    "   ·   " +
    (w.turns === 1 ? "NEXT DROP" : "IN " + w.turns + " DROPS");
  txt(
    c,
    ko ? "VICTORY" : !w.hp ? "DEFEAT" : warning,
    200,
    266,
    18,
    w.turns === 1 ? "white" : "#ffd78e",
  );
  for (let i = 0; i < w.delay; i++)
    rect(
      c,
      i < w.turns ? (heavy ? "#ff6795" : "#ffd473") : "#433b61",
      18 + (i * 366) / w.delay,
      284,
      366 / w.delay - 4,
      7,
      3,
    );
  c.restore();
}
export function fightCover(c) {
  c.save();
  c.scale(1.8, 1.8);
  skyline(c, 1, 1);
  fighter(c, 89, 236, 1, 0, 0, 0.62, 0, 0, 0);
  fighter(c, 311, 236, -1, 1, 0, 0.62, 0, 0, 0);
  const tiles = [
    [
      "#58f3d0",
      [
        [0, 1],
        [1, 1],
        [2, 1],
        [3, 1],
      ],
    ],
    [
      "#ada0ff",
      [
        [6, 1],
        [7, 0],
        [7, 1],
        [8, 1],
      ],
    ],
    [
      "#ffcd52",
      [
        [12, 0],
        [13, 0],
        [12, 1],
        [13, 1],
      ],
    ],
  ];
  for (const [color, shape] of tiles)
    for (const [x, y] of shape)
      rect(c, color, 25 + x * 25, 20 + y * 25, 23, 23, 4);
  txt(c, "VS", 200, 114, 42, ink);
  txt(c, "VS", 198, 110, 42, "#ffef95");
  c.restore();
}
