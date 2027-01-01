import {
  line,
  rect,
  star,
  txt,
  critter,
  disk,
  poly,
  colors,
  bg,
  TAU,
} from "./studio.js";
const road = [
  [0, 115],
  [202, 115],
  [202, 335],
  [369, 335],
  [369, 120],
  [580, 120],
  [580, 355],
  [720, 355],
];
const oldPads = [
  [103, 198],
  [113, 312],
  [282, 210],
  [278, 420],
  [465, 229],
  [475, 339],
  [656, 184],
  [655, 275],
];
function position(gun, id) {
  return gun.pos ?? oldPads[id];
}
export function buildable(w, x, y) {
  if (x < 24 || x > 696 || y < 72 || y > 425 || (x > 658 && y > 290 && y < 418))
    return false;
  for (let i = 1; i < road.length; i++) {
    const [ax, ay] = road[i - 1],
      [bx, by] = road[i];
    const dx = x - Math.max(Math.min(ax, bx), Math.min(Math.max(ax, bx), x));
    const dy = y - Math.max(Math.min(ay, by), Math.min(Math.max(ay, by), y));
    if (Math.hypot(dx, dy) < 55) return false;
  }
  return Object.entries(w.guns).every(([id, g]) => {
    const [tx, ty] = position(g, id);
    return Math.hypot(tx - x, ty - y) >= 52;
  });
}
const benefits = ["Faster bolts", "Longer freeze", "Wider blast"];
const route = road.map(([x, y], i) =>
  i ? Math.hypot(x - road[i - 1][0], y - road[i - 1][1]) : 0,
);
const distance = route.reduce((a, b) => a + b, 0);
function at(d) {
  for (let i = 1; i < road.length; i++) {
    if (d <= route[i]) {
      const [x, y] = road[i - 1],
        t = d / route[i];
      return [x + (road[i][0] - x) * t, y + (road[i][1] - y) * t];
    }
    d -= route[i];
  }
  return road.at(-1);
}
const priorities = ["First", "Strong", "Fast"];
function prefer(t, u, other) {
  if (!other) return true;
  if (t.priority === 1 && u.hp !== other.hp) return u.hp > other.hp;
  if (t.priority === 2 && u.kind !== other.kind)
    return [82, 130, 62, 53][u.kind] > [82, 130, 62, 53][other.kind];
  if (t.kind === 1 && !t.priority && u.slow > 0.5 !== other.slow > 0.5)
    return u.slow <= 0.5;
  return u.d > other.d;
}
const guns = ["Bolt", "Frost", "Flare"],
  cost = [45, 55, 75],
  ink = ["#fce370", "#70edff", "#ff8273"];
