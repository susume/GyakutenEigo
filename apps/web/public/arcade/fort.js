import {
  fieldHeight,
  towers,
  enemies,
  plan,
  modes,
  waveCount,
  health,
  priorities,
  reach,
  period,
  damage,
  splash,
  at,
  pathOf,
  prices,
  refund,
  rush,
  position,
  buildable,
  prepTime,
  waves,
} from "./orchard-rules.js";
import { paint, panel, controls, hover } from "./orchard-view.js";
export { buildable } from "./orchard-rules.js";

function start() {
  return {
    mapVersion: 2,
    score: 0,
    hp: 12,
    wave: 1,
    gold: 125,
    units: [],
    guns: {},
    pick: null,
    build: null,
    live: false,
    delay: 0,
    fast: false,
    mode: 0,
    leaks: 0,
    timer: 0,
    perfect: 0,
    hint: "Choose a tower, then tap the grass.",
  };
}
// Only active enemies are saved. Transient beams and pooled storage are local.
const storage = new WeakMap();
function pool(w) {
  if (!storage.has(w)) storage.set(w, { units: [], beams: [] });
  return storage.get(w);
}
function restore(w) {
  if (w.gate && !w.gate.timed) {
    w.wave++;
    w.gate = null;
  }
  w.mode ??= 0;
  w.perfect ??= 0;
  w.leaks ??= 0;
  w.timer ??= 0;
  delete w.cursor;
  delete w.lasers;
  if (w.live) w.left = Math.min(waveCount(w), Math.max(0, w.left || 0));
  for (const id in w.guns) {
    const g = w.guns[id];
    g.pos ??= position(g, id);
    // The old road ended at the right edge. Move only towers on the new
    // return bend to the open bank directly below it, retaining spacing.
    if (!w.mapVersion && g.pos[0] > 595 && g.pos[1] >= 410)
      g.pos = [g.pos[0], g.pos[1] + 190];
    if (g.lv > 1) g.branch ??= 0;
  }
  if (!w.mapVersion) {
    w.hint = "The gate is now at the bottom left.";
    w.mapVersion = 2;
  }
}
function spend(w, n) {
  if (w.gold < n) {
    w.hint = "Need " + (n - w.gold) + " more gold";
    return false;
  }
  w.gold -= n;
  return true;
}
function place(w, point, a) {
  const [x, y] = point.map(Math.round);
  for (const id in w.guns) {
    const g = w.guns[id],
      [tx, ty] = position(g, id);
    if (Math.hypot(tx - x, ty - y) < 26) {
      w.pick = id;
      w.build = null;
      w.cursor = null;
      w.hint = towers[g.kind].job;
      return;
    }
  }
  const kind = w.build;
  if (kind == null) {
    w.pick = null;
    w.hint = "Choose a tower first.";
    return;
  }
  if (!buildable(w, x, y)) {
    w.hint = "Leave room around the road and towers.";
    return;
  }
  const type = towers[kind];
  if (!spend(w, type.cost)) return;
  let id = 0;
  while (w.guns[id]) id++;
  w.pick = String(id);
  w.build = null;
  w.cursor = null;
  w.guns[id] = {
    kind,
    pos: [x, y],
    paid: type.cost,
    lv: 1,
    cd: 0,
    angle: 0,
    priority: kind === 3 ? 1 : 0,
  };
  w.hint = type.name + " ready";
  a.burst(x, y, type.color);
  a.cue?.("build");
}
function upgrade(w, t, branch, a) {
  if (!t || t.lv >= 4 || (branch === 1 && t.lv > 1)) return;
  const cost = prices[t.lv];
  if (!spend(w, cost)) return;
  if (t.lv === 1) t.branch = branch;
  t.paid += cost;
  t.lv++;
  w.hint = towers[t.kind].paths[t.branch] + " • Tier " + t.lv;
  a.cue?.("upgrade");
  a.burst(...position(t, w.pick), "#fff287");
}
function launch(w, a) {
  if (!Object.keys(w.guns).length) {
    w.hint = "Build a tower first";
    return;
  }
  const bonus = rush(w);
  w.gold += bonus;
  w.timer = 0;
  w.live = true;
  w.left = waveCount(w);
  w.delay = 0;
  w.leaks = 0;
  w.hint = bonus ? "Early start +" + bonus + " gold" : "Protect the gate!";
  a.cue?.("bell");
}
function action(w, key, a) {
  const t = w.guns[w.pick];
  if (Array.isArray(key)) return place(w, key, a);
  if (key === "Space") {
    if (w.live) w.fast = !w.fast;
    else launch(w, a);
  } else if (key === "KeyM" && !w.live && w.wave === 1) {
    w.mode = (w.mode + 1) % modes.length;
    w.hint = [
      "12 waves • protect the orchard",
      "12 waves • +32% enemy health",
      "Keep going past wave 12",
    ][w.mode];
  } else if (key === "KeyT" && t) {
    t.priority = ((t.priority || 0) + 1) % priorities.length;
    w.hint = "Aim • " + priorities[t.priority];
    a.sound();
  } else if (key === "KeyX") {
    if (w.build != null) {
      w.build = null;
      w.cursor = null;
      w.hint = "Build cancelled";
    } else if (t) {
      if (
        Object.keys(w.guns).length === 1 &&
        w.gold + refund(t) < towers[0].cost
      ) {
        w.hint = "Keep one tower until you can replace it.";
        return;
      }
      w.gold += refund(t);
      delete w.guns[w.pick];
      w.pick = null;
      w.hint = "Sold • 70% returned";
    }
  } else if (key === "KeyU" || key === "KeyB")
    upgrade(w, t, key === "KeyB" ? 1 : 0, a);
  else if (key === "Enter" && w.build != null && w.cursor)
    place(w, w.cursor, a);
  else {
    const kind = towers.findIndex((_, i) => key === "Digit" + (i + 1));
    if (kind < 0) return;
    w.pick = null;
    w.build = kind;
    w.cursor = null;
    w.hint = towers[kind].job;
  }
}
function spawn(w, p) {
  let i = waveCount(w) - w.left;
  for (const [kind, count, delay] of plan(w).groups) {
    if (i >= count) {
      i -= count;
      continue;
    }
    const type = enemies[kind],
      max = Math.round(health(w) * type.hp);
    const u = p.units.pop() || {};
    u.kind = kind;
    u.hp = u.max = max;
    u.d = 0;
    u.slow = u.mark = u.stun = u.flash = u.burn = u.healed = 0;
    u.shield = Math.round(max * (type.shield || 0));
    u.pulse = 1.25;
    w.units.push(u);
    w.left--;
    w.delay += delay;
    return;
  }
}
function speed(u) {
  return enemies[u.kind].speed;
}
function prefer(t, u, v) {
  if (!v) return true;
  const x = enemies[u.kind],
    y = enemies[v.kind];
  if (t.priority === 3 && !!x.heal !== !!y.heal) return !!x.heal;
  if (t.kind === 0 && t.branch === 1 && !!x.air !== !!y.air) return !!x.air;
  if (t.priority === 1 && u.hp !== v.hp) return u.hp > v.hp;
  if (t.priority === 2 && x.speed !== y.speed) return x.speed > y.speed;
  if (!t.priority && t.kind === 1 && u.slow > 0.4 !== v.slow > 0.4)
    return u.slow <= 0.4;
  return u.d / pathOf(u).length > v.d / pathOf(v).length;
}
function nearby(u, x, y, r) {
  const pt = at(u);
  return (pt[0] - x) ** 2 + (pt[1] - y) ** 2 <= r * r;
}
function strike(u, t) {
  const type = enemies[u.kind];
  let hit = damage(t);
  if (t.kind === 0 && t.branch === 1 && type.air) hit *= 2;
  if (t.kind === 3 && t.lv > 1 && t.branch !== 1 && u.kind === 3) hit *= 2;
  if (t.kind === 3 && t.branch === 1) {
    u.shield = 0;
    u.stun = u.kind === 3 ? 0.16 : 0.45;
  }
  if (t.kind === 1) {
    u.slow = 1.5 + 0.2 * t.lv;
    if (t.branch === 1) u.mark = u.slow;
  }
  if (t.kind === 2 && t.branch === 1) u.burn = 1.6;
  if (u.mark > 0) hit = Math.round(hit * 1.28);
  else if (t.kind !== 3) hit = Math.max(1, hit - (type.armor || 0));
  const blocked = Math.min(u.shield || 0, hit);
  u.shield = (u.shield || 0) - blocked;
  u.hp -= hit - blocked;
  u.flash = 0.105;
  return hit;
}
function shoot(w, t, p, a) {
  const [x, y] = t.pos;
  let target;
  const range = reach(t);
  for (const u of w.units) {
    if (u.hp <= 0 || (t.kind === 2 && enemies[u.kind].air)) continue;
    if (nearby(u, x, y, range) && prefer(t, u, target)) target = u;
  }
  if (!target) {
    t.cd = 0.06;
    return;
  }
  const [tx, ty] = at(target);
  t.angle = Math.atan2(ty - y, tx - x);
  t.cd = period(t);
  const radius = splash(t);
  const beam = p.beams.pop() || {};
  beam.x = x;
  beam.y = y;
  beam.tx = tx;
  beam.ty = ty;
  beam.kind = t.kind;
  beam.life = 0.17;
  beam.radius = radius;
  beam.damage = strike(target, t);
  w.lasers.push(beam);
  if (radius)
    for (const u of w.units) {
      if (
        u !== target &&
        u.hp > 0 &&
        !(t.kind === 2 && enemies[u.kind].air) &&
        nearby(u, tx, ty, radius)
      )
        strike(u, t);
    }
  a.cue?.("fire", t.kind, t.lv > 2);
}
function advance(w, u, d) {
  const type = enemies[u.kind];
  if (u.burn > 0) u.hp -= d * 11;
  u.burn = Math.max(0, (u.burn || 0) - d);
  u.slow = Math.max(0, (u.slow || 0) - d);
  u.mark = Math.max(0, (u.mark || 0) - d);
  u.flash = Math.max(0, (u.flash || 0) - d);
  u.healed = Math.max(0, (u.healed || 0) - d);
  u.stun = Math.max(0, (u.stun || 0) - d);
  if (u.hp <= 0) return;
  if (type.heal && (u.pulse -= d) <= 0) {
    u.pulse = 1.6;
    const [x, y] = at(u);
    for (const ally of w.units)
      if (
        ally !== u &&
        ally.hp > 0 &&
        ally.hp < ally.max &&
        nearby(ally, x, y, 103)
      ) {
        ally.hp = Math.min(ally.max, ally.hp + Math.ceil(ally.max * type.heal));
        ally.healed = 0.38;
      }
  }
  if (!u.stun)
    u.d +=
      d *
      (speed(u) + Math.min(w.wave, 20) * 2) *
      (u.slow ? (u.kind === 3 ? 0.76 : 0.5) : 1);
}
function finish(w, a) {
  w.live = false;
  w.fast = false;
  const bonus = w.leaks ? 0 : 6;
  if (!w.leaks) w.perfect++;
  const pay = plan(w).reward + bonus;
  w.gold += pay;
  w.score += bonus * 20;
  if (w.wave === waves.length && w.mode !== 2) {
    w.over = "Orchard saved!";
    w.score += 100 * w.hp;
    return;
  }
  w.wave++;
  w.timer = prepTime;
  w.hint = (bonus ? "Perfect wave! " : "Wave clear! ") + "+" + pay + " gold";
  a.cue?.("bell");
}
function tick(w, a, d) {
  if (w.over || w.gate) return;
  const p = pool(w);
  if (!w.lasers)
    Object.defineProperty(w, "lasers", { value: [], configurable: true });
  if (!w.live && w.wave === 1) w.lasers.length = 0;
  if (w.gateShield > 0) w.gateShield = Math.max(0, w.gateShield - d);
  if (w.live && w.fast) d *= 2;
  for (let i = w.lasers.length - 1; i >= 0; i--) {
    const b = w.lasers[i];
    if ((b.life -= d) <= 0) {
      p.beams.push(b);
      w.lasers[i] = w.lasers.at(-1);
      w.lasers.pop();
    }
  }
  if (!w.live) {
    if (w.timer > 0 && (w.timer = Math.max(0, w.timer - d)) === 0) launch(w, a);
    return;
  }
  if (w.left && (w.delay -= d) <= 0) spawn(w, p);
  for (const id in w.guns) {
    const t = w.guns[id];
    if ((t.cd -= d) <= 0) shoot(w, t, p, a);
  }
  for (let i = w.units.length - 1; i >= 0; i--) {
    const u = w.units[i];
    advance(w, u, d);
    if (u.hp > 0 && u.d < pathOf(u).length) continue;
    const [x, y] = at(u),
      type = enemies[u.kind];
    if (u.hp <= 0) {
      w.gold += type.loot;
      w.score += type.loot * 10;
      a.burst(x, y, "#ffe374", "+" + type.loot, 3);
    } else {
      if (!w.gateShield) w.hp = Math.max(0, w.hp - type.leak);
      w.leaks += type.leak;
      if (w.gateShield) a.burst(x, y, "#aefaff", "Blocked", 5);
      else {
        a.hit();
        a.burst(x, y, "#ff8796", "−" + type.leak + " ♥", 5);
      }
    }
    w.units[i] = w.units.at(-1);
    w.units.pop();
    p.units.push(u);
    if (!w.hp) {
      w.over = "The gate fell";
      return;
    }
  }
  if (!w.left && !w.units.length) finish(w, a);
}
const selected = (w) => w.guns[w.pick];
export const fort = {
  height: fieldHeight,
  id: "fort",
  revive(w) {
    w.hp = 6;
    w.fast = false;
    w.gateShield = 3;
    w.hint = "Gate repaired · 6 hearts";
  },
  title: "Orchard Guard",
  genre: "TOWER DEFENCE",
  help: "Choose a tower icon and place it on grass. Guard the bottom-left gate. Defend 12 waves or try Endless. Start early for up to 8 gold. A perfect wave adds 6. Flyers follow the dotted shortcut. Select a tower to choose an upgrade path, aim or sell for 70%.",
  start,
  restore,
  action,
  tick,
  paint,
  panel,
  controls,
  hover,
  buttons: [
    ...towers.map((t, i) => ["Digit" + (i + 1), t.name + " " + t.cost]),
    ["KeyT", (w) => "Aim: " + priorities[selected(w)?.priority || 0]],
    ["KeyU", (w) => upgradeLabel(selected(w), 0)],
    ["KeyB", (w) => upgradeLabel(selected(w), 1)],
    ["KeyX", (w) => (selected(w) ? "Sell " + refund(selected(w)) : "Cancel")],
    ["Enter", "Build here"],
    ["KeyM", (w) => modes[w.mode] + " ↻"],
    [
      "Space",
      (w) =>
        w.live
          ? w.fast
            ? "1× speed"
            : "2× speed"
          : w.timer
            ? "Rush +" + rush(w)
            : "Start wave",
    ],
  ],
  status: (w) =>
    modes[w.mode] + " • " + w.score + " pts • " + w.perfect + " perfect",
};
function upgradeLabel(t, b) {
  if (!t) return "Upgrade";
  if (t.lv === 4) return "Max tier";
  return (
    (t.lv === 1 ? towers[t.kind].paths[b] : "Tier " + (t.lv + 1)) +
    " " +
    prices[t.lv]
  );
}
