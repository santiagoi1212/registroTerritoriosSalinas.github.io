// S3: los backends de Territorios (mapa) y Traslado piden la misma sesión
// firmada que Publicadores, corriendo sobre el Apps Script simulado.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");
const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");

const RAIZ = path.join(__dirname, "..");
const ID_TERRITORIOS = "1Ol0BrnbMsrA4GR26XO-53y11zhe0ios7fvjGVN9rI5Y";
const UNA_HORA = 3600 * 1000;

// El reloj del Apps Script simulado no es el real: el vencimiento se arma
// con el Date.now() del entorno donde se va a verificar.
let relojEntorno = () => Date.now();
function token(rol, opciones) {
  opciones = opciones || {};
  return tokenFirmado({ usuario: opciones.usuario || "persona", rol, exp: relojEntorno() + (opciones.venceEn === undefined ? UNA_HORA : opciones.venceEn) });
}

// --- Territorios ---

const ENCABEZADO_REGISTRO = ["Capitán", "ID", "Fecha", "Momento del día", "Finalizado", "Observación"];

function territorios(propiedades) {
  const entorno = crearEntorno({
    [ID_TERRITORIOS]: {
      Registro: [ENCABEZADO_REGISTRO, ["Cap", "T1-1", "01/01/2026", "Mañana", "Si", ""]],
    },
  }, { propiedades: propiedades || PROPIEDADES_PRUEBA });
  relojEntorno = () => entorno.globals.Date.now();
  const gas = cargarScript(path.join(RAIZ, "google-apps-script-territorios.js"), entorno, ["doGet", "doPost"]);
  const registro = () => entorno.planillas[ID_TERRITORIOS].hoja("Registro")._datos;
  const post = (obj) => leerRespuesta(gas.doPost({ parameter: { payload: JSON.stringify(obj) } }));
  const getPayload = (obj, extra) => gas.doGet({ parameter: Object.assign({ payload: JSON.stringify(obj) }, extra || {}) });
  return { entorno, gas, registro, post, getPayload };
}

const MANZANA = { id: "T1-2", capitan: "Cap", fecha: "2026-12-01", turno: "Mañana", finalizado: "Si" };

test("S3 Territorios: registrar una manzana sin sesión se rechaza y no escribe", () => {
  const { post, registro, entorno } = territorios();
  const antes = entorno.contadores.escrituras;
  for (const t of [undefined, "basura", token("publicador", { venceEn: -1 })]) {
    const r = post(Object.assign({}, MANZANA, { token: t }));
    assert.equal(r.ok, false);
    assert.ok(["sin_sesion", "token_invalido", "sesion_vencida"].includes(r.codigo), r.codigo);
  }
  assert.equal(registro().length, 2);
  assert.equal(entorno.contadores.escrituras, antes);
});

test("S3 Territorios: registrar por GET (fallback del mapa) también pide sesión, con o sin JSONP", () => {
  const { getPayload, registro } = territorios();
  assert.equal(leerRespuesta(getPayload(MANZANA)).codigo, "sin_sesion");
  const jsonp = getPayload(MANZANA, { callback: "cb" }).getContent();
  assert.match(jsonp, /^cb\(.*"sin_sesion".*\)$/);
  assert.equal(registro().length, 2);
});

test("S3 Territorios: con sesión cualquier usuario registra manzanas", () => {
  const { post, registro } = territorios();
  const r = post(Object.assign({}, MANZANA, { token: token("publicador") }));
  assert.equal(r.ok, true, r.error);
  assert.equal(registro().length, 3);
  const v = post({ op: "registrar_varios", ids: ["T1-3", "T1-4"], capitan: "Cap", fecha: "2026-12-01", finalizado: "Si", token: token("capitan") });
  assert.equal(v.ok, true, v.error);
  assert.equal(registro().length, 5);
});

test("S3 Territorios: borrar exige admin según el token, no según user/role del pedido", () => {
  const { post, registro } = territorios();
  // Antes alcanzaba con mandar role:"admin" desde el navegador.
  const falso = post({ op: "delete_last", id: "T1-1", user: "sinchausti", role: "admin", token: token("publicador") });
  assert.equal(falso.ok, false);
  assert.equal(falso.error, "No autorizado");
  assert.equal(registro().length, 2, "no se borró");

  assert.equal(post({ op: "delete_last", id: "T1-1", token: token("capitan") }).error, "No autorizado");
  const ok = post({ op: "delete_last", id: "T1-1", token: token("admin") });
  assert.equal(ok.ok, true, ok.error);
  assert.equal(registro().length, 1);
});

