// Que ningún .js del sitio tenga un error de sintaxis: varios (como los de
// publicadores/) no los carga ningún otro test, y un error ahí deja la
// pantalla sin funcionar sin que nada avise.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const RAIZ = path.join(__dirname, "..");
const IGNORAR = new Set(["node_modules", ".git", ".claude", "tests"]);

function listarJs(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(listarJs(p));
    else if (/\.(js|gs)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("todos los .js y .gs del sitio se pueden leer sin errores de sintaxis", () => {
  const archivos = listarJs(RAIZ);
  assert.ok(archivos.length > 20);
  for (const archivo of archivos) {
    const codigo = fs.readFileSync(archivo, "utf8").replace(/^#!.*/, "");
    assert.doesNotThrow(() => new vm.Script(codigo, { filename: archivo }), path.relative(RAIZ, archivo));
  }
});
