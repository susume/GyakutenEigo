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
const near = (w, x, y) => Math.hypot(w.x - x, w.y - y);
const skills = [
  ["Extra Shot", "Extra projectiles in a fan"],
  ["Rapid Fire", "Increase firing speed"],
  ["More Damage", "Each shot hits harder"],
  ["Faster Recharge", "Faster shockwave recharge"],
  ["Extra Health", "Gain a heart and heal two"],
  ["Magnet", "Pull crystals in from further away"],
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
  if (!sky) {
    const edge = w.born % 4;
    if (edge === 0) y = 498;
    if (edge === 1 || edge === 3) {
      x = edge === 1 ? -17 : 737;
      y = 80 + Math.random() * 365;
    }
    if (near(w, x, y) < 155) {
      x = 720 - x;
      y = 510 - y;
    }
  }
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
  const labels = (offer) =>
    offer.map((choice, i) => {
      if (typeof choice === "number") return skills[choice];
      const { weapon, perk } = choice;
      return [
        (i === 2 ? "Keep " : "") + weapons[weapon][0],
        (i === 2 ? skills[perk][1] : weapons[weapon][1]) +
          " · +" +
          skills[perk][0],
      ];
    });

  const current = (w) => weapons[w.weapon ?? 0][0];
  return {
    restore(w) {
      if (w.gate && w.offer) w.gate.options = labels(w.offer);
    },
    title: sky ? "Skywatch 88" : "Glow Grove",
    genre: sky ? "VERTICAL SHOOTER" : "SURVIVAL",
    help: sky
      ? "Drag or use arrows to fly. Auto-fire is on. Defeat aircraft and collect stars for random weapon choices. Thread through enemy fire and use Pulse to cancel bullets. Crush the flagship every third wave."
      : "Drag or use arrows to move. Your lantern auto-aims. Gather stars for random weapon choices. Use Pulse when surrounded. A giant appears every third wave.",
    buttons: [
      [
        "Space",
        (w) =>
          w.cool > 0 ? "Pulse · " + Math.ceil(w.cool) + "s" : "✦ Pulse [Space]",
      ],
    ],
    start: () => ({
      score: 0,
      x: 360,
      y: sky ? 390 : 260,
      round: 1,
      time: 0,
      born: 0,
      kills: 0,
      hp: 6,
      max: 6,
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
      " · " +
      w.xp +
      "/" +
      xpNeeded(w.level) +
      " XP · " +
      w.kills +
      " defeated",
    action(w, k, a) {
      if (k !== "Space" || w.cool > 0) return;
      w.cool = Math.max(3, 8 - w.skills[3] * 1.5);
      w.pulse = 0.36;
      w.shield = Math.max(w.shield, 0.5);
      w.hazards = [];
      a.sound(100, 0.3, 670);
      for (const e of w.enemies)
        if (dist(w, e) < 190) {
          e.hp -= 4 + w.level;
          const angle = Math.atan2(e.y - w.y, e.x - w.x);
          if (e.kind !== 3) {
            e.x += Math.cos(angle) * 52;
            e.y += Math.sin(angle) * 52;
          }
        }
    },
    reward(w, i, b = 0) {
      // Numeric offers are also used by saves from before the weapon draft.
      const choice = w.offer[i];
      if (typeof choice === "object") {
        w.weapon = choice.weapon;
        w.fire = 0;
      }
      const skill = typeof choice === "object" ? choice.perk : choice;
      w.skills[skill]++;
      if (skill === 4) {
        w.max++;
        w.hp = Math.min(w.max, w.hp + 2);
      }
      w.shield = 1.6 + b * 0.5;
      w.level++;
      w.score += b * 100;
    },
    tick(w, a, d) {
      const s = w.skills,
        pressure = 1 + Math.min(0.55, (w.level - 1) * 0.035);
      w.time += d;
      w.cool = Math.max(0, w.cool - d);
      w.shield = Math.max(0, w.shield - d);
      w.pulse = Math.max(0, w.pulse - d);
      let dx =
          Number(a.held.has("ArrowRight")) - Number(a.held.has("ArrowLeft")),
        dy = Number(a.held.has("ArrowDown")) - Number(a.held.has("ArrowUp"));
      if (a.target) {
        dx = a.target[0] - w.x;
        dy = a.target[1] - w.y;
      }
      const speed = a.target
        ? Math.min(1, (d * 286) / Math.max(1, Math.hypot(dx, dy)))
        : (d * 253) / Math.max(1, Math.hypot(dx, dy));
      w.x = clamp(w.x + dx * speed, 24, 696);
      w.y = clamp(w.y + dy * speed, 70, 451);
      const quota = 9 + Math.min(26, w.round * 3);
      w.spawn -= d;
      if (w.spawn <= 0 && w.born < quota && w.enemies.length < 23) {
        spawn(w, sky);
        w.spawn = Math.max(0.24, (0.78 - 0.042 * w.round) / pressure);
      }
      if (w.born === quota && w.round % 3 === 0) {
        const hp = 26 + w.round * 6 + w.level * 5;
        w.enemies.push({
          kind: 3,
          x: 360,
          y: 80,
          hp,
          max: hp,
          phase: 0,
          fire: 1,
        });
        w.born++;
        a.burst(360, 125, "#ffda76", "BOSS!", 20);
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
        const type = w.weapon ?? 0,
          ring = type === 4 && !sky;
        const n = (ring ? 8 : type === 1 ? 3 : 1) + s[0];
        const speed = [550, 490, 350, 415, sky ? 860 : 440][type];
        for (let i = 0; i < n; i++) {
          const r =
            angle +
            (ring
              ? (TAU * i) / n
              : (i - (n - 1) / 2) * (type === 1 ? 0.28 : sky ? 0.12 : 0.18));
          w.shots.push({
            x: w.x,
            y: w.y,
            vx: Math.cos(r) * speed,
            vy: Math.sin(r) * speed,
            type,
          });
        }
        w.fire = Math.max(
          0.09,
          [0.17, 0.32, 0.34, 0.52, sky ? 0.39 : 0.42][type] *
            Math.pow(0.82, s[1]),
        );
        if (w.shots.length > 40) w.shots.splice(0, w.shots.length - 40);
      }
      const hurt = () => {
        if (w.shield > 0) return;
        w.hp--;
        w.shield = 1.45;
        a.hit();
        a.burst(w.x, w.y, "#ff829c", "−1");
        if (!w.hp) w.over = sky ? "Squadron grounded" : "Lantern down";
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
          const v =
            (boss ? 52 : e.kind === 1 ? 114 : e.kind === 2 ? 45 : 67) +
            Math.min(w.round * 3 + w.level * 3, 90);
          e.x += d * v * Math.cos(angle);
          e.y += d * v * Math.sin(angle);
        }
        if (
          (boss || (sky && (w.level > 1 || e.kind === 1)) || e.kind === 2) &&
          (e.fire -= d) <= 0 &&
          w.hazards.length < 28
        ) {
          const n = boss ? 7 : 1;
          for (let j = 0; j < n; j++) {
            const r =
              Math.atan2(w.y - e.y, w.x - e.x) + (j - (n - 1) / 2) * 0.34;
            w.hazards.push({
              x: e.x,
              y: e.y,
              vx: 155 * pressure * Math.cos(r),
              vy: 155 * pressure * Math.sin(r),
            });
          }
          e.fire = (boss ? 1.5 : e.kind === 1 ? 3.4 : 2.5) / pressure;
        }
        if (dist(e, w) < (boss ? 45 : 24) && e.hp > 0) {
          hurt();
          if (!boss) e.hp = 0;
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
            b.vx = 350 * Math.cos(r);
            b.vy = 350 * Math.sin(r);
          }
          b.x += d * b.vx;
          b.y += d * b.vy;
          let dead = b.x < 0 || b.x > 720 || b.y < 26 || b.y > 492;
          if (list === w.hazards) {
            if (dist(w, b) < 14) {
              hurt();
              dead = true;
            }
          } else
            for (const e of w.enemies)
              if (e.hp > 0 && dist(e, b) < (e.kind === 3 ? 44 : 20)) {
                const damage =
                  (1 + s[2]) * [1, 1, 2, 2, sky ? 4 : 1][b.type ?? 0];
                if (b.type === 3) {
                  for (const other of w.enemies)
                    if (dist(other, b) <= 80) other.hp -= damage;
                  a.burst(b.x, b.y, trails[3], "", 18);
                } else e.hp -= damage;
                dead = true;
                a.burst(b.x, b.y, "#fff3b2", "", 3);
                break;
              }
          if (dead) list.splice(i, 1);
        }
      for (let i = w.enemies.length - 1; i >= 0; i--) {
        const e = w.enemies[i];
        if (e.hp <= 0) {
          const boss = e.kind === 3;
          w.score += boss ? 1000 : 50;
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
        if (e.hp <= 0 || e.y > 517) w.enemies.splice(i, 1);
      }
      if (w.over) return;
      if (w.born >= quota && !w.enemies.length) {
        w.round++;
        w.spawn = 1.7;
        w.born = 0;
        w.hp = Math.min(w.max, w.hp + 1);
        w.hazards = [];
        a.burst(360, 175, "#fff7b0", "WAVE " + w.round, 20);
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
        if (l.y > 510) w.loot.splice(i, 1);
      }
      const need = xpNeeded(w.level);
      if (w.xp >= need) {
        w.xp -= need;
        const pool = [0, 1, 2, 3, 4, 5].filter(
          (i) => ![0, 1, 3, 5].includes(i) || s[i] < 4,
        );
        const alternatives = [0, 1, 2, 3, 4].filter(
          (id) => id !== (w.weapon ?? 0),
        );
        // All choices grant a perk so a weapon swap never costs a level.
        w.offer = [pick(alternatives), pick(alternatives), w.weapon ?? 0].map(
          (weapon) => ({ weapon, perk: pick(pool.length ? pool : [2, 4]) }),
        );
        w.gate = {
          title: "Level " + (w.level + 1) + " · Choose a weapon",
          why: "Answer to evolve. The battle is frozen.",
          remaining: a.pace === 1 ? 2 : 1,
          options: labels(w.offer),
        };
      }
    },
    paint(c, w, t) {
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
        bg(c, "#192e42", "#382559");
        for (let j = 0; j < 150; j++) {
          const x = (j * 199) % 729,
            y = (j * 53) % 485;
          if (j % 5)
            line(c, "#6ed5b42e", 2, x, y, x + 2, y - 5, x + 3, y, x + 7, y - 3);
          else star(c, x, y, 3 + Math.sin(t * 2 + j) * 2, "#ffeb89b0");
        }
        for (let j = 0; j < 47; j++) {
          const x = (j * 41) % 732,
            y = j % 2 ? 478 : 43;
          disk(c, "#172443", x, y, 23);
          disk(c, "#286063", x, y - 6, 19);
          disk(c, "#4a897e", x - 6, y - 13, 6);
        }
      }
      for (const l of w.loot) {
        disk(c, "#fff78144", l.x, l.y, 12);
        star(c, l.x, l.y, 9);
      }
      for (const e of w.enemies) {
        const boss = e.kind === 3,
          s = boss ? 1.85 : e.kind === 2 ? 0.94 : 0.7;
        if (sky)
          ship(
            c,
            e.x,
            e.y,
            s,
            ["#ff8f90", "#ffc849", "#e59fff", "#ff4871"][e.kind],
            Math.PI,
          );
        else critter(c, e.x, e.y, s, [0, 3, 2, 5][e.kind], t);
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
      rect(c, "#10142dee", 0, 0, 720, 42);
      txt(c, "♥ " + w.hp + " / " + w.max, 20, 19, 21, "#ff91ab", "left");
      txt(c, "W" + w.round, 150, 20, 17);
      txt(c, current(w), 237, 20, 15, trails[w.weapon ?? 0]);
      txt(c, "LV " + w.level, 343, 19, 18, "#fff699");
      rect(c, "#43416a", 385, 14, 125, 11, 6);
      rect(
        c,
        "#ffdb62",
        385,
        14,
        125 * Math.min(1, w.xp / xpNeeded(w.level)),
        11,
        6,
      );
      txt(c, String(w.score).padStart(6, "0"), 696, 19, 23, "#9efbff", "right");
    },
  };
}
export const grove = make(false),
  jet = make(true);
