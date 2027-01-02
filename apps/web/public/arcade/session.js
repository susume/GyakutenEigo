import { mixer } from "./audio.js";
import { txt, disk, rect, star } from "./studio.js";
import { recordAnswer } from "./library.js";

// Practice sets can grow between releases. Missing scores otherwise make
// Math.min return NaN, leaving the level-up dialog with no valid question.
export function alignStreaks(unit, state) {
  const previous = state.streaks;
  state.streaks = unit.questions.map((_, i) => {
    const n = previous?.[i];
    return Number.isInteger(n) && n >= 0 ? n : 0;
  });
}
export function chooseQuestion(unit, state, last) {
  alignStreaks(unit, state);
  const pool = unit.questions
    .map((_, i) => i)
    .filter((i) => i !== last || unit.questions.length === 1);
  const min = Math.min(...pool.map((i) => state.streaks[i]));
  const group = pool.filter((i) => state.streaks[i] === min);
  const index = group[Math.floor(Math.random() * group.length)];
  const order = unit.questions[index].choices.map((_, i) => i);
  for (let j = order.length - 1; j > 0; j--) {
    const k = Math.floor(Math.random() * (j + 1));
    [order[j], order[k]] = [order[k], order[j]];
  }
  return { index, order };
}
// Use visible play time, independent of capped physics steps and frame rate.
export function advanceQuizClock(game, w, seconds) {
  if (game.levelQuiz || game.eventQuiz || w.over || w.gate) return;
  w.quizSeconds = (w.quizSeconds ?? 0) + seconds;
  if (w.quizSeconds + 1e-8 >= 45) {
    w.quizSeconds = 0;
    w.gate = { timed: true, title: "English break" };
  }
}
const requiredAnswers = 3;
export function canContinue(game, w) {
  if (!w.over) return false;
  if (game.id === "fort") return w.hp === 0;
  if (game.id === "bistro") return w.hearts === 0;
  return true;
}
export function continueRun(game, w) {
  if (
    !game.revive ||
    !canContinue(game, w) ||
    w.continueCorrect !== requiredAnswers
  )
    return false;
  delete w.continueCorrect;
  delete w.over;
  w.gate = null;
  if (!game.eventQuiz && !game.levelQuiz) w.quizSeconds = 0;
  game.revive(w);
  return true;
}
export function mountSolo(game, w, root, unit, state, save, exit) {
  game.restore?.(w);
  const ctrl = new AbortController(),
    held = new Set(),
    fx = [];
  const audio = mixer(game.id),
    { sound, cue } = audio;
  let last = 0,
    frame,
    age = 0,
    paused = true,
    target = null,
    lastQ = -1,
    since = 0,
    shake = 0;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;

  function listen(el, event, fn) {
    el.addEventListener(event, fn, { signal: ctrl.signal });
  }
  function make(parent, tag, text = "", className = "") {
    const n = document.createElement(tag);
    n.textContent = text;
    n.className = className;
    parent.append(n);
    return n;
  }
  function btn(parent, t, fn, cls = "") {
    const n = make(parent, "button", t, cls);
    n.onclick = fn;
    return n;
  }
  function persist() {
    state.played = Date.now();
    w.best = Math.max(w.best || 0, w.score);
    save();
  }
  function burst(x, y, color, text = "", n = 8, radius = 0) {
    for (let i = 0; i < (motion ? n : 0); i++)
      fx.push({
        x,
        y,
        color,
        dx: Math.random() * 230 - 115,
        dy: Math.random() * 210 - 155,
        life: 0.46,
      });
    if (radius && motion)
      fx.push({ x, y, color, radius, dx: 0, dy: 0, life: 0.26 });
    if (text) fx.push({ x, y, color, text, dx: 0, dy: -48, life: 0.86 });
    if (fx.length > 125) fx.splice(0, fx.length - 125);
  }
  const api = {
    held,

    sound,
    cue,
    burst,
    get target() {
      return target;
    },
    hit() {
      shake = motion ? 6 : 0;
      sound(170, 0.17, 45);
    },
  };
  root.className = "solo";
  const nav = make(root, "nav");
  btn(nav, "‹ Arcade", exit, "quiet");
  make(nav, "strong", game.title);
  for (const [key, label] of [
    ["music", "Music"],
    ["sfx", "SFX"],
  ]) {
    const toggle = btn(
      nav,
      "",
      () => {
        audio.toggle(key);
        update();
      },
      "quiet",
    );
    function update() {
      toggle.textContent = label + (audio.enabled(key) ? " on" : " off");
      toggle.setAttribute("aria-pressed", String(audio.enabled(key)));
    }
    update();
  }
  const pauseButton = btn(
    nav,
    "Pause",
    () => {
      if (!paused) pause();
    },
    "quiet",
  );
  const canvas = make(root, "canvas");
  const baseHeight = game.height ?? 480;
  if (game.height) root.style.setProperty("--game-ratio", 720 / baseHeight);
  canvas.width = 1080;
  canvas.height = baseHeight * 1.5;
  canvas.setAttribute("aria-label", game.title);
  const c = canvas.getContext("2d");
  c.scale(1.5, 1.5);
  // Give portrait games extra vertical room on phones.
  // Screen geometry is local to the device and never part of a save.
  if (game.camera || game.portrait) {
    function fit() {
      const width = root.getBoundingClientRect().width;
      let h = Math.round(
        Math.min(
          game.height ? 1160 : 1020,
          Math.max(480, ((innerHeight - 184) * 720) / Math.max(1, width)),
        ),
      );
      if (game.portrait && h < 840) h = baseHeight;
      const ratio = width < 600 ? 1 : 1.5;
      Object.defineProperty(w, "viewHeight", {
        value: h,
        configurable: true,
        enumerable: false,
      });
      canvas.width = 720 * ratio;
      canvas.height = Math.round(h * ratio);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    fit();
    listen(window, "resize", () => {
      fit();
      if (mapOpen) game.map(c, w);
      else draw();
    });
  }
  const pad = make(root, "div", "", "solo-pad"),
    overlay = make(root, "div", "", "solo-modal");
  const status = make(root, "small");
  const info = game.panel?.(root, pad);
  function draw(dt = 0) {
    c.save();
    if (shake > 0) {
      c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake = Math.max(0, shake - dt * 38);
    }
    game.paint(c, w, age);
    if (game.camera) {
      const [x, y] = game.camera(w);
      c.scale(game.zoom(w), game.zoom(w));
      c.translate(-x, -y);
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const p = fx[i];
      p.life -= dt;
      p.x += p.dx * dt;
      p.y += p.dy * dt;
      if (p.life < 0) {
        fx.splice(i, 1);
        continue;
      }
      c.globalAlpha = Math.min(1, p.life * 4);
      if (p.radius) {
        const progress = 1 - p.life / 0.26;
        c.beginPath();
        c.arc(p.x, p.y, p.radius * Math.sqrt(progress), 0, Math.PI * 2);
        c.strokeStyle = p.color;
        c.lineWidth = 2 + p.life * 16;
        c.stroke();
      } else if (p.text) {
        txt(c, p.text, p.x + 1, p.y + 2, 20, "#171430");
        txt(c, p.text, p.x, p.y, 20, p.color);
      } else disk(c, p.color, p.x, p.y, 3 + p.life * 4);
    }
    c.restore();
  }
  function refresh() {
    status.textContent =
      game.status(w) +
      "   ·   Best " +
      Math.max(w.best || 0, w.score) +
      "   ·   " +
      state.correct +
      " correct";
    game.buttons.forEach(([key, label], i) => {
      const text = typeof label === "function" ? label(w) : label;
      if (pad.children[i].textContent !== text)
        pad.children[i].textContent = text;
    });
    game.controls?.(w, pad, info);
  }
  function stop() {
    audio.pause();
    paused = true;
    cancelAnimationFrame(frame);
    held.clear();
    target = null;
    pad.inert = true;
    pauseButton.disabled = true;
    persist();
    draw();
    refresh();
  }
  function dialog(tag, title, desc) {
    overlay.hidden = false;
    overlay.replaceChildren();
    make(overlay, "small", tag);
    make(overlay, "h2", title);
    if (desc) make(overlay, "p", desc);
    overlay.scrollTop = 0;
  }
  let mapOpen = false;
  function resume() {
    mapOpen = false;

    if (w.over || w.gate) return interrupt();
    audio.play();
    paused = false;
    pad.inert = false;
    pauseButton.disabled = false;
    overlay.hidden = true;
    last = performance.now();
    overlay.replaceChildren();
    frame = requestAnimationFrame(loop);
    sound(330, 0.1, 780);
  }
  function pause() {
    stop();
    dialog("PAUSED · " + game.status(w), "Take a breather", game.help);
    btn(overlay, "Resume", resume);
    btn(overlay, "Save & leave", exit, "quiet");
  }
  function restart() {
    const best = w.best,
      quizSeconds = w.quizSeconds ?? 0;
    for (const k of Object.keys(w)) delete w[k];
    Object.assign(w, game.start(), { best, quizSeconds, started: true });
    fx.length = 0;
    persist();
    refresh();
    resume();
  }
  function finishQuestion() {
    if (w.continueCorrect != null) {
      if (!continueRun(game, w)) return;
      fx.length = 0;
      shake = 0;
    } else if (w.gate?.replay) return restart();
    w.gate = null;
    persist();
    refresh();
    resume();
  }
  function question() {
    // Keep this separate from normal gates so loading a saved challenge
    // never triggers an upgrade, restock or legacy save migration.
    const continuing = w.continueCorrect != null;
    if (continuing && w.continueCorrect === requiredAnswers) {
      dialog("3 / 3 ✓", "Ready to return", game.status(w));
      btn(overlay, "Resume", finishQuestion);
      return;
    }
    const gate = continuing
      ? {
          title:
            "Continue · " +
            w.continueCorrect +
            " / " +
            requiredAnswers +
            " correct",
        }
      : w.gate;
    if (gate.earned && gate.options) {
      dialog(
        "CORRECT  ✓",
        gate.title,
        [gate.explanation, "Add a weapon or upgrade one. All fire together."]
          .filter(Boolean)
          .join(" "),
      );
      const menu = make(overlay, "div", "", "solo-options");
      gate.options.forEach(([name, detail], i) => {
        const b = btn(menu, name, () => {
          if (w.gate !== gate || !gate.options) return;
          game.chooseWeapon(w, i);
          delete w.offer;
          finishQuestion();
          cue("upgrade");
        });
        make(b, "span", detail);
      });
      return;
    }
    if (gate.earned) return finishQuestion();
    const { index, order } = chooseQuestion(unit, state, lastQ);
    const q = unit.questions[index];
    dialog(
      gate.title,
      q.prompt,
      continuing
        ? "Get 3 right to resume. Mistakes won’t reset your count. · 3問正解で復活！"
        : gate.options
          ? "Answer correctly, then choose a weapon."
          : gate.restock
            ? "Answer correctly for +1 of every food."
            : "Answer correctly to continue.",
    );
    const list = make(overlay, "div", "", "solo-answers");
    for (const i of order)
      btn(list, q.choices[i], () => {
        if (!list.isConnected) return;
        lastQ = index;
        const ok = i === q.answer;
        recordAnswer(state, index, ok, unit);
        if (ok) {
          if (continuing) {
            w.continueCorrect++;
            if (w.gate?.pondEvent === "heart") w.gate.earned = true;
          } else gate.earned = true;
          if (gate.restock) game.completeRestock(w);
          if (gate.options && q.explanation) gate.explanation = q.explanation;
          sound(560, 0.16, 1400);
        } else sound(340, 0.14, 150);
        persist();
        refresh();
        if (ok && gate.options) return question();

        dialog(
          continuing
            ? (ok ? "CORRECT ✓" : "REVIEW · もう一度") +
                " · " +
                w.continueCorrect +
                " / " +
                requiredAnswers
            : ok
              ? gate.restock
                ? "RESTOCKED · +1 EACH"
                : "CORRECT  ✓"
              : "REVIEW · もう一度",
          q.choices[q.answer],
          q.explanation ||
            (!ok ? "Try the next question. Your game is paused." : ""),
        );
        const more = continuing && w.continueCorrect < requiredAnswers;
        btn(
          overlay,
          !ok
            ? "Try again"
            : more
              ? "Next question"
              : continuing
                ? "Resume"
                : "Continue",
          !ok || more ? () => question() : finishQuestion,
        );
        if (continuing && more) btn(overlay, "Save & leave", exit, "quiet");
      });
    if (continuing) btn(overlay, "Back", () => interrupt(true), "quiet");
  }
  function interrupt(showMenu = false) {
    stop();
    if (!showMenu && (w.continueCorrect != null || w.gate?.replay))
      return question();
    if (w.over) {
      dialog(
        "SCORE " + w.score + "   ·   BEST " + w.best,
        w.over,
        game.status(w),
      );
      const eligible = canContinue(game, w);
      if (eligible) {
        make(
          overlay,
          "p",
          "Get 3 answers right to keep playing. · 3問正解で復活！",
        );
        btn(overlay, "Continue", () => {
          if (!canContinue(game, w)) return;
          w.continueCorrect ??= 0;
          persist();
          question();
        });
      }
      btn(
        overlay,
        "Play again",
        () => {
          // The first continue question covers the last heart. Starting
          // over in Pond Hop still requires the normal heart question.
          delete w.continueCorrect;
          if (w.gate?.pondEvent === "heart" && !w.gate.earned) {
            w.gate.replay = true;
            persist();
            return question();
          }
          restart();
        },
        eligible ? "quiet" : "",
      );
      btn(overlay, "Arcade", exit, "quiet");
    } else question();
  }
  function action(key) {
    if (paused) return;
    if (key === "KeyM" && game.map) {
      stop();
      mapOpen = true;
      game.map(c, w);
      status.textContent = "Map paused · Tap the map or press M to return";
      return;
    }
    game.action?.(w, key, api);
    if (w.gate || w.over) interrupt();
    else refresh();
  }
  for (const [key] of game.buttons) btn(pad, "", () => action(key));
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * 720) / r.width,
      ((e.clientY - r.top) * (w.viewHeight || baseHeight)) / r.height,
    ];
  }
  listen(canvas, "pointerdown", (e) => {
    if (mapOpen) {
      resume();
      return;
    }
    if (paused) return;
    canvas.setPointerCapture(e.pointerId);
    target = point(e);
    if (game.hover?.(w, target, e.pointerType)) {
      refresh();
      return;
    }
    action(target);
  });
  listen(canvas, "pointermove", (e) => {
    if (!paused && e.pointerType === "mouse")
      game.hover?.(w, point(e), "mouse");
    if (canvas.hasPointerCapture(e.pointerId)) target = point(e);
  });
  listen(canvas, "pointerleave", (e) => {
    if (e.pointerType === "mouse") game.hover?.(w, null, "mouse");
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    listen(canvas, name, () => {
      target = null;
    });
  listen(window, "keydown", (e) => {
    if (mapOpen && ["KeyM", "Escape"].includes(e.code) && !e.repeat) {
      e.preventDefault();
      resume();
      return;
    }
    if (paused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Escape") return pause();
    const key =
      {
        KeyW: "ArrowUp",
        KeyA: "ArrowLeft",
        KeyS: "ArrowDown",
        KeyD: "ArrowRight",
      }[e.code] || e.code;
    if (
      !key.startsWith("Arrow") &&
      !game.buttons.some(([id]) => id === key) &&
      key !== "Space"
    )
      return;
    e.preventDefault();
    held.add(key);
    if (!e.repeat) action(key);
  });
  listen(window, "keyup", (e) =>
    held.delete(
      {
        KeyW: "ArrowUp",
        KeyA: "ArrowLeft",
        KeyS: "ArrowDown",
        KeyD: "ArrowRight",
      }[e.code] || e.code,
    ),
  );
  listen(window, "blur", () => {
    if (!paused) pause();
  });
  listen(document, "visibilitychange", () => {
    if (document.hidden && !paused) pause();
  });
  function loop(now) {
    if (paused) return;
    const elapsed = Math.max(0, (now - last) / 1000),
      dt = Math.min(0.06, elapsed);
    last = now;
    age += dt;
    since += dt;
    for (let t = 0; t < dt; t += 1 / 90) {
      const lives = w.lives;
      game.tick(w, api, Math.min(1 / 90, dt - t));
      if (lives !== w.lives) persist();
      if (w.gate || w.over) return interrupt();
    }
    advanceQuizClock(game, w, elapsed);
    if (w.gate) return interrupt();
    draw(dt);
    if (since >= 2) {
      persist();
      since = 0;
    }
    if (Math.floor(age * 5) !== Math.floor((age - dt) * 5)) refresh();
    frame = requestAnimationFrame(loop);
  }
  draw();
  refresh();
  pad.inert = true;
  pauseButton.disabled = true;
  if (w.gate || w.over) interrupt();
  else {
    dialog(game.genre, game.title, game.help);
    const instructions = {
      pond: "矢印キーかタップでジャンプ。虫をよけ、丸太に乗ってピンクの花を目指そう。旗のある岸が中間地点。ホタルを3匹集めてゴールするとハートが1つ回復！池をクリアした時とハートを失った時に英語クイズが出るよ。",
      grove:
        "ドラッグで移動し、星を集めてボスを倒そう。武器は自動で発射。レベルアップ時に英語の問題に正解して武器を選ぼう。",
      jet: "ドラッグか矢印キーで移動。パルスで敵の弾を消せるよ。レベルアップ時に英語の問題に正解して武器を選ぼう。",
      fort: "左下の門を守ろう！アイコンを選び、草地を２回タップして設置。タワーをタップして強化。次の攻撃を早めると最大８ゴールド獲得！",
      bistro:
        "お客さんを選び、注文の順に料理を出そう。補充のクイズに正解すると全品が1つずつ増えるよ。",
      prism:
        "ブロックを動かして横一列をそろえると攻撃！回転と落下を使い、ホールドでブロックを1つ取っておこう。",
    };
    if (instructions[game.id]) {
      const guide = make(overlay, "details", "", "game-guide");
      guide.lang = "ja";
      make(guide, "summary", "日本語で遊び方を見る");
      make(guide, "p", instructions[game.id]);
    }
    btn(overlay, w.started ? "Resume" : "Start playing", () => {
      w.started = true;
      resume();
    });
  }
  return () => {
    cancelAnimationFrame(frame);
    ctrl.abort();
    audio.close();
    persist();
  };
}
