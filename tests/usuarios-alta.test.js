// Alta masiva de capitanes (publicadores/usuarios-alta.js): a quién se le
// propone cuenta y a quién no. Nombres inventados.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const window = {};
new Function("window", "document", fs.readFileSync(path.join(__dirname, "..", "publicadores", "usuarios-alta.js"), "utf8"))(window, undefined);
const { planificar, armarPassword } = window.AltaCapitanes;
const persona = (nombre, ...estado) => ({ nombre, estado });

test("alta capitanes: solo Anciano y Siervo Ministerial", () => {
  const plan = planificar([
    persona("Ana Gomez", "Publicador"), persona("Luis Sosa", "Bautizado", "Publicador"),
    persona("Juan Pérez", "Anciano", "Precursor Regular"), persona("Pedro Ruiz", "Siervo Ministerial"), persona("Sin Estado")
  ], []);
  assert.deepEqual(plan.map(f => f.username), ["jperez", "pruiz"]);
});

test("alta capitanes: el que ya tiene cuenta no se propone (tildes, orden)", () => {
  const plan = planificar([persona("Juan Pérez", "Anciano")], [{ username: "otro", nombre: "Perez", apellido: "Juan", role: "admin" }]);
  assert.equal(plan[0].hallada.seguro, true);
  assert.equal(plan[0].username, undefined);
});

test("alta capitanes: cuenta parecida queda como posible, con otro usuario", () => {
  const sinNombre = planificar([persona("Juan Pérez", "Anciano")], [{ username: "JPerez", nombre: "", apellido: "" }])[0];
  assert.equal(sinNombre.hallada.seguro, false);
  assert.equal(sinNombre.username, "juperez");
  const segundoNombre = planificar([persona("Juan Carlos Pérez", "Anciano")], [{ username: "x", nombre: "Juan", apellido: "Pérez" }])[0];
  assert.equal(segundoNombre.hallada.seguro, false);
});

test("alta capitanes: usuarios sin repetir y partículas con el apellido", () => {
  const plan = planificar([persona("Juan Perez", "Anciano"), persona("Jose Perez", "Anciano"), persona("César De Brum", "Anciano")], []);
  assert.deepEqual(plan.map(f => f.username), ["cdebrum", "jperez", "juperez"]);
});

test("alta capitanes: contraseña = primer nombre en minúsculas y sin tildes + terminación; nombre completo intacto", () => {
  const f = planificar([persona("César De Brum", "Anciano")], [])[0];
  assert.equal(armarPassword(f, "XYZ"), "cesarXYZ");
  assert.equal(f.nombre + " " + f.apellido, "César De Brum");
});
