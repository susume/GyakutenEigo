import { race } from "./race.js";
import { trail } from "./trail.js";
import { island } from "./island.js";
export const action = [race, trail, island];

export function preview(parent, game, world) {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 420;
  canvas.className = "cover";
  parent.append(canvas);
  game.draw(canvas.getContext("2d"), world, true);
}

export function mount(game, w, panel, state, save, ask) {
  const stop = new AbortController();
  const keys = new Set(),
    tapped = new Set();
  let frame,
    running = false,
    last = 0,
    elapsed = 0;
  function node(tag, label = "", parent = panel) {
    const el = document.createElement(tag);
    el.textContent = label;
    parent.append(el);
    return el;
  }
  const hud = node("p");
  const canvas = node("canvas");
  canvas.width = 800;
  canvas.height = 420;
  canvas.className = "screen";
  canvas.setAttribute("aria-label", game.title);
  const ctx = canvas.getContext("2d");
  const controls = node("div");
  controls.className = "pads";
  const menu = node("nav"),
    start = node("button", "", menu),
    earn = node("button", "Practice +2", menu);
  earn.className = "quiet";
  node("p", game.help);
  function listen(target, type, fn) {
    target.addEventListener(type, fn, { signal: stop.signal });
  }
  const down = (k) => {
    if (!keys.has(k)) tapped.add(k);
    keys.add(k);
  };
  const up = (k) => keys.delete(k);
  function checkpoint() {
    state.played = Date.now();
    save();
  }
  function paint() {
    game.draw(ctx, w);
    hud.textContent =
      game.score(w) +
      (game.build
        ? " · " +
          (w.mode < 0
            ? "Mine"
            : "Build " + game.materials[w.mode] + " ×" + w.stock[w.mode])
        : "") +
      " · " +
      (game.build ? w.fuel + " moves" : Math.ceil(w.fuel) + "s") +
      " · 🎟 " +
      state.tickets;
    start.textContent = running
      ? "Pause"
      : game.finished?.(w)
        ? "Next course"
        : w.fuel > 0
          ? "Resume"
          : state.tickets
            ? "Play · 1 ticket"
            : "Get tickets";
    controls.hidden = !running;
    if (!running) canvas.classList.remove("live");
    else canvas.classList.add("live");
  }
  function pause() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    keys.clear();
    tapped.clear();
    checkpoint();
    paint();
  }
  function tick(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!game.build) {
      for (let t = 0; t < dt; t += 1 / 120) {
        const step = Math.min(1 / 120, dt - t);
        game.step(w, keys, tapped, step);
        tapped.clear();
        w.fuel = Math.max(0, w.fuel - step);
        if (game.finished(w) || !w.fuel) return pause();
      }
      elapsed += dt;
      if (elapsed >= 2) {
        checkpoint();
        elapsed = 0;
      }
      paint();
      frame = requestAnimationFrame(tick);
    }
  }
  start.onclick = () => {
    if (running) return pause();
    if (!w.fuel) {
      if (!state.tickets) return ask();
      state.tickets--;
      w.fuel = game.build ? 12 : 20;
    }
    if (game.finished?.(w)) game.next(w);
    running = true;
    last = performance.now();
    checkpoint();
    paint();
    canvas.scrollIntoView({ block: "center" });
    frame = requestAnimationFrame(tick);
  };
  earn.onclick = () => {
    pause();
    ask();
  };
  function build(fn) {
    if (!running) return;
    if (fn()) w.fuel--;
    if (!w.fuel) return pause();
    checkpoint();
    paint();
  }
  for (const [key, label] of game.buttons) {
    const b = node("button", label, controls);
    if (game.build) b.onclick = () => build(() => game.tool(w, key));
    else {
      listen(b, "pointerdown", (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        down(key);
      });
      for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
        listen(b, event, () => up(key));
    }
  }
  if (game.build)
    listen(canvas, "pointerdown", (e) => {
      const r = canvas.getBoundingClientRect();
      build(() =>
        game.place(
          w,
          ((e.clientX - r.left) * 800) / r.width,
          ((e.clientY - r.top) * 420) / r.height,
        ),
      );
    });
  for (const type of ["keydown", "keyup"])
    listen(window, type, (e) => {
      if (!running) return;
      if (e.code === "Escape") return pause();
      if (!game.buttons.some(([k]) => k === e.code)) return;
      e.preventDefault();
      if (game.build) {
        if (!e.repeat && type === "keydown") build(() => game.tool(w, e.code));
      } else if (type === "keydown") down(e.code);
      else up(e.code);
    });
  listen(window, "blur", pause);
  listen(document, "visibilitychange", () => {
    if (document.hidden) pause();
  });
  listen(window, "pagehide", pause);
  paint();
  return () => {
    pause();
    stop.abort();
  };
}
