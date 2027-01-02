// Cache only same-origin static code, never student responses or external games.
const version = "gyakuten-arcade-26";
const root = self.registration.scope;
const shell = [
  "./",
  "style.css",
  "nunito.woff2",
  "island.webp",
  "app.js",

  "library.js",

  "session.js",
  "audio.js",
  "studio.js",
  "orchard-rules.js",
  "orchard-view.js",
  "ring.js",
  "combat.js",
  "woodland.js",
  "practice.js",
].map((path) => new URL(path, root).href);
const modules = ["grove", "fort", "bistro", "prism", "jet", "pond"].map(
  (id) => root + id + ".js",
);
const tracks = modules.map((url) => url.replace(/\.js$/, ".mp3"));
self.oninstall = (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(
        shell.map((url) => new Request(url, { cache: "reload" })),
      );
      // Update only previously installed modules when the offline shell changes.
      for (const url of modules)
        if (await caches.match(url))
          await cache.add(new Request(url, { cache: "reload" }));
      for (const url of tracks) {
        const track = await caches.match(url);
        if (track) await cache.put(url, track).catch(() => {});
      }
      await self.skipWaiting();
    })(),
  );
self.onactivate = (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("gyakuten-arcade-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
self.onfetch = (e) => {
  const url = new URL(e.request.url);
  url.search = "";
  if (
    e.request.method !== "GET" ||
    (!shell.includes(url.href) &&
      !modules.includes(url.href) &&
      !tracks.includes(url.href))
  )
    return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(version);
      const saved = await cache.match(url.href);
      if (saved) return saved;
      const response = await fetch(e.request);
      if (response.ok && tracks.includes(url.href))
        await cache.put(url.href, response.clone()).catch(() => {});
      return response;
    })(),
  );
};
