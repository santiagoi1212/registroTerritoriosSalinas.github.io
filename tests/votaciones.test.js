// Tests del Apps Script de las votaciones (votacion-atalaya/apps-script/Code.gs)
// sobre el Apps Script simulado: Atalaya (ordenar a 4 hermanos, puntos
// Borda) y Conmemoración (un solo voto), un voto por nombre.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");

const ARCHIVO = path.join(__dirname, "..", "votacion-atalaya", "apps-script", "Code.gs");
const ATALAYA = ["Gastón Gerschuni", "Lucas Avilés", "Juan Carlos Haristoy", "Camilo Urdiozola"];

function preparar() {
  const entorno = crearEntorno({ planilla: { Votos: [] } });
  const gas = cargarScript(ARCHIVO, entorno, ["doGet", "doPost", "onEdit"]);
  const votar = (cuerpo, v) => leerRespuesta(gas.doPost({ postData: { contents: JSON.stringify(cuerpo) }, parameter: v ? { v } : {} }));
  const estado = (v) => leerRespuesta(gas.doGet({ parameter: v ? { v } : {} }));
  const hoja = (n) => entorno.planillas.planilla.hoja(n);
  return { entorno, gas, votar, estado, hoja };
}

test("votación Atalaya: sin votos, todos con 0 puntos y la pestaña se arma con encabezados", () => {
  const { estado, hoja } = preparar();
  const r = estado();
  assert.equal(r.ok, true);
  assert.equal(r.votacion, "atalaya");
  assert.equal(r.totalVotos, 0);
  assert.deepEqual(r.ranking.map(x => x.puntos), [0, 0, 0, 0]);
  assert.deepEqual(hoja("Votos")._datos[0], ["Registrado", "Nombre", "1º", "2º", "3º", "4º"]);
});

test("votación Atalaya: puntos Borda (1º=4 … 4º=1) y desempate por más votos en 1º", () => {
  const { votar } = preparar();
  votar({ nombre: "Ana Uno", orden: [ATALAYA[0], ATALAYA[1], ATALAYA[2], ATALAYA[3]] });
  const r = votar({ nombre: "Beto Dos", orden: [ATALAYA[1], ATALAYA[0], ATALAYA[3], ATALAYA[2]] });
  assert.equal(r.votoRegistrado, true);
  assert.equal(r.totalVotos, 2);
  const puntos = Object.fromEntries(r.ranking.map(x => [x.nombre, x.puntos]));
  assert.equal(puntos[ATALAYA[0]], 7);
  assert.equal(puntos[ATALAYA[1]], 7);
  assert.equal(puntos[ATALAYA[2]], 3);
  assert.equal(puntos[ATALAYA[3]], 3);
  // Empate 7-7: los dos tienen un 1º y un 2º -> orden alfabético.
  assert.deepEqual(r.ranking.slice(0, 2).map(x => x.nombre), [ATALAYA[0], ATALAYA[1]]);
});

test("votación Atalaya: un voto por nombre, sin importar mayúsculas, tildes ni espacios", () => {
  const { votar, hoja } = preparar();
  assert.equal(votar({ nombre: "José Pérez", orden: ATALAYA }).ok, true);
  const r = votar({ nombre: "  jose   PEREZ ", orden: ATALAYA });
  assert.equal(r.ok, false);
  assert.match(r.error, /Ya hay un voto/);
  assert.equal(hoja("Votos")._datos.length, 2, "encabezado + un voto");
});

test("votación Atalaya: rechaza nombre sin apellido, orden incompleto, repetido o con alguien de afuera", () => {
  const { votar, hoja } = preparar();
  const malos = [
    { nombre: "Ana", orden: ATALAYA },
    { nombre: "Ana Uno", orden: ATALAYA.slice(0, 3) },
    { nombre: "Ana Uno", orden: [ATALAYA[0], ATALAYA[0], ATALAYA[1], ATALAYA[2]] },
    { nombre: "Ana Uno", orden: [ATALAYA[0], ATALAYA[1], ATALAYA[2], "Otro Hermano"] },
    { nombre: "x".repeat(50) + " " + "y".repeat(40), orden: ATALAYA },
  ];
  malos.forEach(c => assert.equal(votar(c).ok, false, JSON.stringify(c).slice(0, 60)));
  assert.ok(hoja("Votos")._datos.length <= 1, "ningún voto guardado (a lo sumo el encabezado)");
});

