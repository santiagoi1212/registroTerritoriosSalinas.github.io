// Tests del cálculo de Informes de predicación (informes-predicacion/apps-script/Code.gs)
// sobre el Apps Script simulado: cómo se emparejan los nombres de los
// formularios con el padrón, cómo se clasifica la situación y qué deja
// recomputeCache() en las pestañas "Cache" e "Historico".
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");
const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");

const GAS_INFORMES = path.join(__dirname, "..", "informes-predicacion", "apps-script", "Code.gs");
const ID_PLANILLA = "10iAtM2jSdqSOZ6ot0u-OILEm58BrO9dbnK_Lp4ks3qk";
const GID_PADRON = "1214544104";
const AHORA = 1_800_000_000_000;
const FUNCIONES = [
  "doGet", "recomputeCache", "normalize_", "titleCase_", "monthIndex_", "classifySituacion_",
  "auxiliarHoras_", "levenshtein_", "fuzzyThreshold_", "matchRosterName_", "parseRosterMatrix_",
  "sumarHorasYCredito_", "esDescartado_",
];

const ENC_RESPUESTAS = ["Fecha de envío", "Número de grupo", "Nombre y Apellido", "Mes", "Año", "Participó",
  "Situación", "Cursos", "Horas", "Comentarios", "Horas de crédito"];

// Fila de "Respuestas": [fecha, grupo, nombre, mes, año, participó, situación, cursos, horas, comentarios, crédito]
const informe = (nombre, mes, anio, opciones) => {
  const o = Object.assign({ participo: "Si", situacion: "Publicador", cursos: "", horas: "", comentarios: "", credito: "", fecha: new Date(2026, 0, 1) }, opciones);
  return [o.fecha, "1", nombre, mes, String(anio), o.participo, o.situacion, o.cursos, o.horas, o.comentarios, o.credito];
};

function preparar(opciones) {
  opciones = opciones || {};
  const padron = opciones.padron || [
    ["Grupo", "Nombre", "Estado", "Otros nombres"],
    [1, "Teresa Zulueta De Cabrera", "Publicador", ""],
    [1, "Carlos Esteban Fernández Zamora", "Precursor Regular", ""],
    [2, "Edith Armstrong", "Publicador", ""],
    [2, "Gabriela Maciera", "Publicador", ""],
    [3, "Martha De Fernandez", "Publicador", "Martha Bórtoli; Bórtoli, Martha"],
    [3, "Emma Gerschuni - menor", "Publicador", ""],
    [4, "No publicadora", "", ""],
  ];
  const hojas = { ["Publicadores#" + GID_PADRON]: padron, Respuestas: [ENC_RESPUESTAS].concat(opciones.respuestas || []) };
  if (opciones.historico) hojas.Historico = opciones.historico;
  const entorno = crearEntorno({ [ID_PLANILLA]: hojas }, { propiedades: Object.assign({}, PROPIEDADES_PRUEBA), ahora: AHORA });
  const gas = cargarScript(GAS_INFORMES, entorno, FUNCIONES);
  const hoja = (n) => entorno.planillas[ID_PLANILLA].hoja(n);
  // Filas de "Cache" como objetos {nombre, periodKey, ...} (sin encabezado ni filas vacías).
  const cache = () => hoja("Cache")._datos.slice(1).filter(f => f[1]).map(f => ({
    grupo: f[0], nombre: f[1], anio: f[2], mes: f[3], periodKey: f[5], situacion: f[6],
    horas: f[7], participo: f[8], cursos: f[9], auxiliar: f[10], credito: f[11], comentario: f[12],
  }));
  return { entorno, gas, hoja, cache };
}

// --- Texto ---

test("normalize_: sin tildes, minúsculas, espacios colapsados y letras 'de fantasía' convertidas", () => {
  const { gas } = preparar();
  assert.equal(gas.normalize_("  José   MARÍA  "), "jose maria");
  assert.equal(gas.normalize_("Ｊｕａｎ"), "juan", "ancho completo");
  assert.equal(gas.normalize_("𝑨𝒏𝒂𝒉𝒊"), "anahi", "letras matemáticas copiadas de redes");
  assert.equal(gas.normalize_(null), "");
});

