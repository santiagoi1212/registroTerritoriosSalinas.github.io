// Tests de informes-predicacion/estado-actividad.js: la regla Activo /
// Irregular / Inactivo que usan Inactivos e irregulares, Por grupo e
// Informes de predicación.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadEstadoActividad, periodKey, filasDe } = require("./helpers/load-estado-actividad");

const E = loadEstadoActividad();
const S = true, N = false; // participó / no participó

function estadoDe(participaciones, extraRows) {
  const rows = filasDe("Persona", participaciones).concat(extraRows || []);
  return E.calcular([{ nombre: "Persona", grupo: 1 }], rows).get("Persona");
}

test("participoEnMes: true/false explícito, o horas > 0 si está en blanco", () => {
  assert.equal(E.participoEnMes({ participo: true }), true);
  assert.equal(E.participoEnMes({ participo: false, horas: 10 }), false, "un 'No' explícito gana sobre las horas");
  assert.equal(E.participoEnMes({ horas: 3 }), true);
  assert.equal(E.participoEnMes({ horas: 0 }), false);
  assert.equal(E.participoEnMes({ horas: "5" }), false, "horas como texto no cuenta");
  assert.equal(E.participoEnMes(null), false);
  assert.equal(E.participoEnMes(undefined), false);
});

test("periodos: únicos, numéricos y del más nuevo al más viejo", () => {
  const rows = [{ periodKey: 3 }, { periodKey: "5" }, { periodKey: 3 }, { periodKey: null }, { periodKey: "x" }, { periodKey: 1 }];
  assert.deepEqual(E.periodos(rows), [5, 3, 1]);
  assert.deepEqual(E.periodos(null), []);
});

test("6 meses participando -> Activo", () => {
  const e = estadoDe([S, S, S, S, S, S]);
  assert.equal(e.code, "activo");
  assert.equal(e.sinParticipar, 0);
});

test("1 mes sin participar -> sigue Activo", () => {
  assert.equal(estadoDe([S, S, N, S, S, S]).code, "activo");
});

test("2 meses alternados sin participar -> Irregular", () => {
  const e = estadoDe([S, N, S, N, S, S]);
  assert.equal(e.code, "irregular");
  assert.equal(e.sinParticipar, 2);
  assert.equal(e.seguidos, 0, "el más reciente participó: racha 0");
});

test("6 meses seguidos sin participar -> Inactivo", () => {
  const e = estadoDe([N, N, N, N, N, N]);
  assert.equal(e.code, "inactivo");
  assert.equal(e.seguidos, 6);
});

test("no informar cuenta igual que informar 'No'", () => {
  // Solo informó el mes más viejo de la ventana; los otros 5 no hay fila.
  const rows = filasDe("Persona", [S, S, S, S, S, S]);
  const soloPrimero = rows.slice(0, 1);
  // Para que la ventana tenga 6 meses hace falta que alguien informe en cada mes.
  const otro = filasDe("Otro", [S, S, S, S, S, S]);
  const e = E.calcular([{ nombre: "Persona" }], soloPrimero.concat(otro)).get("Persona");
  assert.equal(e.code, "irregular");
  assert.equal(e.seguidos, 5);
  assert.equal(e.ventana.filter(m => !m.informo).length, 5);
});

test("menos de 6 meses con informes -> Falta información", () => {
  const e = estadoDe([S, S, S]);
  assert.equal(e.code, "sin-info");
});

test("persona sin ningún informe -> Falta información", () => {
  const rows = filasDe("Otro", [S, S, S, S, S, S]);
  const e = E.calcular([{ nombre: "Nadie" }], rows).get("Nadie");
  assert.equal(e.code, "sin-info");
});

test("primer informe posterior al inicio de la ventana -> Falta información", () => {
  const otro = filasDe("Otro", [S, S, S, S, S, S]);
  const nuevo = filasDe("Nuevo", [S, S, S]); // empezó hace 3 meses
  const e = E.calcular([{ nombre: "Nuevo" }], otro.concat(nuevo)).get("Nuevo");
  assert.equal(e.code, "sin-info");
});

test("solo cuentan los últimos 6 meses: lo viejo no afecta", () => {
  // 10 meses sin participar hace tiempo, y después 6 meses participando.
  const e = estadoDe([N, N, N, N, N, N, N, N, N, N, S, S, S, S, S, S]);
  assert.equal(e.code, "activo");
});

test("ultimoParticipo: el mes más reciente en que participó, aunque esté fuera de la ventana", () => {
  const hasta = periodKey(2026, 11);
  const rows = filasDe("Persona", [S, N, N, N, N, N, N, N], hasta);
  const e = E.calcular([{ nombre: "Persona" }], rows).get("Persona");
  assert.equal(e.code, "inactivo");
  assert.equal(e.ultimoParticipo, hasta - 7);
});

// --- Aviso: pasa a inactivo el mes siguiente ---