const reach = (t) => 132 + t.lv * 12;
function price(t) {
  return 30 + t.lv * 18;
}
export const fort = {
  title: "Orchard Guard",
  genre: "TOWER DEFENCE",
  help: "Choose a tower, then tap open grass. Tap a tower to view range, upgrade or sell. Bolt fires fast, Frost slows, Flare splashes. Start the wave when ready. Protect the gate for 12 waves.",
  start: () => ({
    score: 0,
    hp: 12,
    wave: 1,
    gold: 125,
    units: [],
    guns: {},
    pick: null,
    build: null,
    live: false,
    lasers: [],
    delay: 0,
    hint: "Choose a tower, then tap open grass",
    fast: false,
  }),
  buttons: guns
    .map((g, i) => [
      "Digit" + (i + 1),
      (w) => (w.build === i ? "✓ " : "") + g + " " + cost[i],
    ])
    .concat([
      [
        "KeyT",
        (w) =>
          w.guns[w.pick]
            ? "Aim: " + priorities[w.guns[w.pick].priority || 0]
            : "Aim",
      ],
      [
        "KeyU",
        (w) => {
          const t = w.guns[w.pick];
          return t
            ? t.lv < 4
              ? "Upgrade " + price(t)
              : "Max tier"
            : "Upgrade";
        },
      ],
      [
        "KeyX",
        (w) =>
          w.build != null
            ? "Cancel"
            : w.guns[w.pick]
              ? "Sell " + Math.floor(w.guns[w.pick].paid * 0.7)
              : "Sell",
      ],
      [
        "Space",
        (w) => (w.live ? (w.fast ? "1× speed" : "2× speed") : "Start wave"),
      ],
    ]),
  status: (w) =>
    "Wave " + w.wave + " of 12 · " + w.gold + " gold · " + w.score + " points",
  action(w, k, a) {
    const t = w.guns[w.pick];
    if (k === "KeyT") {
      if (!t) {
        w.hint = "Select a tower to change its aim";
        return;
      }
      t.priority = ((t.priority || 0) + 1) % 3;
      w.hint =
        guns[t.kind] +
        " · Aim at " +
        ["the front of the pack", "the strongest enemy", "the fastest enemy"][
          t.priority
        ];
      a.sound();
      return;
    }
    if (Array.isArray(k)) {
      const [x, y] = k.map(Math.round);
      const hit = Object.entries(w.guns).find(([id, g]) => {
        const [tx, ty] = position(g, id);
        return Math.hypot(tx - x, ty - y) < 26;
      });
      if (hit) {
        const [id, g] = hit;
        w.pick = id;
        w.build = null;
        w.hint =
          guns[g.kind] +
          " · Tier " +
          g.lv +
          " · Range " +
          reach(g) +
          (g.lv < 4 ? " · Next: " + benefits[g.kind] + " + damage" : " · MAX");
        return;
      }
      const kind = w.build;
      if (kind == null) {
        w.hint = "Select a tower type below first";
        return;
      }
      if (!buildable(w, x, y)) {
        w.hint = "Leave space around the path, edges and other towers";
        return;
      }
      if (w.gold < cost[kind]) {
        w.hint = "Need more gold";
        return;
      }
      let id = 0;
      while (w.guns[id]) id++;
      w.pick = String(id);
      w.build = null;
      w.guns[id] = {
        kind,
        pos: [x, y],
        paid: cost[kind],
        lv: 1,
        cd: 0,
        angle: 0,
      };
      w.gold -= cost[kind];
      w.hint =
        guns[kind] +
        " ready · Upgrade for " +
        benefits[kind].toLowerCase() +
        " and damage";
      a.burst(x, y, ink[kind]);
      a.sound(280, 0.14, 970);
      return;
    }
    if (k === "KeyX" && w.build != null) {
      w.build = null;
      w.hint = "Build cancelled";
      return;
    }
    if (k === "Space") {
      if (w.live) {
        w.fast = !w.fast;
        return;
      }
      if (!Object.keys(w.guns).length) {
        w.hint = "Build at least one tower first";
        return;
      }
      w.left = 6 + 2 * w.wave;
      w.live = true;
      w.delay = 0;
      w.hint = "Defend the gate!";
      return;
    }
    if (k === "KeyX" && t) {
      w.gold += Math.floor(t.paid * 0.7);
      delete w.guns[w.pick];
      w.hint = "Sold · 70% returned";
      return;
    }
    if (k === "KeyU") {
      if (!t || t.lv >= 4) {
        w.hint = t ? "Fully upgraded" : "Select a built tower";
        return;
      }
      const value = price(t);
      if (value > w.gold) {
        w.hint = "Need " + (value - w.gold) + " more gold";
        return;
      }
      w.gold -= value;
      t.paid += value;
      t.lv++;
      w.hint = guns[t.kind] + " · Tier " + t.lv;
    } else {
      const kind = ["Digit1", "Digit2", "Digit3"].indexOf(k);
      if (kind < 0) return;
      if (cost[kind] > w.gold) {
        w.hint = "Need " + (cost[kind] - w.gold) + " more gold";
        return;
      }
      w.build = kind;
      w.pick = null;
      w.hint =
        guns[kind] +
        " · " +
        ["Rapid fire", "Slows enemies", "Area damage"][kind] +
        " · Tap open grass";
      return;
    }
    a.sound(280, 0.14, 970);
    a.burst(...position(t, w.pick), "#fff287");
  },
  tick(w, a, d) {
    if (!w.live) return;
    d *= w.fast ? 2 : 1;
    for (const l of w.lasers) l.life -= d;
    w.lasers = w.lasers.filter((l) => l.life > 0);
    if (w.left && (w.delay -= d) <= 0) {
      const kind =
        w.left === 1 && w.wave % 3 === 0
          ? 3
          : w.left % 4 === 0
            ? 1
            : w.wave > 2 && w.left % 3 === 0
              ? 2
              : 0;
      const hp = Math.floor(
        (7 + 3 * w.wave + w.wave * w.wave * 0.58) * [1, 0.68, 2, 7][kind],
      );
      w.units.push({ hp, max: hp, kind, d: 0, slow: 0 });
      w.left--;
      w.delay = 0.76 - w.wave * 0.024;
    }
    for (const [slot, t] of Object.entries(w.guns)) {
      if ((t.cd -= d) > 0) continue;
      const [x, y] = position(t, slot);
      let target;
      for (const u of w.units) {
        const [px, py] = at(u.d);
        if (
          u.hp > 0 &&
          Math.hypot(px - x, py - y) < reach(t) &&
          prefer(t, u, target)
        )
          target = u;
      }
      if (!target) continue;
      const [tx, ty] = at(target.d);
      t.angle = Math.atan2(ty - y, tx - x);
      t.cd =
        [0.42, 0.72, 1.22][t.kind] * (1 - (t.kind === 0 ? 0.12 : 0.07) * t.lv);
      w.lasers.push({
        x,
        y,
        tx,
        ty,
        kind: t.kind,
        life: 0.16,
        radius: 60 + 17 * t.lv,
      });
      for (const u of w.units) {
        if (
          u !== target &&
          (t.kind !== 2 ||
            Math.hypot(at(u.d)[0] - tx, at(u.d)[1] - ty) > 60 + 17 * t.lv)
        )
          continue;
        u.hp -= [4, 5, 11][t.kind] * t.lv;
        if (t.kind === 1) u.slow = 1.8 + 0.8 * t.lv;
      }
      a.sound(400, 0.045, 165);
    }
    for (let i = w.units.length - 1; i >= 0; i--) {
      const u = w.units[i];
      u.slow -= d;
      if (u.hp <= 0) {
        const loot = u.kind === 3 ? 35 : 3;
        w.gold += loot;
        w.score += loot * 10;
        a.burst(...at(u.d), "#ffe374", "+" + loot);
        w.units.splice(i, 1);
        continue;
      }
      u.d +=
        d * ([82, 130, 62, 53][u.kind] + w.wave * 3) * (u.slow > 0 ? 0.45 : 1);
      if (u.d >= distance) {
        w.units.splice(i, 1);
        w.hp -= u.kind === 3 ? 4 : 1;
        a.hit();
        if (w.hp <= 0) {
          w.over = "The gate fell";
          return;
        }
      }
    }
    if (!w.left && !w.units.length) {
      w.live = false;
      w.lasers = [];
      if (w.wave === 12) {
        w.over = "Valley defended!";
        w.score += w.hp * 100;
        return;
      }
      w.gate = {
        title: "Wave " + w.wave + " clear",
        why: "Earn supplies for your next defence.",
        remaining: a.pace === 1 ? 3 : a.pace === 2 ? 2 : 1,
        options: [
          ["Treasury", "+75 gold"],
          ["Repairs", "+4 gate health and 30 gold"],
          ["Field crew", "Upgrade a lowest tier tower"],
        ],
      };
    }
  },
  reward(w, i, b = 0) {
    w.wave++;
    w.gold += b * 15;
    if (i === 0) w.gold += 75;
    else if (i === 1) {
      w.hp = Math.min(12, w.hp + 4);
      w.gold += 30;
    } else {
      const t = Object.values(w.guns).sort((a, b) => a.lv - b.lv)[0];
      if (t && t.lv < 4) t.lv++;
      else w.gold += 75;
    }
    w.hint = "Wave " + w.wave + " · Prepare your defence";
  },
  paint(c, w, t) {
    bg(c, "#37a188", "#8dc976");
    for (let j = 0; j < 97; j++) {
      const x = (j * 97) % 727,
        y = (j * 193) % 480;
      disk(c, "#19816648", x, y, 9, 4);
      if (j % 3 === 0) star(c, x, y - 3, 4);
    }
    for (const [col, width] of [
      ["#245554", 62],
      ["#ba8460", 54],
      ["#ffdb9a", 44],
    ])
      line(c, col, width, ...road.flat());
    for (let i = 0; i < distance; i += 29) disk(c, "#bc865b66", ...at(i), 3);
    for (let j = 0; j < 9; j++) {
      const [x, y] = at((j * 170 + t * 30) % distance);
      disk(c, "#ffffffad", x, y, 5);
    }
    rect(c, "#484365", 682, 314, 42, 80, 6);
    rect(c, "#ffd865", 690, 326, 28, 60, 5);
    if (w.build != null) {
      for (let y = 76; y <= 424; y += 16)
        for (let x = 28; x <= 696; x += 16)
          if (buildable(w, x, y)) disk(c, "#ffffffa6", x, y, 2);
    }
    const selected = w.guns[w.pick];
    if (selected) {
      const [sx, sy] = position(selected, w.pick);
      disk(c, "#b9faff33", sx, sy, reach(selected));
      c.beginPath();
      c.arc(sx, sy, reach(selected), 0, TAU);
      c.strokeStyle = "#e7fffeaa";
      c.lineWidth = 2;
      c.stroke();
    }
    for (const [id, gun] of Object.entries(w.guns)) {
      const [x, y] = position(gun, id);
      disk(c, "#21435b", x, y + 4, 24);
      disk(c, gun === selected ? "#fffbc1" : "#95dbb6", x, y, 24);
      disk(c, "#293359", x, y, 21);
      const dx = Math.cos(gun.angle) * 28,
        dy = Math.sin(gun.angle) * 28;
      if (gun.lv > 1)
        for (let j = 0; j < gun.lv; j++) {
          const r = (TAU * j) / gun.lv + gun.angle + Math.PI / 2;
          disk(c, ink[gun.kind], x + 21 * Math.cos(r), y + 21 * Math.sin(r), 4);
        }
      line(c, "#182445", 14, x, y, x + dx, y + dy);
      line(c, ink[gun.kind], 8, x, y, x + dx, y + dy);
      disk(c, ink[gun.kind], x, y, 15);
      txt(c, gun.lv, x, y, 18, "#212448");
    }
    for (const u of w.units) {
      const [x, y] = at(u.d);
      critter(c, x, y, u.kind === 3 ? 1.3 : 0.74, [3, 0, 5, 2][u.kind], t);
      rect(c, "#273047", x - 17, y - 24, 34, 4);
      rect(
        c,
        u.slow > 0 ? "cyan" : "#f74469",
        x - 17,
        y - 24,
        (34 * u.hp) / u.max,
        4,
      );
    }
    for (const l of w.lasers) {
      line(c, ink[l.kind], 5, l.x, l.y, l.tx, l.ty);
      if (l.kind === 2) {
        const r = (l.radius || 77) * Math.min(1, 1.25 - l.life * 6);
        disk(c, "#ff835941", l.tx, l.ty, r);
        c.strokeStyle = "#ffd487";
        c.lineWidth = 3;
        c.beginPath();
        c.arc(l.tx, l.ty, r, 0, TAU);
        c.stroke();
      }
    }
    rect(c, "#11273c", 0, 0, 720, 47);
    txt(c, "♥ " + w.hp, 54, 23, 23, "#ff99aa");
    txt(c, "WAVE " + w.wave + " / 12", 250, 23);
    txt(c, w.gold + " GOLD", 460, 23, 21, "#ffdc68");
    txt(
      c,
      w.live ? (w.fast ? "2× LIVE" : "LIVE") : "BUILD",
      645,
      23,
      19,
      "#85ffda",
    );
    const boss = w.units.find((u) => u.kind === 3);
    if (boss) {
      rect(c, "#341632", 234, 49, 252, 24, 10);
      txt(c, "BOSS", 273, 61, 14, "#ffdda9");
      rect(c, "#fe656d", 305, 56, (170 * boss.hp) / boss.max, 10, 4);
    }
    rect(c, "#102538ed", 0, 450, 720, 30);
    txt(c, w.hint, 360, 465, 17);
  },
};
