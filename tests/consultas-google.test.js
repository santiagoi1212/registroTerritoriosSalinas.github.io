// Cuántas consultas le hace el sitio a Google (Apps Script) al cargar
// Publicadores / Organizar grupos / Estadísticas (app-publicadores.js).
//
// Cada carga "real" necesita 2 consultas: ?action=publicadoresDetalle
// (planilla de Publicadores) y ?action=cache (Informes de predicación, para
// el estado de actividad). La caché en localStorage (5 minutos) evita
// repetirlas. Estos tests fijan esos números: si un cambio hace que se
// consulte más, falla acá antes de llegar a producción.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPublicadoresApp, crearLocalStorageEnMemoria } = require("./load-publicadores-app");
const { instalarGoogleFalso, configurar, cacheInformes } = require("./helpers/google-falso");

const PUBLICADORES = [
  { Grupo: "1", Nombre: "Ana Gomez", DPA: "Si" },
  { Grupo: "2", Nombre: "Beto Diaz", DPA: "" },
];

function preparar(opcionesGoogle) {
  const app = loadPublicadoresApp();
  const cfg = configurar(global.window);
  const google = instalarGoogleFalso(Object.assign({
    publicadores: PUBLICADORES,
    cache: cacheInformes(["Ana Gomez", "Beto Diaz"]),
  }, opcionesGoogle));
  return { app, cfg, google };
}

// Adelanta el reloj (Date.now) para simular que pasó el tiempo.
function conRelojAdelantado(ms, fn) {
  const real = Date.now;
  const base = real();
  Date.now = () => base + ms;
  return Promise.resolve(fn()).finally(() => { Date.now = real; });
}

test("primera carga sin caché: exactamente 2 consultas (una por Apps Script)", async () => {
  const { app, cfg, google } = preparar();
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.desdeCache, false);
  assert.equal(google.total(), 2);
  assert.equal(google.de("publicadoresDetalle"), 1);
  assert.equal(google.de("cache"), 1);
  assert.equal(r.personas[0].actividad.code, "activo", "cruza la actividad con cada persona");
});

test("10 cargas seguidas dentro de los 5 minutos: siguen siendo 2 consultas en total", async () => {
  const { app, cfg, google } = preparar();
  for (let i = 0; i < 10; i++) await app.cargarDatosPublicadores(cfg, {});
  assert.equal(google.total(), 2);
});

test("cada consulta lleva un parámetro anti-caché distinto (t=...)", async () => {
  const { app, cfg, google } = preparar();
  await app.cargarDatosPublicadores(cfg, {});
  google.consultas.forEach(c => assert.match(c.url, /[?&]t=\d+/));
});

test("caché vencida sin alActualizar: espera la red (2 consultas más)", async () => {
  const { app, cfg, google } = preparar();
  await app.cargarDatosPublicadores(cfg, {});
  await conRelojAdelantado(6 * 60 * 1000, async () => {
    const r = await app.cargarDatosPublicadores(cfg, {});
    assert.equal(r.desdeCache, false);
  });
  assert.equal(google.total(), 4);
});

test("caché vencida con alActualizar: responde al instante con lo guardado y refresca de fondo", async () => {
  const { app, cfg, google } = preparar();
  await app.cargarDatosPublicadores(cfg, {});

  let actualizado = null;
  const listo = new Promise(resolve => {
    conRelojAdelantado(6 * 60 * 1000, async () => {
      const r = await app.cargarDatosPublicadores(cfg, { alActualizar: (p) => { actualizado = p; resolve(); } });
      assert.equal(r.desdeCache, true);
      assert.equal(r.vencida, true);
      assert.equal(r.personas.length, 2, "muestra lo guardado sin esperar");
    });
  });
  await listo;
  assert.equal(actualizado.length, 2);
  assert.equal(google.total(), 4, "el refresco de fondo hace las 2 consultas");
});

test("forzar (botón Refrescar): siempre 2 consultas nuevas", async () => {
  const { app, cfg, google } = preparar();
  await app.cargarDatosPublicadores(cfg, {});
  await app.cargarDatosPublicadores(cfg, { forzar: true });
  await app.cargarDatosPublicadores(cfg, { forzar: true });
  assert.equal(google.total(), 6);
});

test("después de editar (actualizarCachePublicadores) la próxima carga no consulta a Google", async () => {
  const { app, cfg, google } = preparar();
  const r = await app.cargarDatosPublicadores(cfg, {});
  r.personas[0].grupo = "3"; // p. ej. "Mover" en Organizar grupos
  app.actualizarCachePublicadores(r.personas);

  const r2 = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(google.total(), 2);
  assert.equal(r2.personas[0].grupo, "3", "la caché ya tiene la edición");
});

test("invalidarCachePublicadores: la próxima carga vuelve a consultar", async () => {
  const { app, cfg, google } = preparar();
  await app.cargarDatosPublicadores(cfg, {});
  app.invalidarCachePublicadores();
  await app.cargarDatosPublicadores(cfg, {});
  assert.equal(google.total(), 4);
});

