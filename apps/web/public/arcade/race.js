import { box, poly, dot, sky, label, clamp } from "./paint.js";
const tracks = [
  ["Peach Inlet", "#499dea", "#fff0b9", "#578f91", "#22998a"],
  ["Ember Pass", "#ae5686", "#ffca79", "#a44952", "#cb7544"],
  ["Midnight Bay", "#17214c", "#9371dc", "#4b4986", "#346191"],
];
const length = 840,
  finish = length * 3;
const bend = (d, i) =>
  Math.sin((d * Math.PI) / 105 + i) * 0.74 +
  Math.sin((d * Math.PI) / 70) * 0.34;
const lane = (i, d) => 0.61 * Math.sin(i * 2.1 + d / 64);
const rank = (w) => 1 + w.bots.filter((d) => d > w.d).length;
const start = () => ({
  track: 0,
  d: 0,
  x: 0,
  speed: 0,
  bots: [6, 12, 18],
  boost: 0,
  charge: 1,
  hit: 0,
  time: 0,
  wins: 0,
  best: [0, 0, 0],
  fuel: 0,
});
function step(w, k, press, dt) {
  if (w.d >= finish) return;
  w.time += dt;
  const steer = Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft"));
  w.x = clamp(
    w.x + dt * (steer * 1.7 - bend(w.d, w.track) * w.speed * 0.029),
    -1.2,
    1.2,
  );
  if (press.has("Space") && w.charge && w.boost <= 0) {
    w.charge--;
    w.boost = 1.6;
  }
  w.boost = Math.max(0, w.boost - dt);
  w.hit = Math.max(0, w.hit - dt);
  const target = w.hit
    ? 13
    : Math.abs(w.x) > 0.94
      ? 20
      : k.has("ArrowDown")
        ? 22
        : w.boost
          ? 66
          : 43;
  w.speed += (target - w.speed) * dt * 2.5;
  const prev = w.d;
  w.d = Math.min(finish, w.d + w.speed * dt);
  const gate = Math.floor(w.d / 42);
  if (
    gate !== Math.floor(prev / 42) &&
    gate % 20 !== 0 &&
    Math.abs(w.x - lane(gate, w.track * 54)) < 0.27
  ) {
    if (gate % 3) w.charge = Math.max(w.charge, Math.min(4, w.charge + 1));
    else w.hit = 0.7;
  }
  w.bots.forEach((d, i) => {
    const next = d + dt * (35 + i * 2.4 + w.track + Math.sin(w.time + i) * 2);
    if (
      !w.boost &&
      !w.hit &&
      prev < d &&
      w.d >= next &&
      Math.abs(w.x - lane(i, next)) < 0.23
    )
      w.hit = 0.35;
    w.bots[i] = next;
  });
  if (w.d >= finish) {
    if (rank(w) === 1) w.wins++;
    w.best[w.track] = Math.min(w.best[w.track] || Infinity, w.time);
  }
}
function kart(c, x, y, s, color, turn = 0) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.rotate(turn * 0.06);
  box(c, "#16193388", -51, -4, 102, 10);
  for (const f of [-1, 1]) {
    box(c, "#171a30", f * 41 - 11, -31, 22, 33);
    box(c, "#64708a", f * 41 - 9, -28, 18, 4);
  }
  poly(c, color, -40, -9, -30, -35, 30, -35, 40, -9, 31, 0, -31, 0);
  dot(c, "#162647", 0, -44, 21);
  dot(c, color, 0, -47, 18);
  box(c, "white", -12, -56, 24, 5);
  box(c, "#14213d", -39, -27, 78, 9);
  box(c, color, -45, -33, 90, 7);
  for (const x of [-23, 23]) box(c, "#ffe9aa", x - 8, -16, 16, 6);
  c.restore();
}
function draw(c, w, cover) {
  const [name, a, b, m, grass] = tracks[w.track];
  sky(c, a, b);
  dot(c, "#fff3cd", 590, 79, 42);
  for (let j = -1; j < 8; j++) {
    const x = j * 140 - ((w.d * 0.12) % 140);
    poly(c, m, x - 70, 144, x + 60, 54 + 25 * Math.sin(j), x + 190, 144);
  }
  box(c, grass, 0, 135, 800, 285);
  // Project a 126-metre slice of track into horizontal road strips.
  function point(t) {
    const s = 7 / (7 + t);
    return [
      400 + 240 * bend(w.d + t * 0.45, w.track) * (1 - s) ** 2 - w.x * 300 * s,
      120 + 275 * s,
      360 * s,
    ];
  }
  for (let y = 136; y < 420; y += 2) {
    const t = 1925 / (y - 120) - 7;
    const [x, , r] = point(t),
      stripe = Math.floor((w.d + t) / 4) % 2;
    box(c, stripe ? "white" : "#ef5160", x - r * 1.08, y, 2.16 * r, 3);
    box(c, stripe ? "#454863" : "#494e68", x - r, y, r * 2, 3);
    if (stripe)
      for (const f of [-1, 1])
        box(c, "#d8deed", x + (f * r) / 3, y, r * 0.024, 3);
    if ((w.d + t) % length < 2)
      for (let j = 0; j < 16; j++)
        box(
          c,
          j % 2 ? "white" : "#131329",
          x - r + (j * r) / 8,
          y,
          r / 8 + 1,
          3,
        );
  }
  const objects = [];
  for (let n = Math.ceil(w.d / 10); n * 10 < w.d + 118; n++)
    objects.push([n * 10 - w.d, "tree", n]);
  for (let n = Math.ceil(w.d / 42); n * 42 < w.d + 118; n++)
    if (n % 20) objects.push([n * 42 - w.d, "gate", n]);
  w.bots.forEach((d, i) => {
    if (d >= w.d && d - w.d < 118) objects.push([d - w.d, "bot", i]);
  });
  for (const [t, kind, i] of objects.sort((a, b) => b[0] - a[0])) {
    let [x, y, r] = point(t);
    if (kind === "tree") {
      x += (i % 2 ? 1 : -1) * r * 1.3;
      box(c, "#533454", x - r * 0.025, y - r * 0.45, r * 0.05, r * 0.45);
      poly(
        c,
        "#103e53",
        x - r * 0.19,
        y - r * 0.18,
        x,
        y - r * 0.8,
        x + r * 0.19,
        y - r * 0.18,
      );
    } else if (kind === "bot")
      kart(
        c,
        x + r * lane(i, w.d + t),
        y,
        r / 330,
        ["#9bf68b", "#ffca44", "#bb90ff"][i],
      );
    else {
      x += r * lane(i, w.track * 54);
      const h = r * 0.22;
      if (i % 3) {
        dot(c, "#15e4ee", x, y - h, h * 0.63);
        dot(c, "#f6ffff", x, y - h, h * 0.34);
      } else {
        poly(c, "#ff562a", x - h * 0.55, y, x, y - h * 1.6, x + h * 0.55, y);
        box(c, "white", x - h * 0.32, y - h * 0.7, h * 0.64, h * 0.2);
      }
    }
  }
  if (w.boost)
    for (const x of [375, 425])
      poly(c, "#4ffbff", x - 9, 363, x + 9, 363, x, 418);
  kart(c, 400, 367, 1.22, w.hit ? "#ffa140" : "#fb4775", bend(w.d, w.track));
  label(c, name, 132, 37, 24);
  label(c, "#" + rank(w) + " / 4", 717, 37, 25);
  label(
    c,
    "Lap " +
      Math.min(3, 1 + Math.floor(w.d / length)) +
      "/3    •    Turbo ×" +
      w.charge +
      "    •    " +
      w.time.toFixed(1) +
      " s",
    400,
    406,
  );
  if (w.d >= finish && !cover)
    label(
      c,
      "Finish #" + rank(w) + "   •   Best " + w.best[w.track].toFixed(1) + "s",
      400,
      210,
      34,
    );
}
export const race = {
  title: "Slipstream Rally",
  intro: "Three circuits · Four drivers",
  start,
  draw,
  step,
  buttons: [
    ["ArrowLeft", "◀"],
    ["ArrowRight", "▶"],
    ["ArrowDown", "Brake"],
    ["Space", "Turbo"],
  ],
  help: "Auto throttle · ← → steer, ↓ brake, Space boosts. Collect blue orbs. Avoid cones and the verge. Esc pauses.",
  score: (w) => tracks[w.track][0] + " · " + w.wins + " wins",
  finished: (w) => w.d >= finish,
  next(w) {
    Object.assign(w, start(), {
      charge: Math.max(1, w.charge),
      track: (w.track + 1) % 3,
      wins: w.wins,
      best: w.best,
      fuel: w.fuel,
    });
  },
};
