// Historial de predicación que va en el PDF de la ficha (exportar-publicador.js).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ARCHIVO = path.join(__dirname, "..", "exportar-publicador.js");
function cargar() {
  const window = {};
  new Function("window", fs.readFileSync(ARCHIVO, "utf8").replace(/typeof window !== 'undefined' \? window : globalThis/, "window"))(window);
  return window.ExportarPublicador;
}
const pk = (anio, mes) => anio * 12 + (mes - 1);

test("armarHistorial: meses del más nuevo al más viejo, con los que no informó", () => {
  const { armarHistorial } = cargar();
  const rows = [
    { nombre: "Juan Pérez", periodKey: pk(2026, 1), participo: true, horas: 10, cursos: 1, situacion: "Publicador" },
    { nombre: "juan perez", periodKey: pk(2026, 3), participo: false, horas: null, situacion: "Publicador" },
    { nombre: "Otra Persona", periodKey: pk(2026, 5), participo: true, horas: 4 },
  ];
  const h = armarHistorial("JUAN PEREZ", rows);
  assert.deepEqual(h.meses.map(m => m.mes), ["Mayo 2026", "Abril 2026", "Marzo 2026", "Febrero 2026", "Enero 2026"]);
  assert.deepEqual(h.meses.map(m => m.informo), [false, false, true, false, true]);
  assert.deepEqual(h.resumen, { informados: 2, participo: 1, horas: 10, cursos: 1 });
});

test("armarHistorial: sin informes da lista vacía; crédito y comentario se conservan", () => {
  const { armarHistorial } = cargar();
  assert.equal(armarHistorial("Nadie", [{ nombre: "X", periodKey: 1 }]).meses.length, 0);
  const h = armarHistorial("Ana", [{ nombre: "Ana", periodKey: pk(2026, 2), horas: 50, credito: 5, comentario: "Asamblea" }]);
  assert.equal(h.meses[0].participo, true, "en blanco con horas cuenta como participó");
  assert.equal(h.meses[0].credito, 5);
  assert.equal(h.meses[0].comentario, "Asamblea");
});

test("nombreArchivo: saca caracteres inválidos", () => {
  const { nombreArchivo } = cargar();
  assert.match(nombreArchivo('Ana / "Gómez"'), /^Ficha Ana Gómez \d{4}-\d{2}-\d{2}\.pdf$/);
});

test("armarAniosServicio: años de servicio de septiembre a agosto, el más nuevo primero", () => {
  const { armarHistorial, armarAniosServicio } = cargar();
  const rows = [
    { nombre: "Ana", periodKey: pk(2025, 8), participo: true, horas: 30, situacion: "Precursor Auxiliar 30" },
    { nombre: "Ana", periodKey: pk(2025, 9), participo: true },
    { nombre: "Ana", periodKey: pk(2025, 11), participo: true, horas: 20 },
  ];
  const anios = armarAniosServicio(armarHistorial("Ana", rows).meses);
  assert.deepEqual(anios.map(a => a.anio), [2026, 2025]);
  assert.equal(anios[0].filas[0].mes, "Septiembre");
  assert.equal(anios[0].filas[11].mes, "Agosto");
  assert.equal(anios[0].filas[1].dato.informo, false, "octubre sin informe");
  assert.equal(anios[0].filas[3].dato, null, "diciembre está después del último mes con datos");
  assert.equal(anios[0].total, 20);
  assert.equal(anios[1].filas[11].dato.horas, 30, "agosto 2025 cae en el año de servicio 2025");
  assert.equal(anios[1].filas[0].dato, null, "antes de su primer informe");
});

test("PDF de publicadores: solo lo generan laviles y sinchausti, con sesión", async () => {
  const con = (usuario, logueado = true) => {
    const window = { AuthApp: { isLogged: () => logueado, getUsername: () => usuario } };
    new Function("window", fs.readFileSync(ARCHIVO, "utf8").replace(/typeof window !== 'undefined' \? window : globalThis/, "window"))(window);
    return window.ExportarPublicador;
  };
  ["laviles", "sinchausti", " SInchausti "].forEach(u => assert.equal(con(u).puedeExportar(), true, u));
  ["otroadmin", "", null].forEach(u => assert.equal(con(u).puedeExportar(), false, String(u)));
  assert.equal(con("sinchausti", false).puedeExportar(), false, "sin sesión");
  assert.equal(cargar().puedeExportar(), false, "sin AuthApp");
  await assert.rejects(con("otroadmin").exportar({ nombre: "X" }), /permiso/);
  await assert.rejects(con("otroadmin").exportarGrupo([{ nombre: "X" }]), /permiso/);
});
