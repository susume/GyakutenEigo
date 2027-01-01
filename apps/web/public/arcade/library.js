// Save slots are append-only. Keep previews independent of each game's engine.
export const catalog = [
  ["keep", "Beacon Keep", "Defend your castle", "🏰"],
  ["reef", "Reef Log", "Collect six species", "🐡"],
  ["tiles", "Tile Orchard", "Slide and combine pairs", "🍏"],
  ["race", "Slipstream Rally", "Three circuits · Four drivers", "🏎️"],
  ["trail", "Sky Post", "Five islands · One courier", "🌄"],
  ["island", "Lantern Isles", "Mine · craft · build", "🏝️"],
  ["grove", "Glow Grove", "Survive the swarm", "Gather shards & evolve"],
  ["fort", "Orchard Guard", "Tower defence", "Build a defence for 12 waves"],
  ["bistro", "Pudding Street", "Café management", "Run a ten-day café"],
  ["prism", "Prism Drop", "Falling gems", "Match four & chain cascades"],
  ["jet", "Skywatch 88", "Arcade shooter", "Battle waves of airships"],
].map(([id, title, intro, art]) => ({ id, title, intro, art }));
// Rewards are stored with each game. The two timed games measure active seconds.
const modes = {
  intensive: { repeats: 3, amount: [1, 1, 3, 10, 10, 6], bonus: 1 },
  balanced: { repeats: 2, amount: [2, 2, 5, 20, 20, 12], bonus: 2 },
  relaxed: { repeats: 2, amount: [4, 4, 8, 40, 40, 24], bonus: 3 },
};
export const modeFor = (unit) => modes[unit.pace] ?? modes.balanced;
export const names = [
  "orders",
  "bait",
  "moves",
  "seconds of fuel",
  "seconds of flight",
  "build actions",
];
export const mastered = (unit, s) =>
  s.streaks.filter((x) => x >= modeFor(unit).repeats).length;
export function completed(unit, s) {
  return (
    s.correct >= (unit.minCorrect || 0) &&
    mastered(unit, s) * 100 >= unit.goal * s.streaks.length
  );
}
export function badges(s, unit = {}) {
  return [
    [s.correct >= 1, "First answer"],
    [s.bestRun >= 5, "Five in a row"],
    [s.correct >= 25, "25 correct"],
    [mastered(unit, s) === s.streaks.length, "Unit mastered"],
  ]
    .filter(([earned]) => earned)
    .map(([, name]) => name);
}
export function recordAnswer(state, index, ok, unit = {}, slot) {
  const mode = modeFor(unit);
  state.attempts++;
  state.run = ok ? (state.run || 0) + 1 : 0;
  state.bestRun = Math.max(state.bestRun || 0, state.run);
  state.streaks[index] = ok
    ? Math.min(mode.repeats, state.streaks[index] + 1)
    : 0;
  if (!ok) return "";
  state.correct++;
  const bonus = state.run % 3 === 0 ? mode.bonus : 0;
  if (slot === undefined) {
    state.reserve = (state.reserve || 0) + 1;
    if (bonus) state.reserve += 1;
    return bonus ? "+2 saved answers · Streak bonus!" : "+1 saved answer";
  }
  if (slot === null) return "";
  const w = state.games[slot];
  const amount = mode.amount[slot];
  w.fuel = (w.fuel || 0) + amount;
  let extra = "";
  if (bonus) {
    switch (slot) {
      case 0:
        w.bows += bonus;
        extra = "archers";
        break;
      case 1:
        w.lures = (w.lures || 0) + bonus;
        extra = "rare lures";
        break;
      case 2:
        w.undos = (w.undos || 0) + bonus;
        extra = "undos";
        break;
      case 3:
        w.charge += bonus;
        extra = "turbo charges";
        break;
      case 4:
        w.stars += bonus;
        extra = "stars";
        break;
      case 5:
        w.stock[4] += bonus;
        extra = "amber";
        break;
    }
  }
  return (
    "+" +
    amount +
    " " +
    names[slot] +
    (bonus ? " · Streak bonus +" + bonus + " " + extra : "")
  );
}
// A banked practice answer pays for one refill. Older saves may still have
// tickets, each worth one original turn, 20 seconds, or 12 building actions.
export function refill(state, unit, slot) {
  const w = state.games[slot];
  if (w.fuel > 0) return true;
  if (state.reserve > 0) {
    state.reserve--;
    w.fuel = modeFor(unit).amount[slot];
  } else if (state.tickets > 0) {
    state.tickets--;
    w.fuel = [1, 1, 1, 20, 20, 12][slot];
  } else return false;
  return true;
}

// Cross-unit worlds carry the actual game, but each unit funds its own turns.
export function resumeWorld(state, world) {
  if (!world || world.played <= state.played) return false;
  state.games = world.games.map((game, i) =>
    game ? { ...game, fuel: state.games[i]?.fuel ?? 0 } : null,
  );
  state.played = world.played;
  return true;
}
