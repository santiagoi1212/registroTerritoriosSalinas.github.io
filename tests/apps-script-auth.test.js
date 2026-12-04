// Tests del login del Apps Script de Auth (google-apps-script-auth.js) sobre
// el Apps Script simulado: el login va por POST (S2) y la contraseña nunca
// se lee de la URL.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");

const ARCHIVO_AUTH = path.join(__dirname, "..", "google-apps-script-auth.js");
const ID_PLANILLA = "1zcsQ2VQyZlawJdEdLHyrBKJ3AYcZ4eGL8b5eeTHZnl4";
const CLAVE = "clave-de-prueba";

function filaUsuario(usuario, password, rol) {
  const salt = "sal-" + usuario;
  const hash = crypto.createHash("sha256").update(password + salt, "utf8").digest("hex");
  return [usuario, salt, hash, rol, "Nombre", "Apellido", "Salinas"];
}

function entornoAuth() {
  const entorno = crearEntorno({
    [ID_PLANILLA]: {
      Usuarios: [
        ["username", "salt", "hash_hex", "role", "nombre", "apellido", "congregacion"],
        filaUsuario("capitan1", CLAVE, "capitan"),
      ],
      Accesos: [],
    },
  });
  entorno.globals.PropertiesService.getScriptProperties().setProperty("TOKEN_SECRET", "secreto-de-prueba");
  const auth = cargarScript(ARCHIVO_AUTH, entorno, ["doGet", "doPost"]);
  return { entorno, auth };
}

const post = (auth, cuerpo) =>
  leerRespuesta(auth.doPost({ postData: { contents: JSON.stringify(cuerpo) }, parameter: {} }));

test("login por POST: usuario y clave correctos devuelven rol, token y apiToken firmado", () => {
  const { auth } = entornoAuth();
  const r = post(auth, { op: "login", username: "capitan1", password: CLAVE });
  assert.equal(r.ok, true);
  assert.equal(r.role, "capitan");
  assert.ok(r.token, "token de la caché de Auth");
  assert.match(r.apiToken, /^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/, "apiToken firmado");
  const datos = JSON.parse(Buffer.from(r.apiToken.split(".")[0], "base64").toString("utf8"));
  assert.equal(datos.u, "capitan1");
  assert.equal(datos.r, "capitan");
  assert.equal(datos.n, "Nombre Apellido", "S4: el nombre de la cuenta va en el token");
});

test("login: el grupo de la cuenta viaja en el token", () => {
  const entorno = crearEntorno({
    [ID_PLANILLA]: {
      Usuarios: [
        ["username", "salt", "hash_hex", "role", "nombre", "apellido", "congregacion", "grupo"],
        filaUsuario("ngunaris", CLAVE, "capitan").concat(["3"]),
      ],
      Accesos: [],
    },
  });
  entorno.globals.PropertiesService.getScriptProperties().setProperty("TOKEN_SECRET", "secreto-de-prueba");
  const auth = cargarScript(ARCHIVO_AUTH, entorno, ["doPost"]);
  const r = post(auth, { op: "login", username: "ngunaris", password: CLAVE });
  const datos = JSON.parse(Buffer.from(r.apiToken.split(".")[0], "base64").toString("utf8"));
  assert.equal(datos.g, "3");
});

test("login por POST: clave incorrecta o usuario inexistente -> rechazado, sin tokens", () => {
  const { auth } = entornoAuth();
  for (const cuerpo of [
    { op: "login", username: "capitan1", password: "otra" },
    { op: "login", username: "nadie", password: CLAVE },
    { op: "login", username: "capitan1" },
  ]) {
    const r = post(auth, cuerpo);
    assert.equal(r.ok, false);
    assert.equal(r.apiToken, undefined);
  }
});

test("login por GET ya no inicia sesión aunque la clave sea correcta", () => {
  const { auth } = entornoAuth();
  const r = leerRespuesta(auth.doGet({ parameter: { op: "login", username: "capitan1", password: CLAVE } }));
  assert.equal(r.ok, false);
  assert.equal(r.error, "login_por_post");
  assert.equal(r.token, undefined);
  assert.equal(r.apiToken, undefined);
});

test("el login queda anotado en Accesos", () => {
  const { entorno, auth } = entornoAuth();
  post(auth, { op: "login", username: "capitan1", password: CLAVE });
  const accesos = entorno.planillas[ID_PLANILLA].hoja("Accesos")._datos;
  assert.ok(accesos.some(f => f.includes("capitan1") && f.includes("Inició sesión")));
});

test("las demás acciones por POST (usuarios) siguen llegando a su handler", () => {
  const { auth } = entornoAuth();
  const r = post(auth, { action: "listarUsuarios", adminUsername: "capitan1", adminPassword: "mal" });
  assert.equal(r.ok, false, "credenciales de admin inválidas, pero lo atendió el handler");
  assert.notEqual(r.error, "use_action_via_GET");
});
