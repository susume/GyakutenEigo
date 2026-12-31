export const reef = {
  title: "Reef Log",
  art: "🐠🐡",
  intro: "Collect six species",
  actions: ["🌿 Lagoon", "🪸 Reef", "🌊 Deep sea"],
  start: () => ({ fish: [0, 0, 0, 0, 0, 0], casts: 0 }),
  score: (g) =>
    g.fish.filter(Boolean).length + "/6 species · " + g.casts + " casts",
  view: (g) =>
    species.map((s, i) => (g.fish[i] ? s + " ×" + g.fish[i] : "❔")).join("　"),
  turn(g, a) {
    const i = a * 2 + Number(g.lures > 0 || Math.random() < 0.3);
    if (g.lures > 0) g.lures--;
    g.casts++;
    g.fish[i]++;
    return (
      "Caught " +
      species[i] +
      (g.fish[i] === 1 ? " · New species!" : " again!") +
      (g.fish.every(Boolean) ? " Collection complete!" : "")
    );
  },
};
const species = ["🐟", "🐢", "🐠", "🐡", "🦑", "🐋"];
