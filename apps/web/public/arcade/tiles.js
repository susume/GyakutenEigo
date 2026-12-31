export const tiles = {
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
      g.tiles = tiles.start().tiles;
      return "Board full! New orchard planted.";
    }
    return "Keep growing!";
  },
};
