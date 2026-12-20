const PREFIX = "querylab:" + self.registration.scope;
const CACHE = PREFIX + ":v1";
const FILES = ["./", "./index.html", "./style.css", "./app.js", "./engine.js", "./data.js",
    "./worker.js", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png",
    "./vendor/sql-wasm.js", "./vendor/sql-wasm.wasm"];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(
        keys.filter(k => k.startsWith(PREFIX + ":") && k !== CACHE).map(k => caches.delete(k))
    )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
    if (event.request.method === "GET" && event.request.url.startsWith(self.registration.scope))
        event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});
