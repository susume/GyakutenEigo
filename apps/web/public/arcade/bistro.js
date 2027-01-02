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
const names = ["Donut", "Cocoa", "Burger", "Sundae", "Pizza", "Fries"],
  x = (i) => 90 + i * 180;
function guest(w, i) {
  const max = 24 - Math.min(11, w.day) + w.patience * 3 + i * 2;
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
    wait: max,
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
function requestStock(w) {
  w.gate = { restock: true, title: "Restock · Pudding Street" };
}
function nextDay(w) {
  w.menu = Math.min(names.length, w.menu + 1);
  w.day++;
  w.goal = Math.min(12, w.goal + 1);
  seat(w);
}
export const bistro = {
  title: "Pudding Street",
  genre: "CAFÉ MANAGEMENT",
  height: 620,
  id: "bistro",
  revive(w) {
    w.hearts = 2;
    for (const guest of w.clients) guest.wait = Math.max(guest.wait, 8);
    w.hint = "Back in business · Same orders and stock";
  },
  completeRestock(w) {
    if (!w.gate?.restock || !w.gate.earned || w.gate.delivered) return;
    w.stock = w.stock.map((n) => n + 1);
    w.gate.delivered = true;
    w.quizSeconds = 0;
    w.hint = "+1 of each food · Stock carries over to tomorrow";
  },
  help: "Tap a guest, then serve their food in order. Serve again within five seconds to build a combo. Gold orders pay double. Answer a Restock question for +1 of each food. Stock carries over. New recipes unlock as you finish days. Keep at least one heart.",
  restore(w) {
    w.stock = names.map((_, i) => w.stock[i] ?? 0);
    w.menu = Math.min(names.length, Math.max(w.menu, w.day + 1));
    if (w.gate && !w.gate.timed && !w.gate.restock) {
      if (w.served === w.goal) nextDay(w);

      w.gate = null;
    }
  },
  start() {
    const w = {
      score: 0,
      day: 1,
      menu: 2,
      patience: 0,
      stock: names.map(() => 1),
      hearts: 5,
      combo: 0,
      tips: 0,
      coins: 0,
      goal: 5,
      served: 0,
    };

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
    if (w.gate || w.over) return;
    if (k === "Space") {
      w.selected = (w.selected + 1) % 4;
      return;
    }
    if (k === "KeyR") {
      requestStock(w);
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
    const [px, py] = k;
    if (px < 0 || px >= 720 || py < 70) return;
    if (py < 292) {
      w.selected = Math.floor(px / 180);
      return;
    }
    if (py < 316 || py >= 572) return;
    const i = Math.floor(px / 240) + 3 * Math.floor((py - 316) / 128);
    if (i >= w.menu) {
      w.hint = names[i] + " unlocks on day " + i;
      return;
    }
    if (!w.stock[i]) return requestStock(w);
    const client = w.clients[w.selected];
    if (i !== client.order[0]) {
      w.hint = "Match the leftmost food in the highlighted bubble";
      w.combo = 0;
      a.sound(220, 0.09, 130);
      return;
    }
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
    a.cue?.("bell");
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
      nextDay(w);
    } else if (w.clients.every((g) => !w.stock[g.order[0]]))
      w.hint = "Out of food · Tap Restock to answer a question";
  },
  tick(w, a, d) {
    if (w.gate || w.over) return;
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
    rect(c, "#8d4253", 0, 292, 720, 328);
    rect(c, "#ef9b6c", 0, 296, 720, 14);
    for (let i = 0; i < names.length; i++) {
      const cx = 120 + (i % 3) * 240,
        cy = 380 + Math.floor(i / 3) * 128;
      const locked = i >= w.menu,
        empty = !w.stock[i],
        wanted = w.clients[w.selected].order[0] === i;
      rect(c, wanted ? "#ffdc4b" : "#623046", cx - 115, cy - 61, 230, 122, 19);
      rect(
        c,
        locked ? "#653548" : empty ? "#ffe1cd" : "#fff2d9",
        cx - 109,
        cy - 55,
        218,
        110,
        14,
      );
      food(c, cx - 62, cy + 2, i, 1.26);
      txt(c, names[i], cx + 37, cy - 17, 22, locked ? "#ffdec3" : "#48223c");
      txt(
        c,
        locked ? "Day " + i : empty ? "Restock" : "× " + w.stock[i],
        cx + 37,
        cy + 18,
        locked || empty ? 20 : 26,
        locked ? "#ffe090" : empty ? "#ac203b" : "#13745c",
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
    txt(c, w.hint, 360, 594, 19, "#fff4c6");
  },
};
