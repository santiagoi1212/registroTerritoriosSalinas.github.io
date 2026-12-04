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

test("estrés: 50 cargas simultáneas con Google fallando la primera vez: como mucho 2 intentos por carga", async () => {
  const app = loadPublicadoresApp();
  const cfg = configurar(global.window);
  const google = instalarGoogleFalso({
    publicadores: [{ Grupo: "1", Nombre: "Ana" }],
    cache: { roster: [], rows: [] },
    fallar: (accion, n) => n <= 50, // las primeras 50 de cada acción fallan
  });
  const resultados = await Promise.allSettled(Array.from({ length: 50 }, () => app.cargarDatosPublicadores(cfg, { forzar: true })));
  assert.ok(resultados.every(r => r.status === "fulfilled"), "todas se recuperan con el reintento");
  assert.equal(google.de("publicadoresDetalle"), 100, "50 fallidas + 50 reintentos, nunca más");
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

test("estrés: con cuántos publicadores la respuesta deja de entrar en la caché de Google (100 KB)", (t) => {
  const porPersona = (bytesRespuestaDetalle(200) - bytesRespuestaDetalle(100)) / 100;
  const umbral = Math.floor(LIMITE_CACHE_BYTES / porPersona);
  t.diagnostic(`~${porPersona.toFixed(0)} bytes por publicador -> la caché del servidor deja de funcionar desde ~${umbral} publicadores`);
  assert.ok(umbral > 150, "hoy (unos 150 publicadores) tiene que entrar con margen");
});

test("estrés: por encima del límite, cada pedido vuelve a leer la planilla entera", () => {
  const entorno = crearEntorno(planillaPublicadores(800, 100), { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(GAS_PUBLICADORES, entorno, ["doGet"]);
  for (let i = 0; i < 5; i++) gas.doGet(PEDIDO_DETALLE);
  assert.equal(entorno.contadores.cachePutsRechazados, 5, "Google rechaza guardar la respuesta las 5 veces");
  assert.equal(entorno.contadores.aperturas, 10, "5 pedidos x 2 aperturas: no hay ahorro");
});

test("estrés: armar publicadoresDetalle lee TODA la pestaña Respuestas (crece con cada informe)", (t) => {
  const celdas = (filas) => {
    const entorno = crearEntorno(planillaPublicadores(150, filas), { propiedades: PROPIEDADES_PRUEBA });
    const gas = cargarScript(GAS_PUBLICADORES, entorno, ["doGet"]);
    const { ms } = medir(() => gas.doGet(PEDIDO_DETALLE));
    return { celdas: entorno.contadores.celdasLeidas, ms };
  };
  const unAnio = celdas(150 * 12);
  const cincoAnios = celdas(150 * 60);
  t.diagnostic(`1 año de informes: ${unAnio.celdas} celdas leídas; 5 años: ${cincoAnios.celdas} celdas (${cincoAnios.ms.toFixed(0)} ms simulados)`);
  assert.ok(cincoAnios.celdas > 4 * unAnio.celdas, "la lectura crece lineal con el historial (ver docs/MEJORAS.md)");
});

// =====================================================================
// 3) Backend de Informes de predicación (?action=cache)
// =====================================================================

function filaCache(grupo, nombre, pk) {
  return [grupo, nombre, Math.floor(pk / 12), "enero", pk % 12, pk, "Publicador", 10, "SI", "", "", "", ""];
}

function entornoInformes(personas, meses) {
  const cache = [["Grupo", "Nombre", "Año", "Mes", "MesIndex", "PeriodKey", "Situacion", "Horas", "Participo", "Cursos", "Auxiliar", "Credito", "Comentario"]];
  const padron = [["Grupo", "Nombre", "Estado"]];
  const ultimo = 2026 * 12 + 10;
  for (let i = 1; i <= personas; i++) {
    const nombre = "Nombre Apellido " + i;
    padron.push([(i % 8) + 1, nombre, "Publicador"]);
    for (let k = 0; k < meses; k++) cache.push(filaCache((i % 8) + 1, nombre, ultimo - k));
  }
  const entorno = crearEntorno(
    { [ID_PLANILLA]: { ["Publicadores#" + GID_PADRON]: padron, Cache: cache, Respuestas: [["Fecha"]] } },
    { propiedades: { RESPUESTAS_FIRMA: "1|" } } // sin informes nuevos: no recalcula
  );
  const gas = cargarScript(GAS_INFORMES, entorno, ["doGet"]);
  const pedir = () => gas.doGet({ parameter: { action: "cache" } });
  return { entorno, pedir };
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

test("estrés: con cuántos meses de historial ?action=cache deja de entrar en la caché de Google", (t) => {
  const bytes = (meses) => Buffer.byteLength(pedirTexto(150, meses), "utf8");
  function pedirTexto(personas, meses) { return entornoInformes(personas, meses).pedir().getContent(); }
  const porFila = (bytes(4) - bytes(2)) / (150 * 2);
  const filasQueEntran = Math.floor(LIMITE_CACHE_BYTES / porFila);
  t.diagnostic(`~${porFila.toFixed(0)} bytes por informe -> entran ~${filasQueEntran} filas = ~${(filasQueEntran / 150).toFixed(1)} meses de 150 publicadores`);
  assert.ok(filasQueEntran / 150 < 6,
    "HOY: con 150 publicadores ni siquiera 6 meses entran en 100 KB -> la caché de 10 minutos de ?action=cache no se usa nunca (ver docs/MEJORAS.md)");
});

test("estrés: HOY con 150 publicadores x 24 meses, cada ?action=cache relee la pestaña Cache entera", (t) => {
  const { entorno, pedir } = entornoInformes(150, 24);
  for (let i = 0; i < 5; i++) pedir();
  t.diagnostic(`5 pedidos: ${entorno.contadores.celdasLeidas} celdas leídas, ${entorno.contadores.cachePutsRechazados} guardados rechazados por CacheService`);
  assert.equal(entorno.contadores.cachePutsRechazados, 5);
  assert.ok(entorno.contadores.celdasLeidas >= 5 * 150 * 24 * 13);
});
