import { mount, preview } from "./play.js";
import {
  catalog,
  missions,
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
  version++;
  dirty = true;
  notice("Saving locally…");
  persist().then((ok) => {
    if (ok && dirty) notice("Pending sync");
  });
}
async function sync() {
  if (!state || syncing || !dirty) return;
  syncing = true;
  const sent = version;
  try {
    const data = await request({
      alias,
      revision,
      state: { ...state, writer },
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
          missions: remote.missions || [],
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
    const newerWorld = world && world.played > state.played;
    if (newerWorld) Object.assign(state, world);
    if (!Array.isArray(state.games)) state.games = games.map(() => null);
    state.quests ??= {};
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
const cacheName = "gyakuten-arcade-3";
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
    main.querySelector(".panel")?.scrollIntoView({ block: "nearest" });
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
  const medals = badges(state);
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
    "Each correct answer earns 2 tickets. Master each item by answering it correctly twice in a row.",
  );
  const grid = add(main, "div", "", "grid");
  games.forEach((g, i) => {
    const card = button(grid, "", () => openGame(i, card), "card");
    if (i >= 3) card.style.order = "-1";
    const world = state.games[i];
    if (g.draw && world) preview(card, g, world);
    else add(card, "span", g.art, "art");
    add(card, "h2", g.title);
    add(card, "div", g.intro);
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
  const available = missions.filter((m) => unit.missions?.includes(m.id));
  if (available.length) {
    add(main, "h2", "Solo missions · 英語チャレンジ");
    add(
      main,
      "p",
      "Answer three questions correctly, play on a separate site, then return for a speaking challenge. External games manage their own saves and may require internet or installation.",
    );
    const deck = add(main, "div", "", "grid");
    for (const m of available) {
      const q = state.quests[m.id];
      const card = button(
        deck,
        "",
        () => {
          active = m.id;
          state.lastGame = m.id;
          change();
          render();
          main.lastElementChild.scrollIntoView({ block: "center" });
        },
        "mission",
      );
      add(card, "span", m.art + "　" + m.type + " ↗");
      add(card, "h2", m.title);
      add(
        card,
        "small",
        (q?.progress || 0) +
          "/3 correct · " +
          (q?.completed || 0) +
          " complete",
      );
    }
  }
}
function showMission(m) {
  const q = (state.quests[m.id] ??= { progress: 0, completed: 0 });
  const panel = add(main, "section", "", "panel");
  const nav = add(panel, "nav");
  add(nav, "h2", m.title);
  button(
    nav,
    "All games",
    () => {
      active = undefined;
      render();
    },
    "quiet",
  );
  add(panel, "p", m.task);
  add(
    panel,
    "small",
    q.progress + "/3 correct · " + q.completed + " completed",
  );
  if (q.progress < 3) {
    quiz(q);
    return;
  }
  const host = new URL(m.url).hostname;
  add(
    panel,
    "p",
    "Opens " +
      host +
      " in another tab. Use single-player mode. Return here after playing. Your game save stays with that game.",
  );
  if (m.type === "Download")
    add(
      panel,
      "p",
      "Requires an installed game. On managed devices, ask your teacher before installing anything.",
    );
  const link = add(
    panel,
    "a",
    m.type === "Download" ? "Game downloads ↗" : "Open game ↗",
    "launch",
  );
  link.href = m.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.referrerPolicy = "no-referrer";
  add(panel, "h2", "After playing · 英語で話そう");
  add(panel, "p", "Say your answer aloud. No recording is made.");
  add(panel, "h2", m.prompt);
  button(panel, "I played and spoke English ✓", () => {
    q.progress = 0;
    q.completed++;
    change();
    active = undefined;
    render();
    notice("Mission complete · pending sync");
  });
}

function render(message = "") {
  unmount?.();
  unmount = undefined;
  main.replaceChildren();
  const nav = add(main, "nav");
  add(nav, "small", alias + "　/　" + code);
  button(nav, "Sync now", () => sync(), "quiet");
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
  const done = state.streaks.filter((n) => n === 2).length;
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
      "　 🎟 " +
      state.tickets +
      " tickets",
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
  if (typeof active === "string")
    return showMission(missions.find((m) => m.id === active));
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
  if (g.draw) {
    unmount = mount(g, world, panel, state, change, () => {
      unmount?.();
      unmount = undefined;
      panel.remove();
      quiz();
      main.lastElementChild.scrollIntoView({ block: "center" });
    });
    return;
  }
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
  if (state.tickets) {
    const moves = add(panel, "nav");
    g.actions.forEach((label, i) =>
      button(moves, label, () => {
        const result = g.turn(world, i);
        if (result === false) return render("Try another direction.");
        state.tickets--;
        state.played = Date.now();
        change();
        render(result);
      }),
    );
    button(main, "Earn tickets", () => quiz(), "quiet");
  } else quiz();
}
function quiz(quest) {
  main.lastElementChild?.matches("button") && main.lastElementChild.remove();
  const candidates = unit.questions
    .map((_, i) => i)
    .filter((i) => i !== last || unit.questions.length === 1);
  const low = Math.min(...candidates.map((i) => state.streaks[i]));
  const pool = candidates.filter((i) => state.streaks[i] === low);
  const index = pool[Math.floor(Math.random() * pool.length)];
  const q = unit.questions[index];
  const panel = add(main, "section", "", "panel");
  if (active === undefined) button(panel, "All games", () => render(), "quiet");
  add(panel, "small", "PRACTICE　/　+2 🎟");
  add(panel, "h2", q.prompt);
  const choices = add(panel, "div", "", "grid choices");
  const order = q.choices.map((_, i) => i);
  for (let n = order.length - 1; n > 0; n--) {
    const r = Math.floor(Math.random() * (n + 1));
    [order[n], order[r]] = [order[r], order[n]];
  }
  order.forEach((i) =>
    button(choices, q.choices[i], () => {
      choices.replaceChildren();
      last = index;
      const ok = i === q.answer;
      recordAnswer(state, index, ok, quest);
      change();
      add(
        panel,
        "h2",
        ok ? "Correct! +2 🎟" : "Answer · " + q.choices[q.answer],
      );
      if (q.explanation) add(panel, "p", q.explanation);
      button(panel, "Continue →", () => render());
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
recent().catch(() => {});
