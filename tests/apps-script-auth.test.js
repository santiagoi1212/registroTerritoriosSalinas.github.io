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

// --- Gestión de cuentas (pestaña "Administradores") ---

const CLAVE_ADMIN = "clave-admin-123";

function entornoCuentas() {
  const entorno = crearEntorno({
    [ID_PLANILLA]: {
      Usuarios: [
        ["username", "salt", "hash_hex", "role", "nombre", "apellido", "congregacion", "grupo"],
        filaUsuario("sinchausti", CLAVE_ADMIN, "admin").concat([""]),
        filaUsuario("otroadmin", CLAVE_ADMIN, "admin").concat([""]),
        filaUsuario("capitan1", CLAVE, "capitan").concat(["2"]),
        ["externo", "s", "h", "publicador", "Ext", "Erno", "Otra Congregación", ""],
      ],
      Accesos: [],
    },
  });
  entorno.globals.PropertiesService.getScriptProperties().setProperty("TOKEN_SECRET", "secreto-de-prueba");
  const auth = cargarScript(ARCHIVO_AUTH, entorno, ["doGet", "doPost"]);
  const hoja = () => entorno.planillas[ID_PLANILLA].hoja("Usuarios");
  const comoAdmin = (cuerpo) => post(auth, Object.assign({ adminUsername: "sinchausti", adminPassword: CLAVE_ADMIN }, cuerpo));
  const login = (username, password) => post(auth, { op: "login", username, password });
  return { entorno, auth, hoja, comoAdmin, login };
}

test("cuentas: solo sinchausti, con su contraseña, puede gestionarlas", () => {
  const { auth, hoja } = entornoCuentas();
  const antes = hoja()._datos.length;
  const intentos = [
    { adminUsername: "sinchausti", adminPassword: "mal" },
    { adminUsername: "otroadmin", adminPassword: CLAVE_ADMIN },
    { adminUsername: "capitan1", adminPassword: CLAVE },
    {},
  ];
  for (const cred of intentos) {
    const r = post(auth, Object.assign({ action: "crearUsuario", username: "intruso", password: "123456" }, cred));
    assert.equal(r.ok, false, JSON.stringify(cred));
  }
  assert.equal(hoja()._datos.length, antes, "no se creó nada");
});