test("S3 Territorios: asignar personales exige admin según el token", () => {
  const { post } = territorios();
  const r = post({ op: "personal_asignar", territorio: "1", persona: "Alguien", todas: true, user: "sinchausti", role: "admin", token: token("publicador") });
  assert.equal(r.error, "No autorizado");
});

test("S3 Territorios: leer el mapa (stats) sigue abierto", () => {
  const { gas } = territorios();
  const r = leerRespuesta(gas.doGet({ parameter: { read: "stats_rt" } }));
  assert.equal(r.ok, true, r.error);
});

test("S3 Territorios: sin TOKEN_SECRET se rechaza toda escritura", () => {
  const { post, registro } = territorios({});
  assert.equal(post(Object.assign({}, MANZANA, { token: token("admin") })).codigo, "sin_secreto");
  assert.equal(registro().length, 2);
});

// --- Traslado ---

function traslado(propiedades) {
  const entorno = crearEntorno({ "traslado": { Pedidos: [], Ofrecimientos: [], Asignaciones: [] } }, { propiedades: propiedades || PROPIEDADES_PRUEBA });
  relojEntorno = () => entorno.globals.Date.now();
  const gas = cargarScript(path.join(RAIZ, "google-apps-script-traslado.js"), entorno, ["doGet", "doPost", "ANOTARSE_REQUIERE_SESION"]);
  const post = (obj) => leerRespuesta(gas.doPost({ postData: { contents: JSON.stringify(obj) } }));
  const lista = () => leerRespuesta(gas.doGet());
  return { entorno, gas, post, lista };
}

const PEDIDO = { id: "p1", tipo: "transporte", nombre: "Ana", grupo: "1", asientos: 2 };

test("S3 Traslado: anotarse sigue abierto (el link se comparte sin login)", () => {
  const { gas, post, lista } = traslado();
  assert.equal(gas.ANOTARSE_REQUIERE_SESION, false);
  const r = post(Object.assign({ action: "add" }, PEDIDO));
  assert.equal(r.ok, true, r.error);
  assert.equal(lista().length, 1);
});

test("S3 Traslado: borrar y modificar sin sesión se rechazan y no tocan nada", () => {
  const { post, lista } = traslado();
  post(Object.assign({ action: "add" }, PEDIDO));
  assert.equal(post({ action: "delete", id: "p1" }).codigo, "sin_sesion");
  assert.equal(post({ action: "update", id: "p1", nombre: "Otro" }).codigo, "sin_sesion");
  assert.equal(post({ action: "delete", id: "p1", token: token("publicador", { venceEn: -1 }) }).codigo, "sesion_vencida");
  const l = lista();
  assert.equal(l.length, 1);
  assert.equal(l[0].nombre, "Ana");
});

test("S3 Traslado: con sesión se puede modificar y borrar", () => {
  const { post, lista } = traslado();
  post(Object.assign({ action: "add" }, PEDIDO));
  assert.equal(post({ action: "update", id: "p1", nombre: "Ana María", token: token("publicador") }).ok, true);
  assert.equal(lista()[0].nombre, "Ana María");
  assert.equal(post({ action: "delete", id: "p1", token: token("publicador") }).ok, true);
  assert.equal(lista().length, 0);
});

test("S3 Traslado: sin TOKEN_SECRET no se puede borrar (no queda abierto por olvido)", () => {
  const { post, lista } = traslado({});
  post(Object.assign({ action: "add" }, PEDIDO));
  assert.equal(post({ action: "delete", id: "p1", token: token("admin") }).codigo, "sin_secreto");
  assert.equal(lista().length, 1);
});

// --- D: el registro de respaldo del mapa (GET con callback = JSONP) ---

test("Territorios: registrar por GET con callback responde JSONP que el mapa puede leer", () => {
  const { getPayload, registro } = territorios();
  const salida = getPayload(Object.assign({}, MANZANA, { token: token("publicador") }), { callback: "cb_abc123" }).getContent();
  const m = salida.match(/^cb_abc123\((.*)\)$/);
  assert.ok(m, salida);
  assert.equal(JSON.parse(m[1]).ok, true);
  assert.equal(registro().length, 3);
});

test("Territorios: un error con callback también vuelve como JSONP", () => {
  const { getPayload } = territorios();
  const salida = getPayload({ op: "delete_last", id: "T1-1" }, { callback: "cb_x" }).getContent();
  assert.match(salida, /^cb_x\(.*"ok":false.*\)$/);
});

test("Territorios: un callback que no es un nombre de función se ignora (JSON plano)", () => {
  const { gas } = territorios();
  const salida = gas.doGet({ parameter: { read: "stats_rt", callback: "alert(1);x" } }).getContent();
  assert.doesNotThrow(() => JSON.parse(salida));
});
