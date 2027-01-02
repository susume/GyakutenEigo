// Rules and geometry shared by the simulator and renderer. Index order is part
// of the save format. The first three towers and first four foes are original.
export const towers = [
  {
    name: "Zap",
    cost: 45,
    color: "#ffe26a",
    job: "Fast shots • air + ground",
    range: 141,
    damage: 5,
    period: 0.35,
    paths: ["Rapid", "Anti-air"],
    tips: ["Faster fire", "Double air damage, longer range"],
  },
  {
    name: "Ice",
    cost: 55,
    color: "#6ceaff",
    job: "Slow • air + ground",
    range: 138,
    damage: 5,
    period: 0.78,
    paths: ["Freeze", "Weaken"],
    tips: ["Chill nearby targets", "Strip armour & amplify hits"],
  },
  {
    name: "Fire",
    cost: 75,
    color: "#ff9471",
    job: "Splash • ground",
    range: 136,
    damage: 14,
    period: 1.12,
    paths: ["Blast", "Burn"],
    tips: ["Wider explosions", "Extra burn damage"],
  },
  {
    name: "Sniper",
    cost: 85,
    color: "#dca0ff",
    job: "Pierce • air + ground",
    range: 187,
    damage: 33,
    period: 1.58,
    paths: ["Boss hit", "Stun"],
    tips: ["Bonus against bosses", "Shatter shields & stun"],
  },
];
export const enemies = [
  { name: "Scout", speed: 85, hp: 1, leak: 1, loot: 1, color: 3 },
  { name: "Runner", speed: 146, hp: 0.64, leak: 1, loot: 1, color: 0 },
  { name: "Armour", speed: 65, hp: 1.65, leak: 2, loot: 2, color: 5, armor: 5 },
  { name: "Boss", speed: 52, hp: 7, leak: 5, loot: 7, color: 2, armor: 3 },
  {
    name: "Healer",
    speed: 74,
    hp: 1.1,
    leak: 2,
    loot: 2,
    color: 1,
    heal: 0.095,
  },
  {
    name: "Flyer",
    speed: 106,
    hp: 0.83,
    leak: 2,
    loot: 2,
    color: 4,
    air: true,
  },
  {
    name: "Shield",
    speed: 89,
    hp: 1.1,
    leak: 2,
    loot: 2,
    color: 3,
    shield: 0.85,
  },
  { name: "Swarm", speed: 106, hp: 0.39, leak: 1, loot: 1, color: 2 },
];
// Each group is [kind, count, seconds between spawns]. Clear gold is
// independent of kills so a single leaking wave doesn't end the economy.
export const waves = [
  {
    hp: 19,
    reward: 42,
    groups: [
      [0, 5, 0.94],
      [1, 3, 0.82],
    ],
    tip: "Zap covers several bends from the centre.",
  },
  {
    hp: 26,
    reward: 40,
    groups: [
      [0, 3, 0.86],
      [7, 9, 0.29],
      [1, 2, 0.68],
    ],
    tip: "Fire splashes groups of small enemies.",
  },
  {
    hp: 31,
    reward: 40,
    groups: [
      [2, 2, 1.2],
      [0, 5, 0.8],
      [2, 2, 1.1],
      [3, 1, 1],
    ],
    tip: "Sniper ignores armour. A boss costs 5 hearts.",
  },
  {
    hp: 42,
    reward: 42,
    groups: [
      [1, 6, 0.54],
      [5, 4, 1.1],
      [0, 4, 0.75],
    ],
    tip: "Flyers take the dotted shortcut. Fire cannot hit them.",
  },
  {
    hp: 51,
    reward: 40,
    groups: [
      [2, 3, 0.9],
      [4, 1, 0.9],
      [7, 10, 0.28],
      [4, 1, 1],
      [1, 3, 0.45],
    ],
    tip: "Aim at Support to stop healers restoring nearby foes.",
  },
  {
    hp: 60,
    reward: 43,
    groups: [
      [6, 4, 0.8],
      [2, 2, 1],
      [1, 6, 0.6],
      [3, 1, 0.9],
      [4, 1, 0.8],
    ],
    tip: "Stun takes down shields in one shot.",
  },
  {
    hp: 70,
    reward: 40,
    groups: [
      [5, 4, 0.9],
      [7, 12, 0.26],
      [5, 4, 0.9],
    ],
    tip: "Anti-air targets flying enemies first.",
  },
  {
    hp: 82,
    reward: 40,
    groups: [
      [6, 3, 0.8],
      [2, 4, 0.86],
      [4, 2, 1.2],
      [1, 8, 0.45],
    ],
    tip: "Weaken removes armour while the target is marked.",
  },
  {
    hp: 94,
    reward: 43,
    groups: [
      [3, 1, 1],
      [7, 9, 0.3],
      [4, 1, 0.65],
      [5, 4, 1],
      [2, 3, 0.85],
      [3, 1, 1],
    ],
    tip: "Set a boss sniper to Strong for the two bosses.",
  },
  {
    hp: 109,
    reward: 40,
    groups: [
      [7, 13, 0.24],
      [6, 4, 0.8],
      [4, 2, 1],
      [1, 8, 0.43],
    ],
    tip: "Freeze keeps swarms inside a Fire blast.",
  },
  {
    hp: 122,
    reward: 42,
    groups: [
      [2, 4, 0.85],
      [5, 5, 0.93],
      [4, 1, 1],
      [6, 3, 0.7],
      [5, 4, 0.83],
    ],
    tip: "Cover the shortcut and the gate.",
  },
  {
    hp: 141,
    reward: 42,
    groups: [
      [7, 10, 0.25],
      [6, 3, 0.8],
      [3, 1, 1],
      [4, 2, 0.75],
      [5, 5, 0.88],
      [2, 3, 0.9],
      [3, 1, 1],
    ],
    tip: "Watch both routes. Each boss costs 5 hearts!",
  },
];
export const modes = ["Classic", "Hard", "Endless"];
export const priorities = ["First", "Strong", "Fast", "Support"];
export const prepTime = 18;
export const prices = [0, 48, 70, 90];
export const refund = (t) => Math.floor(t.paid * 0.7);
export const rush = (w) =>
  w.live || !w.timer ? 0 : Math.ceil((8 * w.timer) / prepTime);
