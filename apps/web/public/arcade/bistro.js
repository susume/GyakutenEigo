import {
  rect,
  line,
  txt,
  disk,
  poly,
  critter,
  star,
  food,
  bg,
} from "./studio.js";
const names = ["Donut", "Cocoa", "Burger", "Sundae"],
  x = (i) => 90 + i * 180;
function guest(w, i) {
  const max = 24 - Math.min(11, w.day) + w.patience * 3;
  return {
    type: Math.floor(Math.random() * 6),
    order: Array.from(
      {
        length:
          1 +
          Math.floor(Math.random() * Math.min(3, 1 + Math.floor(w.day / 2))),
      },
      () => Math.floor(Math.random() * w.menu),
    ),
    wait: max + i * 2,
    max,
  };
}
function seat(w) {
  w.clients = [0, 1, 2, 3].map((i) => guest(w, i));
  w.selected = 0;
  w.combo = 0;
  w.clock = 0;
  w.served = 0;
  w.hint = "Choose a guest, then tap their order below";
}
function restock(w) {
  w.stock = names.map((_, i) => (i < w.menu ? 4 + w.pantry : 0));
}
function refill(w) {
  if (w.gate || w.over) return;
  w.gate = {
    title: "Pantry delivery",
    why: "Answer to restock the counter.",
    options: [
      ["Market basket", "+3 of every food"],
      ["Chef’s special", "Stock every order and get 5 coins"],
    ],
  };
}
export const bistro = {
  title: "Pudding Street",
  genre: "CAFÉ MANAGEMENT",
  help: "Tap a guest, then serve their food in order. Serve again within five seconds to build a combo. Gold orders pay double. Restock with English and improve your shop after each day. Keep at least one heart.",
  start() {
    const w = {
      score: 0,
      day: 1,
      menu: 2,
      patience: 0,
      pantry: 0,
      hearts: 5,
      combo: 0,
      tips: 0,
      coins: 0,
      goal: 5,
      served: 0,
    };
    restock(w);
    seat(w);
    return w;
  },
  buttons: [
    ["KeyR", "Restock [R]"],
    ["Space", "Next guest"],
    ["KeyH", "Treat · 30 coins"],
  ],
  status: (w) =>
    "Day " +
    w.day +
    " · " +
    w.served +
    "/" +
    w.goal +
    " orders · " +
    w.score +
    " points",
  action(w, k, a) {
    if (k === "Space") {
      w.selected = (w.selected + 1) % 4;
      return;
    }
    if (k === "KeyR") {
      refill(w);
      return;
    }
    if (k === "KeyH") {
      if (w.coins < 30 || w.hearts === 5) {
        w.hint = "A treat restores one missing heart for 30 coins";
        return;
      }
      w.coins -= 30;
      w.hearts++;
      a.sound();
      return;
    }
    if (!Array.isArray(k)) return;
    const i = Math.max(0, Math.min(3, Math.floor(k[0] / 180)));
    if (k[1] < 300) {
      w.selected = i;
      return;
    }
    if (k[1] > 442 || i >= w.menu) return;
    const client = w.clients[w.selected];
    if (i !== client.order[0]) {
      w.hint = "Match the leftmost food in the highlighted bubble";
      w.combo = 0;
      a.sound(220, 0.09, 130);
      return;
    }
    if (!w.stock[i]) return refill(w);
    w.stock[i]--;
    client.order.shift();
    w.score += 10;
    a.sound(600, 0.07, 980);
    if (client.order.length) {
      w.hint = "Next up · " + names[client.order[0]];
      return;
    }
    w.combo++;
    w.clock = 5;
    w.served++;
    let tip =
      Math.floor((client.wait / client.max) * 6) +
      Math.min(12, w.combo) +
      w.tips * 3;
    if (client.gold) tip *= 2;
    w.score += tip * 10;
    w.coins += tip;
    w.hint = "Perfect! +" + tip + " coins · " + w.combo + "× combo";
    a.burst(x(w.selected), 194, "#ffe282", "+" + tip, 16);
    w.clients[w.selected] = guest(w, 0);
    if (w.served % 4 === 2) {
      const vip = w.clients[w.selected];
      vip.gold = true;
      vip.max *= 0.7;
      vip.wait = vip.max;
    }
    w.selected = w.clients.indexOf(
      w.clients.reduce((p, q) => (p.wait < q.wait ? p : q)),
    );
    if (w.served === w.goal) {
      if (w.day === 10) {
        w.over = "Ten days of five-star service!";
        return;
      }
      w.gate = {
        title: "Day " + w.day + " complete",
        why: "Answer to unlock a café improvement.",
        remaining: a.pace === 1 ? 2 : 1,
        options: [
          [
            w.menu < 4 ? "New recipe" : "Chef training",
            w.menu < 4
              ? "Unlock " + names[w.menu] + " and earn bigger tips"
              : "More coins per guest",
          ],
          ["Cosy seats", "Guests wait 3s longer"],
          ["Extra shelves", "+2 of each food every morning"],
        ],
      };
    } else if (w.clients.every((g) => !w.stock[g.order[0]])) refill(w);
  },
  reward(w, i, b = 0) {
    if (w.served === w.goal) {
      if (i === 0) {
        w.menu = Math.min(4, w.menu + 1);
        w.tips++;
      } else if (i === 1) w.patience++;
      else w.pantry += 2;
      w.day++;
      w.goal = Math.min(12, w.goal + 1);
      w.hearts = Math.min(5, w.hearts + 1);
      restock(w);
      seat(w);
    } else if (i === 0)
      w.stock = w.stock.map((n, j) => (j < w.menu ? n + 3 : n));
    else {
      for (const g of w.clients) for (const n of g.order) w.stock[n]++;
      w.coins += 5;
    }
    w.coins += b * 5;
    for (const g of w.clients) g.wait = Math.min(g.max, g.wait + 4);
  },
  tick(w, a, d) {
    w.clock = Math.max(0, (w.clock || 0) - d);
    if (!w.clock && w.combo) {
      w.combo = 0;
      w.hint = "Serve the next guest to start a combo";
    }
    w.clients.forEach((g, i) => {
      if (w.over) return;
      g.wait -= d;
      if (g.wait <= 0) {
        w.hearts--;
        w.combo = 0;
        w.clients[i] = guest(w, i);
        a.hit();
        w.hint = "A guest left! Watch the patience bars.";
        if (!w.hearts) w.over = "Closing time";
      }
    });
  },
  paint(c, w, t) {
    bg(c, "#ffd7a0", "#eb8971");
    for (let i = 0; i < 19; i++) rect(c, "#ffffff25", 40 * i, 0, 19, 300);
    for (let i = 0; i < 4; i++) {
      rect(c, "#a65354", x(i) - 74, 72, 148, 199, 46);
      rect(c, "#92e1ea", x(i) - 68, 78, 136, 187, 42);
      disk(c, "#fff4bc", x(i) + 12, 135, 28);
      rect(c, "#67b596", x(i) - 68, 189, 136, 72, 16);
      line(c, "#fff8d6", 7, x(i), 80, x(i), 247);
    }
    for (let i = 0; i < 18; i++)
      rect(c, i % 2 ? "#fff6d6" : "#e95960", 40 * i, 17, 40, 68, 14);
    for (const [i, g] of w.clients.entries()) {
      const cx = x(i),
        chosen = w.selected === i;
      const y = 236 + Math.sin(t * 3 + i) * 4;
      rect(c, "#82415a", cx - 44, y, 88, 55, 18);
      critter(c, cx, y, 1.95, g.type, t);
      rect(c, chosen ? "#433269" : "#ab6362", cx - 80, 91, 160, 80, 18);
      rect(c, chosen ? "#fff396" : "#fff9ec", cx - 75, 96, 150, 70, 14);
      poly(
        c,
        chosen ? "#433269" : "#ab6362",
        cx - 12,
        170,
        cx + 12,
        170,
        cx,
        183,
      );
      g.order.forEach((n, j) =>
        food(
          c,
          cx + (j - (g.order.length - 1) / 2) * 46,
          129,
          n,
          g.order.length === 3 ? 0.78 : 1,
        ),
      );
      if (g.gold) {
        rect(c, "#ffcd42", cx - 47, 71, 94, 26, 9);
        txt(c, "★ 2× TIP", cx, 84, 16, "#663502");
      }
      if (chosen) star(c, cx - 65, 99, 16, "#ff922b");
      rect(c, "#622c4e", cx - 65, 274, 130, 11, 6);
      rect(
        c,
        g.wait > g.max * 0.3 ? "#6bf4be" : "#ff6271",
        cx - 65,
        274,
        130 * Math.min(1, g.wait / g.max),
        11,
        6,
      );
    }
    rect(c, "#8d4253", 0, 292, 720, 188);
    rect(c, "#ef9b6c", 0, 296, 720, 14);
    for (let i = 0; i < 4; i++) {
      const cx = x(i),
        locked = i >= w.menu;
      rect(c, locked ? "#723c4e" : "#fff0d0", cx - 81, 319, 162, 117, 18);
      if (locked) {
        txt(c, "LOCKED", cx, 366, 17, "#ffc3a0");
        txt(c, names[i], cx, 395, 15);
        continue;
      }
      food(c, cx, 361, i, 1.33);
      txt(
        c,
        names[i] + " ×" + w.stock[i],
        cx,
        412,
        21,
        w.stock[i] ? "#4b2941" : "#c8364f",
      );
    }
    if (w.combo && w.clock) {
      rect(c, "#592e46", 0, 291, 720, 19);
      rect(c, "#ffb134", 0, 293, (720 * w.clock) / 5, 15);
      rect(c, "#592e46", 304, 286, 112, 28, 10);
      txt(c, w.combo + "× COMBO", 360, 300, 16, "#fff9ad");
    }
    rect(c, "#452442", 0, 0, 720, 49);
    txt(c, "DAY " + w.day, 70, 24, 22, "#ffe7ba");
    txt(c, w.served + " / " + w.goal + " served", 245, 24, 21);
    txt(c, w.coins + " coins", 460, 24, 22, "#ffdb67");
    txt(c, "♥ " + w.hearts, 645, 24, 24, "#ff94b4");
    txt(c, w.hint, 360, 458, 17, "#fff4c6");
  },
};
