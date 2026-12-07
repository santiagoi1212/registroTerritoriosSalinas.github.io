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
