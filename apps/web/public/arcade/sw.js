// Cache only same-origin static code, never student responses or external games.
const version = "gyakuten-arcade-5";
const root = self.registration.scope;
const shell = [
  "./",
  "style.css",
  "app.js",
  "play.js",
  "library.js",
  "paint.js",
  "session.js",
  "studio.js",
  "combat.js",
  "practice.js",
].map((path) => new URL(path, root).href);
const modules = [
  "keep",
  "reef",
  "tiles",
  "race",
  "trail",
  "island",
  "grove",
  "fort",
  "bistro",
  "prism",
  "jet",
].map((id) => root + id + ".js");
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
    (!shell.includes(url.href) && !modules.includes(url.href))
  )
    return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(version);
      return (await cache.match(url.href)) || fetch(e.request);
    })(),
  );
};
