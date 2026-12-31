// Each turn costs one ticket. All three games are deterministic given the random source.
export const games = [
  {
    title: "Beacon Keep",
    art: "🌲🏰",
    intro: "Defend your castle",
    actions: ["🏹 Archer", "🛠 Repair", "⚡ Blast"],
    start: () => ({ wave: 1, hp: 10, bows: 0, best: 0 }),
    score: (g) => "Wave " + g.wave + " · Best " + g.best,
    view: (g) =>
      "❤️ " +
      g.hp +
      "/10　 🏹 " +
      g.bows +
      " archers　 👾 Incoming " +
      threat(g),
    turn(g, a) {
      if (a === 0) g.bows++;
      if (a === 1) g.hp = Math.min(10, g.hp + 5);
      const hit = Math.max(0, threat(g) - g.bows - (a === 2 ? 8 : 0));
      g.hp -= hit;
      if (g.hp <= 0) {
        Object.assign(g, { wave: 1, hp: 10, bows: 0 });
        return "The keep fell. Rebuilt for a new run!";
      }
      g.best = Math.max(g.best, g.wave++);
      return (
        "Wave cleared! " +
        hit +
        " damage. Each archer blocks 1 per wave. Blast blocks 8 once."
      );
    },
  },
  {
    title: "Reef Log",
    art: "🐠🐡",
    intro: "Collect six species",
    actions: ["🌿 Lagoon", "🪸 Reef", "🌊 Deep sea"],
    start: () => ({ fish: [0, 0, 0, 0, 0, 0], casts: 0 }),
    score: (g) =>
      g.fish.filter(Boolean).length + "/6 species · " + g.casts + " casts",
    view: (g) =>
      species
        .map((s, i) => (g.fish[i] ? s + " ×" + g.fish[i] : "❔"))
        .join("　"),
    turn(g, a) {
      const i = a * 2 + Number(Math.random() < 0.3);
      g.casts++;
      g.fish[i]++;
      return (
        "Caught " +
        species[i] +
        (g.fish[i] === 1 ? " · New species!" : " again!") +
        (g.fish.every(Boolean) ? " Collection complete!" : "")
      );
    },
  },
  {
    title: "Tile Orchard",
    art: "🍏🍊",
    intro: "Slide and combine pairs",
    actions: ["←", "↑", "→", "↓"],
    start: () => ({ tiles: [2, 0, 2, 0, 0, 0, 0, 0, 0], best: 2 }),
    score: (g) => "Best tile · " + g.best,
    view: () => "Match equal tiles to double them.",
    turn(g, a) {
      const before = g.tiles.join();
      for (let i = 0; i < 3; i++) {
        const ids = [0, 1, 2].map((j) => (a % 2 ? i + 3 * j : i * 3 + j));
        if (a >= 2) ids.reverse();
        const line = ids.map((k) => g.tiles[k]).filter(Boolean);
        for (let k = 0; k < line.length - 1; k++)
          if (line[k] === line[k + 1]) line[k] += line.splice(k + 1, 1)[0];
        ids.forEach((id, j) => (g.tiles[id] = line[j] || 0));
      }
      if (before === g.tiles.join()) return false;
      const empty = g.tiles.flatMap((n, i) => (n ? [] : [i]));
      g.tiles[empty[Math.floor(Math.random() * empty.length)]] = 2;
      g.best = Math.max(g.best, ...g.tiles);
      if (
        g.tiles.every(
          (n, i, t) => n && n !== t[i + 3] && (i % 3 === 2 || n !== t[i + 1]),
        )
      ) {
        g.tiles = games[2].start().tiles;
        return "Board full! New orchard planted.";
      }
      return "Keep growing!";
    },
  },
];
const species = ["🐟", "🐢", "🐠", "🐡", "🦑", "🐋"];
const threat = (g) => Math.ceil(g.wave * 1.15) + (g.wave % 5 === 0 ? 4 : 0);