test("monthIndex_: meses en español con o sin tilde/mayúscula, y 'setiembre'", () => {
  const { gas } = preparar();
  assert.equal(gas.monthIndex_("Enero"), 0);
  assert.equal(gas.monthIndex_("SEPTIEMBRE"), 8);
  assert.equal(gas.monthIndex_("setiembre"), 8);
  assert.equal(gas.monthIndex_("diciembre"), 11);
  assert.equal(gas.monthIndex_("sept"), -1);
});

test("classifySituacion_: agrupa las variantes en los 4 buckets (y 'Otro')", () => {
  const { gas } = preparar();
  assert.equal(gas.classifySituacion_("Precursor Auxiliar 30 horas"), "Precursor Auxiliar");
  assert.equal(gas.classifySituacion_("precursor auxiliar 15hs"), "Precursor Auxiliar");
  assert.equal(gas.classifySituacion_("Precursor Regular"), "Precursor Regular");
  assert.equal(gas.classifySituacion_("Precursor Especial"), "Precursor Especial");
  assert.equal(gas.classifySituacion_("Publicador"), "Publicador");
  assert.equal(gas.classifySituacion_("Otra cosa"), "Otro");
  assert.equal(gas.classifySituacion_(""), null);
});

test("auxiliarHoras_: 15 o 30 solo si es auxiliar", () => {
  const { gas } = preparar();
  assert.equal(gas.auxiliarHoras_("Precursor Auxiliar 15 horas"), 15);
  assert.equal(gas.auxiliarHoras_("Precursor auxiliar (30hs)"), 30);
  assert.equal(gas.auxiliarHoras_("Precursor Auxiliar"), null);
  assert.equal(gas.auxiliarHoras_("Precursor Regular 30"), null);
  assert.equal(gas.auxiliarHoras_("Precursor Auxiliar 150"), null, "150 no es 15");
});

test("sumarHorasYCredito_: suma horas y crédito, acepta coma decimal y campos vacíos", () => {
  const { gas } = preparar();
  assert.equal(gas.sumarHorasYCredito_("10", "5"), 15);
  assert.equal(gas.sumarHorasYCredito_("7,5", ""), 7.5);
  assert.equal(gas.sumarHorasYCredito_("", "3"), 3);
  assert.ok(Number.isNaN(gas.sumarHorasYCredito_("", "")));
});

test("levenshtein_ y fuzzyThreshold_: distancia de edición y umbral acotado de 1 a 4", () => {
  const { gas } = preparar();
  assert.equal(gas.levenshtein_("armstrong", "amstrong"), 1);
  assert.equal(gas.levenshtein_("", "abc"), 3);
  assert.equal(gas.levenshtein_("igual", "igual"), 0);
  assert.equal(gas.fuzzyThreshold_(2), 1);
  assert.equal(gas.fuzzyThreshold_(100), 4);
});

// --- Padrón ---

test("parseRosterMatrix_: saltea 'No publicadora', usa el nombre antes del guion y guarda los alias", () => {
  const { gas } = preparar();
  const roster = gas.parseRosterMatrix_([
    ["Grupo", "Nombre", "Estado", "Otros nombres"],
    [3, "Emma Gerschuni - menor", "Publicador", ""],
    [4, "No publicadora", "", ""],
    ["", "Sin Grupo", "", ""],
    [3, "Martha De Fernandez", "", "Martha Bórtoli; Bórtoli, Martha"],
    [3, "Martha De Fernandez", "", ""],
  ]);
  assert.equal(roster.length, 2, "sin placeholder, sin fila sin grupo, sin duplicado exacto");
  assert.equal(roster[0].normName, "emma gerschuni");
  assert.equal(roster[0].canonical, "Emma Gerschuni - Menor", "se muestra completo, en Title Case");
  assert.deepEqual(roster[1].aliasNorms, ["martha bortoli", "bortoli, martha"]);
});

// --- Emparejar nombres con el padrón ---

