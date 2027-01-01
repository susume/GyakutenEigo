// Save slots are append-only. Keep previews independent of each game's engine.
export const catalog = [
  ["grove", "Glow Grove", "Survive the swarm", "Gather shards & evolve"],
  ["fort", "Orchard Guard", "Tower defence", "Build a defence for 12 waves"],
  ["bistro", "Pudding Street", "Café management", "Run a ten-day café"],
  ["prism", "Prism Drop", "Puzzle fighter", "Clear rows & knock out rivals"],
  ["jet", "Skywatch 88", "Arcade shooter", "Battle waves of airships"],
].map(([id, title, intro, art], i) => ({ id, title, intro, art, slot: 6 + i }));
export const emptyGames = () =>
  Array(1 + Math.max(...catalog.map((g) => g.slot))).fill(null);
const modes = {
  intensive: { repeats: 3, bonus: 1 },
  balanced: { repeats: 2, bonus: 2 },
  relaxed: { repeats: 2, bonus: 3 },
};
export const modeFor = (unit) => modes[unit.pace] ?? modes.balanced;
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
export function recordAnswer(state, index, ok, unit = {}) {
  const mode = modeFor(unit);
  state.attempts++;
  state.run = ok ? (state.run || 0) + 1 : 0;
  state.bestRun = Math.max(state.bestRun || 0, state.run);
  state.streaks[index] = ok
    ? Math.min(mode.repeats, state.streaks[index] + 1)
    : 0;
  if (ok) state.correct++;
}
export function resumeWorld(state, world) {
  if (!world || world.played <= state.played) return false;
  for (const { slot } of catalog)
    if (world.games[slot]) state.games[slot] = world.games[slot];
  state.played = world.played;
  return true;
}
