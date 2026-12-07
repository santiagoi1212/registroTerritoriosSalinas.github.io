// Service worker SOLO del formulario de informes (informes/): deja abrir la
// página sin señal. Siempre se usa primero la red (así nunca queda una
// versión vieja); la copia guardada se usa únicamente si no hay conexión.
// Los pedidos a Google (otro dominio) no pasan por acá: si no hay señal,
// script.js guarda el informe y lo manda después.
const CACHE = "informes-v1";
const ARCHIVOS = ["./", "./index.html", "./script.js", "./style.css", "../app-auth.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          // Se guarda sin el ?v= para que una versión nueva pise a la vieja.
          const copia = res.clone();
          const url = new URL(req.url); url.search = "";
          caches.open(CACHE).then((c) => c.put(url.href, copia));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((r) => r || (req.mode === "navigate" ? caches.match("./index.html", { ignoreSearch: true }) : r)))
  );
});
