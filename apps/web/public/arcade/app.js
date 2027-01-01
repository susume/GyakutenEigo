import { mountSolo } from "./session.js";
import { cover } from "./studio.js";
const demo = new URLSearchParams(location.search).get("demo") === "1";
import { mount, preview } from "./play.js";
import {
  catalog,
  names,
  mastered,
  modeFor,
  refill,
  resumeWorld,
  badges,
  completed,
  recordAnswer,
} from "./library.js";
let unmount;
const $ = (id) => document.getElementById(id);
const main = $("main");
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
const api = (local ? "" : "https://api.gyakuteneigo.com") + "/api/arcade/";
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => notice("Offline cache unavailable"));
function notice(message) {
  $("status").textContent = message;
}
function add(parent, tag, text = "", cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  parent.append(el);
  return el;
}
function button(parent, text, click, cls = "") {
  const b = add(parent, "button", text, cls);
  b.onclick = click;
  return b;
}

let writer,
  db,
  code,
  key,
  alias,
  unit,
  state,
  revision,
  dirty,
  syncing = false,
  version = 0,
  active,
  last = -1;
function storage(id, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "records",
      value === undefined ? "readonly" : "readwrite",
    );
    const table = tx.objectStore("records");
    const op = value === undefined ? table.get(id) : table.put(value, id);
    tx.oncomplete = () => resolve(op.result);
    tx.onabort = () => reject(new Error("Device storage unavailable"));
  });
}
const id = () => code + ":" + key;
async function request(data = {}) {
  const res = await fetch(api + code, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, ...data }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok)
    throw Object.assign(
      new Error(
        res.status === 404
          ? "Assignment not found"
          : "Sync unavailable (" + res.status + ")",
      ),
      { status: res.status },
    );
  return res.json();
}
function persist() {
  if (demo)
    return storage("practice-v1", state)
      .then(() => true)
      .catch(() => false);
  return Promise.all([
    storage(id(), { unit, state, alias, revision, dirty, writer }),
    storage("world:" + key, { games: state.games, played: state.played }),
  ])
    .then(() => true)
    .catch(() => {
      notice("Device save failed. Keep this tab open.");
      return false;
    });
}
function change() {
  if (demo) {
    persist().then((ok) =>
      notice(ok ? "Practice · saved locally" : "Practice · temporary"),
    );
    return;
  }
  version++;
  dirty = true;
  notice("Saving locally…");
  persist().then((ok) => {
    if (ok && dirty) notice("Pending sync");
  });
}
async function sync() {
  if (demo) return;
  if (!state || syncing || !dirty) return;
  syncing = true;
  const sent = version;
  try {
    const data = await request({
      alias,
      revision,
      state: JSON.parse(
        JSON.stringify({ ...state, writer }, (k, v) =>
          typeof v === "number" && !Number.isInteger(v)
            ? Math.round(v * 1000) / 1000
            : v,
        ),
      ),
    });
    revision = data.revision;
    dirty = sent !== version;
    await persist();
    notice(dirty ? "Pending sync" : "Cloud saved ✓");
  } catch (e) {
    if (e.status === 409) {
      // A write may have committed even if its HTTP response was lost.
      const remote = await request().catch(() => null);
      if (
        remote?.save?.state.writer === writer &&
        remote.save.revision === revision + 1
      ) {
        revision = remote.save.revision;
        await persist();
        notice("Recovered previous sync · pending next save");
      } else
        notice(
          "Cloud conflict · use one device at a time. Local copy retained.",
        );
    } else notice("Pending sync · retry when online");
  } finally {
    syncing = false;
  }
}
$("code").value = new URLSearchParams(location.search).get("unit") || "";
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  const submit = e.target.querySelector("button");
  if (submit.disabled) return;
  submit.disabled = true;
  $("error").textContent = "";
  try {
    db = await openDB();
    code = $("code").value.toUpperCase();
    alias = $("alias").value.trim();
    if (!/^[\p{L}\p{N}_-]{1,20}$/u.test(alias))
      throw new Error("Use letters, numbers, _ or - only.");
    const profile = "profile:" + alias;
    const supplied = $("key").value.trim().toLowerCase();
    const remembered = await storage(profile);
    key = supplied || remembered || crypto.randomUUID().replaceAll("-", "");
    if (!/^[a-f0-9]{32}$/.test(key))
      throw new Error("Check your recovery key.");
    const saved = await storage(id());
    let remote;
    try {
      remote = await request();
    } catch (err) {
      if (!saved || err.status === 404) throw err;
    }
    if (supplied && !saved && !remote?.save && !(await storage("world:" + key)))
      throw new Error("Key not found. Restore your previous unit first.");
    if (
      (remote?.save || saved)?.alias &&
      (remote?.save || saved).alias !== alias
    )
      throw new Error("Check your alias.");
    const cloud = remote?.save;
    unit = remote
      ? {
          title: remote.title,
          questions: remote.questions,
          goal: remote.goal,
          pace: remote.pace || "balanced",
          minCorrect: remote.minCorrect || 0,
          dueAt: remote.dueAt,
        }
      : saved.unit;
    writer = saved?.writer || crypto.randomUUID();
    const record = saved?.dirty ? saved : cloud || saved;
    revision = record?.revision || 0;
    state = record?.state || {
      attempts: 0,
      correct: 0,
      streaks: unit.questions.map(() => 0),
      tickets: 0,
      games: games.map(() => null),
      played: 0,
    };
    const world = await storage("world:" + key);
    if (!Array.isArray(state.games)) state.games = games.map(() => null);
    const newerWorld = resumeWorld(state, world);

    await cachedGames().catch(() => notice("Offline storage unavailable"));
    if ($("remember").checked || (remembered === key && !supplied)) {
      await storage(profile, key);
      await storage("recent", { alias, code });
    }
    dirty = !!saved?.dirty || !record || !!newerWorld;
    if (!(await persist())) throw new Error("Allow storage to play.");
    render();
    notice(remote ? "Connected" : "Offline");
    sync();
    setInterval(sync, 60000 + Math.floor(Math.random() * 10000));
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) sync();
    });
  } catch (err) {
    $("error").textContent = err.message + " · First visit requires internet.";
  } finally {
    submit.disabled = false;
  }
};

