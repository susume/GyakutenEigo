import { fightCover } from "./ring.js";
import {
  canContinue,
  mountSolo,
  alignStreaks,
  chooseQuestion,
} from "./session.js";
import { cover } from "./studio.js";
const params = new URLSearchParams(location.search);
const demo = params.get("demo") === "1" && !params.has("unit");

import {
  catalog,
  cloudSnapshot,
  emptyGames,
  mastered,
  modeFor,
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
      state: cloudSnapshot(state, writer),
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
const unitParam = new URLSearchParams(location.search).get("unit") || "";
$("code").value = /^[a-f0-9]{10}$/i.test(unitParam)
  ? unitParam.toUpperCase()
  : "";
$("code").oninput = (event) => {
  if (!event.isComposing)
    $("code").value = $("code").value.normalize("NFKC").toUpperCase();
};
if (demo) {
  $("join").hidden = true;
  notice("Opening practice…");
}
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

      games: emptyGames(),
      played: 0,
    };
    const world = await storage("world:" + key);
    alignStreaks(unit, state);
    if (!Array.isArray(state.games)) state.games = emptyGames();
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
const cacheName = "gyakuten-arcade-28";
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
    if (demo && !(await allowDemo())) return;
    if (!control.isConnected) return;
    state.games[game.slot] ??= game.start();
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
    async () => {
      if (demo && !(await allowDemo())) return;
      main.replaceChildren();
      quiz();
    },
    "quiet",
  );
  if (medals.length)
    add(main, "p", medals.map((b) => "★ " + b).join("   ·   "), "medals");
  const resume = games.findIndex((g) => g.id === state.lastGame);
  if (resume >= 0) {
    const last = state.games[games[resume].slot];
    const label =
      last?.over && !canContinue(games[resume], last) ? "Replay " : "Continue ";
    const b = button(main, label + games[resume].title + " →", () =>
      openGame(resume, b),
    );
  }
  add(main, "h2", "Choose a game · ゲームを選ぼう");
  add(
    main,
    "p",
    "Answer English questions to keep playing. Switch games anytime.",
  ).className = "shelf-help";
  const tips = add(main, "details", "", "tips");
  add(tips, "summary", "How questions work · クイズのルール");
  add(
    tips,
    "p",
    "Master each item with " +
      modeFor(unit).repeats +
      " correct answers in a row. Glow Grove and Skywatch 88 pause at level-up. Pond Hop pauses after each crossing or lost heart. The other games pause every 45 seconds of play. Café restocks also require an answer. After a loss, choose Continue and get 3 answers right. Mistakes do not reset your progress.",
  );
  add(
    tips,
    "p",
    "シューティングではレベルアップ時、Pond Hopでは池をクリアした時とハートを失った時、ほかのゲームでは45秒ごとにクイズが出ます。カフェの補充もクイズに正解するとできます。ゲームオーバーの時は「Continue」を選んで3問正解すると復活できます。間違えても正解数は減りません。",
  );
  const featured = add(main, "div", "", "featured");
  games.forEach((g, i) => {
    const card = button(featured, "", () => openGame(i, card), "feature");
    const image = add(card, "canvas");
    image.width = 720;
    image.height = 480;
    image.setAttribute("aria-hidden", "true");
    if (g.id === "prism") fightCover(image.getContext("2d"));
    else cover(image.getContext("2d"), g.id);
    add(card, "small", g.intro.toUpperCase());
    add(card, "h2", g.title);
    const w = state.games[g.slot];
    add(
      card,
      "span",
      w
        ? "Best " +
            Math.max(w.best || 0, w.score) +
            " · " +
            (w.over ? (canContinue(g, w) ? "Continue" : "Replay") : "Resume") +
            " →"
        : g.art + " →",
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
function render() {
  unmount?.();
  unmount = undefined;
  document.body.classList.toggle("playing", active !== undefined);
  main.replaceChildren();
  if (active !== undefined) {
    const g = games[active];
    unmount = mountSolo(
      g,
      state.games[g.slot],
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
  add(main, "h1", demo ? "Arcade demo" : unit.title);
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
      (unit.pace || "balanced"),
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
}
function quiz() {
  main.lastElementChild?.matches("button") && main.lastElementChild.remove();
  const { index, order } = chooseQuestion(unit, state, last);
  const q = unit.questions[index];
  const panel = add(main, "section", "", "panel");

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
  add(panel, "small", "English practice");
  add(panel, "p", "In a row · " + (state.run || 0));
  add(panel, "h2", q.prompt);
  const choices = add(panel, "div", "", "grid choices");
  requestAnimationFrame(() => {
    if (panel.isConnected) panel.scrollIntoView({ block: "nearest" });
  });
  order.forEach((i) =>
    button(choices, q.choices[i], () => {
      choices.replaceChildren();
      last = index;
      const ok = i === q.answer;
      recordAnswer(state, index, ok, unit);
      change();
      add(panel, "h2", ok ? "Correct!" : "Answer · " + q.choices[q.answer]);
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
  const join = document.querySelector("#join .entry");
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
// A single, device-local preview window for all games and standalone quizzes.
// One read/write transaction serializes simultaneous starts across tabs.
const previewMs = 3 * 60 * 1000;
let deadline,
  timer,
  ended = false;

function previewDeadline(start) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", "readwrite");
    const records = tx.objectStore("records");
    const key = "arcade-preview-end-v1";
    const request = records.get(key);
    let end;
    request.onsuccess = () => {
      end = request.result;
      if (start && end === undefined) {
        end = Date.now() + previewMs;
        records.add(end, key);
      }
    };
    tx.oncomplete = () => resolve(end);
    tx.onabort = () => reject(tx.error);
  });
}

function endDemo() {
  if (ended) return;
  ended = true;
  clearInterval(timer);
  $("demo-clock").hidden = true;
  const stop = unmount;
  unmount = undefined;
  active = undefined;
  document.body.classList.remove("playing");
  main.replaceChildren();
  const dialog = $("demo-end");
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    location.replace("./");
  });
  dialog.showModal();
  stop?.();
}

function updateClock() {
  if (ended || deadline === undefined) return;
  const left = deadline - Date.now();
  if (!Number.isFinite(left) || left <= 0 || left > previewMs) return endDemo();
  const seconds = Math.ceil(left / 1000);
  const clock = $("demo-clock");
  clock.hidden = false;
  clock.textContent =
    "Demo · 体験版　" +
    Math.floor(seconds / 60) +
    ":" +
    String(seconds % 60).padStart(2, "0");
  clock.classList.toggle("urgent", seconds <= 30);
}

async function allowDemo(start = true) {
  if (ended) return false;
  try {
    deadline = await previewDeadline(start);
  } catch {
    demoUnavailable();
    return false;
  }
  updateClock();
  if (!ended && deadline !== undefined && !timer)
    timer = setInterval(updateClock, 500);
  return !ended;
}

function demoUnavailable() {
  ended = true;
  main.replaceChildren();
  add(
    main,
    "p",
    "The demo needs browser storage and game files. Check your settings and connection.",
  ).role = "alert";
  add(main, "a", "Enter a class code · コードで参加", "try").href = "./";
  add(main, "a", "Teacher registration · 先生の新規登録", "try").href =
    "/teacher/home?auth=signup";
}

async function practiceSession() {
  db = await openDB();
  if (!(await allowDemo(false))) return;
  window.addEventListener("pageshow", updateClock);
  document.addEventListener("visibilitychange", updateClock);
  const { practice } = await import("./practice.js");
  unit = practice;
  code = "Sample questions";
  alias = "Practice";
  state = await storage("practice-v1");
  state ??= {
    attempts: 0,
    correct: 0,
    streaks: unit.questions.map(() => 0),

    games: emptyGames(),
    played: 0,
  };
  alignStreaks(unit, state);
  await cachedGames().catch(() => {});
  if (ended) return;
  notice("One 3-minute demo · 全ゲーム合計3分");
  render();
  const requested = new URLSearchParams(location.search).get("game");
  const index = games.findIndex((game) => game.id === requested);
  if (index >= 0) main.querySelectorAll(".feature")[index]?.click();
}
if (demo) practiceSession().catch(demoUnavailable);
else recent().catch(() => {});
