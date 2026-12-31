import { box, poly, dot, sky, label, clamp } from "./paint.js";
const regions = [
  "Wind Cliffs",
  "Cloud Garden",
  "Copper Ridge",
  "Indigo Reach",
  "Star Summit",
];
const start = () => ({
  level: 0,
  x: 75,
  y: 310,
  vx: 0,
  vy: 0,
  t: 0,
  gems: [],
  flag: 0,
  ground: 0.1,
  cleared: false,
  stars: 0,
  fuel: 0,
});
export function platforms(level) {
  const result = [];
  let x = 0;
  for (let i = 0; i < 13; i++) {
    const width = i % 6 === 0 ? 245 : 150 + ((i + level) % 3) * 19;
    const y =
      310 -
      [0, 45, 90, 60, 120, 70, 10, 60, 85, 140, 110, 55, 20][i] +
      (i % 6 ? 10 * Math.sin(level * i) : 0);
    result.push({ x, y, width, enemy: i % 6 !== 0 && (i + level) % 3 === 1 });
    x += width + 54 + level * 7 + ((i * 13) % 31);
  }
  return result;
}
const maps = regions.map((_, i) => platforms(i));
const bug = (p, t) => p.x + p.width / 2 + Math.sin(t * 2 + p.x) * 38;
function respawn(w) {
  const p = maps[w.level][w.flag];
  Object.assign(w, { x: p.x + 42, y: p.y, vx: 0, vy: 0, ground: 0.1 });
}
function step(w, k, press, dt) {
  if (w.cleared) return;
  const map = maps[w.level];
  w.t += dt;
  if (press.has("KeyR")) respawn(w);
  const dir = Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft"));
  w.vx += (dir * 300 - w.vx) * dt * 15;
  if (press.has("Space")) w.buffer = 0.14;
  if (w.buffer > 0 && w.ground > 0) {
    w.vy = -600;
    w.ground = 0;
    w.buffer = 0;
  }
  w.buffer = Math.max(0, (w.buffer || 0) - dt);
  w.ground = Math.max(0, w.ground - dt);
  const prev = w.y;
  w.vy += 1400 * dt;
  w.x = clamp(w.x + w.vx * dt, 14, map[12].x + 215);
  w.y += w.vy * dt;
  for (const [i, p] of map.entries()) {
    if (w.x < p.x - 10 || w.x > p.x + p.width + 10) continue;
    if (
      p.enemy &&
      Math.abs(w.x - bug(p, w.t)) < 24 &&
      w.y > p.y - 26 &&
      w.y < p.y + 15
    ) {
      if (prev <= p.y - 22 && w.vy > 0) {
        w.vy = -490;
        w.y = p.y - 27;
      } else return respawn(w);
    }
    if (prev <= p.y && w.y >= p.y && w.vy >= 0) {
      w.y = p.y;
      w.vy = 0;
      w.ground = 0.105;
      if (i === 6) w.flag = 6;
      if (i === 12 && w.x > p.x + 132) {
        w.cleared = true;
        w.stars += w.gems.length;
      }
    }
    if (
      i !== 12 &&
      !w.gems.includes(i) &&
      Math.hypot(w.x - p.x - p.width / 2, w.y - 24 - (p.y - 55)) < 38
    )
      w.gems.push(i);
  }
  if (w.y > 475) respawn(w);
}
function draw(c, w) {
  const a = ["#3b9bd8", "#389b9e", "#ec7b64", "#6454af", "#171952"][w.level];
  sky(c, a, "#ffe2ad");
  const cam = Math.max(0, w.x - 220);
  dot(c, "#fff5bd", 628, 95, 47);
  for (let i = -1; i < 10; i++) {
    const x = i * 130 - ((cam * 0.24) % 130);
    poly(
      c,
      "#42618e77",
      x - 180,
      390,
      x + 50,
      125 + 50 * Math.sin(i),
      x + 245,
      390,
    );
    for (let j = 0; j < 3; j++)
      dot(c, "#ffffff77", x + j * 24, 98 + 45 * Math.cos(i), 22 - j * 3);
  }
  box(c, "#629cbb", 0, 382, 800, 40);
  for (const [i, p] of maps[w.level].entries()) {
    const x = p.x - cam,
      y = p.y;
    if (x < -260 || x > 800) continue;
    poly(
      c,
      "#493357",
      x,
      y,
      x + p.width,
      y,
      x + p.width - 22,
      y + 58,
      x + p.width * 0.45,
      y + 91,
      x + 25,
      y + 55,
    );
    poly(c, "#84517a", x + 6, y, x + p.width * 0.45, y + 91, x + 25, y + 55);
    box(c, "#10465a", x - 3, y - 1, p.width + 6, 19);
    box(c, "#53e2ad", x - 3, y - 3, p.width + 6, 10);
    if (i < 12 && !w.gems.includes(i)) {
      const cx = x + p.width / 2,
        cy = y - 55 + 4 * Math.sin(w.t * 4);
      poly(c, "#ffae20", cx - 13, cy, cx, cy - 19, cx + 13, cy, cx, cy + 19);
      poly(c, "#fff7aa", cx - 13, cy, cx, cy - 19, cx, cy + 8);
    }
    if (p.enemy) {
      const b = bug(p, w.t) - cam;
      dot(c, "#912455", b, y - 13, 15);
      box(c, "white", b - 9, y - 18, 18, 5);
    }
    if (i === 6 || i === 12) {
      box(c, "white", x + 135, y - 97, 6, 97);
      poly(
        c,
        i === 12 ? "#fe6653" : "#18bc90",
        x + 140,
        y - 97,
        x + 200,
        y - 80,
        x + 140,
        y - 60,
      );
    }
  }
  const x = w.x - cam,
    y = w.y,
    flip = w.vx < 0 ? -1 : 1;
  c.save();
  c.translate(x, y);
  c.scale(flip, 1);
  for (const side of [-1, 1])
    box(
      c,
      "#162340",
      side * 7 - 5,
      -10 + side * Math.sin(w.t * 18) * Math.min(4, Math.abs(w.vx) * 0.02),
      11,
      10,
    );
  box(c, "#ff893a", -12, -30, 24, 22);
  poly(
    c,
    "#e74a60",
    -6,
    -28,
    -35,
    -25 + Math.sin(w.t * 10) * 5,
    -29,
    -17,
    -6,
    -21,
  );
  dot(c, "#f8f4dc", 0, -37, 17);
  box(c, "#253559", -6, -44, 23, 13);
  box(c, "#5bffee", 1, -41, 4, 6);
  box(c, "#5bffee", 11, -41, 4, 6);
  c.restore();
  label(c, regions[w.level], 130, 39, 24);
  label(c, "Gems " + w.gems.length + "/12", 697, 39);
  if (w.flag) label(c, "Checkpoint", 400, 38);
  if (w.cleared) label(c, "Summit reached!  +" + w.gems.length, 400, 175, 36);
}
export const trail = {
  title: "Sky Post",
  intro: "Five islands · One courier",
  start,
  step,
  draw,
  buttons: [
    ["ArrowLeft", "◀"],
    ["ArrowRight", "▶"],
    ["Space", "Jump"],
    ["KeyR", "Reset"],
  ],
  help: "← → run · Space jumps · R returns to your checkpoint. Bounce on berry bugs from above. Reach the red pennant. 20 seconds per ticket.",
  score: (w) => "Stage " + (w.level + 1) + "/5 · " + w.stars + " banked",
  finished: (w) => w.cleared,
  next(w) {
    Object.assign(w, start(), {
      level: (w.level + 1) % regions.length,
      stars: w.stars,
      fuel: w.fuel,
    });
  },
};
