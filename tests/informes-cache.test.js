// Caché compartida de ?action=cache (informes-predicacion/informes-cache.js):
// la usan Publicadores, Inactivos e irregulares, Por grupo e Informes de
// predicación. Una consulta a Google tiene que alcanzar para todas durante
// 5 minutos, y nunca pedir lo mismo dos veces a la vez.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadPublicadoresApp, crearLocalStorageEnMemoria } = require("./load-publicadores-app");
const { instalarGoogleFalso, configurar, cacheInformes, URL_INFORMES } = require("./helpers/google-falso");

const ARCHIVO = path.join(__dirname, "..", "informes-predicacion", "informes-cache.js");

// Una "pestaña" con su propia copia de informes-cache.js.
function pestana(localStorage) {
  global.localStorage = localStorage || crearLocalStorageEnMemoria();
  const window = {};
  new Function("window", fs.readFileSync(ARCHIVO, "utf8"))(window);
  return window.InformesCache;
}

const DATOS = cacheInformes(["Ana Gomez", "Beto Diaz"]);

function conRelojAdelantado(ms, fn) {
  const real = Date.now;
  const base = real();
  Date.now = () => base + ms;
  return Promise.resolve(fn()).finally(() => { Date.now = real; });
}

test("primera vez consulta; durante 5 minutos no vuelve a consultar", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  const d1 = await IC.obtener(URL_INFORMES);
  assert.equal(d1.rows.length, DATOS.rows.length);
  for (let i = 0; i < 5; i++) await IC.obtener(URL_INFORMES);
  assert.equal(google.de("cache"), 1);
});

test("forzar (botón Actualizar) consulta de nuevo", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  await IC.obtener(URL_INFORMES);
  await IC.obtener(URL_INFORMES, { forzar: true });
  assert.equal(google.de("cache"), 2);
});

test("vencida con alActualizar: devuelve lo guardado al instante y refresca de fondo", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  await IC.obtener(URL_INFORMES);
  let refrescado;
  const listo = new Promise(resolve => {
    conRelojAdelantado(6 * 60 * 1000, async () => {
      const d = await IC.obtener(URL_INFORMES, { alActualizar: (x) => { refrescado = x; resolve(); } });
      assert.equal(d.rows.length, DATOS.rows.length);
    });
  });
  await listo;
  assert.ok(refrescado);
  assert.equal(google.de("cache"), 2);
});

test("3 pedidos simultáneos en la página: 1 consulta", async () => {
  const google = instalarGoogleFalso({ cache: DATOS, demoraMs: 20 });
  const IC = pestana();
  await Promise.all([IC.obtener(URL_INFORMES), IC.obtener(URL_INFORMES), IC.obtener(URL_INFORMES)]);
  assert.equal(google.de("cache"), 1);
});

test("dos pestañas a la vez: 1 consulta (la segunda espera a la primera)", async () => {
  const google = instalarGoogleFalso({ cache: DATOS, demoraMs: 60 });
  const ls = crearLocalStorageEnMemoria();
  const a = pestana(ls);
  const pa = a.obtener(URL_INFORMES);
  await new Promise(r => setTimeout(r, 10));
  const b = pestana(ls);
  const [da, db] = await Promise.all([pa, b.obtener(URL_INFORMES)]);
  assert.equal(google.de("cache"), 1);
  assert.equal(da.rows.length, db.rows.length);
});

test("Publicadores e Inactivos comparten la misma consulta de informes", async () => {
  const google = instalarGoogleFalso({ publicadores: [{ Grupo: "1", Nombre: "Ana Gomez" }], cache: DATOS });
  const ls = crearLocalStorageEnMemoria();
  // Publicadores / Estadísticas (Inicio)
  const app = loadPublicadoresApp({ localStorage: ls, informesCache: true });
  const cfg = configurar(global.window);
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.personas[0].actividad.code, "activo");
  // Después se abre Inactivos e irregulares (otra página, mismo sitio)
  await pestana(ls).obtener(URL_INFORMES);
  assert.equal(google.de("cache"), 1);
});

test("Refrescar en Publicadores trae también informes frescos", async () => {
  const google = instalarGoogleFalso({ publicadores: [{ Grupo: "1", Nombre: "Ana Gomez" }], cache: DATOS });
  const app = loadPublicadoresApp({ informesCache: true });
  const cfg = configurar(global.window);
  await app.cargarDatosPublicadores(cfg, {});
  await app.cargarDatosPublicadores(cfg, { forzar: true });
  assert.equal(google.de("cache"), 2);
  assert.equal(google.de("publicadoresDetalle"), 2);
});

test("si Google falla, 3 intentos y avisa; la próxima vez vuelve a intentar", async () => {
  const google = instalarGoogleFalso({ cache: DATOS, fallar: (accion, n) => n <= 3 });
  const IC = pestana();
  await assert.rejects(() => IC.obtener(URL_INFORMES), /Failed to fetch/);
  assert.equal(google.de("cache"), 3);
  assert.equal(global.localStorage.getItem("salinas_informes_cache_v1_cargando"), null, "no deja la marca de 'cargando'");
  const d = await IC.obtener(URL_INFORMES);
  assert.ok(d.rows.length);
});

test("una respuesta con error de la app no se guarda", async () => {
  const google = instalarGoogleFalso({ cache: { error: "Planilla no autorizada" } });
  const IC = pestana();
  await assert.rejects(() => IC.obtener(URL_INFORMES), /Planilla no autorizada/);
  assert.equal(IC.leer(), null);
  assert.equal(google.de("cache"), 3);
});

test("invalidar: la próxima vez consulta", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  await IC.obtener(URL_INFORMES);
  IC.invalidar();
  await IC.obtener(URL_INFORMES);
  assert.equal(google.de("cache"), 2);
});

test("borra las cachés viejas de cada pantalla para liberar espacio", async () => {
  instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  global.localStorage.setItem("salinas_inactivos_v1", "x");
  global.localStorage.setItem("salinas_informes_grupo_v6", "x");
  await IC.obtener(URL_INFORMES);
  assert.equal(global.localStorage.getItem("salinas_inactivos_v1"), null);
  assert.equal(global.localStorage.getItem("salinas_informes_grupo_v6"), null);
});

test("con localStorage lleno funciona igual (sin caché)", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  const IC = pestana();
  global.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
  await IC.obtener(URL_INFORMES);
  await IC.obtener(URL_INFORMES);
  assert.equal(google.de("cache"), 2);
});

test("sin URL configurada: avisa en vez de consultar", async () => {
  const google = instalarGoogleFalso({ cache: DATOS });
  await assert.rejects(() => pestana().obtener(""), /INFORMES_PREDICACION_API_URL/);
  assert.equal(google.total(), 0);
});