function matchear(nombre) {
  const { gas } = preparar();
  const roster = gas.parseRosterMatrix_([
    ["Grupo", "Nombre", "Otros nombres"],
    [1, "Teresa Zulueta De Cabrera", ""],
    [1, "Carlos Esteban Fernández Zamora", ""],
    [2, "Edith Armstrong", ""],
    [2, "Gabriela Maciera", ""],
    [3, "Martha De Fernandez", "Martha Bórtoli"],
    [4, "Juan Pérez", ""],
    [4, "Juan Carlos Pérez", ""],
  ]);
  const m = gas.matchRosterName_(gas.normalize_(nombre), roster);
  return m ? m.canonical : null;
}

test("matchRosterName_: coincidencia exacta ignorando tildes y mayúsculas", () => {
  assert.equal(matchear("edith ARMSTRONG"), "Edith Armstrong");
  assert.equal(matchear("Carlos Esteban Fernandez Zamora"), "Carlos Esteban Fernández Zamora");
});

test("matchRosterName_: por alias de 'Otros nombres'", () => {
  assert.equal(matchear("Martha Bortoli"), "Martha De Fernandez");
});

test("matchRosterName_: nombre acortado cuando hay un único candidato", () => {
  assert.equal(matchear("Teresa Zulueta"), "Teresa Zulueta De Cabrera");
  assert.equal(matchear("Carlos Fernandez"), "Carlos Esteban Fernández Zamora");
});

test("matchRosterName_: nombre acortado con DOS candidatos posibles no arriesga (sale por tipeo o nada)", () => {
  // "Juan Pérez" existe tal cual; "Juan Perez" exacto gana. Pero un nombre
  // de un solo token que esté en los dos no tiene que elegir al azar.
  assert.equal(matchear("Juan Perez"), "Juan Pérez");
  assert.equal(matchear("Juan"), null);
});

test("matchRosterName_: errores de tipeo chicos cruzan", () => {
  assert.equal(matchear("Edith Amstrong"), "Edith Armstrong");
  assert.equal(matchear("Edhit Armstrong"), "Edith Armstrong");
});

test("matchRosterName_: mismo nombre de pila con otro apellido NO cruza", () => {
  assert.equal(matchear("Gabriela Acha"), null);
  assert.equal(matchear("Persona Que No Existe"), null);
});

// --- recomputeCache de punta a punta ---

test("recomputeCache: arma Cache con el grupo y el nombre del padrón, y avisa los que no cruzan", () => {
  const { gas, cache } = preparar({
    respuestas: [
      informe("teresa zulueta", "Marzo", 2026, { horas: "10" }),
      informe("Edith Amstrong", "marzo", 2026, { participo: "No" }),
      informe("Fulano Desconocido", "marzo", 2026),
    ],
  });
  const meta = gas.recomputeCache();
  const filas = cache();
  assert.equal(filas.length, 2);
  const teresa = filas.find(f => f.nombre === "Teresa Zulueta De Cabrera");
  assert.equal(teresa.grupo, 1);
  assert.equal(teresa.periodKey, 2026 * 12 + 2);
  assert.equal(teresa.mes, "Marzo");
  assert.equal(teresa.horas, 10);
  assert.equal(teresa.participo, "SI");
  assert.equal(filas.find(f => f.nombre === "Edith Armstrong").participo, "NO");
  assert.deepEqual(meta.unmatched, ["Fulano Desconocido"]);
  assert.equal(meta.sheetStatus[0].ok, true);
});

test("recomputeCache: dos informes del mismo mes de la misma persona -> gana el más reciente", () => {
  const { gas, cache } = preparar({
    respuestas: [
      informe("Edith Armstrong", "abril", 2026, { horas: "5", fecha: new Date(2026, 4, 1) }),
      informe("Edith Armstrong", "abril", 2026, { horas: "12", fecha: new Date(2026, 4, 3) }),
      informe("Edith Armstrong", "abril", 2026, { horas: "8", fecha: new Date(2026, 4, 2) }),
    ],
  });
  gas.recomputeCache();
  const filas = cache();
  assert.equal(filas.length, 1);
  assert.equal(filas[0].horas, 12);
});