test("votación Conmemoración: un solo hermano por voto, en su propia pestaña", () => {
  const { votar, estado, hoja } = preparar();
  assert.equal(votar({ votacion: "conmemoracion", nombre: "Ana Uno", voto: "Luis López" }).ok, true);
  assert.equal(votar({ nombre: "Beto Dos", voto: "Luis López" }, "conmemoracion").ok, true, "también con ?v=");
  assert.equal(votar({ votacion: "conmemoracion", nombre: "Caro Tres", voto: "Alguien Más" }).ok, false);
  const r = estado("conmemoracion");
  assert.equal(r.votacion, "conmemoracion");
  assert.equal(r.totalVotos, 2);
  assert.equal(r.ranking[0].nombre, "Luis López");
  assert.equal(r.ranking[0].votos, 2);
  assert.equal(hoja("Votos")._datos.length, 0, "no tocó la pestaña de Atalaya");
  assert.equal(hoja("Conmemoración 2027")._datos.length, 3);
});

test("votación Comité de dedicación: elige a 3 y cada uno recibe 1 voto, sin importar el orden", () => {
  const { votar, estado, hoja } = preparar();
  const v = (nombre, votos) => votar({ votacion: "comite", nombre, votos });
  assert.equal(v("Ana Uno", ["Luis López", "Lucas Avilés", "Fabian De Olivera"]).ok, true);
  const r = v("Beto Dos", ["Fabian De Olivera", "Julio Galarza", "Luis López"]);
  assert.equal(r.votoRegistrado, true);
  assert.equal(v("ana  UNO", ["Luis López", "Lucas Avilés", "Julio Galarza"]).codigo, "ya_voto");
  assert.equal(estado("comite").votacion, "comite");
  assert.equal(r.totalVotos, 2);
  assert.equal(r.candidatos.length, 12);
  assert.deepEqual(r.ranking.slice(0, 5).map(x => [x.nombre, x.votos]), [
    ["Fabian De Olivera", 2], ["Luis López", 2], ["Julio Galarza", 1], ["Lucas Avilés", 1], ["Camilo Urdiozola", 0],
  ]);
  assert.equal(hoja("Votos")._datos.length, 0, "no tocó la pestaña de Atalaya");
  assert.deepEqual(hoja("Comité de dedicación")._datos[0], ["Registrado", "Nombre", "Voto 1", "Voto 2", "Voto 3"]);
});

test("votación Comité de dedicación: rechaza menos o más de 3, repetidos o alguien de afuera", () => {
  const { votar, estado } = preparar();
  const malos = [
    undefined, "Luis López", [], ["Luis López", "Lucas Avilés"],
    ["Luis López", "Lucas Avilés", "Julio Galarza", "Gonzalo Valle"],
    ["Luis López", "Luis López", "Lucas Avilés"],
    ["Luis López", "Lucas Avilés", "Otro Hermano"],
  ];
  malos.forEach(votos => assert.equal(votar({ votacion: "comite", nombre: "Ana Uno", votos }).ok, false, JSON.stringify(votos)));
  assert.equal(estado("comite").totalVotos, 0);
});

test("votación Comité de dedicación: la página ofrece los mismos hermanos que el script", () => {
  const html = require("node:fs").readFileSync(path.join(__dirname, "..", "votacion-comite", "index.html"), "utf8");
  const lista = html.match(/const CANDIDATOS = \[([^\]]*)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
  assert.deepEqual(lista, preparar().estado("comite").candidatos);
});

test("votaciones: lo que se lee queda en caché, pero un voto nuevo se ve enseguida", () => {
  const { votar, estado, entorno } = preparar();
  estado();
  entorno.reiniciarContadores();
  estado();
  assert.equal(entorno.contadores.lecturas, 0, "segunda lectura desde la caché");
  votar({ nombre: "Ana Uno", orden: ATALAYA });
  assert.equal(estado().totalVotos, 1);
});

test("votaciones: editar la planilla a mano (onEdit) borra la caché", () => {
  const { gas, estado, hoja } = preparar();
  estado();
  hoja("Votos").appendRow([new Date(), "Voto Manual", ...ATALAYA]);
  assert.equal(estado().totalVotos, 0, "todavía la caché");
  gas.onEdit();
  assert.equal(estado().totalVotos, 1);
});

test("votaciones: la lista de votantes va ordenada y sin el detalle del voto", () => {
  const { votar } = preparar();
  votar({ nombre: "Zoe Zeta", orden: ATALAYA });
  const r = votar({ nombre: "Ana Alfa", orden: ATALAYA });
  assert.deepEqual(r.votantes.map(v => v.nombre), ["Ana Alfa", "Zoe Zeta"]);
  assert.deepEqual(Object.keys(r.votantes[0]).sort(), ["fecha", "nombre"]);
});

// --- Reunión del fin de semana (privada: resultados solo para sinchausti) ---

const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");

function prepararReunion(propiedades) {
  const entorno = crearEntorno({ planilla: { Votos: [] } }, { propiedades: propiedades === undefined ? PROPIEDADES_PRUEBA : propiedades });
  const gas = cargarScript(ARCHIVO, entorno, ["doGet", "doPost", "onEdit"]);
  const votar = (cuerpo) => leerRespuesta(gas.doPost({ postData: { contents: JSON.stringify(Object.assign({ votacion: "reunion" }, cuerpo)) }, parameter: {} }));
  const get = (params) => leerRespuesta(gas.doGet({ parameter: Object.assign({ v: "reunion" }, params || {}) }));
  const token = (usuario, venceEn) => tokenFirmado({ usuario, rol: "admin", exp: entorno.globals.Date.now() + (venceEn === undefined ? 3600 * 1000 : venceEn) });
  const hoja = () => entorno.planillas.planilla.hoja("Reunión fin de semana");
  return { votar, get, token, hoja };
}

test("votación Reunión: la página pública no ve conteo ni votantes, ni al votar", () => {
  const { votar, get } = prepararReunion();
  const r = votar({ grupo: "2", nombre: "Ana Uno", voto: "Sábado 19.30" });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.votoRegistrado, true);
  for (const d of [r, get()]) {
    assert.equal(d.votacion, "reunion");
    assert.deepEqual(d.candidatos, ["Sábado 19.30", "Domingo 10.00"]);
    assert.equal(d.ranking, undefined);
    assert.equal(d.votantes, undefined);
    assert.equal(d.totalVotos, undefined);
  }
});

