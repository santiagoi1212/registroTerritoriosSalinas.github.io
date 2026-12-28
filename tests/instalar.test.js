// El portal como app instalable: manifest, íconos, instalar.js y sw.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

test("app: el manifest es válido y sus íconos y accesos existen", () => {
  const m = JSON.parse(leer("manifest.webmanifest"));
  assert.equal(m.display, "standalone");
  assert.ok(["192x192", "512x512"].every(t => m.icons.some(i => i.sizes === t)));
  [m.start_url, ...m.icons.map(i => i.src), ...m.shortcuts.map(s => s.url)]
    .forEach(f => assert.ok(fs.existsSync(path.join(RAIZ, f)), f));
});

function plataforma(userAgent, maxTouchPoints) {
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false }), isSecureContext: false };
  new Function("window", "navigator", "document", leer("instalar.js"))(window, { userAgent, maxTouchPoints }, { addEventListener() {} });
  return window.InstalarApp.plataforma();
}
test("app: reconoce iPhone, iPad (dice ser Mac), Android y computadora", () => {
  assert.equal(plataforma("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), "ios");
  assert.equal(plataforma("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "ios");
  assert.equal(plataforma("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), "otro");
  assert.equal(plataforma("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5), "android");
});

test("app: el service worker solo responde navegaciones, y sin red muestra el aviso", async () => {
  const oyentes = {};
  const self = { addEventListener: (t, fn) => { oyentes[t] = fn; }, registration: { scope: "https://sitio.test/portal/" } };
  const correr = (mode, fetchFalso) => {
    let respuesta;
    new Function("self", "fetch", leer("sw.js"))(self, fetchFalso);
    oyentes.fetch({ request: { mode }, respondWith: (r) => { respuesta = r; } });
    return respuesta;
  };
  assert.equal(correr("cors", () => assert.fail("no debe pedir")), undefined);
  assert.equal(await correr("navigate", async () => "de la red"), "de la red");
  const html = await (await correr("navigate", async () => { throw new TypeError("sin red"); })).text();
  assert.match(html, /Sin conexión/);
  assert.match(html, /https:\/\/sitio\.test\/portal\/informes\/index\.html/);
});