test("recomputeCache: horas de crédito se suman a las horas, y el comentario solo se guarda con crédito", () => {
  const { gas, cache } = preparar({
    respuestas: [
      informe("Carlos Fernandez", "mayo", 2026, { situacion: "Precursor Regular", horas: "40", credito: "10", comentarios: "Construcción" }),
      informe("Edith Armstrong", "mayo", 2026, { horas: "3", comentarios: "algo personal" }),
    ],
  });
  gas.recomputeCache();
  const carlos = cache().find(f => f.nombre.startsWith("Carlos"));
  assert.equal(carlos.horas, 50);
  assert.equal(carlos.credito, 10);
  assert.equal(carlos.comentario, "Construcción");
  assert.equal(carlos.situacion, "Precursor Regular");
  assert.equal(cache().find(f => f.nombre === "Edith Armstrong").comentario, "", "sin crédito no se guarda el comentario");
});

test("recomputeCache: los nombres descartados no se cuentan ni aparecen como 'sin coincidencia'", () => {
  const { gas, cache } = preparar({ respuestas: [informe("Leonardo Hernández", "junio", 2026), informe("Participé", "junio", 2026)] });
  const meta = gas.recomputeCache();
  assert.equal(cache().length, 0);
  assert.deepEqual(meta.unmatched, []);
});

test("recomputeCache: el Histórico rellena meses que Respuestas no tiene, y Respuestas pisa al Histórico", () => {
  const enc = ["Grupo", "Nombre", "Año", "Mes", "MesIndex", "PeriodKey", "Situacion", "Horas", "Participo", "Cursos", "Auxiliar", "Credito", "Comentario"];
  const pk = (a, m) => a * 12 + m;
  const { gas, cache, hoja } = preparar({
    historico: [
      enc,
      [2, "Edith Armstrong", 2025, "Enero", 0, pk(2025, 0), "Publicador", 4, "SI", "", "", "", ""],
      [2, "Edith Armstrong", 2026, "Marzo", 2, pk(2026, 2), "Publicador", 1, "SI", "", "", "", ""],
    ],
    respuestas: [informe("Edith Armstrong", "marzo", 2026, { horas: "9" })],
  });
  gas.recomputeCache();
  const filas = cache().filter(f => f.nombre === "Edith Armstrong").sort((a, b) => a.periodKey - b.periodKey);
  assert.equal(filas.length, 2);
  assert.equal(filas[0].horas, 4, "enero 2025 viene del Histórico");
  assert.equal(filas[1].horas, 9, "marzo 2026: Respuestas pisa al Histórico");
  const historico = hoja("Historico")._datos.slice(1).filter(f => f[1]);
  assert.equal(historico.length, 2, "el Histórico queda igual que la Cache");
});

test("recomputeCache: si falta la pestaña Respuestas, lo avisa en sheetStatus y no rompe", () => {
  const { gas, entorno } = preparar();
  const planilla = entorno.planillas[ID_PLANILLA];
  planilla.getSheets().splice(planilla.getSheets().findIndex(h => h.getName() === "Respuestas"), 1);
  const meta = gas.recomputeCache();
  assert.equal(meta.sheetStatus[0].ok, false);
  assert.match(meta.sheetStatus[0].error, /Respuestas/);
});

test("recomputeCache: una corrida con menos filas que la anterior no deja filas viejas en Cache", () => {
  const { gas, cache, hoja } = preparar({
    respuestas: [informe("Edith Armstrong", "enero", 2026), informe("Edith Armstrong", "febrero", 2026), informe("Teresa Zulueta", "enero", 2026)],
  });
  gas.recomputeCache();
  assert.equal(cache().length, 3);
  // Se borran las respuestas y el histórico (un mes cargado por error).
  hoja("Respuestas")._datos.splice(1);
  hoja("Historico")._datos.splice(1);
  gas.recomputeCache();
  assert.equal(cache().length, 0);
});

test("?action=recompute con sesión de admin recalcula y devuelve el resumen", () => {
  const { gas, cache } = preparar({ respuestas: [informe("Edith Armstrong", "enero", 2026)] });
  const token = tokenFirmado({ rol: "admin", exp: AHORA + 3600 * 1000 });
  const r = leerRespuesta(gas.doGet({ parameter: { action: "recompute", token } }));
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(cache().length, 1);
});