const games = catalog.map((g) => ({ ...g }));
const cacheName = "gyakuten-arcade-5";
const installed = new Set();
const gameURL = (g) => new URL("./" + g.id + ".js", import.meta.url).href;
async function cachedGames() {
  if (!("caches" in window)) return;
  const cache = await caches.open(cacheName);
  await Promise.all(
    games.map(async (g, i) => {
      if (await cache.match(gameURL(g))) {
        installed.add(i);
        try {
          await loadModule(i);
        } catch {
          installed.delete(i);
        }
      }
    }),
  );
}
async function loadModule(i) {
  const game = games[i];
  if (game.start) return;
  const module = await import(gameURL(game));
  Object.assign(game, module[game.id]);
}
async function openGame(i, control) {
  const game = games[i];
  control.disabled = true;
  const message = add(control, "small", " Opening…");
  try {
    if (!installed.has(i) && "caches" in window) {
      try {
        const cache = await caches.open(cacheName);
        if (!(await cache.match(gameURL(game)))) await cache.add(gameURL(game));
        installed.add(i);
      } catch {
        installed.delete(i);
      }
    }
    await loadModule(i);
    if (!control.isConnected) return;
    state.games[i] ??= game.start();
    active = i;
    state.lastGame = game.id;
    state.played = Date.now();
    change();
    render();
    (
      main.querySelector(".question") ?? main.querySelector(".panel")
    )?.scrollIntoView({ block: "nearest" });
  } catch {
    control.disabled = false;
    message.textContent = " Connect to download, then try again.";
  }
}
function savedSummary(id, w) {
  switch (id) {
    case "keep":
      return "Wave " + w.wave;
    case "reef":
      return w.casts + " casts";
    case "tiles":
      return "Best tile · " + w.best;
    case "race":
      return w.wins + " wins";
    case "trail":
      return "Stage " + (w.level + 1);
    case "island":
      return w.placed + " placed · " + w.crafted + " crafted";
  }
}
function showLibrary() {
  const medals = badges(state, unit);
  const top = add(main, "nav", "", "summary");
  add(
    top,
    "small",
    state.correct +
      " / " +
      state.attempts +
      " correct · Best streak " +
      (state.bestRun || 0),
  );
  button(
    top,
    "Practise English",
    () => {
      main.replaceChildren();
      quiz();
    },
    "quiet",
  );
  if (medals.length)
    add(main, "p", medals.map((b) => "★ " + b).join("   ·   "), "medals");
  const resume = games.findIndex((g) => g.id === state.lastGame);
  if (resume >= 0) {
    const b = button(main, "Continue " + games[resume].title + " →", () =>
      openGame(resume, b),
    );
  }
  add(main, "h2", "Choose a game · ゲームを選ぼう");
  add(
    main,
    "p",
    "Master each item with " +
      modeFor(unit).repeats +
      " correct answers in a row. Every third correct answer in a game earns a bonus.",
  );
  const featured = add(main, "div", "", "featured");
  const legacy = add(main, "details", "", "panel classics");
  add(legacy, "summary", "More games · これまでのゲーム");
  const grid = add(legacy, "div", "", "grid");
  games.forEach((g, i) => {
    if (i >= 6) {
      const card = button(featured, "", () => openGame(i, card), "feature");
      const image = add(card, "canvas");
      image.width = 720;
      image.height = 480;
      image.setAttribute("aria-hidden", "true");
      cover(image.getContext("2d"), g.id);
      add(card, "small", g.intro.toUpperCase());
      add(card, "h2", g.title);
      const w = state.games[i];
      add(
        card,
        "span",
        w
          ? "Best " +
              Math.max(w.best || 0, w.score) +
              " · " +
              (w.over ? "Replay" : "Resume") +
              " →"
          : g.art + " →",
      );
      return;
    }
    const card = button(grid, "", () => openGame(i, card), "card");
    if (i >= 3) card.style.order = "-1";
    const world = state.games[i];
    if (g.draw && world) preview(card, g, world);
    else add(card, "span", g.art, "art");
    add(card, "h2", g.title);
    add(card, "div", g.intro);
    add(
      card,
      "small",
      "+" + modeFor(unit).amount[i] + " " + names[i] + " per answer",
    );
    if (world)
      add(card, "div", g.score ? g.score(world) : savedSummary(g.id, world));
    add(
      card,
      "small",
      installed.has(i) ? "✓ On device · Play" : "↓ Download & play",
    );
  });
  if (installed.size) {
    const manager = add(main, "details", "", "panel");
    add(
      manager,
      "summary",
      "Manage downloads · " + installed.size + " on this device",
    );
    add(
      manager,
      "p",
      "Remove a game file for all profiles on this browser. Saved progress stays on this device.",
    );
    for (const i of installed) {
      const row = add(manager, "nav");
      add(row, "span", games[i].title);
      button(
        row,
        "Remove",
        async () => {
          try {
            const cache = await caches.open(cacheName);
            await cache.delete(gameURL(games[i]));
            installed.delete(i);
            row.remove();
            if (manager.isConnected) render();
          } catch {
            notice("Could not remove this download");
          }
        },
        "quiet",
      );
    }
  }
}
function render(message = "") {
  unmount?.();
  unmount = undefined;
  document.body.classList.toggle("playing", active >= 6);
  main.replaceChildren();
  if (active >= 6) {
    const g = games[active];
    unmount = mountSolo(
      g,
      state.games[active],
      add(main, "section"),
      unit,
      state,
      change,
      () => {
        active = undefined;
        render();
      },
    );
    window.scrollTo(0, 0);
    return;
  }
  const nav = add(main, "nav");
  add(nav, "small", alias + "　/　" + code);
  if (!demo) button(nav, "Sync now", () => sync(), "quiet");
  button(
    nav,
    "Exit",
    async () => {
      await sync();
      location.href = "./";
    },
    "quiet",
  );
  add(main, "h1", unit.title);
  const done = mastered(unit, state);
  const pct = Math.floor((done * 100) / unit.questions.length);
  add(
    main,
    "p",
    done +
      " / " +
      unit.questions.length +
      " mastered · Goal " +
      unit.goal +
      "% " +
      (completed(unit, state) ? "✓ Complete" : "") +
      " · " +
      (unit.pace || "balanced") +
      " · " +
      (state.reserve || 0) +
      " saved answers" +
      (state.tickets ? " · " + state.tickets + " legacy tickets" : ""),
  );
  if (unit.minCorrect)
    add(
      main,
      "small",
      "Correct answers · " +
        state.correct +
        " (target " +
        unit.minCorrect +
        ")",
    );
  if (unit.dueAt)
    add(
      main,
      "p",
      (Date.parse(unit.dueAt) < Date.now()
        ? "Past due · practice is still open · "
        : "Due ") + new Date(unit.dueAt).toLocaleString(),
    );
  const bar = add(main, "progress");
  bar.max = 100;
  bar.value = pct;
  bar.setAttribute("aria-label", "Mastery");
  if (active === undefined) {
    showLibrary();
    if (demo) return;
    const d = add(main, "details", "", "panel");
    add(d, "summary", "Save your private recovery key · 復元キー");
    add(
      d,
      "p",
      "Save this key privately. Use the same alias, unit code and key to recover a synced game. On shared devices leave Remember unchecked.",
    );
    add(d, "code", key);
    button(
      d,
      "Forget remembered sign-in",
      async () => {
        await storage("profile:" + alias, "");
        await storage("recent", null);
        notice("Forgot sign-in · keep your recovery key");
      },
      "quiet",
    );
    return;
  }

  const g = games[active],
    world = state.games[active];
  const panel = add(main, "section", "", "panel");
  const row = add(panel, "nav");
  add(row, "h2", g.title);
  button(
    row,
    "All games",
    () => {
      active = undefined;
      render();
    },
    "quiet",
  );
  const reward = modeFor(unit).amount[active] + " " + names[active];
  const supply = () => refill(state, unit, active);
  const before = world.fuel;
  const ready = supply();
  if (ready && world.fuel !== before) {
    state.played = Date.now();
    change();
  }
  if (g.draw) {
    const ask = () => {
      unmount?.();
      unmount = undefined;
      panel.querySelectorAll("button").forEach((b) => (b.disabled = true));
      quiz();
    };
    unmount = mount(g, world, panel, state, change, ask, supply, reward);
    if (!ready) ask();
    return;
  }
  add(
    panel,
    "p",
    (world.fuel || 0) +
      " " +
      names[active] +
      " left · +" +
      reward +
      " per answer" +
      (world.lures ? " · " + world.lures + " rare lures" : ""),
  );
  add(panel, "small", g.score(world));
  if (active === 0) {
    add(
      panel,
      "div",
      "🏰 " +
        "🏹".repeat(Math.min(5, world.bows)) +
        "　 ⚔️　" +
        (world.wave % 5 === 0 ? "🐉" : "👾"),
      "scene",
    );
    add(
      panel,
      "p",
      "Archers block 1 every wave. Repair adds 5 health. Blast blocks 8 once.",
    );
  }
  if (active === 1) add(panel, "div", "⛵　 🪸　 🌊", "scene sea");
  add(panel, "p", g.view(world));
  if (world.tiles) {
    const board = add(panel, "div", "", "board");
    world.tiles.forEach((n) => {
      const el = add(board, "span", n || "·");
      if (n)
        el.style.background = "hsl(" + (170 + Math.log2(n) * 23) + " 55% 38%)";
    });
  }
  if (message) add(panel, "p", message);
  if (ready) {
    const moves = add(panel, "nav");
    g.actions.forEach((label, i) =>
      button(moves, label, () => {
        const previous = world.tiles?.slice();
        const result = g.turn(world, i);
        if (result === false) return render("Try another direction.");
        if (previous) world.previous = previous;
        world.fuel--;
        state.played = Date.now();
        change();
        render(result);
      }),
    );
    if (world.undos && world.previous)
      button(moves, "Undo ×" + world.undos, () => {
        world.tiles = world.previous;
        delete world.previous;
        world.undos--;
        state.played = Date.now();
        change();
        render();
      });
    button(
      main,
      "Practise · +" + reward,
      () => {
        moves.remove();
        quiz();
      },
      "quiet",
    );
  } else quiz();
}
function quiz() {
  main.lastElementChild?.matches("button") && main.lastElementChild.remove();
  const candidates = unit.questions
    .map((_, i) => i)
    .filter((i) => i !== last || unit.questions.length === 1);
  const low = Math.min(...candidates.map((i) => state.streaks[i]));
  const pool = candidates.filter((i) => state.streaks[i] === low);
  const index = pool[Math.floor(Math.random() * pool.length)];
  const q = unit.questions[index];
  const panel = add(main, "section", "", "panel");
  if (active === undefined || games[active].draw)
    button(
      panel,
      "All games",
      () => {
        active = undefined;
        render();
      },
      "quiet",
    );
  panel.classList.add("question");
  add(
    panel,
    "small",
    active === undefined
      ? "Practice · Save an answer for any game"
      : games[active].title +
          " · +" +
          modeFor(unit).amount[active] +
          " " +
          names[active],
  );
  add(
    panel,
    "p",
    "In a row · " +
      (state.run || 0) +
      "　 Next bonus in " +
      (3 - ((state.run || 0) % 3)),
  );
  add(panel, "h2", q.prompt);
  const choices = add(panel, "div", "", "grid choices");
  const order = q.choices.map((_, i) => i);
  for (let n = order.length - 1; n > 0; n--) {
    const r = Math.floor(Math.random() * (n + 1));
    [order[n], order[r]] = [order[r], order[n]];
  }
  requestAnimationFrame(() => {
    if (panel.isConnected) panel.scrollIntoView({ block: "nearest" });
  });
  order.forEach((i) =>
    button(choices, q.choices[i], () => {
      choices.replaceChildren();
      last = index;
      const ok = i === q.answer;
      const earned = recordAnswer(state, index, ok, unit, active);
      if (ok && active !== undefined) state.played = Date.now();
      change();
      add(
        panel,
        "h2",
        ok ? "Correct! " + earned : "Answer · " + q.choices[q.answer],
      );
      if (q.explanation) add(panel, "p", q.explanation);
      button(panel, "Continue →", () => {
        render();
        (
          main.querySelector(".question") ?? main.querySelector(".panel")
        )?.scrollIntoView({ block: "nearest" });
      });
      if (ok)
        button(
          panel,
          "Another question",
          () => {
            panel.remove();
            quiz();
          },
          "quiet",
        );
    }),
  );
}

