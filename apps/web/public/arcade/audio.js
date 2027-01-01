// One mixer per mounted game. Keep Web Audio objects out of saved runs.
export function mixer(id) {
  let ctx,
    fx,
    buffer,
    source,
    load,
    playing = false,
    disposed = false,
    offset = 0,
    start = 0;
  let sfx = true,
    music = true;
  try {
    sfx = localStorage.getItem("solo-muted") !== "1";
    music = (localStorage.getItem("solo-music") ?? (sfx ? "1" : "0")) === "1";
  } catch {}
  function unlock() {
    if (disposed || (!sfx && !music) || !window.AudioContext) return;
    try {
      if (!ctx) {
        ctx = new AudioContext();
        fx = ctx.createGain();
        fx.gain.value = sfx ? 1 : 0;
        fx.connect(ctx.destination);
      }
      if (ctx.state !== "running") ctx.resume().catch(() => {});
    } catch {} // Gameplay works on devices with audio disabled.
  }
  function sync() {
    if (!ctx || disposed) return;
    if (!playing || !music) {
      if (source) {
        offset = (ctx.currentTime - start) % buffer.duration;
        source.stop();
        source.disconnect();
        source = null;
      }
      return;
    }
    if (source) return;
    if (!buffer) {
      if (!load)
        load = fetch(new URL("./" + id + ".mp3", import.meta.url))
          .then((r) => {
            if (!r.ok) throw Error();
            return r.arrayBuffer();
          })
          .then((bytes) => ctx.decodeAudioData(bytes))
          .then((decoded) => {
            buffer = decoded;
            sync();
          })
          .catch(() => {
            load = null;
          });
      return;
    }
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const volume = ctx.createGain();
    volume.gain.setValueAtTime(0, ctx.currentTime);
    volume.gain.linearRampToValueAtTime(0.28, ctx.currentTime + 0.15);
    source.connect(volume).connect(ctx.destination);
    start = ctx.currentTime - offset;
    source.start(0, offset);
  }
  function sound(
    freq = 530,
    length = 0.08,
    end = 820,
    volume = 0.065,
    type = "triangle",
    delay = 0,
  ) {
    if (!sfx || !ctx || ctx.state !== "running" || disposed) return;
    const now = ctx.currentTime + delay,
      o = ctx.createOscillator(),
      gain = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    o.frequency.exponentialRampToValueAtTime(end, now + length);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    o.connect(gain).connect(fx);
    o.start(now);
    o.stop(now + length);
  }
  const last = new Map();
  function cue(name, kind = 0, tier = 0) {
    if (!ctx || !sfx || ctx.currentTime - (last.get(name) ?? -1) < 0.075)
      return;
    last.set(name, ctx.currentTime);
    if (name === "fire") {
      const [from, to, duration] = [
        [1120, 235, 0.12],
        [570, 95, 0.1],
        [165, 710, 0.21],
        [290, 40, 0.35],
        [1480, 90, 0.18],
      ][kind];
      sound(from, duration, to, 0.033, kind === 4 ? "sawtooth" : "triangle");
      if (tier)
        sound(from * 1.5, duration * 0.8, to * 1.2, 0.012, "sine", 0.015);
    } else if (name === "boom" || name === "punch") {
      sound(145, 0.36, 32, 0.19, "sine");
      sound(690, 0.09, 45, 0.055, "sawtooth");
      if (name === "boom") sound(85, 0.46, 28, 0.1, "triangle", 0.05);
    } else if (name === "bell") {
      sound(870, 0.36, 865, 0.085, "sine");
      sound(1320, 0.4, 1312, 0.05, "sine", 0.08);
    } else if (name === "upgrade") {
      sound(340, 0.16, 780, 0.085);
      sound(660, 0.25, 1320, 0.065, "sine", 0.09);
    } else if (name === "build") {
      sound(240, 0.13, 66, 0.14);
      sound(630, 0.08, 370, 0.05, "triangle", 0.055);
    }
  }
  return {
    sound,
    cue,
    enabled: (key) => (key === "music" ? music : sfx),
    toggle(key) {
      if (key === "music") music = !music;
      else sfx = !sfx;
      try {
        localStorage.setItem("solo-muted", sfx ? "0" : "1");
        localStorage.setItem("solo-music", music ? "1" : "0");
      } catch {}
      unlock();
      if (fx) fx.gain.value = sfx ? 1 : 0;
      sync();
      if (key === "sfx") sound();
    },
    play() {
      playing = true;
      unlock();
      sync();
    },
    pause() {
      playing = false;
      sync();
    },
    close() {
      playing = false;
      sync();
      disposed = true;
      ctx?.close().catch(() => {});
    },
  };
}