test("la caché conserva la fecha de vencimiento del DPA como Date", async () => {
  const { app, cfg } = preparar({ publicadores: [{ Grupo: "1", Nombre: "Ana", DPA: "Si", FechaVenceDPA: "31/12/2027" }] });
  await app.cargarDatosPublicadores(cfg, {});
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.desdeCache, true);
  assert.ok(r.personas[0].fechaVenceDPA instanceof Date);
  assert.equal(app.formatFecha(r.personas[0].fechaVenceDPA), "31/12/2027");
});

test("caché corrupta en localStorage: no rompe, vuelve a consultar", async () => {
  const { app, cfg, google } = preparar();
  global.localStorage.setItem("salinas_publicadores_cache_v3", "{esto no es json");
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.desdeCache, false);
  assert.equal(google.total(), 2);
});

// --- Errores de Google ---

test("un error transitorio de Google se reintenta UNA vez (no más)", async () => {
  const { app, cfg, google } = preparar({ fallar: (accion, n) => accion === "publicadoresDetalle" && n === 1 });
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.personas.length, 2);
  assert.equal(google.de("publicadoresDetalle"), 2, "1 fallida + 1 reintento");
});

test("si Google sigue fallando: 2 intentos y después avisa el error (no reintenta en loop)", async () => {
  const { app, cfg, google } = preparar({ fallar: (accion) => accion === "publicadoresDetalle" });
  await assert.rejects(() => app.cargarDatosPublicadores(cfg, {}), /Failed to fetch/);
  assert.equal(google.de("publicadoresDetalle"), 2);
});

test("si falla Informes de predicación: se ve Publicadores igual, sin actividad, y no se guarda en caché", async () => {
  const { app, cfg, google } = preparar({ fallar: (accion) => accion === "cache" });
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.personas.length, 2);
  assert.equal(r.personas[0].actividad, null);
  assert.equal(google.de("cache"), 2, "reintenta una vez");
  await app.cargarDatosPublicadores(cfg, {});
  assert.equal(google.de("publicadoresDetalle"), 2, "la caché degradada no se usa: vuelve a consultar");
});

// --- Pedidos simultáneos ---

test("3 cargas simultáneas en la misma página comparten el pedido: 2 consultas", async () => {
  const { app, cfg, google } = preparar({ demoraMs: 20 });
  const rs = await Promise.all([1, 2, 3].map(() => app.cargarDatosPublicadores(cfg, {})));
  assert.equal(google.total(), 2);
  rs.forEach(r => assert.equal(r.personas.length, 2));
});

test("dos pestañas/iframes cargando a la vez: la segunda espera a la primera (2 consultas en total)", async () => {
  // Al loguearse, el Inicio carga Estadísticas en un iframe mientras se abre
  // otra sección: dos copias de app-publicadores.js con el mismo localStorage.
  const compartido = crearLocalStorageEnMemoria();
  const google = instalarGoogleFalso({ publicadores: PUBLICADORES, cache: cacheInformes(["Ana Gomez", "Beto Diaz"]), demoraMs: 60 });
  const pestana1 = loadPublicadoresApp({ localStorage: compartido });
  const cfg = configurar(global.window);
  const p1 = pestana1.cargarDatosPublicadores(cfg, {});
  await new Promise(r => setTimeout(r, 10));
  const pestana2 = loadPublicadoresApp({ localStorage: compartido });
  configurar(global.window);
  const [r1, r2] = await Promise.all([p1, pestana2.cargarDatosPublicadores(cfg, {})]);
  assert.equal(google.total(), 2);
  assert.equal(r1.personas.length, 2);
  assert.equal(r2.personas.length, 2);
});

test("si la otra pestaña falla, esta no se queda esperando: pide ella", async () => {
  const compartido = crearLocalStorageEnMemoria();
  const google = instalarGoogleFalso({
    publicadores: PUBLICADORES, cache: cacheInformes(["Ana Gomez"]), demoraMs: 30,
    fallar: (accion, n) => accion === "publicadoresDetalle" && n <= 2, // la primera pestaña falla sus 2 intentos
  });
  const pestana1 = loadPublicadoresApp({ localStorage: compartido });
  const cfg = configurar(global.window);
  const p1 = pestana1.cargarDatosPublicadores(cfg, {});
  await new Promise(r => setTimeout(r, 10));
  const pestana2 = loadPublicadoresApp({ localStorage: compartido });
  configurar(global.window);
  const [r1, r2] = await Promise.allSettled([p1, pestana2.cargarDatosPublicadores(cfg, {})]);
  assert.equal(r1.status, "rejected");
  assert.equal(r2.status, "fulfilled");
  assert.equal(r2.value.personas.length, 2);
  assert.equal(google.de("publicadoresDetalle"), 3);
});

test("una marca de 'cargando' vieja (pestaña cerrada a mitad de carga) se ignora", async () => {
  const { app, cfg, google } = preparar();
  global.localStorage.setItem("salinas_publicadores_cache_v3_cargando", String(Date.now() - 60 * 1000));
  const r = await app.cargarDatosPublicadores(cfg, {});
  assert.equal(r.personas.length, 2);
  assert.equal(google.total(), 2);
});

test("HOY: con localStorage lleno o bloqueado (modo privado) no hay caché: cada carga consulta", async () => {
  const { app, cfg, google } = preparar();
  global.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
  await app.cargarDatosPublicadores(cfg, {});
  await app.cargarDatosPublicadores(cfg, {});
  assert.equal(google.total(), 4, "funciona, pero sin ahorro de consultas");
});
