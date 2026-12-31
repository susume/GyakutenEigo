// Save slots are append-only. Keep previews independent of each game's engine.
export const catalog = [
  ["keep", "Beacon Keep", "Defend your castle", "🏰"],
  ["reef", "Reef Log", "Collect six species", "🐡"],
  ["tiles", "Tile Orchard", "Slide and combine pairs", "🍏"],
  ["race", "Slipstream Rally", "Three circuits · Four drivers", "🏎️"],
  ["trail", "Sky Post", "Five islands · One courier", "🌄"],
  ["island", "Lantern Isles", "Mine · craft · build", "🏝️"],
].map(([id, title, intro, art]) => ({ id, title, intro, art }));
export const missions = [
  [
    "tux",
    "SuperTux",
    "🐧",
    "https://play.supertux.org/",
    "Reach the end of a level. Which obstacle did you jump over?",
    "I jumped over ...",
  ],
  [
    "xmoto",
    "X-Moto",
    "🏍️",
    "https://js.xmoto.io/",
    "Try a track twice. What did you change?",
    "On my second try, I ...",
  ],
  [
    "rota",
    "ROTA",
    "🧩",
    "https://harmonymonroe.itch.io/rota",
    "Solve a puzzle and describe where you moved a block.",
    "I moved the block ...",
  ],
  [
    "dungeon",
    "Shattered Pixel Dungeon",
    "🗝️",
    "https://github.com/00-Evan/shattered-pixel-dungeon/releases/latest",
    "Explore a room and describe one item you found.",
    "I found ... It can ...",
    "Download",
  ],
  [
    "numbers",
    "2048",
    "🔢",
    "https://play2048.co/",
    "Combine matching tiles. Say your biggest number in English.",
    "My largest tile was ...",
  ],
  [
    "trains",
    "OpenTTD",
    "🚂",
    "https://www.openttd.org/downloads/openttd-releases/latest",
    "Connect two stops in a single-player map. What does your route carry?",
    "My route takes ... from ... to ...",
    "Download",
  ],
  [
    "room",
    "A Dark Room",
    "🔥",
    "https://adarkroom.doublespeakgames.com/",
    "Collect a resource. Explain how you used it.",
    "I needed ... to ...",
  ],
  [
    "bubbles",
    "Frozen Bubble",
    "🫧",
    "https://dchau360.itch.io/frozenbubble2",
    "Choose single player. Describe two colours you matched.",
    "I matched ... and ...",
  ],
  [
    "rocks",
    "Rocks’n’Diamonds",
    "💎",
    "https://www.artsoft.org/rocksndiamonds/play/",
    "Find a gem. Explain how to get there.",
    "Go ... and then ...",
  ],
  [
    "hyper",
    "HyperRogue",
    "🧭",
    "https://roguetemple.com/z/hyper/online.php",
    "Explore the demo. Compare two places you visited.",
    "The first place was ... but the second was ...",
    "Demo",
  ],
].map(([id, title, art, url, task, prompt, type = "Browser"]) => ({
  id,
  title,
  art,
  url,
  task,
  prompt,
  type,
}));
export function badges(s) {
  return [
    [s.correct >= 1, "First answer"],
    [s.bestRun >= 5, "Five in a row"],
    [s.correct >= 25, "25 correct"],
    [s.streaks.every((x) => x === 2), "Unit mastered"],
  ]
    .filter(([earned]) => earned)
    .map(([, name]) => name);
}
export function completed(unit, state) {
  return (
    state.correct >= (unit.minCorrect || 0) &&
    state.streaks.filter((n) => n === 2).length * 100 >=
      unit.goal * state.streaks.length
  );
}
export function recordAnswer(state, index, ok, quest) {
  state.attempts++;
  state.run = ok ? (state.run || 0) + 1 : 0;
  state.bestRun = Math.max(state.bestRun || 0, state.run);
  if (ok) {
    state.correct++;
    state.tickets += 2;
    if (quest) quest.progress = Math.min(3, quest.progress + 1);
  }
  state.streaks[index] = ok ? Math.min(2, state.streaks[index] + 1) : 0;
}
