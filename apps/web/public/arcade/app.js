import { action, mount, preview } from "./play.js";
import { games } from "./games.js";
games.push(...action);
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
  submit.disabled = true;
  $("error").textContent = "";
  try {
    db = await new Promise((resolve, reject) => {
      const op = indexedDB.open("gyakuten-arcade", 1);
      op.onupgradeneeded = () => op.result.createObjectStore("records");
      op.onsuccess = () => resolve(op.result);
      op.onerror = () => reject(new Error("Allow site storage to play."));
    });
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
      ? { title: remote.title, questions: remote.questions, goal: remote.goal }
      : saved.unit;
    writer = saved?.writer || crypto.randomUUID();
    const record = saved?.dirty ? saved : cloud || saved;
    revision = record?.revision || 0;
    state = record?.state || {
      attempts: 0,
      correct: 0,
      streaks: unit.questions.map(() => 0),
      tickets: 0,
      games: games.map((g) => g.start()),
      played: 0,
    };
    const world = await storage("world:" + key);
    if (world && world.played > state.played) Object.assign(state, world);
    games.forEach((g, i) => {
      state.games[i] ??= g.start();
    });
    if ($("remember").checked) await storage(profile, key);
    else if (remembered) await storage(profile, "");
    dirty = !!saved?.dirty || !record;
    if (!(await persist())) throw new Error("Allow storage to play.");
    render();
    notice(remote ? "Connected" : "Offline");
    sync();
    setInterval(sync, 60000);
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
      (pct >= unit.goal ? "✓ Complete" : "") +
      "　 🎟 " +
      state.tickets +
      " tickets",
  );
  const bar = add(main, "progress");
  bar.max = 100;
  bar.value = pct;
  bar.setAttribute("aria-label", "Mastery");
  if (active === undefined) {
    add(main, "h2", "Choose a game · ゲームを選ぼう");
    add(
      main,
      "p",
      "Each correct answer earns 2 tickets. Answer each item correctly twice in a row to master it.",
    );
    const grid = add(main, "div", "", "grid");
    games.forEach((g, i) => {
      const card = button(
        grid,
        "",
        () => {
          active = i;
          render();
        },
        "card",
      );
      if (g.draw) {
        card.style.order = "-1";
        preview(card, g, state.games[i]);
      } else add(card, "span", g.art, "art");
      add(card, "h2", g.title);
      add(card, "div", g.intro);
      add(card, "small", g.score(state.games[i]) + " →");
    });
    const d = add(main, "details", "", "panel");
    add(d, "summary", "Save your private recovery key · 復元キー");
    add(
      d,
      "p",
      "Save this key privately. Use the same alias, unit code and key to recover a synced game. On shared devices leave Remember unchecked.",
    );
    add(d, "code", key);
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
    button(main, "Earn tickets", quiz, "quiet");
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
  add(panel, "small", "PRACTICE　/　+2 🎟");
  add(panel, "h2", q.prompt);
  const choices = add(panel, "div", "", "grid choices");
  q.choices.forEach((label, i) =>
    button(choices, label, () => {
      choices.replaceChildren();
      last = index;
      state.attempts++;
      const ok = i === q.answer;
      if (ok) {
        state.correct++;
        state.tickets += 2;
      }
      state.streaks[index] = ok ? Math.min(2, state.streaks[index] + 1) : 0;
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
