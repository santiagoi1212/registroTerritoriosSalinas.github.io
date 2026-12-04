// Carga informes-predicacion/estado-actividad.js (escrito para el
// navegador: se cuelga de window.EstadoActividad) bajo Node, con un
// `window` falso y sin DOM. Se evalúa en el mismo contexto (no vm) para que
// los arrays que devuelve se comparen bien con assert.deepEqual.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ARCHIVO = path.join(__dirname, "..", "..", "informes-predicacion", "estado-actividad.js");

function loadEstadoActividad() {
  const window = {};
  new Function("window", fs.readFileSync(ARCHIVO, "utf8") + "\n//# sourceURL=" + ARCHIVO)(window);
  return window.EstadoActividad;
}

// periodKey = año * 12 + mes (0-11), igual que el backend de informes.
function periodKey(anio, mes1a12) {
  return anio * 12 + (mes1a12 - 1);
}

// Filas de la caché ({nombre, periodKey, participo}) a partir de una tira
// de booleanos, del mes más viejo al más nuevo, terminando en `hasta`.
function filasDe(nombre, participaciones, hasta) {
  const ultimo = hasta == null ? periodKey(2026, 11) : hasta;
  const inicio = ultimo - participaciones.length + 1;
  return participaciones.map((p, i) => ({ nombre, periodKey: inicio + i, participo: p }));
}

module.exports = { loadEstadoActividad, periodKey, filasDe };