test("5 meses seguidos sin participar -> Irregular con proximoInactivo y el mes siguiente", () => {
  const e = estadoDe([S, N, N, N, N, N]);
  assert.equal(e.code, "irregular");
  assert.equal(e.seguidos, 5);
  assert.equal(e.proximoInactivo, true);
  assert.equal(e.mesSiguiente, periodKey(2026, 12));
});

test("4 seguidos (o 5 alternados) no disparan el aviso", () => {
  assert.equal(estadoDe([S, S, N, N, N, N]).proximoInactivo, false);
  assert.equal(estadoDe([N, S, N, N, N, N]).proximoInactivo, false, "4 seguidos + 1 viejo");
  assert.equal(estadoDe([N, N, N, N, N, S]).proximoInactivo, false, "participó el último mes");
});

test("Inactivo y Activo nunca llevan proximoInactivo", () => {
  assert.equal(estadoDe([N, N, N, N, N, N]).proximoInactivo, false);
  assert.equal(estadoDe([S, S, S, S, S, S]).proximoInactivo, false);
});

test("el mes siguiente cruza bien de diciembre a enero", () => {
  const hasta = periodKey(2026, 12);
  const rows = filasDe("Persona", [S, N, N, N, N, N], hasta);
  const e = E.calcular([{ nombre: "Persona" }], rows).get("Persona");
  assert.equal(e.mesSiguiente, periodKey(2027, 1));
  assert.equal(e.mesSiguiente % 12, 0, "enero");
  assert.equal(Math.floor(e.mesSiguiente / 12), 2027);
});

test("un Precursor Especial nunca queda inactivo ni irregular, informe o no", () => {
  const rows = filasDe("Luis", [N, N, N, N, N, N]).concat(filasDe("Otra", [N, N, N, N, N, N]), filasDe("Cinco", [S, N, N, N, N, N]));
  const roster = [
    { nombre: "Luis", grupo: 1, estado: "Anciano, Precursor Especial" },
    { nombre: "Eva", grupo: 1, estado: "Precursor Especial" }, // sin ningún informe
    { nombre: "Cinco", grupo: 1, estado: "Precursor Especial" },
    { nombre: "Otra", grupo: 1, estado: "Precursor Regular" },
  ];
  const r = E.sinInactivos({ roster, rows });
  ["Luis", "Eva", "Cinco"].forEach(n => assert.equal(r.estadosActividad.get(n).code, "activo", n));
  assert.deepEqual(r.roster.map(p => p.nombre), ["Luis", "Eva", "Cinco"]);
  assert.deepEqual(r.inactivos.map(p => p.nombre), ["Otra"]);
  assert.deepEqual([r.irregulares.length, r.proximosInactivos.length], [0, 0]);
  assert.equal(E.ajustarPorEstado(null, ["Precursor Especial"]).code, "activo", "también con el estado como array");
  assert.equal(E.ajustarPorEstado(null, ["Publicador"]), null);
});

// --- sinInactivos: qué queda en el padrón contado ---

test("sinInactivos: saca a los inactivos del padrón y arma las listas", () => {
  const roster = [
    { nombre: "Activo", grupo: 1 },
    { nombre: "Irregular", grupo: 1 },
    { nombre: "Proximo", grupo: 2 },
    { nombre: "Inactivo", grupo: 2 },
    { nombre: "Nuevo", grupo: 3 },
  ];
  const rows = [].concat(
    filasDe("Activo", [S, S, S, S, S, S]),
    filasDe("Irregular", [S, N, S, N, S, S]),
    filasDe("Proximo", [S, N, N, N, N, N]),
    filasDe("Inactivo", [N, N, N, N, N, N]),
    filasDe("Nuevo", [S, S])
  );
  const r = E.sinInactivos({ roster, rows, otraCosa: 1 });

  assert.deepEqual(r.roster.map(p => p.nombre), ["Activo", "Irregular", "Proximo", "Nuevo"]);
  assert.deepEqual(r.inactivos.map(p => p.nombre), ["Inactivo"]);
  assert.deepEqual(r.irregulares.map(p => p.nombre), ["Irregular", "Proximo"]);
  assert.deepEqual(r.proximosInactivos.map(p => p.nombre), ["Proximo"]);
  assert.equal(r.otraCosa, 1, "conserva el resto de la caché");
  assert.equal(r.estadosActividad.size, 5);
});

test("sinInactivos: no modifica la caché original", () => {
  const roster = [{ nombre: "Inactivo", grupo: 1 }];
  const data = { roster, rows: filasDe("Inactivo", [N, N, N, N, N, N]) };
  E.sinInactivos(data);
  assert.equal(data.roster.length, 1);
  assert.equal(data.inactivos, undefined);
});

test("sinInactivos: datos vacíos o nulos no rompen", () => {
  assert.equal(E.sinInactivos(null), null);
  const r = E.sinInactivos({});
  assert.deepEqual(r.roster, []);
  assert.deepEqual(r.proximosInactivos, []);
});
