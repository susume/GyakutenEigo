import { bg, disk, line, rect, star, txt, poly, clamp, TAU } from "./studio.js";

// 10 times the original 720 x 480 arena by area.
export const width = 2160,
  height = 1600;
export function camera(w) {
  return [clamp(w.x - 360, 0, width - 720), clamp(w.y - 260, 0, height - 480)];
}
export function enter(w) {
  if (w.forest) return;
  // Translate any in-progress single-screen encounter together with the hero.
  for (const p of [w, ...w.enemies, ...w.shots, ...w.hazards, ...w.loot]) {
    p.x += 720;
    p.y += 560;
  }
  w.forest = true;
  w.springs = 0;
}
const springs = [
  [360, 320],
  [1800, 320],
  [360, 1280],
  [1800, 1280],
];
const palettes = [
  ["#357262", "#5ebe91", "#f9da76"],
  ["#365d85", "#6eaadb", "#89f5ff"],
  ["#684674", "#a178b6", "#ffb8eb"],
  ["#82575a", "#cd8665", "#ffe286"],
];
export function gather(w, a) {
  springs.forEach(([x, y], i) => {
    if (w.springs & (1 << i) || Math.hypot(x - w.x, y - w.y) > 40) return;
    w.springs |= 1 << i;
    const heal = w.hp < w.max;
    if (heal) w.hp++;
    else w.xp += 2;
    a.sound(400, 0.27, 980);
    a.burst(x, y, "#9effcc", heal ? "+1 HP" : "+2 XP", 18);
  });
}
export function approach(w, radius) {
  const angle = Math.random() * TAU;
  for (let j = 0; j < 12; j++) {
    const theta = angle + j * 2.4,
      x = w.x + radius * Math.cos(theta),
      y = w.y + radius * Math.sin(theta);
    if (x >= 32 && x <= width - 32 && y >= 72 && y <= height - 32)
      return [x, y];
  }
  return [width / 2, height / 2];
}
function tree(c, x, y, col, scale) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  disk(c, "#08183074", 2, 9, 27, 14);
  for (let j = 0; j < 3; j++) {
    const r = 27 - j * 5,
      h = -15 * j;
    poly(c, "#112638", -r, h + 6, 0, h - 28, r, h + 6, 0, h + 13);
    poly(c, col[0], -r, h, 0, h - 31, r, h, 0, h + 8);
    poly(c, col[1], -r, h, 0, h - 31, -3, h - 4, 0, h + 8);
  }
  c.restore();
}
export function landscape(c, w, t) {
  const [cx, cy] = camera(w);
  bg(c, "#142940", "#2b2045");
  c.translate(-cx, -cy);
  // Only draw the cells inside the camera, keeping terrain out of saved games.
  for (let i = Math.floor(cx / 96) - 1; i < (cx + 900) / 96; i++) {
    for (let j = Math.floor(cy / 96) - 1; j < (cy + 650) / 96; j++) {
      const n = Math.abs((i * 4271 + j * 1103 + i * j * 719) % 991);
      const x = i * 96 + (n % 73),
        y = j * 96 + ((n * 7) % 83);
      const pal = palettes[Number(x > 1080) + 2 * Number(y > 800)];
      // Feather the four biomes into the central clearing.
      if (n % 3 === 0) {
        const haze = c.createRadialGradient(x, y, 0, x, y, 94);
        haze.addColorStop(0, pal[0] + "55");
        haze.addColorStop(1, pal[0] + "00");
        disk(c, haze, x, y, 94);
      }
      if (n % 4 === 0) tree(c, x, y, pal, 0.6 + (n % 5) * 0.07);
      else {
        for (let k = 0; k < 3; k++) {
          const dx = x + k * 13,
            dy = y + k * 6;
          line(c, pal[1] + "70", 2, dx - 5, dy - 7, dx, dy, dx + 4, dy - 8);
        }
        if (n % 3 === 1) {
          disk(c, pal[2] + "8a", x, y - 9, 1.75 + 0.6 * Math.sin(t * 2 + n));
        }
        if (n % 5 === 0) {
          for (let k = 0; k < 3; k++) {
            const dx = x + 8 * k,
              h = 8 + (k === 1 ? 17 : 5);
            poly(
              c,
              pal[0],
              dx - 5,
              y,
              dx - 6,
              y - h,
              dx,
              y - h - 9,
              dx + 5,
              y - h,
              dx + 5,
              y,
            );
            poly(
              c,
              pal[1],
              dx - 5,
              y,
              dx - 6,
              y - h,
              dx,
              y - h - 9,
              dx + 1,
              y - 3,
            );
          }
        }
      }
    }
  }
  for (let x = 0; x <= width; x += 36) {
    if (x < cx - 40 || x > cx + 760) continue;
    for (const y of [55, height + 25])
      tree(c, x, y, palettes[Number(x > 1080) + 2 * Number(y > 800)], 1);
  }
  for (let y = 60; y < height + 50; y += 40) {
    if (y < cy - 30 || y > cy + 560) continue;
    for (const x of [-11, width + 11])
      tree(c, x, y, palettes[Number(x > 1080) + 2 * Number(y > 800)], 1);
  }
  springs.forEach(([x, y], i) => {
    const active = !(w.springs & (1 << i));
    disk(c, "#132e42", x, y, 57, 35);
    disk(c, active ? "#3bafa8" : "#335062", x, y, 49, 29);
    disk(c, "#193550", x, y, 41, 24);
    if (active) {
      for (let k = 0; k < 6; k++)
        star(
          c,
          x + 38 * Math.cos(t + (k * TAU) / 6),
          y + 20 * Math.sin(t + (k * TAU) / 6),
          4,
          "#92ffcf",
        );
      txt(
        c,
        w.hp < w.max ? "♥" : "+2 XP",
        x,
        y - 5 + Math.sin(t * 3) * 4,
        20,
        "#9fffd8",
      );
    }
  });
}
export function radar(c, w) {
  const x = 612,
    y = 399;
  rect(c, "#071529ce", x, y, 102, 75, 9);
  const point = (p, col, r) =>
    disk(c, col, x + 5 + (p.x / width) * 92, y + 5 + (p.y / height) * 65, r);
  springs.forEach(([sx, sy], i) => {
    if (!(w.springs & (1 << i))) point({ x: sx, y: sy }, "#5affa8", 3);
  });
  for (const e of w.enemies)
    point(e, e.kind === 3 ? "#ffcb54" : "#ff6981", e.kind === 3 ? 4 : 2);
  point(w, "white", 3.5);
}
