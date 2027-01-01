import {
  camera,
  zoom,
  atlas,
  approach,
  width,
  height,
  enter,
  landscape,
  radar,
  gather,
} from "./woodland.js";
import {
  rect,
  poly,
  disk,
  txt,
  line,
  star,
  ship,
  critter,
  clamp,
  bg,
  TAU,
  colors,
} from "./studio.js";
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rank = (w, id = w.weapon ?? 0) => w.ranks?.[id] ?? 1;
const bossNames = ["Thorn King", "Moon Moth", "Storm Fox"];
const power = (w, type) =>
  1 +
  0.22 * Math.min(5, w.skills[2]) +
  0.34 * (1 - Math.pow(0.8, rank(w, type) - 1));
// The central projectile keeps its aim. Side shots add coverage, not full copies of damage.
function shoot(w, sky, angle) {
  const type = w.weapon ?? 0,
    ring = type === 4 && !sky,
    extra = Math.min(3, w.skills[0]);
  const n = (ring ? 8 : type === 1 ? 3 : 1) + extra;
  const speed = [550, 490, 340, 415, sky ? 860 : 440][type];
  for (let i = 0; i < n; i++) {
    const offset = i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2);
    const r =
      angle +
      (ring
        ? (TAU * i) / n
        : offset * (type === 1 ? 0.28 : sky ? 0.155 : 0.21));
    const b = {
      x: w.x,
      y: w.y,
      vx: Math.cos(r) * speed,
      vy: Math.sin(r) * speed,
      type,
    };
    if (i > 0) b.side = true;
    w.shots.push(b);
  }
  const interval = sky
    ? [0.235, 0.32, 0.48, 0.58, 0.58]
    : [0.18, 0.265, 0.39, 0.47, 0.31];
  w.fire =
    interval[type] / (1 + (sky ? 0.08 : 0.12) * Math.min(4, w.skills[1]));
  if (w.shots.length > 40) w.shots.splice(0, w.shots.length - 40);
}
function strike(w, sky, b, e) {
  const id = b.type ?? 0;
  const base = [1, 1, 1.6, 1.8, sky ? 2.55 : 1][id];
  const side = b.side
    ? id === 2
      ? 0.15
      : id === 1 || (id === 4 && !sky)
        ? 0.76
        : 0.48
    : 1;
  // Keep a single laser hit lethal against the weakest aircraft, but limit
  // stacked damage and overlapping fan shots against heavy targets.
  const damage = sky
    ? (id === 4 ? 2 : base) *
      (1 + 0.55 * (power(w, id) - 1)) *
      (b.side ? side * 0.6 : 1)
    : base * power(w, id) * side;
  e.hp -= damage;
  if (id === 3)
    for (const other of w.enemies) {
      const r = dist(other, b);
      if (other !== e && r < 75) other.hp -= damage * (1 - r / 110);
    }
}
const skills = [
  ["Extra Shot", "Extra projectiles in a fan"],
  ["Rapid Fire", "Increase firing speed"],
  ["More Damage", "Each shot hits harder"],
  ["Faster Recharge", "Faster shockwave recharge"],
  ["Extra Health", "Gain a heart and heal two"],
  ["Magnet", "Pull crystals in from further away"],
  ["Heal", "Restore two hearts"],
  ["Pulse", "Instantly recharge Pulse"],
  ["Score", "Gain 500 points"],
];
export const xpNeeded = (level) =>
  4 + 2 * (level - 1) + Math.floor((level - 1) ** 2 / 24);
const trails = ["#6affde", "#ffbe57", "#b599ff", "#ff709d", "#99ff6a"];
const pick = (pool) =>
  pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
