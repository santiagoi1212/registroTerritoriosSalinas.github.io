// Que ningún JS/CSS propio quede con un ?v= viejo después de cambiarlo
// (los celulares seguirían usando la copia guardada). Si falla, correr:
//   node scripts/versiones.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { revisar, referencias } = require("../scripts/versiones.js");

test("cada JS/CSS propio tiene ?v=, la misma en todas las páginas y al día con su contenido", () => {
  const problemas = revisar();
  assert.deepEqual(problemas, [], "Correr `node scripts/versiones.js`:\n  " + problemas.join("\n  "));
});

test("encuentra las referencias de las páginas principales", () => {
  const assets = new Set(referencias().map(r => r.asset));
  for (const a of ["app-auth.js", "app-config.js", "informes/script.js", "poligonos_salinas.js"]) {
    assert.ok(assets.has(a), "falta " + a);
  }
});
