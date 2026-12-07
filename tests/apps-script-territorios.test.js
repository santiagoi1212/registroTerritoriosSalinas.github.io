// Tests del backend del mapa (google-apps-script-territorios.js) sobre el
// Apps Script simulado: qué se escribe al registrar manzanas, cómo se arman
// los conteos que pinta el mapa, borrar el último registro y los
// territorios personales. (La parte de sesión está en apps-script-sesion-otros.test.js.)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");
const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");

const ARCHIVO = path.join(__dirname, "..", "google-apps-script-territorios.js");
const ID = "1Ol0BrnbMsrA4GR26XO-53y11zhe0ios7fvjGVN9rI5Y";
const ENC = ["Capitán", "ID", "Fecha", "Momento del día", "Finalizado", "Observación"];

function preparar(filas) {
  const entorno = crearEntorno({ [ID]: { Registro: [ENC].concat(filas || []) } }, { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(ARCHIVO, entorno, ["doGet", "doPost", "canonId_", "parsearFecha_", "limpiarComentario_"]);
  const exp = entorno.globals.Date.now() + 3600 * 1000;
  const tokens = {
    publicador: tokenFirmado({ usuario: "ana", rol: "publicador", exp }),
    admin: tokenFirmado({ usuario: "admin1", rol: "admin", exp }),
  };
  const post = (obj, quien) => leerRespuesta(gas.doPost({ parameter: { payload: JSON.stringify(Object.assign({ token: tokens[quien || "publicador"] }, obj)) } }));
  const get = (p) => leerRespuesta(gas.doGet({ parameter: p }));
  const registro = () => entorno.planillas[ID].hoja("Registro")._datos.slice(1).filter(f => f.some(x => x !== "" && x != null));
  return { entorno, gas, post, get, registro };
}

test("canonId_: normaliza espacios alrededor de guiones y barras", () => {
  const { gas } = preparar();
  assert.equal(gas.canonId_("  304 - A "), "304-A");
  assert.equal(gas.canonId_("T1 |  M2"), "T1|M2");
  assert.equal(gas.canonId_(null), "");
});

test("parsearFecha_: 'aaaa-mm-dd' del date picker es la fecha local, no el día anterior", () => {
  const { gas } = preparar();
  const d = gas.parsearFecha_("2026-09-26");
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 8);
  assert.equal(d.getDate(), 26);
  const e = gas.parsearFecha_("05/12/2026");
  assert.equal(e.getDate(), 5);
  assert.equal(e.getMonth(), 11);
  assert.equal(gas.parsearFecha_("cualquier cosa"), null);
});

test("limpiarComentario_: saca el sufijo viejo ' | Manzana: X'", () => {
  const { gas } = preparar();
  assert.equal(gas.limpiarComentario_("Nadie en casa | Manzana: 12"), "Nadie en casa");
  assert.equal(gas.limpiarComentario_("  Ok  "), "Ok");
});

test("registrar: escribe arriba de todo (fila 2) y devuelve la cantidad con el registro nuevo", () => {
  const { post, registro } = preparar([["Cap", "T1-1", new Date(2026, 0, 1), "Mañana", "Si", ""]]);
  const r = post({ id: " T1 - 1 ", capitan: "  Juan ", fecha: "2026-12-01", turno: "Tarde", finalizado: "No", comentario: "Volver | Manzana: 1" });
  assert.equal(r.ok, true);
  assert.equal(r.cantidad, 2);
  const [nueva] = registro();
  assert.equal(nueva[0], "Juan");
  assert.equal(nueva[1], "T1-1");
  assert.equal(nueva[2].getDate(), 1);
  assert.equal(nueva[3], "Tarde");
  assert.equal(nueva[4], "No");
  assert.equal(nueva[5], "Volver");
});

test("registrar: sin turno queda 'Tarde'; sin fecha, la de hoy", () => {
  const { post, registro, entorno } = preparar();
  post({ id: "T2-1", capitan: "Juan", finalizado: "Si" });
  const [f] = registro();
  assert.equal(f[3], "Tarde");
  assert.equal(f[2].getTime(), entorno.globals.Date.now());
});

test("registrar: un pedido sin manzana (id vacío) no deja una fila sin ID", () => {
  const { post, registro } = preparar();
  const r = post({ id: "  ", capitan: "Juan", finalizado: "Si" });
  assert.equal(r.ok, false);
  assert.equal(registro().length, 0);
});

test("registrar por GET (respaldo del mapa) sin manzana tampoco escribe", () => {
  const { gas, registro, entorno } = preparar();
  const exp = entorno.globals.Date.now() + 3600 * 1000;
  const payload = JSON.stringify({ id: "", capitan: "Juan", token: tokenFirmado({ usuario: "ana", rol: "publicador", exp }) });
  const salida = gas.doGet({ parameter: { payload, callback: "cb" } }).getContent();
  assert.match(salida, /^cb\(\{"ok":false/);
  assert.equal(registro().length, 0);
});

test("registrar_varios: todas las manzanas de una, con 'Si' por defecto", () => {
  const { post, registro } = preparar();
  const r = post({ op: "registrar_varios", ids: ["T3-1", "T3-2", " T3 - 3 ", ""], capitan: "Ana", fecha: "2026-12-02" });
  assert.equal(r.ok, true);
  assert.equal(r.registrados, 3);
  assert.deepEqual(registro().map(f => [f[1], f[4]]), [["T3-1", "Si"], ["T3-2", "Si"], ["T3-3", "Si"]]);
  assert.equal(post({ op: "registrar_varios", ids: [] }).ok, false);
  assert.equal(post({ op: "registrar_varios", ids: Array.from({ length: 301 }, (_, i) => "X-" + i) }).ok, false);
});

test("stats: por manzana, cuántas veces se hizo y los datos del ÚLTIMO registro", () => {
  const { get } = preparar([
    ["Juan", "T1-1", new Date(2026, 10, 20), "Tarde", "No", "Volver"],
    ["Ana", "T1-1", new Date(2026, 5, 1), "Mañana", "Si", ""],
    ["Ana", "T1-2", "01/03/2026", "Mañana", "Si", ""],
  ]);
  const r = get({ read: "stats_rt" });
  const t11 = r.items.find(i => i.id === "T1-1");
  assert.equal(t11.cantidad, 2);
  assert.equal(t11.finalizado, "No");
  assert.equal(t11.comentario, "Volver");
  assert.equal(t11.capitan, "Juan");
  assert.ok(t11.ultimaFecha, "trae la fecha del último registro");
  assert.equal(r.items.find(i => i.id === "T1-2").cantidad, 1);
});

test("stats: quedan en caché, y registrar una manzana la borra para que el mapa la vea", () => {
  const { get, post, entorno } = preparar([["Ana", "T1-1", new Date(2026, 0, 1), "Mañana", "Si", ""]]);
  get({ read: "stats_rt" });
  entorno.reiniciarContadores();
  get({ read: "stats_rt" });
  assert.equal(entorno.contadores.lecturas, 0);
  post({ id: "T1-1", capitan: "Ana", finalizado: "Si" });
  assert.equal(get({ read: "stats_rt" }).items.find(i => i.id === "T1-1").cantidad, 2);
});

test("delete_last: el admin borra solo el registro más reciente de esa manzana", () => {
  const { post, registro } = preparar([
    ["Juan", "T1-1", new Date(2026, 10, 20), "Tarde", "No", "último"],
    ["Ana", "T1-1", new Date(2026, 5, 1), "Mañana", "Si", "anterior"],
  ]);
  const r = post({ op: "delete_last", id: "T1-1" }, "admin");
  assert.equal(r.deleted, true);
  assert.equal(r.record.comentario, "último");
  assert.deepEqual(registro().map(f => f[5]), ["anterior"]);
  assert.equal(post({ op: "delete_last", id: "T9-9" }, "admin").deleted, false);
});

test("territorios personales: asignar manzanas, reasignar una y quitar", () => {
  const { post, get } = preparar();
  let r = post({ op: "personal_asignar", territorio: "86", persona: "Ana Alfa", manzanas: ["86-1", "86-2"] }, "admin");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.personales.map(p => [p.manzana, p.persona]).sort(), [["86-1", "Ana Alfa"], ["86-2", "Ana Alfa"]]);
  r = post({ op: "personal_asignar", territorio: "86", persona: "Beto Beta", manzanas: ["86-2"] }, "admin");
  assert.deepEqual(r.personales.map(p => [p.manzana, p.persona]).sort(), [["86-1", "Ana Alfa"], ["86-2", "Beto Beta"]]);
  r = post({ op: "personal_quitar", territorio: "86", manzanas: ["86-1"] }, "admin");
  assert.deepEqual(r.personales.map(p => p.manzana), ["86-2"]);
  assert.deepEqual(get({ read: "stats_rt" }).personales.map(p => p.persona), ["Beto Beta"], "el mapa las recibe con los stats");
});

test("territorios personales: una asignación vieja de territorio entero se reparte al cambiar una manzana", () => {
  const { post } = preparar();
  post({ op: "personal_asignar", territorio: "10", persona: "Ana Alfa" }, "admin");
  const r = post({ op: "personal_quitar", territorio: "10", manzanas: ["10-2"], todas: ["10-1", "10-2", "10-3"] }, "admin");
  assert.deepEqual(r.personales.map(p => [p.manzana, p.persona]).sort(), [["10-1", "Ana Alfa"], ["10-3", "Ana Alfa"]]);
});

test("territorios personales: asignar sin persona se rechaza", () => {
  const { post } = preparar();
  assert.equal(post({ op: "personal_asignar", territorio: "86", persona: " ", manzanas: ["86-1"] }, "admin").ok, false);
});

test("read=registros: devuelve el historial completo para el S-13", () => {
  const { get } = preparar([
    ["Juan", "T1-1", new Date(2026, 10, 20), "Tarde", "No", ""],
    ["Ana", "T1-1", new Date(2026, 5, 1), "Mañana", "Si", ""],
  ]);
  const r = get({ read: "registros" });
  assert.equal(r.ok, true);
  assert.equal(r.registros.length, 2);
});

// --- Registro de cambios (hoja "Cambios", ?read=cambios) ---
test("registro de cambios: anota registrar, varios, borrar y personales con quién lo hizo", () => {
  const { post, get, entorno } = preparar([["Juan", "T1-1", new Date(2026, 10, 20), "Tarde", "No", ""]]);
  post({ id: "T2-1", capitan: "Ana", finalizado: "Si", turno: "Mañana", fecha: "2026-12-01", comentario: "nadie" });
  post({ op: "registrar_varios", ids: ["T3-1", "T3-2"], capitan: "Ana" });
  post({ op: "delete_last", id: "T1-1" }, "admin");
  post({ op: "personal_asignar", territorio: "86", persona: "Ana Alfa", manzanas: ["86-1"] }, "admin");
  post({ op: "personal_quitar", territorio: "86", manzanas: ["86-1"] }, "admin");

  const filas = entorno.planillas[ID].hoja("Cambios")._datos;
  assert.deepEqual(filas[0], ["Fecha", "Usuario", "Rol", "Acción", "Manzana / territorio", "Detalle"]);
  assert.deepEqual(filas.slice(1).map(f => [f[1], f[3], f[4]]), [
    ["ana", "registrar", "T2-1"],
    ["ana", "registrarVarios", "T3-1, T3-2"],
    ["admin1", "borrarRegistro", "T1-1"],
    ["admin1", "asignarPersonal", "Territorio 86"],
    ["admin1", "quitarPersonal", "Territorio 86"],
  ]);
  assert.match(filas[1][5], /Finalizado: Si · Mañana · 2026-12-01 · Capitán: Ana/);
  assert.doesNotMatch(filas[1][5], /nadie/, "la observación no se copia");
  assert.match(filas[4][5], /Asignado a Ana Alfa · manzanas: 86-1/);

  const r = get({ read: "cambios", token: tokenFirmado({ usuario: "admin1", rol: "admin", exp: entorno.globals.Date.now() + 60000 }) });
  assert.equal(r.ok, true);
  assert.deepEqual(r.cambios.map(c => c.accion), ["quitarPersonal", "asignarPersonal", "borrarRegistro", "registrarVarios", "registrar"], "más nuevos primero");
  assert.equal(r.cambios[0].persona, "Territorio 86");
});

test("registro de cambios: ?read=cambios es solo para el admin; un pedido rechazado no se anota", () => {
  const { post, get, entorno } = preparar();
  const exp = entorno.globals.Date.now() + 60000;
  assert.equal(get({ read: "cambios" }).ok, false, "sin sesión");
  assert.equal(get({ read: "cambios", token: tokenFirmado({ usuario: "ana", rol: "publicador", exp }) }).ok, false, "publicador");
  assert.equal(get({ read: "cambios", token: tokenFirmado({ usuario: "sinchausti", rol: "capitan", exp }) }).ok, false,
    "el nombre de usuario no alcanza, cuenta el rol");
  assert.equal(get({ read: "cambios", token: tokenFirmado({ usuario: "admin1", rol: "admin", exp }) }).cambios.length, 0);
  assert.equal(post({ op: "delete_last", id: "T1-1" }).ok, false);
  assert.ok(!entorno.planillas[ID].hoja("Cambios"), "no se creó la hoja");
});
