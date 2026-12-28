// Mapa: qué capitán de la lista queda elegido según el usuario logueado.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "mapa.html"), "utf8").replace(/\r\n/g, "\n");
const desde = html.indexOf("const CAPITANES = [");
const codigo = html.slice(desde, html.indexOf("</script>", desde));
const { CAPITANES, capitanDeUsuario } = new Function(codigo + "\nreturn { CAPITANES, capitanDeUsuario };")();

test("mapa: reconoce al usuario por inicial + apellido", () => {
  const casos = { mdamele: "MateoDamele", ngunaris: "NicolasGunaris", sinchausti: "SantiagoInchausti", cdebrum: "CesarDeBrum", jharistoy: "JuanCarlosHaristoy", MDAMELE: "MateoDamele" };
  Object.entries(casos).forEach(([u, c]) => assert.equal(capitanDeUsuario(u, u), c, u));
});
test("mapa: reconoce por el nombre de la cuenta (tildes, orden, segundo apellido)", () => {
  assert.equal(capitanDeUsuario("x", "Germán Varela"), "GermanVarela");
  assert.equal(capitanDeUsuario("x", "Damele Pérez, Mateo"), "MateoDamele");
});
test("mapa: el usuario igual al de la lista, y el que no está queda vacío", () => {
  CAPITANES.forEach(c => assert.equal(capitanDeUsuario(c.toLowerCase(), ""), c));
  ["ana", "", "jperez"].forEach(u => assert.equal(capitanDeUsuario(u, "Ana Perez"), "", u));
});
