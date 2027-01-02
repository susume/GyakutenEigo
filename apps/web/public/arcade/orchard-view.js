import { rect, disk, line, poly, txt, critter, TAU, star } from "./studio.js";
import {
  fieldHeight,
  plan,
  towers,
  enemies,
  road,
  sky,
  at,
  reach,
  damage,
  period,
  buildable,
  prices,
  position,
} from "./orchard-rules.js";

const ink = "#172544";
let scenery;
function field() {
  if (scenery) return scenery;
  scenery = document.createElement("canvas");
  scenery.width = 1080;
  scenery.height = fieldHeight * 1.5;
  const c = scenery.getContext("2d");
  c.scale(1.5, 1.5);
  rect(c, "#92d872", 0, 0, 720, fieldHeight);
  for (let i = 0; i < 720; i += 60) rect(c, "#ffffff11", i, 0, 30, fieldHeight);
  for (let i = 0; i < 245; i++) {
    const x = (i * 137) % 720,
      y = ((i * i * 13) % (fieldHeight - 67)) + 39;
    line(c, "#69bf67", 3, x - 3, y - 4, x, y, x + 3, y - 6);
    if (i % 4 === 0) disk(c, i % 8 ? "#fff7bc" : "#ffad91", x + 5, y - 6, 3);
  }
  for (let x = 0; x <= 730; x += 39)
    for (const y of [35, fieldHeight - 13]) {
      disk(c, "#37845e", x, y + 5, 27);
      disk(c, "#49ad66", x, y, 25);
      disk(c, "#72c958", x - 3, y - 6, 18);
      disk(c, "#fe7354", x + 6, y + (y > 100 ? -15 : 13), 7);
    }
  for (const [color, width] of [
    ["#67b65a", 83],
    ["#b17b46", 71],
    ["#efbb70", 63],
    ["#ffe2a3", 51],
  ])
    line(c, color, width, ...road.flat());
  for (let i = 1; i < road.length; i++) {
    const [x, y] = road[i - 1],
      [a, b] = road[i];
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(b - y, a - x));
    for (let j = 55; j < Math.hypot(b - y, a - x) - 14; j += 70)
      line(c, "#e7b671", 6, j - 5, -9, j + 4, 0, j - 5, 9);
    c.restore();
  }
  c.save();
  c.translate(-668, 180);
  rect(c, "#824855", 664, 307, 56, 86, 8);
  rect(c, "#ffe7b0", 667, 311, 53, 75, 6);
  rect(c, "#503047", 677, 338, 32, 48, 13);
  rect(c, "#bd7652", 682, 344, 22, 40, 10);
  poly(c, "#943b45", 650, 321, 694, 278, 738, 321);
  poly(c, "#ff6852", 650, 314, 694, 271, 738, 314);
  disk(c, "#fff3bd", 694, 302, 12);
  txt(c, "♥", 694, 303, 17, "#cf3e49");
  c.restore();
  return scenery;
}
function ring(c, x, y, r, color, selected) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  if (selected) {
    c.fillStyle = color + "30";
    c.fill();
  }
  c.strokeStyle = selected ? color : "#19395755";
  c.lineWidth = selected ? 3 : 1.5;
  c.stroke();
}
function tower(c, g, x, y) {
  const col = towers[g.kind].color;
  disk(c, "#143c5355", x, y + 14, 27, 13);
  disk(c, ink, x, y + 6, 24);
  disk(c, "#5c6788", x, y + 5, 21);
  const dx = Math.cos(g.angle),
    dy = Math.sin(g.angle);
  line(c, ink, 16, x, y, x + dx * 28, y + dy * 28);
  line(c, col, 9, x, y, x + dx * 28, y + dy * 28);
  disk(c, ink, x, y - 2, 23);
  disk(c, col, x, y - 2, 20);
  disk(c, ink, x, y - 2, 16);
  c.save();
  c.translate(x, y - 2);
  symbol(c, g.kind);
  c.restore();
  for (let j = 0; j < g.lv; j++) {
    const px = x + (j - (g.lv - 1) / 2) * 10;
    disk(c, ink, px, y + 22, 6);
    star(c, px, y + 22, 5, g.branch ? "#75fafa" : "#ffdb60");
  }
}
function symbol(c, kind) {
  const col = towers[kind].color;
  if (kind === 0) poly(c, col, 6, -14, -11, 1, -2, 1, -6, 14, 11, -3, 2, -3);
  if (kind === 1)
    for (let i = 0; i < 6; i++) {
      c.rotate(TAU / 6);
      line(c, col, 3, 0, 0, 0, 12);
      line(c, col, 2, -4, 9, 0, 6, 4, 9);
    }
  if (kind === 2) {
    poly(c, col, -10, 4, -7, -7, -3, -2, 1, -14, 10, 2, 7, 10, -6, 10);
    disk(c, "#fff48d", 0, 5, 5);
  }
  if (kind === 3) {
    ring(c, 0, 0, 8, col, true);
    line(c, col, 2, -13, 0, 13, 0);
    line(c, col, 2, 0, -13, 0, 13);
  }
}
function badge(kind) {
  const icon = document.createElement("canvas");
  icon.width = icon.height = 76;
  icon.setAttribute("aria-hidden", "true");
  const c = icon.getContext("2d");
  c.translate(38, 38);
  c.scale(2, 2);
  disk(c, ink, 0, 0, 19);
  symbol(c, kind);
  return icon;
}
function foe(c, u, time) {
  const [x, y] = at(u),
    type = enemies[u.kind],
    r = u.kind === 3 ? 27 : u.kind === 7 ? 13 : 19;
  if (type.air)
    for (let f of [-1, 1])
      disk(c, "#fff", x + f * 21, y - 10 + Math.sin(time * 20) * 6, 10, 14);
  critter(c, x, y, r / 25, type.color, time);
  if (type.armor) rect(c, "#9ba9be", x - r, y - 16, r * 2, 11, 5);
  if (u.kind === 3)
    poly(
      c,
      "#ffc632",
      x - 18,
      y - 14,
      x - 22,
      y - 34,
      x - 8,
      y - 23,
      x,
      y - 38,
      x + 9,
      y - 23,
      x + 21,
      y - 34,
      x + 16,
      y - 14,
    );
  if (u.shield > 0) ring(c, x, y, r + 5, "#785cff", true);
  if (u.flash > 0) disk(c, "#ffffff77", x, y, r);
  if (u.slow) ring(c, x, y, r + 3, u.mark ? "#1c88ff" : "#befaff", true);
  if (u.burn) star(c, x - r, y + 3, 11, "#fb4518");
  if (type.heal || u.healed) {
    disk(c, "#008c67", x + 12, y - 10, 10);
    txt(c, "+", x + 12, y - 11, 19);
  }
  if (u.stun) star(c, x - 15, y - 13, 11);
  const top = y - r - 15;
  rect(c, ink, x - r - 2, top - 2, r * 2 + 4, 10, 4);
  rect(
    c,
    u.hp / u.max > 0.35 ? "#72f28e" : "#ff6355",
    x - r,
    top,
    (2 * r * u.hp) / u.max,
    6,
    3,
  );
  if (u.shield > 0)
    rect(
      c,
      "#8857ff",
      x - r,
      top - 6,
      (2 * r * u.shield) / (u.max * type.shield),
      4,
      2,
    );
}
export function paint(c, w, time) {
  c.drawImage(field(), 0, 0, 720, fieldHeight);
  if (plan(w).groups.some((g) => g[0] === 5)) {
    c.save();
    c.setLineDash([4, 12]);
    line(c, "#45528d", 4, ...sky.flat());
    c.restore();
  }
  for (const id in w.guns) {
    const g = w.guns[id];
    ring(c, ...position(g, id), reach(g), "#ffffff", id === w.pick);
  }
  for (const id in w.guns) {
    const g = w.guns[id];
    tower(c, g, ...position(g, id));
  }
  if (w.build != null && w.cursor) {
    const [x, y] = w.cursor,
      ok = buildable(w, x, y) && w.gold >= towers[w.build].cost;
    ring(c, x, y, towers[w.build].range, ok ? "#007554" : "#d21a45", true);
    c.save();
    c.globalAlpha = 0.7;
    tower(c, { kind: w.build, angle: 0, lv: 1 }, x, y);
    c.restore();
    if (!ok) txt(c, "×", x, y, 42, "#ff2244");
  }
  for (const u of w.units) foe(c, u, time);
  for (const b of w.lasers || []) {
    const col = towers[b.kind].color;
    c.save();
    c.globalAlpha = Math.min(1, b.life * 10);
    line(c, ink, 7, b.x, b.y, b.tx, b.ty);
    line(c, col, 4, b.x, b.y, b.tx, b.ty);
    if (b.radius) ring(c, b.tx, b.ty, b.radius, col, true);
    txt(c, "−" + b.damage, b.tx, b.ty - 48 + b.life * 80, 19, ink);
    c.restore();
  }
  rect(c, ink, 0, 0, 720, 46);
  txt(c, "♥ " + w.hp, 52, 23, 25, "#ff8a98");
  txt(c, "Wave " + w.wave + (w.mode === 2 ? "" : "/12"), 203, 23, 22);
  txt(c, w.gold + " gold", 398, 23, 23, "#ffdf72");
  txt(
    c,
    w.live
      ? w.left + w.units.length + " left  ·  " + (w.fast ? 2 : 1) + "×"
      : w.timer
        ? "Starts in " + Math.ceil(w.timer) + "s"
        : "Plan & build",
    598,
    23,
    22,
    "#8cf3dd",
  );
  rect(c, ink, 0, fieldHeight - 31, 720, 31);
  txt(c, w.hint, 360, fieldHeight - 15, 19);
}
export function hover(w, pt, device) {
  if (w.build == null) return false;
  if (
    !Object.prototype.hasOwnProperty.call(w, "cursor") ||
    Object.getOwnPropertyDescriptor(w, "cursor").enumerable
  )
    Object.defineProperty(w, "cursor", {
      value: null,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  if (!pt || device === "mouse") {
    w.cursor = pt;
    return false;
  }
  for (const id in w.guns) {
    const [x, y] = position(w.guns[id], id);
    if (Math.hypot(pt[0] - x, pt[1] - y) < 26) return false;
  }
  if (w.cursor && Math.hypot(pt[0] - w.cursor[0], pt[1] - w.cursor[1]) < 16) {
    pt.splice(0, 2, ...w.cursor);
    return false;
  }
  w.cursor = pt.map(Math.round);
  w.hint = buildable(w, ...w.cursor)
    ? "Tap again or choose Build here."
    : "Choose open grass outside the road.";
  return true;
}
export function panel(root, pad) {
  root.classList.add("orchard");
  const info = document.createElement("div");
  info.className = "orchard-info";
  info.append(document.createElement("strong"), document.createElement("div"));
  pad.before(info);
  return info;
}
export function controls(w, pad, info) {
  const t = w.guns[w.pick],
    b = pad.children,
    building = w.build != null;
  const wave = plan(w),
    counts = new Map();
  for (const [kind, n] of wave.groups)
    counts.set(kind, (counts.get(kind) || 0) + n);
  info.firstChild.textContent =
    (w.live ? "Wave " : "Incoming ") +
    w.wave +
    "  ·  " +
    Array.from(counts, ([i, n]) => n + " " + enemies[i].name).join("  ·  ");
  for (let i = 0; i < 4; i++) {
    if (!b[i].firstElementChild) b[i].prepend(badge(i));
    b[i].style.setProperty("--tone", towers[i].color);
    b[i].setAttribute("aria-pressed", w.build === i);
    b[i].title = towers[i].job;
  }
  b[4].hidden = !t;
  b[5].hidden = !t || t.lv === 4;
  b[6].hidden = t?.lv !== 1;
  b[5].disabled = b[6].disabled = !!t && prices[t.lv] > w.gold;
  b[7].hidden = !t && !building;
  b[8].hidden = !building;
  b[8].disabled =
    !w.cursor || !buildable(w, ...w.cursor) || w.gold < towers[w.build]?.cost;
  b[9].hidden = w.wave !== 1 || w.live;
  let note = wave.tip + "  ·  Clear +" + wave.reward;
  if (t || building) {
    const g = t || { kind: w.build, lv: 1 },
      type = towers[g.kind];
    note =
      (t && t.lv > 1
        ? type.name + " · " + type.paths[t.branch] + " ★" + t.lv
        : type.name) +
      "  ·  " +
      type.job +
      "  ·  " +
      damage(g) +
      " dmg / " +
      period(g).toFixed(2) +
      "s  ·  Range " +
      reach(g);
    if (t?.lv === 1)
      note +=
        "  |  " +
        type.paths.map((s, i) => s + " — " + type.tips[i]).join("  /  ");
    if (building && w.gold < type.cost)
      note += "  ·  Need " + (type.cost - w.gold) + " more gold";
  }
  info.lastChild.textContent = note;
}