test("cuentas: listar no devuelve salt ni hash, y solo muestra la propia congregación", () => {
  const { comoAdmin } = entornoCuentas();
  const r = comoAdmin({ action: "listarUsuarios" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.usuarios.map(u => u.username).sort(), ["capitan1", "otroadmin", "sinchausti"]);
  r.usuarios.forEach(u => {
    assert.equal(u.salt, undefined);
    assert.equal(u.hash_hex, undefined);
    assert.equal(u.hashHex, undefined);
  });
  assert.equal(r.usuarios.find(u => u.username === "capitan1").grupo, "2");
});

test("cuentas: crear una cuenta nueva y después iniciar sesión con ella", () => {
  const { comoAdmin, login } = entornoCuentas();
  const r = comoAdmin({ action: "crearUsuario", username: "  NuevoUsuario ", password: "abcdef", role: "publicador", nombre: "Nuevo", apellido: "Usuario", grupo: "4", congregacion: "Otra" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const l = login("nuevousuario", "abcdef");
  assert.equal(l.ok, true, "el usuario se guarda en minúsculas y sin espacios");
  assert.equal(l.role, "publicador");
  const datos = JSON.parse(Buffer.from(l.apiToken.split(".")[0], "base64").toString("utf8"));
  assert.equal(datos.g, "4");
  const lista = comoAdmin({ action: "listarUsuarios" }).usuarios;
  assert.equal(lista.find(u => u.username === "nuevousuario").congregacion, "Salinas", "la congregación es la del admin, no la que vino en el pedido");
});

test("cuentas: crear rechaza usuario repetido, sin usuario o contraseña de menos de 6", () => {
  const { comoAdmin } = entornoCuentas();
  assert.equal(comoAdmin({ action: "crearUsuario", username: "Capitan1", password: "abcdef" }).ok, false);
  assert.equal(comoAdmin({ action: "crearUsuario", username: "", password: "abcdef" }).ok, false);
  assert.equal(comoAdmin({ action: "crearUsuario", username: "corto", password: "12345" }).ok, false);
});

test("cuentas: editar cambia rol, grupo y nombre; renombrar a un usuario que ya existe no", () => {
  const { comoAdmin } = entornoCuentas();
  assert.equal(comoAdmin({ action: "actualizarUsuario", usernameActual: "capitan1", role: "publicador", grupo: "5", nombre: "Juan" }).ok, true);
  const c = comoAdmin({ action: "listarUsuarios" }).usuarios.find(u => u.username === "capitan1");
  assert.equal(c.role, "publicador");
  assert.equal(c.grupo, "5");
  assert.equal(c.nombre, "Juan");
  assert.equal(comoAdmin({ action: "actualizarUsuario", usernameActual: "capitan1", nuevoUsername: "otroadmin" }).ok, false);
  assert.equal(comoAdmin({ action: "actualizarUsuario", usernameActual: "nadie", role: "admin" }).ok, false);
});

test("cuentas: no se edita, resetea ni elimina una cuenta de otra congregación", () => {
  const { comoAdmin, hoja } = entornoCuentas();
  assert.equal(comoAdmin({ action: "actualizarUsuario", usernameActual: "externo", role: "admin" }).ok, false);
  assert.equal(comoAdmin({ action: "resetearPassword", username: "externo", nuevaPassword: "abcdef" }).ok, false);
  assert.equal(comoAdmin({ action: "eliminarUsuario", username: "externo" }).ok, false);
  assert.ok(hoja()._datos.some(f => f[0] === "externo" && f[3] === "publicador"));
});

test("cuentas: resetear la contraseña cambia la clave que sirve para entrar", () => {
  const { comoAdmin, login } = entornoCuentas();
  assert.equal(comoAdmin({ action: "resetearPassword", username: "capitan1", nuevaPassword: "corta" }).ok, false);
  assert.equal(comoAdmin({ action: "resetearPassword", username: "capitan1", nuevaPassword: "nueva-clave" }).ok, true);
  assert.equal(login("capitan1", CLAVE).ok, false, "la clave vieja ya no sirve");
  assert.equal(login("capitan1", "nueva-clave").ok, true);
});

test("cuentas: eliminar borra la cuenta, pero no la propia", () => {
  const { comoAdmin, login } = entornoCuentas();
  assert.equal(comoAdmin({ action: "eliminarUsuario", username: "sinchausti" }).ok, false);
  assert.equal(comoAdmin({ action: "eliminarUsuario", username: "capitan1" }).ok, true);
  assert.equal(login("capitan1", CLAVE).ok, false);
  assert.equal(comoAdmin({ action: "eliminarUsuario", username: "capitan1" }).ok, false, "ya no existe");
});

// --- Registro de accesos ---

test("accesos: entrar a una sección se anota con el token de la sesión; sin token no", () => {
  const { entorno, auth, login } = entornoCuentas();
  const { token } = login("capitan1", CLAVE);
  const get = (p) => leerRespuesta(auth.doGet({ parameter: p }));
  assert.equal(get({ op: "log", token, seccion: "Publicadores" }).ok, true);
  assert.equal(get({ op: "log", token: "inventado", seccion: "X" }).ok, false);
  const filas = entorno.planillas[ID_PLANILLA].hoja("Accesos")._datos;
  assert.ok(filas.some(f => f[1] === "capitan1" && f[4] === "Entró a sección" && f[5] === "Publicadores"));
  assert.ok(!filas.some(f => f[5] === "X"));
});

test("accesos: la lista solo la ve sinchausti, del más nuevo al más viejo", () => {
  const { auth, login } = entornoCuentas();
  const get = (p) => leerRespuesta(auth.doGet({ parameter: p }));
  const capitan = login("capitan1", CLAVE).token;
  get({ op: "log", token: capitan, seccion: "Primera" });
  get({ op: "log", token: capitan, seccion: "Segunda" });
  assert.equal(get({ op: "accesos", token: capitan }).error, "sin_permiso");
  const admin = login("sinchausti", CLAVE_ADMIN).token;
  const r = get({ op: "accesos", token: admin });
  assert.equal(r.ok, true);
  assert.equal(r.accesos[0].usuario, "sinchausti", "el último evento (su login) va primero");
  const secciones = r.accesos.map(a => a.seccion);
  assert.ok(secciones.indexOf("Segunda") < secciones.indexOf("Primera"));
});

test("el apiToken del login vence a las 12 horas", () => {
  const { login } = entornoCuentas();
  const { apiToken } = login("capitan1", CLAVE);
  const datos = JSON.parse(Buffer.from(apiToken.split(".")[0], "base64").toString("utf8"));
  assert.equal(datos.exp - 1_800_000_000_000, 12 * 3600 * 1000);
});

test("JSONP de Auth: un callback que no es un nombre de función se ignora (JSON plano)", () => {
  const { auth } = entornoAuth();
  const salida = (cb) => auth.doGet({ parameter: { action: "nada", callback: cb } }).getContent();
  assert.match(salida("miFuncion"), /^miFuncion\(/);
  assert.match(salida("alert(1)//"), /^\{"ok":false/);
});

test("R1: Revisitas ya no responde (no lee ni escribe sin sesión)", () => {
  const { entorno, auth } = entornoAuth();
  const get = (p) => leerRespuesta(auth.doGet({ parameter: p }));
  assert.equal(get({ action: "list", user: "capitan1" }).error, "unknown_action");
  const r = get({ action: "save", user: "capitan1", nombre: "X", direccion: "Calle 1" });
  assert.equal(r.error, "unknown_action");
  assert.equal(entorno.planillas[ID_PLANILLA].getSheetByName("RevisitasEstudios"), null, "no crea la pestaña");
});
