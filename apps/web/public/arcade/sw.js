// Scope restricted to /arcade/. Never cache APIs, teacher pages or unit links.
const cacheName = "gyakuten-arcade-2";
const shell = [
  "./",
  "style.css",
  "app.js",
  "games.js",
  "paint.js",
  "play.js",
  "race.js",
  "trail.js",
  "island.js",
].map((p) => new URL(p, self.registration.scope).href);
self.oninstall = (e) =>
  e.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
self.onactivate = (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("gyakuten-arcade-") && key !== cacheName)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
self.onfetch = (e) => {
  const url = new URL(e.request.url);
  url.search = "";
  if (e.request.method === "GET" && shell.includes(url.href))
    e.respondWith(
      caches
        .open(cacheName)
        .then(async (c) => (await c.match(url.href)) || fetch(e.request)),
    );
};
