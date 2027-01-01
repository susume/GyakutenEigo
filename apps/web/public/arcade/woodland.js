import { bg, disk, line, rect, star, txt, poly, clamp, TAU } from "./studio.js";

// Ten original screens along each axis. Draw only the visible cells.
export const width = 7200,
  height = 4800;
export const zoom = (w) => (w.closeView ? 1 : 0.72);
const view = (w) => w.viewHeight || 480;
export function camera(w) {
  const z = zoom(w);
  return [
    clamp(w.x - 360 / z, 0, width - 720 / z),
    clamp(w.y - (view(w) / 2 + 20) / z, 0, height - view(w) / z),
  ];
}
export function enter(w) {
  if (w.forest === 2) return;
  const dx = width / 2 - (w.forest ? 1080 : 360),
    dy = height / 2 - (w.forest ? 800 : 240);
  for (const p of [w, ...w.enemies, ...w.shots, ...w.hazards, ...w.loot]) {
    p.x += dx;
    p.y += dy;
  }
  if (!w.forest) w.springs = 0;
  w.forest = 2;
}
// Keep the first four springs and their saved collection flags near the start.
const springs = [
  [2880, 1920],
  [4320, 1920],
  [2880, 2880],
  [4320, 2880],
];
for (const y of [600, 1920, 2880, 4200])
  for (const x of [900, 2880, 4320, 6300]) {
    if (!springs.some(([px, py]) => px === x && py === y)) springs.push([x, y]);
  }
const regions = ["Pine Woods", "Frost Hills", "Violet Vale", "Amber Ridge"];
const region = (x, y) => Number(x > width / 2) + 2 * Number(y > height / 2);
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
  c.save();
  c.scale(1, view(w) / 480);
  bg(c, "#142940", "#2b2045");
  c.restore();
  const z = zoom(w);
  c.scale(z, z);
  c.translate(-cx, -cy);
  // Only draw the cells inside the camera, keeping terrain out of saved games.
  for (let i = Math.floor(cx / 96) - 1; i < (cx + 720 / z + 160) / 96; i++) {
    for (
      let j = Math.floor(cy / 96) - 1;
      j < (cy + view(w) / z + 160) / 96;
      j++
    ) {
      const n = Math.abs((i * 4271 + j * 1103 + i * j * 719) % 991);
      const x = i * 96 + (n % 73),
        y = j * 96 + ((n * 7) % 83);
      const pal = palettes[region(x, y)];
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
    if (x < cx - 40 || x > cx + 720 / z + 40) continue;
    for (const y of [55, height + 25]) tree(c, x, y, palettes[region(x, y)], 1);
  }
  for (let y = 60; y < height + 50; y += 40) {
    if (y < cy - 30 || y > cy + view(w) / z + 80) continue;
    for (const x of [-11, width + 11]) tree(c, x, y, palettes[region(x, y)], 1);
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

function chart(c, w, x, y, size, large) {
  const k = size / width,
    h = height * k;
  rect(c, "#081022", x - 5, y - 5, size + 10, h + 10, 8);
  for (let j = 0; j < 4; j++) {
    const left = x + ((j % 2) * size) / 2,
      top = y + (Math.floor(j / 2) * h) / 2;
    rect(c, palettes[j][0] + "a5", left, top, size / 2, h / 2);
    if (large) {
      for (let i = 0; i < 24; i++)
        tree(
          c,
          left + 14 + ((i * 53) % (size / 2 - 24)),
          top + 22 + ((i * i * 7) % (h / 2 - 30)),
          palettes[j],
          0.22,
        );
      const labelY = top + (j < 2 ? 58 : h / 2 - 58);
      rect(c, "#0a112ab8", left + size / 4 - 89, labelY - 16, 178, 32, 12);
      txt(c, regions[j], left + size / 4, labelY, 20, "#fff4d6");
    }
  }
  c.lineWidth = 1;
  c.strokeStyle = "#d1e8ff26";
  for (let i = 1; i < 10; i++) {
    line(c, "#daefff25", 1, x + (i * size) / 10, y, x + (i * size) / 10, y + h);
    line(c, "#daefff25", 1, x, y + (i * h) / 10, x + size, y + (i * h) / 10);
  }
  const [cx, cy] = camera(w);
  c.strokeStyle = "#fff4c4";
  c.lineWidth = large ? 2 : 1;
  c.strokeRect(
    x + cx * k,
    y + cy * k,
    (720 * k) / zoom(w),
    (view(w) * k) / zoom(w),
  );
  springs.forEach(([sx, sy], i) => {
    if (w.springs & (1 << i)) return;
    const px = x + sx * k,
      py = y + sy * k;
    disk(c, "#65ffbb", px, py, large ? 7 : 2);
    if (large) {
      line(c, "#123e42", 3, px - 3, py, px + 3, py);
      line(c, "#123e42", 3, px, py - 3, px, py + 3);
    }
  });
  for (const e of w.enemies)
    disk(
      c,
      e.kind === 3 ? "#ffcb54" : "#ff6981",
      x + e.x * k,
      y + e.y * k,
      (large ? 3 : 1.5) * (e.kind === 3 ? 2 : 1),
    );
  disk(c, "#151f41", x + w.x * k, y + w.y * k, large ? 8 : 4);
  disk(c, "white", x + w.x * k, y + w.y * k, large ? 5 : 2.5);
}
export function radar(c, w) {
  c.save();
  c.translate(0, view(w) - 480);
  const left = w.x > width - 240 && w.y > height - 180 ? 12 : 588;
  rect(c, "#081022da", left - 5, 355, 135, 31, 7);
  txt(c, regions[region(w.x, w.y)], left + 62, 368, 15, "#fff6bd");
  chart(c, w, left, 385, 125, false);
  c.restore();
}
export function atlas(c, w) {
  c.save();
  rect(c, "#101732", 0, 0, 720, view(w));
  c.translate(0, (view(w) - 480) / 2);
  txt(c, "GLOW GROVE   /   7,200 × 4,800", 360, 21, 22, "#fff7b2");
  chart(c, w, 90, 47, 540, true);
  txt(
    c,
    "White dot: You     Green: Spring     Gold: Boss",
    360,
    434,
    18,
    "#ccf8ef",
  );
  txt(c, "Tap map to resume", 360, 462, 20, "#fff7b2");
  c.restore();
}