export const fieldHeight = 684;
export const road = [
  [0, 115],
  [202, 115],
  [202, 335],
  [369, 335],
  [369, 120],
  [580, 120],
  [580, 355],
  [650, 355],
  [650, 535],
  [0, 535],
];
export const sky = [
  [0, 115],
  [202, 115],
  [490, 257],
  [368, 535],
  [0, 535],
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
export function position(g, id) {
  return g.pos ?? oldPads[id];
}
// Precompute every pixel of both routes once. No path array allocations per tick.
function route(nodes) {
  const points = [];
  for (let i = 1; i < nodes.length; i++) {
    const [x, y] = nodes[i - 1],
      dx = nodes[i][0] - x,
      dy = nodes[i][1] - y;
    const n = Math.round(Math.hypot(dx, dy));
    for (let j = 0; j < n; j++)
      points.push([x + (j * dx) / n, y + (j * dy) / n]);
  }
  return points;
}
export const ground = route(road),
  flight = route(sky);
export const pathOf = (u) => (enemies[u.kind].air ? flight : ground);
export function at(u) {
  const path = pathOf(u);
  return path[Math.min(path.length - 1, Math.floor(u.d))];
}
export function buildable(w, x, y) {
  if (
    x < 24 ||
    x > 696 ||
    y < 72 ||
    y > fieldHeight - 55 ||
    (x < 65 && y > 449 && y < 600)
  )
    return false;
  for (let i = 1; i < road.length; i++) {
    const [ax, ay] = road[i - 1],
      [bx, by] = road[i];
    const dx = x - Math.max(Math.min(ax, bx), Math.min(Math.max(ax, bx), x));
    const dy = y - Math.max(Math.min(ay, by), Math.min(Math.max(ay, by), y));
    if (dx * dx + dy * dy < 55 * 55) return false;
  }
  for (const id in w.guns) {
    const [a, b] = position(w.guns[id], id);
    if ((x - a) ** 2 + (y - b) ** 2 < 52 * 52) return false;
  }
  return true;
}
// Endless rotates the last four formations at increasing strength.
export const plan = (w) =>
  waves[
    w.wave <= waves.length
      ? w.wave - 1
      : waves.length - 4 + ((w.wave - waves.length - 1) % 4)
  ];

export const health = (w) =>
  Math.round(
    (w.wave <= waves.length
      ? plan(w).hp
      : 141 * Math.pow(1.1, Math.min(120, w.wave - waves.length))) *
      (w.mode === 1 ? 1.32 : 1),
  );
export const reach = (t) =>
  towers[t.kind].range +
  10 * (t.lv - 1) +
  (t.kind === 0 && t.branch === 1 ? 38 : 0);
export const damage = (t) =>
  Math.round(towers[t.kind].damage * [0, 1, 1.65, 2.55, 3.7][t.lv]);
export const period = (t) =>
  towers[t.kind].period *
  (t.kind === 0 && t.lv > 1 && t.branch !== 1 ? 0.72 : 1);
export const splash = (t) =>
  t.kind === 2
    ? t.lv > 1 && t.branch !== 1
      ? 103
      : 68
    : t.kind === 1 && t.lv > 1 && t.branch !== 1
      ? 76
      : 0;
export const waveCount = (w) => plan(w).groups.reduce((n, g) => n + g[1], 0);
