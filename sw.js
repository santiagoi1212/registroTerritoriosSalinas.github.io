// Service worker del portal: NO guarda ninguna página ni dato, así siempre se
// usa la versión publicada. Lo único que hace es mostrar un aviso propio
// cuando se abre la app sin conexión, en vez del error del navegador.
// (El formulario de informes tiene el suyo, informes/sw.js, que sí funciona
// sin señal: por eso el aviso ofrece ir ahí.)
const SIN_CONEXION = `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#0b1220"><title>Sin conexión</title>
<style>
  body{ margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#0b1220; color:#e5e7eb; font:16px/1.5 system-ui,-apple-system,Roboto,Arial; text-align:center; }
  main{ max-width:320px; padding:24px; }
  h1{ font-size:21px; margin:0 0 8px; } p{ color:#94a3b8; margin:0 0 20px; }
  button{ width:100%; padding:13px; border:0; border-radius:10px; background:#2563eb; color:#fff; font:600 16px system-ui; }
  a{ display:block; margin-top:18px; color:#93c5fd; }
</style></head><body><main>
  <h1>Sin conexión</h1>
  <p>Revisá tu internet y probá de nuevo.</p>
  <button onclick="location.reload()">Reintentar</button>
  <a href="${new URL("informes/index.html", self.registration.scope).href}">Ingresar informe sin conexión</a>
</main></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return; // todo lo demás va directo a la red
  e.respondWith(fetch(e.request).catch(() =>
    new Response(SIN_CONEXION, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
