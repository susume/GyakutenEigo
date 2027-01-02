// Save slots are append-only. Keep previews independent of each game's engine.
export const catalog = [
  ["grove", "Glow Grove", "Survive the swarm", "Gather shards & evolve"],
  ["fort", "Orchard Guard", "Tower defence", "Build a defence for 12 waves"],
  ["bistro", "Pudding Street", "Café management", "Run a ten-day café"],
  ["prism", "Prism Drop", "Puzzle fighter", "Clear rows & knock out rivals"],
  ["jet", "Skywatch 88", "Arcade shooter", "Battle waves of airships"],
  ["pond", "Pond Hop", "River crossing", "Ride logs and catch fireflies"],
].map(([id, title, intro, art], i) => ({ id, title, intro, art, slot: 6 + i }));
export const emptyGames = () =>
  Array(1 + Math.max(...catalog.map((g) => g.slot))).fill(null);
const modes = {
  intensive: { repeats: 3 },
  balanced: { repeats: 2 },
  relaxed: { repeats: 2 },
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

// Large volleys can exceed the API's 32,000-character save limit. Keep the
// full device save and drop only in-flight player shots from oversized syncs.
export function cloudSnapshot(state, writer) {
  const json = JSON.stringify({ ...state, writer }, (_, v) =>
    typeof v === "number" && !Number.isInteger(v)
      ? Math.round(v * 1000) / 1000
      : v,
  );
  const copy = JSON.parse(json);
  if (json.length > 32000) {
    for (const game of copy.games) if (game?.shots) game.shots = [];
  }
  return copy;
}
