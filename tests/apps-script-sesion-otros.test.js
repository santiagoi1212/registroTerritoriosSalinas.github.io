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

test("Territorios: el rol territorios borra registros y asigna personales; el capitán no", () => {
  const { post, registro } = territorios();
  const asignar = (rol, op) => post({ op, territorio: "1", persona: "Alguien", manzanas: ["T1-1"], todas: ["T1-1", "T1-2"], token: token(rol) });
  assert.equal(asignar("capitan", "personal_asignar").error, "No autorizado");
  const r = asignar("territorios", "personal_asignar");
  assert.equal(r.ok, true, r.error);
  assert.ok(r.personales.some(p => p.persona === "Alguien"));
  assert.equal(asignar("territorios", "personal_quitar").ok, true);
  assert.equal(post({ op: "delete_last", id: "T1-1", token: token("territorios") }).deleted, true);
  assert.equal(registro().length, 1);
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
  const gas = cargarScript(path.join(RAIZ, "google-apps-script-traslado.js"), entorno, ["doGet", "doPost", "ANOTARSE_REQUIERE_SESION", "MODIFICAR_REQUIERE_SESION"]);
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

test("Traslado público: sin sesión se puede modificar y borrar (pedido del 07/12/2026)", () => {
  const { gas, post, lista } = traslado();
  assert.equal(gas.MODIFICAR_REQUIERE_SESION, false);
  post(Object.assign({ action: "add" }, PEDIDO));
  assert.equal(post({ action: "update", id: "p1", nombre: "Ana María" }).ok, true);
  assert.equal(lista()[0].nombre, "Ana María");
  assert.equal(post({ action: "delete", id: "p1" }).ok, true);
  assert.equal(lista().length, 0);
});

test("Traslado: guarda celular y evento, y emparejar sin sesión funciona", () => {
  const { post, lista, entorno } = traslado();
  assert.equal(post({ action: "add", id: "p1", tipo: "transporte", nombre: "Ana", grupo: "1", asientos: 2, celular: "099 123 456", evento: "2026-12-13" }).ok, true);
  assert.equal(post({ action: "add", id: "v1", tipo: "vehiculo", nombre: "Beto", grupo: "1", asientos: 3, celular: "098 765 432", evento: "2026-12-13" }).ok, true);
  assert.equal(post({ action: "add", id: "a1", tipo: "asignacion", nombre: "p1|2026-12-13|Ana → Beto", asientos: 2, grupo: "v1" }).ok, true);
  const l = lista();
  assert.deepEqual(l.find(r => r.id === "p1"), Object.assign({}, l.find(r => r.id === "p1"), { celular: "099 123 456", evento: "2026-12-13" }));
  assert.equal(l.find(r => r.id === "v1").celular, "098 765 432");
  assert.equal(l.find(r => r.id === "a1").nombre, "p1|2026-12-13|Ana → Beto");
  assert.deepEqual(entorno.planillas.traslado.hoja("Pedidos")._datos[0].slice(5), ["Celular", "Evento"]);
  // Borrar el pedido borra también su emparejamiento.
  assert.equal(post({ action: "delete", id: "p1" }).borradas, 2);
});

test("Traslado: una pestaña vieja (sin Celular ni Evento) se completa sola y lo viejo queda sin evento", () => {
  const entorno = crearEntorno({ traslado: {
    Pedidos: [["ID", "Nombre", "Grupo", "Asientos que necesita", "Registrado"], ["viejo", "Carla", "2", 1, new Date(2026, 9, 1)]],
    Ofrecimientos: [], Asignaciones: [],
  } }, { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(path.join(RAIZ, "google-apps-script-traslado.js"), entorno, ["doGet", "doPost"]);
  const viejo = leerRespuesta(gas.doGet()).find(r => r.id === "viejo");
  assert.equal(viejo.evento, "", "no aparece en el evento nuevo");
  leerRespuesta(gas.doPost({ postData: { contents: JSON.stringify({ action: "add", id: "n1", tipo: "transporte", nombre: "Dani", asientos: 1, celular: "091222333", evento: "2026-12-13" }) } }));
  const h = entorno.planillas.traslado.hoja("Pedidos")._datos;
  assert.deepEqual(h[0], ["ID", "Nombre", "Grupo", "Asientos que necesita", "Registrado", "Celular", "Evento"]);
  assert.deepEqual(h[2].slice(5), ["091222333", "2026-12-13"]);
});

test("Traslado: celular demasiado corto o asientos de más se rechazan", () => {
  const { post, lista } = traslado();
  assert.match(post({ action: "add", id: "x", tipo: "transporte", nombre: "Ana", asientos: 1, celular: "123" }).error, /Celular/);
  assert.match(post({ action: "add", id: "y", tipo: "vehiculo", nombre: "Ana", asientos: 99, celular: "099123456" }).error, /asientos/);
  assert.equal(lista().length, 0);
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