function spawn(w, sky) {
  const kind = w.born % 7 === 6 ? 2 : w.born % 3 === 2 ? 1 : 0;
  let x = 34 + Math.random() * 652,
    y = 32;
  if (!sky) [x, y] = approach(w, 310 + Math.random() * 65);
  const hp = Math.round(
    (kind === 2 ? 3 : 1) * (1 + 0.16 * (w.round - 1) + 0.32 * (w.level - 1)),
  );
  w.enemies.push({
    x,
    y,
    hp,
    max: hp,
    kind,
    phase: Math.random() * TAU,
    fire: 1.25,
  });
  w.born++;
}
function respawn(w) {
  w.x = 360;
  w.y = 390;
  w.hp = 2;
  w.shield = 2.4;
  w.hazards = [];
  w.shots = [];
  w.cool = 0;
  w.chain = 0;
}
function losePlane(w) {
  w.lives--;
  w.ranks = w.ranks.map((r) => Math.max(1, r - 1));
  for (let i = 0; i < 3; i++) w.skills[i] = Math.max(0, w.skills[i] - 1);
  if (!w.lives) {
    w.over = "Out of lives";
    return;
  }
  respawn(w);
  w.flash = 2;
  w.upgrade =
    "Life lost · Weapon ★" +
    rank(w) +
    " · " +
    w.lives +
    (w.lives === 1 ? " life left" : " lives left");
}
function make(sky) {
  const weapons = [
    ["Laser", "Fires fast in a straight line"],
    ["Spread Shot", "Fires in a wide fan"],
    ["Homing Missiles", "Follow nearby enemies"],
    ["Dark Energy", "Explodes and hits nearby enemies"],
    sky
      ? ["Lightning", "Fires powerful electric bolts"]
      : ["Shockwave", "Fires in every direction"],
  ];
  const labels = (offer, w) =>
    offer.map((choice, i) => {
      if (typeof choice === "number") return skills[choice];
      const { weapon, perk } = choice;
      return [
        (i === 2 ? "Keep " : "") + weapons[weapon][0],
        (i === 2
          ? "★" +
            rank(w, weapon) +
            " → ★" +
            (rank(w, weapon) + 1) +
            " · " +
            skills[perk][1]
          : weapons[weapon][1]) +
          " · +" +
          skills[perk][0],
      ];
    });

  const current = (w) => weapons[w.weapon ?? 0][0];
  return {
    camera: sky ? null : camera,
    zoom: sky ? null : zoom,
    map: sky ? null : atlas,
    continueRun: sky
      ? (w) => {
          if (!w.over || w.lives !== 0) return;
          delete w.over;
          w.gate = {
            revive: true,
            title: "Continue · Level " + w.level + " · Wave " + w.round,
            remaining: 3,
            why: "Get 3 correct to recover all four lives. Mistakes don’t reset your progress.",
            options: [["Resume flight", "4 lives · 2 stars each"]],
          };
        }
      : null,
    restore(w) {
      if (!sky) enter(w);
      w.ranks ??= [1, 1, 1, 1, 1];
      if (sky && w.lives == null) {
        w.lives = w.over ? 0 : 4;
        w.max = 2;
        w.hp = w.over ? 0 : Math.min(2, w.hp);
        if (w.gate && w.offer)
          w.offer = w.offer.map((o) =>
            typeof o === "number"
              ? o === 4
                ? 7
                : o
              : o.perk === 4
                ? { ...o, perk: 7 }
                : o,
          );
      }
      if (w.gate && !w.gate.revive && w.offer)
        w.gate.options = labels(w.offer, w);
    },
    title: sky ? "Skywatch 88" : "Glow Grove",
    genre: sky ? "VERTICAL SHOOTER" : "SURVIVAL",
    help: sky
      ? "Drag or use arrows to fly. Pulse clears bullets. Four lives, two hits each. Lose a life and weapons drop one rank. Out of lives? Get three answers right to continue."
      : "Hold or drag to travel. Use Map to find green springs and Zoom to see farther. Collect stars, fire Pulse and defeat each boss.",
    buttons: [
      ...(sky
        ? []
        : [
            ["KeyM", "Map"],
            ["KeyZ", (w) => (w.closeView ? "Zoom out" : "Zoom in")],
          ]),
      [
        "Space",
        (w) =>
          w.cool > 0 ? "Pulse · " + Math.ceil(w.cool) + "s" : "✦ Pulse [Space]",
      ],
    ],
    start: () => ({
      score: 0,
      x: sky ? 360 : width / 2,
      y: sky ? 390 : height / 2,
      forest: sky ? false : 2,
      ...(sky ? { lives: 4 } : {}),
      springs: 0,
      ranks: [1, 1, 1, 1, 1],
      round: 1,
      time: 0,
      born: 0,
      kills: 0,
      hp: sky ? 2 : 6,
      max: sky ? 2 : 6,
      shield: 1.2,
      cool: 0,
      pulse: 0,
      fire: 0,
      spawn: 0.2,
      level: 1,
      xp: 0,
      weapon: 0,
      skills: [0, 0, 0, 0, 0, 0],
      enemies: [],
      shots: [],
      hazards: [],
      loot: [],
    }),
    status: (w) =>
      current(w) +
      " ★" +
      rank(w) +
      " · " +
      w.xp +
      "/" +
      xpNeeded(w.level) +
      " XP · " +
      w.kills +
      " defeated",
    action(w, k, a) {
      if (!sky && k === "KeyZ") {
        w.closeView = !w.closeView;
        return;
      }
      if (k !== "Space" || w.cool > 0) return;
      w.cool = Math.max(3, 8 - Math.min(4, w.skills[3]) * 1.1);
      w.pulse = 0.36;
      w.shield = Math.max(w.shield, 0.5);
      w.hazards = [];
      a.sound(100, 0.3, 670);
      for (const e of w.enemies)
        if (dist(w, e) < 190) {
          e.hp -= (e.kind === 3 ? 1.5 : 3) + Math.min(5, w.level * 0.32);
          const angle = Math.atan2(e.y - w.y, e.x - w.x);
          if (e.kind !== 3) {
            e.x += Math.cos(angle) * 52;
            e.y += Math.sin(angle) * 52;
          }
        }
    },
    reward(w, i, b = 0) {
      if (sky && w.gate?.revive) {
        if (!w.gate.earned || w.gate.remaining !== 0) return;
        w.lives = 4;
        respawn(w);
        w.flash = 1.6;
        w.upgrade = "Back in flight · 4 lives";
        return;
      }
      // Numeric offers are also used by saves from before the weapon draft.
      const choice = w.offer[i];
      if (typeof choice === "object") {
        w.ranks ??= [1, 1, 1, 1, 1];
        const keep = choice.weapon === (w.weapon ?? 0);
        if (keep) w.ranks[choice.weapon]++;
        w.weapon = choice.weapon;
        w.flash = 1.65;
        w.upgrade =
          (keep ? "★ " + current(w) + " " + rank(w) : current(w)) +
          "  ·  +" +
          skills[choice.perk][0];
        w.fire = 0;
      }
      const skill = typeof choice === "object" ? choice.perk : choice;
      if (skill < 6) w.skills[skill]++;
      if (skill === 6 && !sky) w.hp = Math.min(w.max, w.hp + 2);
      if (skill === 7) w.cool = 0;
      if (skill === 8) w.score += 500;
      if (skill === 4 && !sky) {
        if (w.max < 10) w.max++;
        w.hp = Math.min(w.max, w.hp + 2);
      }
      w.shield = 1.1 + b * 0.25;
      w.level++;
      w.score += b * 100;
    },
    tick(w, a, d) {
      const s = w.skills,
        pressure = 1 + Math.min(0.55, (w.level - 1) * 0.035);
      w.time += d;
      if (sky) {
        w.chainTime = Math.max(0, (w.chainTime || 0) - d);
        if (!w.chainTime) w.chain = 0;
      }
      w.flash = Math.max(0, (w.flash || 0) - d);
      w.cool = Math.max(0, w.cool - d);
      w.shield = Math.max(0, w.shield - d);
      w.pulse = Math.max(0, w.pulse - d);
      let dx =
          Number(a.held.has("ArrowRight")) - Number(a.held.has("ArrowLeft")),
        dy = Number(a.held.has("ArrowDown")) - Number(a.held.has("ArrowUp"));
      if (a.target) {
        const [cx, cy] = sky ? [0, 0] : camera(w);
        const scale = sky ? 1 : zoom(w);
        dx = a.target[0] / scale + cx - w.x;
        dy = a.target[1] / scale + cy - w.y;
      }
      const speed = a.target
        ? Math.min(1, (d * 286) / Math.max(1, Math.hypot(dx, dy)))
        : (d * 253) / Math.max(1, Math.hypot(dx, dy));
      w.x = clamp(w.x + dx * speed, 24, sky ? 696 : width - 24);
      w.y = clamp(w.y + dy * speed, sky ? 70 : 92, sky ? 451 : height - 26);
      if (!sky) gather(w, a);
      const quota = 9 + Math.min(26, w.round * 3);
      w.spawn -= d;
      if (w.spawn <= 0 && w.born < quota && w.enemies.length < 23) {
        spawn(w, sky);
        w.spawn = Math.max(0.24, (0.78 - 0.042 * w.round) / pressure);
      }
      if (
        w.born === quota &&
        (!sky || w.round % 3 === 0) &&
        !w.enemies.some((e) => e.kind === 3)
      ) {
        const [x, y] = sky ? [360, 80] : approach(w, 208);
        const hp = sky
          ? 26 + w.round * 5 + w.level * 3
          : 12 + w.round * 4 + w.level * 2;
        w.enemies.push({
          kind: 3,
          x,
          y,
          pattern: (w.round - 1) % 3,
          cycle: 0,
          hp,
          max: hp,
          phase: 0,
          fire: 1,
        });
        w.born++;
        a.burst(x, y + 40, "#ffda76", "BOSS!", 20);
      }
      w.fire -= d;
      if (w.fire <= 0 && (sky || w.enemies.length)) {
        let angle = -Math.PI / 2;
        if (!sky) {
          const e = w.enemies.reduce((p, q) =>
            dist(p, w) < dist(q, w) ? p : q,
          );
          angle = Math.atan2(e.y - w.y, e.x - w.x);
        }
        shoot(w, sky, angle);
      }
      const hurt = () => {
        if (w.shield > 0) return;
        w.hp--;
        if (sky) w.chain = 0;
        w.shield = 1.45;
        a.hit();
        a.burst(w.x, w.y, "#ff829c", "−1");
        if (!w.hp && !sky) w.over = "Lantern down";
      };
      for (const e of w.enemies) {
        e.phase += d;
        const boss = e.kind === 3;
        if (sky) {
          e.x = clamp(
            e.x + Math.cos(e.phase * 2) * d * (boss ? 200 : 53),
            26,
            694,
          );
          e.y += boss
            ? (104 - e.y) * d
            : (e.kind === 1 ? 94 : 62) * pressure * d;
        } else {
          const angle = Math.atan2(w.y - e.y, w.x - e.x);
          const r = dist(w, e);
          // Chase faster beyond the camera so fleeing never strands the wave.
          const v =
            (r > 320 ? Math.min(330, (r - 320) * 2) : 0) +
            (boss ? 61 : e.kind === 1 ? 114 : e.kind === 2 ? 45 : 67) +
            Math.min(w.round * 3 + w.level * 3, 90);
          if (boss && e.dash > 0) {
            e.dash -= d;
            e.x += d * 470 * Math.cos(e.aim);
            e.y += d * 470 * Math.sin(e.aim);
            if (e.dash <= 0) delete e.aim;
          } else if (!boss || e.fire > 0.65) {
            e.x += d * v * Math.cos(angle);
            e.y += d * v * Math.sin(angle);
          }
          e.x = clamp(e.x, 24, width - 24);
          e.y = clamp(e.y, 68, height - 24);
          if (boss && e.fire <= 0.65 && e.aim == null) e.aim = angle;
        }
        if (
          (boss || (sky && (w.level > 1 || e.kind === 1)) || e.kind === 2) &&
          (e.fire -= d) <= 0 &&
          w.hazards.length < 28
        ) {
          const pattern = sky ? 0 : (e.pattern ?? 0);
          const n = !boss
            ? 1
            : sky
              ? 7
              : pattern === 1
                ? 12
                : pattern === 2
                  ? 3
                  : 5;
          const origin = e.aim ?? Math.atan2(w.y - e.y, w.x - e.x);
          if (boss && !sky) {
            e.cycle = (e.cycle ?? 0) + 1;
            if (pattern === 2 || e.cycle % 3 === 0) e.dash = 0.44;
          }
          for (let j = 0; j < n; j++) {
            const r =
              origin +
              (pattern === 1 ? (TAU * j) / n : (j - (n - 1) / 2) * 0.34);
            w.hazards.push({
              x: e.x,
              y: e.y,
              vx: 155 * pressure * Math.cos(r),
              vy: 155 * pressure * Math.sin(r),
            });
          }
          e.fire = boss
            ? (sky ? 1.8 : 2.5) / pressure
            : (e.kind === 1 ? 3.4 : 2.5) / pressure;
          if (!e.dash) delete e.aim;
        }
        if (dist(e, w) < (boss ? 45 : 24) && e.hp > 0) {
          hurt();
          if (!boss) {
            e.collided = true;
            e.hp = 0;
          }
        }
      }
      for (const list of [w.shots, w.hazards])
        for (let i = list.length - 1; i >= 0; i--) {
          const b = list[i];
          if (b.type === 2 && w.enemies.length) {
            const target = w.enemies.reduce((p, q) =>
              dist(p, b) < dist(q, b) ? p : q,
            );
            const r = Math.atan2(target.y - b.y, target.x - b.x);
            const heading = Math.atan2(b.vy, b.vx),
              diff = r - heading;
            const turn =
              heading +
              clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), -7 * d, 7 * d);
            b.vx = 340 * Math.cos(turn);
            b.vy = 340 * Math.sin(turn);
          }
          b.x += d * b.vx;
          b.y += d * b.vy;
          let dead =
            b.x < 0 ||
            b.x > (sky ? 720 : width) ||
            b.y < 26 ||
            b.y > (sky ? 492 : height);
          if (!sky || b.type === 2) {
            b.life =
              (b.life ??
                (b.type === 2 ? 1.55 : list === w.shots ? 1.28 : 3.1)) - d;
            if (b.life <= 0) dead = true;
          }
          if (list === w.hazards) {
            if (dist(w, b) < 14) {
              hurt();
              dead = true;
            }
          } else
            for (const e of w.enemies)
              if (e.hp > 0 && dist(e, b) < (e.kind === 3 ? 44 : 20)) {
                strike(w, sky, b, e);
                if (b.type === 3) a.burst(b.x, b.y, trails[3], "", 16);
                dead = true;
                a.burst(b.x, b.y, "#fff3b2", "", 3);
                break;
              }
          if (dead) list.splice(i, 1);
        }
      for (let i = w.enemies.length - 1; i >= 0; i--) {
        const e = w.enemies[i];
        if (e.collided) {
          w.enemies.splice(i, 1);
          continue;
        }
        if (e.hp <= 0) {
          const boss = e.kind === 3;
          if (sky) {
            w.chain = Math.min(10, (w.chain || 0) + 1);
            w.chainTime = 2.8;
          }
          w.score += boss ? 1000 : sky ? 50 + 10 * (w.chain - 1) : 50;
          w.kills++;
          if (sky) w.xp++;
          a.burst(
            e.x,
            e.y,
            colors[e.kind],
            boss ? "+1000" : "",
            boss ? 34 : 10,
          );
          a.sound(280, 0.055, 91);
          w.loot.push({ x: e.x, y: e.y, n: boss ? 4 : 1 });
          if (w.loot.length > 24) w.loot.shift();
        }
        if (e.hp <= 0 || (sky && e.y > 517)) w.enemies.splice(i, 1);
      }
      if (sky && w.hp === 0) {
        losePlane(w);
        return;
      }
      if (w.over) return;
      if (w.born >= quota && !w.enemies.length) {
        w.round++;
        w.spawn = 1.7;
        w.born = 0;
        if (!sky) w.hp = Math.min(w.max, w.hp + 1);
        w.hazards = [];
        w.springs = 0;
        a.burst(
          sky ? 360 : w.x,
          sky ? 175 : w.y - 30,
          "#fff7b0",
          "WAVE " + w.round,
          20,
        );
        w.xp += 4;
      }
      for (let i = w.loot.length - 1; i >= 0; i--) {
        const l = w.loot[i],
          r = dist(l, w);
        if (r < 23) {
          w.xp += l.n;
          w.score += 15;
          w.loot.splice(i, 1);
          a.sound(690, 0.05, 1050);
        } else if (r < (sky ? 155 : 95) + s[5] * 70) {
          l.x += (w.x - l.x) * d * 9;
          l.y += (w.y - l.y) * d * 9;
        } else if (sky) l.y += d * 66;
        if (sky && l.y > 510) w.loot.splice(i, 1);
      }
      const need = xpNeeded(w.level);
      if (w.xp >= need) {
        w.xp -= need;
        const pool = [0, 1, 2, 3, 4, 5].filter(
          (i) => (!sky || i !== 4) && s[i] < [3, 4, 5, 4, 4, 4][i],
        );
        const alternatives = [0, 1, 2, 3, 4].filter(
          (id) => id !== (w.weapon ?? 0),
        );
        // All choices grant a perk so a weapon swap never costs a level.
        w.offer = [pick(alternatives), pick(alternatives), w.weapon ?? 0].map(
          (weapon) => ({
            weapon,
            perk: pick(pool.length ? pool : sky ? [7, 8] : [6, 7, 8]),
          }),
        );
        w.gate = {
          title: "Level " + (w.level + 1) + " · Choose a weapon",
          why: "Answer to evolve. The battle is frozen.",
          remaining: a.pace === 1 ? 2 : 1,
          options: labels(w.offer, w),
        };
      }
    },
    paint(c, w, t) {
      c.save();
      if (sky) {
        bg(c, "#152859", "#146e9b");
        for (let j = 0; j < 45; j++) {
          const x = (j * 141) % 730,
            y = ((j * 79 + w.time * 64) % 610) - 65;
          if (j % 7 === 0) {
            for (let k = 0; k < 3; k++)
              disk(c, "#d0fbff20", x + 26 * k, y, 36 + k * 6, 20 + k * 3);
          } else line(c, "#99ffff44", 2, x, y, x, y + 19);
        }
        for (let j = 0; j < 7; j++) {
          const x = (j % 2) * 698 + ((j * 17) % 45),
            y = ((j * 104 + w.time * 88) % 710) - 105;
          disk(c, "#075c77", x, y, 62, 85);
          disk(c, "#23a693", x, y - 4, 52, 74);
          disk(c, "#4eb988", x, y - 10, 38, 56);
        }
      } else {
        landscape(c, w, t);
      }
      for (const l of w.loot) {
        disk(c, "#fff78138", l.x, l.y, 14 + Math.sin(t * 4));
        star(c, l.x, l.y, 11, "#ffdc45");
        star(c, l.x, l.y, 5, "#fffde1");
      }
      for (const e of w.enemies) {
        const boss = e.kind === 3,
          s = boss ? 1.85 : e.kind === 2 ? 0.94 : 0.7;
        if (boss && sky && e.fire < 0.65) {
          for (let j = -3; j <= 3; j++) {
            const dir = Math.atan2(w.y - e.y, w.x - e.x) + j * 0.34;
            line(
              c,
              "#ffb39e88",
              3,
              e.x,
              e.y,
              e.x + 88 * Math.cos(dir),
              e.y + 88 * Math.sin(dir),
            );
          }
        }
        if (boss && !sky) {
          const hue = ["#ffba57", "#a6a2ff", "#ff709b"][e.pattern ?? 0];
          disk(c, hue + "33", e.x, e.y, 55 + Math.sin(t * 4) * 4);
          if (e.aim != null && e.fire <= 0.65) {
            line(
              c,
              "#ff436788",
              18,
              e.x,
              e.y,
              e.x + 220 * Math.cos(e.aim),
              e.y + 220 * Math.sin(e.aim),
            );
            line(
              c,
              "#ffcf88",
              3,
              e.x,
              e.y,
              e.x + 220 * Math.cos(e.aim),
              e.y + 220 * Math.sin(e.aim),
            );
          }
          for (let j = 0; j < 6; j++)
            star(
              c,
              e.x + 48 * Math.cos(t + (j * TAU) / 6),
              e.y + 48 * Math.sin(t + (j * TAU) / 6),
              6,
              hue,
            );
        }
        if (sky)
          ship(
            c,
            e.x,
            e.y,
            s,
            ["#ff8f90", "#ffc849", "#e59fff", "#ff4871"][e.kind],
            Math.PI,
          );
        else
          critter(
            c,
            e.x,
            e.y,
            s,
            boss ? [5, 2, 0][e.pattern ?? 0] : [0, 3, 2][e.kind],
            t,
          );
        if (e.max > 1) {
          rect(c, "#251937", e.x - 20 * s, e.y - 25 * s, 40 * s, 5);
          rect(
            c,
            "#ff7382",
            e.x - 20 * s,
            e.y - 25 * s,
            (40 * s * e.hp) / e.max,
            5,
          );
        }
      }
      if (w.pulse > 0) {
        c.strokeStyle = "#b3fffb";
        c.lineWidth = 5;
        c.beginPath();
        c.arc(w.x, w.y, 190 * (1 - w.pulse / 0.36), 0, TAU);
        c.stroke();
      }
      if (w.shield > 0)
        disk(c, "#9efbff66", w.x, w.y, 34 + 2 * Math.sin(t * 18));
      if (sky) {
        star(c, w.x, w.y + 21, 18 + Math.sin(t * 40) * 4);
        ship(c, w.x, w.y, 0.93, "#54ffe3");
      } else critter(c, w.x, w.y, 1, 1, t);
      for (const b of w.shots) {
        if (rank(w, b.type) > 1) {
          disk(
            c,
            trails[b.type ?? 0] + "66",
            b.x,
            b.y,
            6 + Math.min(5, rank(w, b.type)),
          );
          line(c, "#fff8ac", 2, b.x, b.y, b.x - b.vx * 0.05, b.y - b.vy * 0.05);
        }
        const color = trails[b.type ?? 0],
          tail = b.type === 4 ? 0.044 : 0.023;
        if (b.type === 4 && sky) {
          const x = b.x,
            y = b.y;
          for (const [col, width] of [
            [color, 7],
            ["white", 2],
          ])
            line(c, col, width, x, y, x + 5, y + 14, x - 5, y + 20, x, y + 38);
          continue;
        }
        if (b.type === 3) {
          disk(c, "#bc6aff60", b.x, b.y, 15);
          disk(c, "#cf94ff", b.x, b.y, 10);
          disk(c, "#271143", b.x, b.y, 7);
          continue;
        }
        line(c, color, 7, b.x, b.y, b.x - b.vx * tail, b.y - b.vy * tail);
        if (b.type === 2) {
          c.save();
          c.translate(b.x, b.y);
          c.rotate(Math.atan2(b.vy, b.vx));
          poly(c, "#ffb251", -7, -3, -18, 0, -7, 3);
          poly(c, "white", 9, 0, -8, -6, -5, 0, -8, 6);
          c.restore();
        }
        disk(c, "white", b.x, b.y, 3);
      }
      for (const b of w.hazards) {
        disk(c, "#ff3260", b.x, b.y, 7);
        disk(c, "#ffe9c1", b.x, b.y, 4);
      }
      const tier = rank(w);
      for (let j = 0; j < Math.min(tier - 1, 5); j++) {
        const r = t * 2 + (j * TAU) / Math.min(tier - 1, 5);
        star(
          c,
          w.x + 32 * Math.cos(r),
          w.y + 32 * Math.sin(r),
          5,
          trails[w.weapon ?? 0],
        );
      }
      c.restore();
      if (!sky) radar(c, w);
      if (sky && w.chain > 1) {
        rect(c, "#10142dcc", 590, 48, 120, 35, 9);
        txt(c, w.chain + " CHAIN", 650, 62, 16, "#ffe97d");
        rect(c, "#ffdf88", 600, 74, (100 * w.chainTime) / 2.8, 4, 2);
      }
      const boss = w.enemies.find((e) => e.kind === 3);
      if (boss) {
        rect(c, "#190f29db", 177, 46, 366, 25, 10);
        txt(
          c,
          sky ? "FLAGSHIP" : bossNames[boss.pattern ?? 0],
          249,
          58,
          15,
          "#ffecbf",
        );
        rect(c, "#60243f", 315, 53, 214, 10, 4);
        rect(
          c,
          "#ff6788",
          315,
          53,
          214 * clamp(boss.hp / boss.max, 0, 1),
          10,
          4,
        );
      }
      if (w.flash > 0) {
        rect(c, "#11132aec", 144, (w.viewHeight || 480) - 59, 432, 40, 14);
        txt(c, w.upgrade, 360, (w.viewHeight || 480) - 39, 20, "#fff1ae");
      }
      rect(c, "#10142dee", 0, 0, 720, 42);
      if (sky) {
        for (let i = 0; i < 2; i++)
          star(c, 16 + i * 24, 20, 11, i < w.hp ? "#ffda52" : "#565778");
        ship(c, 78, 21, 0.48, "#54ffe3");
        txt(c, "×" + w.lives, 103, 20, 18, "#cafffa");
      } else txt(c, "♥ " + w.hp + " / " + w.max, 20, 19, 21, "#ff91ab", "left");
      txt(c, "W" + w.round, 150, 20, 17);
      txt(c, current(w), 237, 20, 15, trails[w.weapon ?? 0]);
      txt(c, "★" + tier, 331, 20, 17, "#ffdc68");
      txt(c, "LV " + w.level, 392, 20, 16, "#fff699");
      rect(c, "#43416a", 428, 14, 105, 11, 6);
      rect(
        c,
        "#ffdb62",
        428,
        14,
        105 * Math.min(1, w.xp / xpNeeded(w.level)),
        11,
        6,
      );
      txt(c, String(w.score).padStart(6, "0"), 696, 19, 23, "#9efbff", "right");
    },
  };
}
export const grove = make(false),
  jet = make(true);
