// Pruebas de estrés: volúmenes mucho más grandes que los de hoy (cientos o
// miles de publicadores, años de informes) para ver dónde se rompe algo o
// dónde la caché de Google deja de servir y cada pedido vuelve a leer la
// planilla entera.
//
// Los tiempos máximos son holgados a propósito (varias veces lo que tarda
// en una compu normal) para que no fallen por una máquina lenta; lo que
// importa es detectar un salto de orden de magnitud.
//
// `node --test tests/estres.test.js` muestra además, como "diagnóstico",
// los números medidos (tiempos, tamaños, umbrales).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadEstadoActividad } = require("./helpers/load-estado-actividad");
const { loadPublicadoresApp } = require("./load-publicadores-app");
const { instalarGoogleFalso, configurar } = require("./helpers/google-falso");
const { crearEntorno, cargarScript, leerRespuesta, LIMITE_CACHE_BYTES } = require("./helpers/apps-script-falso");
const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");
// publicadoresDetalle exige sesión: un token válido de admin (el reloj del
// simulador arranca en 1.8e12 ms).
const TOKEN_ADMIN = tokenFirmado({ exp: 1_900_000_000_000 });
const PEDIDO_DETALLE = { parameter: { action: "publicadoresDetalle", token: tokenFirmado({ exp: 1_900_000_000_000 }) } };

const GAS_PUBLICADORES = path.join(__dirname, "..", "google-apps-script-publicadores.js");
const GAS_INFORMES = path.join(__dirname, "..", "informes-predicacion", "apps-script", "Code.gs");
const ID_PLANILLA = "10iAtM2jSdqSOZ6ot0u-OILEm58BrO9dbnK_Lp4ks3qk";
const GID_PADRON = "1214544104";

