import { box, poly, dot, sky, label } from "./paint.js";
const names = ["Grass", "Rock", "Wood", "Leaf", "Amber", "Lamp"];
const palette = [
  ["#a3e26b", "#629b42", "#3c784d"],
  ["#c3d3dc", "#808fa7", "#586688"],
  ["#f2b36f", "#b26b42", "#834335"],
  ["#5ace84", "#249564", "#17645d"],
  ["#ffd852", "#ed8934", "#b45134"],
  ["#fffeb4", "#ffe05b", "#ffa244"],
];
const titles = ["Clover Cay", "Amber Shoals", "Lantern Hill"];
const size = 11;
function generate(seed) {
  return Array.from({ length: size * size }, (_, i) => {
    const x = (i % size) - 5,
      y = Math.floor(i / size) - 5;
    const r = Math.hypot(x, y) + Math.sin(i * 24 + seed) * 0.65;
    if (r > 5.3) return [];
    const stack = [1, i % 5 === 0 ? 4 : 1, 0];
    if (r > 4) stack.shift();
    if ((i + seed * 3) % 9 === 0) stack.push(2, 2, 3);
    else if ((i + seed) % 7 === 1) stack.push(1);
    else if ((i + seed) % 11 === 0) stack.push(4);
    return stack;
  });
}
const start = () => ({
  maps: titles.map((_, i) => generate(i)),
  index: 0,
  angle: 0,
  stock: [8, 8, 4, 3, 0, 0],
  mode: -1,
  fuel: 0,
  placed: 0,
  crafted: 0,
  message: "",
});
function rotated(x, y, n) {
  for (let i = 0; i < n; i++) [x, y] = [y, size - 1 - x];
  return y * size + x;
}
function cells(w) {
  const list = [];
  for (let z = 0; z < 2 * size - 1; z++)
    for (let x = 0; x < size; x++) {
      const y = z - x;
      if (y < 0 || y >= size) continue;
      const i = rotated(x, y, w.angle);
      list.push({
        x: 400 + (x - y) * 32,
        y: 160 + z * 12,
        i,
        stack: w.maps[w.index][i],
      });
    }
  return list;
}
const top = (c, color, x, y) =>
  poly(c, color, x - 32, y, x, y - 12, x + 32, y, x, y + 12);
function draw(c, w) {
  sky(c, "#2166a3", "#62e3dc");
  for (let i = 0; i < 45; i++)
    box(
      c,
      "#d2faff44",
      (i * 119) % 800,
      95 + ((i * 97) % 310),
      18 + (i % 8),
      3,
    );
  for (const cell of cells(w)) {
    const { x, y, stack } = cell;
    if (!stack.length) {
      top(c, "#12437940", x, y);
      continue;
    }
    stack.forEach((block, j) => {
      const h = y - (j + 1) * 17;
      const [light, middle, shadow] = palette[block];
      poly(c, middle, x - 32, h, x, h + 12, x, h + 29, x - 32, h + 17);
      poly(c, shadow, x + 32, h, x, h + 12, x, h + 29, x + 32, h + 17);
      if (block === 2) box(c, "#754024", x - 18, h + 9, 3, 13);
      if (j === stack.length - 1) {
        top(c, light, x, h);
        if (block === 0 || block === 1) box(c, shadow, x - 9, h - 2, 6, 2);
        if (block === 5) {
          dot(c, "#fff99355", x, h, 24);
          dot(c, "white", x, h, 6);
        }
      }
    });
  }
  label(
    c,
    titles[w.index] +
      "   •   " +
      (w.mode === -1 ? "Mine" : "Place " + names[w.mode]),
    400,
    29,
    23,
  );
  label(c, names.map((n, i) => n + " " + w.stock[i]).join("    "), 400, 57, 18);
  label(c, w.message || mission(w), 400, 405, 19);
}
function mission(w) {
  if (w.placed < 10) return "Build ten blocks · " + w.placed + "/10";
  if (!w.crafted) return "Craft a lamp from 2 wood + 1 amber";
  const lit = w.maps.filter((map) =>
    map.some((col) => col.at(-1) === 5),
  ).length;
  return lit < 3
    ? "Light every island · " + lit + "/3"
    : "All three islands glowing! Keep building.";
}
function tool(w, k) {
  w.message = "";
  if (k === "KeyQ") w.angle = (w.angle + 1) % 4;
  if (k === "KeyN") w.index = (w.index + 1) % 3;
  if (k === "KeyM") w.mode = -1;
  if (k === "KeyB") w.mode = (w.mode + 1) % 6;
  if (k === "KeyC") {
    if (w.stock[2] < 2 || w.stock[4] < 1) {
      w.message = "Need 2 wood and 1 amber";
      return false;
    }
    w.stock[2] -= 2;
    w.stock[4]--;
    w.stock[5]++;
    w.crafted++;
    w.mode = 5;
    return true;
  }
  return false;
}
function place(w, x, y) {
  w.message = "";
  for (const cell of cells(w).reverse()) {
    const stack = cell.stack,
      dx = Math.abs(x - cell.x),
      dy = y - cell.y;
    if (
      dx > 32 ||
      dy < -17 * stack.length - 12 + (dx * 12) / 32 ||
      dy > 12 - (dx * 12) / 32
    )
      continue;
    if (w.mode === -1) {
      if (!stack.length) {
        w.message = "Empty water · switch to Build";
        return false;
      }
      w.stock[stack.pop()]++;
    } else {
      if (!w.stock[w.mode]) {
        w.message = "No " + names[w.mode] + " left. Mine or change block.";
        return false;
      }
      if (stack.length >= 8) {
        w.message = "Height limit reached";
        return false;
      }
      stack.push(w.mode);
      w.stock[w.mode]--;
      w.placed++;
    }
    return true;
  }
  return false;
}
export const island = {
  materials: names,
  title: "Lantern Isles",
  intro: "Mine · craft · build",
  start,
  draw,
  place,
  tool,
  build: true,
  buttons: [
    ["KeyM", "Mine"],
    ["KeyB", "Build ↻"],
    ["KeyC", "Craft lamp"],
    ["KeyQ", "Rotate"],
    ["KeyN", "Island"],
  ],
  score: (w) => w.placed + " placed · " + w.crafted + " crafted",
  help: "Tap a column to mine its top block. Cycle Build to choose a material, then tap to stack. Craft a lamp with two wood and one amber. Rotate to uncover hidden blocks. One ticket buys 12 actions.",
};