function openDB() {
  return new Promise((resolve, reject) => {
    const op = indexedDB.open("gyakuten-arcade", 1);
    op.onupgradeneeded = () => op.result.createObjectStore("records");
    op.onsuccess = () => resolve(op.result);
    op.onerror = () => reject(new Error("Allow site storage to play."));
  });
}
async function recent() {
  db = await openDB();
  const previous = await storage("recent");
  if (!previous || !$("join") || !(await storage("profile:" + previous.alias)))
    return;
  const join = $("join");
  if (!join) return;
  button(
    join,
    "Resume as " + previous.alias + " · " + ($("code").value || previous.code),
    () => {
      $("alias").value = previous.alias;
      $("code").value ||= previous.code;
      $("key").value = "";
      $("remember").checked = true;
      join.querySelector("form").requestSubmit();
    },
    "quiet",
  );
}
async function practiceSession() {
  const { practice } = await import("./practice.js");
  unit = practice;
  code = "Sample questions";
  alias = "Practice";
  try {
    db = await openDB();
    state = await storage("practice-v1");
  } catch {}
  state ??= {
    attempts: 0,
    correct: 0,
    streaks: unit.questions.map(() => 0),
    tickets: 0,
    games: games.map(() => null),
    played: 0,
  };
  await cachedGames().catch(() => {});
  notice("Practice · device only");
  render();
}
if (demo)
  practiceSession().catch(() =>
    notice("Could not open practice. Please reload online."),
  );
else recent().catch(() => {});