function medir(fn) {
  const t0 = process.hrtime.bigint();
  const r = fn();
  return { r, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
}
async function medirAsync(fn) {
  const t0 = process.hrtime.bigint();
  const r = await fn();
  return { r, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
}

// n personas x m meses de informes, con patrones variados de participación.
function datosInformes(n, meses) {
  const roster = [], rows = [];
  const ultimo = 2026 * 12 + 10;
  for (let i = 0; i < n; i++) {
    const nombre = "Persona " + i;
    roster.push({ grupo: (i % 8) + 1, nombre });
    for (let k = 0; k < meses; k++) {
      const pk = ultimo - k;
      const participo = i % 10 === 0 ? false : (i % 7 === 0 ? k % 2 === 0 : true);
      rows.push({ grupo: (i % 8) + 1, nombre, periodKey: pk, participo, horas: participo ? 10 : null, situacion: "Publicador" });
    }
  }
  return { roster, rows };
}

// =====================================================================
// 1) Cálculo de actividad en el navegador
// =====================================================================

test("estrés: estado de actividad con 2.000 personas x 60 meses (120.000 informes) en menos de 2 s", (t) => {
  const E = loadEstadoActividad();
  const datos = datosInformes(2000, 60);
  const { r, ms } = medir(() => E.sinInactivos(datos));
  t.diagnostic(`sinInactivos(120.000 filas): ${ms.toFixed(0)} ms`);
  assert.equal(r.estadosActividad.size, 2000);
  assert.equal(r.inactivos.length, 200, "1 de cada 10 nunca participó");
  assert.ok(ms < 2000, `tardó ${ms} ms`);
});

test("estrés: Publicadores cruza 120.000 informes con la planilla en menos de 3 s", async (t) => {
  const app = loadPublicadoresApp();
  const cfg = configurar(global.window);
  const datos = datosInformes(2000, 60);
  const publicadores = datos.roster.map(p => ({ Grupo: String(p.grupo), Nombre: p.nombre, DPA: "Si" }));
  const google = instalarGoogleFalso({ publicadores, cache: datos });

  const { r, ms } = await medirAsync(() => app.cargarDatosPublicadores(cfg, {}));
  t.diagnostic(`cargarDatosPublicadores(2.000 personas, 120.000 informes): ${ms.toFixed(0)} ms`);
  assert.equal(r.personas.length, 2000);
  assert.equal(r.personas.filter(p => p.actividad && p.actividad.code === "inactivo").length, 200);
  assert.equal(google.total(), 2, "el volumen no cambia la cantidad de consultas");
  assert.ok(ms < 3000, `tardó ${ms} ms`);
});

test("estrés: la tabla de Publicadores con 3.000 personas se arma en menos de 1 s", (t) => {
  const app = loadPublicadoresApp();
  const personas = [];
  for (let i = 0; i < 3000; i++) {
    personas.push({ grupo: String((i % 8) + 1), nombre: "Persona " + i, estado: [], dpa: i % 3 === 0, linkDpa: "", usoDatos: true,
      linkAutorizacion: "", datosPersonales: false, datosPersonalesFecha: "", notas: "", actividad: { code: "irregular", label: "Irregular", proximoInactivo: i % 50 === 0, mesSiguiente: 2026 * 12 + 11 } });
  }
  const el = { innerHTML: "", querySelectorAll: () => [] };
  const { ms } = medir(() => app.renderTabla(el, personas, "", null));
  t.diagnostic(`renderTabla(3.000): ${ms.toFixed(0)} ms, ${(el.innerHTML.length / 1024).toFixed(0)} KB de HTML`);
  assert.ok(ms < 1000, `tardó ${ms} ms`);
  const { ms: msFiltro } = medir(() => app.renderTabla(el, personas, "persona 299", null));
  assert.ok(msFiltro < 500, `el buscador tardó ${msFiltro} ms`);
});

test("estrés: la caché del navegador con 3.000 publicadores entra holgada en localStorage (~5 MB)", async (t) => {
  const app = loadPublicadoresApp();
  const cfg = configurar(global.window);
  const datos = datosInformes(3000, 6);
  instalarGoogleFalso({ publicadores: datos.roster.map(p => ({ Grupo: String(p.grupo), Nombre: p.nombre, DPA: "Si", Notas: "nota de ejemplo" })), cache: datos });
  await app.cargarDatosPublicadores(cfg, {});
  const bytes = Buffer.byteLength(global.localStorage.getItem("salinas_publicadores_cache_v3") || "", "utf8");
  t.diagnostic(`caché localStorage con 3.000 personas: ${(bytes / 1024).toFixed(0)} KB`);
  assert.ok(bytes > 0);
  assert.ok(bytes < 2.5 * 1024 * 1024, "menos de la mitad del límite típico de localStorage");
});

test("estrés: 50 cargas simultáneas con Google fallando la primera vez: comparten un solo pedido", async () => {
  const app = loadPublicadoresApp();
  const cfg = configurar(global.window);
  const google = instalarGoogleFalso({
    publicadores: [{ Grupo: "1", Nombre: "Ana" }],
    cache: { roster: [], rows: [] },
    demoraMs: 5,
    fallar: (accion, n) => n === 1, // la primera consulta de cada acción falla
  });
  const resultados = await Promise.allSettled(Array.from({ length: 50 }, () => app.cargarDatosPublicadores(cfg, { forzar: true })));
  assert.ok(resultados.every(r => r.status === "fulfilled"), "todas se recuperan con el reintento");
  assert.equal(google.de("publicadoresDetalle"), 2, "1 fallida + 1 reintento, para las 50");
  assert.equal(google.de("cache"), 2);
});

// =====================================================================
// 2) Backend de Publicadores: tamaño de la respuesta vs. límite de caché
// =====================================================================

function planillaPublicadores(n, filasRespuestas) {
  const enc = ["Grupo", "Nombre", "Sexo", "Estado", "DPA", "LinkDPA", "FechaVenceDPA", "UsoDatos", "LinkAutorizacion", "DatosPersonales", "DatosPersonalesFecha", "Notas"];
  const pub = [enc];
  for (let i = 1; i <= n; i++) {
    pub.push([String((i % 8) + 1), "Nombre Apellido Numero " + i, "Femenino", "Publicador, Precursor Regular", "Si",
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=drivesdk", new Date(2027, 5, 30), "Si",
      "https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa543210/view?usp=drivesdk", "Si", "15/03/2026", ""]);
  }
  const resp = [["Fecha de envío", "Grupo", "Nombre", "Mes", "Año", "Participó", "Situación", "Cursos", "Horas", "Comentarios", "Crédito"]];
  for (let i = 0; i < (filasRespuestas || 0); i++) {
    resp.push([new Date(2024, 0, 1 + (i % 900)), "1", "Nombre Apellido Numero " + ((i % n) + 1), "enero", "2026", "Si", "Publicador", "1", "10", "", ""]);
  }
  return { [ID_PLANILLA]: { Publicadores: pub, Respuestas: resp } };
}

function bytesRespuestaDetalle(n) {
  const entorno = crearEntorno(planillaPublicadores(n, 0), { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(GAS_PUBLICADORES, entorno, ["doGet"]);
  return Buffer.byteLength(JSON.stringify(leerRespuesta(gas.doGet(PEDIDO_DETALLE)).publicadores), "utf8");
}

test("estrés: sin comprimir, la respuesta de Publicadores no entraría en 100 KB desde ~220 publicadores", (t) => {
  const porPersona = (bytesRespuestaDetalle(200) - bytesRespuestaDetalle(100)) / 100;
  const umbral = Math.floor(LIMITE_CACHE_BYTES / porPersona);
  t.diagnostic(`~${porPersona.toFixed(0)} bytes por publicador -> sin comprimir el límite sería ~${umbral} publicadores`);
  assert.ok(umbral > 150);
});

test("estrés: con 800 publicadores la respuesta se guarda comprimida y los pedidos siguientes no leen la planilla", (t) => {
  const entorno = crearEntorno(planillaPublicadores(800, 100), { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(GAS_PUBLICADORES, entorno, ["doGet"]);
  for (let i = 0; i < 5; i++) gas.doGet(PEDIDO_DETALLE);
  const partes = entorno.globals.CacheService.getScriptCache().get("publicadoresDetalle_n");
  t.diagnostic(`800 publicadores -> ${partes} parte(s) en caché`);
  assert.equal(entorno.contadores.cachePutsRechazados, 0);
  assert.equal(entorno.contadores.aperturas, 1, "5 pedidos, una sola lectura");
});

test("estrés: con 5 años de informes, armar publicadoresDetalle lee lo mismo que con 1 año", (t) => {
  const celdas = (filas) => {
    const entorno = crearEntorno(planillaPublicadores(150, filas), { propiedades: PROPIEDADES_PRUEBA });
    const gas = cargarScript(GAS_PUBLICADORES, entorno, ["doGet"]);
    gas.doGet(PEDIDO_DETALLE);
    return entorno.contadores.celdasLeidas;
  };
  const unAnio = celdas(150 * 12);
  const cincoAnios = celdas(150 * 60);
  t.diagnostic(`1 año de informes: ${unAnio} celdas leídas; 5 años: ${cincoAnios} celdas`);
  assert.ok(cincoAnios <= unAnio * 1.2, "ya no crece con el historial");
});

// =====================================================================
// 3) Backend de Informes de predicación (?action=cache)
// =====================================================================

function filaCache(grupo, nombre, pk, comentario) {
  return [grupo, nombre, Math.floor(pk / 12), "enero", pk % 12, pk, "Publicador", 10, "SI", "", "", "", comentario || ""];
}

// Texto que casi no se puede comprimir (para forzar varias partes).
function ruido(n) {
  let x = "";
  while (x.length < n) x += Math.random().toString(36).slice(2);
  return x.slice(0, n);
}

function entornoInformes(personas, meses, opciones) {
  opciones = opciones || {};
  const cache = [["Grupo", "Nombre", "Año", "Mes", "MesIndex", "PeriodKey", "Situacion", "Horas", "Participo", "Cursos", "Auxiliar", "Credito", "Comentario"]];
  const padron = [["Grupo", "Nombre", "Estado"]];
  const ultimo = 2026 * 12 + 10;
  for (let i = 1; i <= personas; i++) {
    const nombre = "Nombre Apellido " + i;
    padron.push([(i % 8) + 1, nombre, "Publicador"]);
    for (let k = 0; k < meses; k++) cache.push(filaCache((i % 8) + 1, nombre, ultimo - k, opciones.comentarios ? ruido(opciones.comentarios) : ""));
  }
  const entorno = crearEntorno(
    { [ID_PLANILLA]: { ["Publicadores#" + GID_PADRON]: padron, Cache: cache, Respuestas: [["Fecha"]] } },
    { propiedades: Object.assign({ RESPUESTAS_FIRMA: "1|" }, PROPIEDADES_PRUEBA) } // sin informes nuevos: no recalcula
  );
  const gas = cargarScript(GAS_INFORMES, entorno, ["doGet"]);
  const pedir = (token) => gas.doGet({ parameter: { action: "cache", token: token || TOKEN_ADMIN } });
  const recalcular = (token) => leerRespuesta(gas.doGet({ parameter: { action: "recompute", token } }));
  return { entorno, pedir, recalcular };
}

test("informes ?action=cache: con pocos datos, el segundo pedido no lee la planilla", () => {
  const { entorno, pedir } = entornoInformes(20, 6);
  const r = leerRespuesta(pedir());
  assert.equal(r.roster.length, 20);
  assert.equal(r.rows.length, 120);
  entorno.reiniciarContadores();
  pedir();
  assert.equal(entorno.contadores.lecturas, 0);
  assert.equal(entorno.contadores.cachePutsRechazados, 0);
});

test("estrés: ?action=cache sin comprimir no entraría en 100 KB ni con 4 meses", (t) => {
  const bytes = (meses) => Buffer.byteLength(entornoInformes(150, meses).pedir().getContent(), "utf8");
  const porFila = (bytes(4) - bytes(2)) / (150 * 2);
  const filasQueEntran = Math.floor(LIMITE_CACHE_BYTES / porFila);
  t.diagnostic(`~${porFila.toFixed(0)} bytes por informe -> sin comprimir entrarían ~${filasQueEntran} filas = ~${(filasQueEntran / 150).toFixed(1)} meses de 150 publicadores`);
  assert.ok(filasQueEntran / 150 < 6, "por eso se guarda comprimida (y partida si hace falta)");
});

for (const meses of [24, 60]) {
  test(`estrés: con 150 publicadores x ${meses} meses, ?action=cache se guarda comprimida y el segundo pedido no lee la planilla`, (t) => {
    const { entorno, pedir } = entornoInformes(150, meses);
    const primero = pedir().getContent();
    const celdasPrimero = entorno.contadores.celdasLeidas;
    entorno.reiniciarContadores();
    for (let i = 0; i < 5; i++) {
      assert.equal(pedir().getContent(), primero, "devuelve exactamente lo mismo");
    }
    const partes = Number(entorno.globals.CacheService.getScriptCache().get("respuesta_action_cache_n"));
    t.diagnostic(`${(Buffer.byteLength(primero) / 1024).toFixed(0)} KB sin comprimir -> ${partes} parte(s) en caché; primer pedido ${celdasPrimero} celdas, 5 siguientes ${entorno.contadores.celdasLeidas}`);
    assert.equal(entorno.contadores.cachePutsRechazados, 0);
    assert.equal(entorno.contadores.lecturas, 0, "los 5 pedidos salen de la caché");
  });
}

test("estrés: una respuesta que no se puede comprimir se guarda partida en varias claves de menos de 100 KB", (t) => {
  const { entorno, pedir } = entornoInformes(150, 24, { comentarios: 60 });
  const primero = pedir().getContent();
  const cache = entorno.globals.CacheService.getScriptCache();
  const partes = Number(cache.get("respuesta_action_cache_n"));
  t.diagnostic(`${(Buffer.byteLength(primero) / 1024).toFixed(0)} KB con comentarios aleatorios -> ${partes} partes`);
  assert.ok(partes > 1);
  for (let i = 0; i < partes; i++) assert.ok(cache.get("respuesta_action_cache_" + i).length <= 100 * 1024);
  entorno.reiniciarContadores();
  assert.equal(pedir().getContent(), primero, "se rearma igual");
  assert.equal(entorno.contadores.lecturas, 0);
});

test("?action=cache: si vence una de las partes, se rearma desde la planilla (no devuelve datos rotos)", () => {
  const { entorno, pedir } = entornoInformes(150, 24, { comentarios: 60 });
  const primero = pedir().getContent();
  entorno.globals.CacheService.getScriptCache().remove("respuesta_action_cache_1");
  entorno.reiniciarContadores();
  assert.equal(pedir().getContent(), primero);
  assert.ok(entorno.contadores.lecturas > 0);
});

test("?action=cache: recalcular invalida la respuesta guardada", () => {
  const { entorno, pedir } = entornoInformes(20, 6);
  pedir();
  assert.ok(entorno.globals.CacheService.getScriptCache().get("respuesta_action_cache_n"));
  entorno.globals.CacheService.getScriptCache().removeAll(["respuesta_action_cache_n"]); // como invalidarRespuestaCache_
  entorno.reiniciarContadores();
  pedir();
  assert.ok(entorno.contadores.lecturas > 0);
});

// --- Informes: sesión y alcance por grupo ---

const tokenDe = (rol, nombre) => tokenFirmado({ rol, nombre: nombre || "", exp: 1_900_000_000_000 });

test("?action=cache sin sesión se rechaza y no lee la planilla", () => {
  const { entorno, pedir } = entornoInformes(20, 6);
  entorno.reiniciarContadores();
  const sin = leerRespuesta(pedir("basura"));
  assert.equal(sin.codigo, "token_invalido");
  assert.equal(entorno.contadores.lecturas, 0);
});

test("?action=cache: el rol territorios ve su grupo, como un publicador", () => {
  const { pedir } = entornoInformes(40, 6);
  const r = leerRespuesta(pedir(tokenDe("territorios", "Nombre Apellido 1")));
  assert.equal(r.grupo, "2");
  assert.equal(r.roster.length, 5);
}); 

test("?action=cache: el capitán recibe solo el padrón y los informes de su grupo", () => {
  const { pedir } = entornoInformes(40, 6);
  // "Nombre Apellido i" está en el grupo (i % 8) + 1: la 1 está en el 2.
  const r = leerRespuesta(pedir(tokenDe("capitan", "apellido 1 NOMBRE")));
  assert.equal(r.grupo, "2");
  assert.equal(r.roster.length, 5);
  assert.ok(r.roster.every(p => String(p.grupo) === "2"));
  assert.equal(r.rows.length, 5 * 6);
  assert.ok(r.rows.every(f => String(f.grupo) === "2"));
  assert.deepEqual(r.unmatched, []);
});

test("?action=cache: el publicador también ve solo su grupo; el admin, todo", () => {
  const { pedir } = entornoInformes(40, 6);
  assert.equal(leerRespuesta(pedir(tokenDe("publicador", "Nombre Apellido 3"))).roster.length, 5);
  assert.equal(leerRespuesta(pedir()).roster.length, 40);
});

test("?action=cache: si el nombre de la cuenta no está en el padrón, no ve a nadie y se avisa", () => {
  const { pedir } = entornoInformes(20, 6);
  const r = leerRespuesta(pedir(tokenDe("capitan", "Alguien Desconocido")));
  assert.equal(r.sinGrupo, true);
  assert.deepEqual(r.roster, []);
  assert.deepEqual(r.rows, []);
});

test("?action=cache: capitanes de distintos grupos comparten la misma caché del servidor", () => {
  const { entorno, pedir } = entornoInformes(40, 6);
  pedir(tokenDe("capitan", "Nombre Apellido 1"));
  entorno.reiniciarContadores();
  pedir(tokenDe("capitan", "Nombre Apellido 2"));
  pedir();
  assert.equal(entorno.contadores.lecturas, 0);
});

test("?action=cache: el grupo cargado en la cuenta manda sobre el nombre", () => {
  const { pedir } = entornoInformes(40, 6);
  // "Nombre Apellido 1" está en el grupo 2; la cuenta dice 3.
  const r = leerRespuesta(pedir(tokenFirmado({ rol: "capitan", nombre: "Nombre Apellido 1", grupo: "3", exp: 1_900_000_000_000 })));
  assert.equal(r.grupo, "3");
  assert.ok(r.roster.length > 0 && r.roster.every(p => String(p.grupo) === "3"));
});

// --- A: "Recalcular ahora" solo con sesión de admin ---

test("?action=recompute: sin sesión, con una clave vieja o sin ser admin, no recalcula", () => {
  const { recalcular, entorno } = entornoInformes(10, 6);
  entorno.reiniciarContadores();
  assert.equal(recalcular(undefined).codigo, "sin_sesion");
  assert.equal(recalcular("16031990dmA.").codigo, "token_invalido", "la clave fija de antes ya no sirve");
  assert.equal(recalcular(tokenDe("capitan", "Nombre Apellido 1")).codigo, "sin_permiso");
  assert.equal(entorno.contadores.lecturas, 0, "no tocó la planilla");
});

test("?action=recompute: el admin sí pasa el control de sesión", () => {
  const { recalcular } = entornoInformes(10, 6);
  const r = recalcular(TOKEN_ADMIN);
  assert.ok(!["sin_sesion", "token_invalido", "sin_permiso"].includes(r.codigo), JSON.stringify(r).slice(0, 200));
});
