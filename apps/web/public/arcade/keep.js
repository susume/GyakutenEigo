export const keep = {
  title: "Beacon Keep",
  art: "🌲🏰",
  intro: "Defend your castle",
  actions: ["🏹 Archer", "🛠 Repair", "⚡ Blast"],
  start: () => ({ wave: 1, hp: 10, bows: 0, best: 0 }),
  score: (g) => "Wave " + g.wave + " · Best " + g.best,
  view: (g) =>
    "❤️ " + g.hp + "/10　 🏹 " + g.bows + " archers　 👾 Incoming " + threat(g),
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
};
const threat = (g) => Math.ceil(g.wave * 1.15) + (g.wave % 5 === 0 ? 4 : 0);