test("votación Reunión: guarda grupo, pide grupo y opción válida, y un solo voto por persona", () => {
  const { votar, hoja } = prepararReunion();
  assert.equal(votar({ nombre: "Ana Uno", voto: "Sábado 19.30" }).ok, false, "sin grupo");
  assert.equal(votar({ grupo: "1", nombre: "Ana Uno", voto: "Viernes 20.00" }).ok, false, "opción inventada");
  assert.equal(votar({ grupo: "1", nombre: "José Pérez", voto: "Domingo 10.00" }).ok, true);
  const otra = votar({ grupo: "1", nombre: "jose  perez", voto: "Sábado 19.30" });
  assert.equal(otra.ok, false);
  assert.equal(otra.codigo, "ya_voto");
  const datos = hoja()._datos;
  assert.deepEqual(datos[0], ["Registrado", "Nombre", "Voto", "Grupo"]);
  assert.equal(datos.length, 2);
  assert.deepEqual(datos[1].slice(1), ["José Pérez", "Domingo 10.00", "1"]);
});

test("votación Reunión: resultados solo con la sesión de sinchausti", () => {
  const { votar, get, token } = prepararReunion();
  votar({ grupo: "1", nombre: "Ana Uno", voto: "Sábado 19.30" });
  votar({ grupo: "3", nombre: "Beto Dos", voto: "Domingo 10.00" });
  votar({ grupo: "3", nombre: "Ceci Tres", voto: "Domingo 10.00" });

  assert.equal(get({ action: "resultados" }).codigo, "sin_sesion");
  assert.equal(get({ action: "resultados", token: "basura" }).codigo, "token_invalido");
  assert.equal(get({ action: "resultados", token: token("sinchausti", -1) }).codigo, "sesion_vencida");
  const otro = get({ action: "resultados", token: token("otroadmin") });
  assert.equal(otro.ok, false);
  assert.equal(otro.codigo, "sin_permiso");
  assert.equal(otro.ranking, undefined);

  const r = get({ action: "resultados", token: token("SInchausti") });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.totalVotos, 3);
  assert.deepEqual(r.ranking.map(x => [x.nombre, x.votos]), [["Domingo 10.00", 2], ["Sábado 19.30", 1]]);
  assert.deepEqual(r.votantes.map(x => [x.nombre, x.grupo, x.voto]), [
    ["Ana Uno", "1", "Sábado 19.30"], ["Beto Dos", "3", "Domingo 10.00"], ["Ceci Tres", "3", "Domingo 10.00"],
  ]);
});

test("votación Reunión: sin TOKEN_SECRET no muestra resultados a nadie", () => {
  const { get, token } = prepararReunion({});
  assert.equal(get({ action: "resultados", token: token("sinchausti") }).codigo, "sin_secreto");
});

test("votación Reunión: las otras votaciones siguen públicas como antes", () => {
  const { votar, get } = prepararReunion();
  const r = votar({ votacion: "conmemoracion", nombre: "Ana Uno", voto: "Lucas Avilés" });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.totalVotos, 1);
  assert.equal(get({ v: "conmemoracion" }).votantes.length, 1);
});
