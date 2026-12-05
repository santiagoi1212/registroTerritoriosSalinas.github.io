// Tests de app-auth.js (el login del lado del navegador) bajo Node, con un
// document.cookie, fetch, reloj y setInterval simulados: cómo se guarda la
// sesión, cómo vence por inactividad y qué se le manda al servidor.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ARCHIVO = path.join(__dirname, "..", "app-auth.js");
const CODIGO = fs.readFileSync(ARCHIVO, "utf8");
const AUTH_URL = "https://auth.example/exec";

function crearNavegador(opciones) {
  opciones = opciones || {};
  let ahora = 1_800_000_000_000;
  const cookies = new Map(); // nombre -> { valor, vence }
  const intervalos = [];
  const pedidos = [];
  const avisos = [];

  const document = {
    get cookie() {
      return [...cookies.entries()].filter(([, c]) => c.vence > ahora).map(([n, c]) => n + "=" + c.valor).join("; ");
    },
    set cookie(texto) {
      const partes = texto.split(";").map(s => s.trim());
      const [nombre, ...resto] = partes[0].split("=");
      const valor = resto.join("=");
      const expira = partes.find(p => /^expires=/i.test(p));
      const vence = expira ? Date.parse(expira.slice(8)) : Infinity;
      if (vence <= ahora) cookies.delete(nombre); else cookies.set(nombre, { valor, vence });
    },
    getElementById: (id) => (opciones.esPortal && id === "sidebar-nav" ? {} : null),
    addEventListener() {},
    title: "Página de prueba · Portal",
  };
  const respuestaLogin = opciones.respuestaLogin || { ok: true, user: "capitan1", role: "capitan", nombre: "Juan", apellido: "Pérez", token: "tok-cache", apiToken: "api.firma" };
  const fetchFalso = async (url, init) => {
    pedidos.push({ url: String(url), init: init || {} });
    if (opciones.redCaida) throw new Error("sin red");
    return { json: async () => respuestaLogin };
  };
  const window = { APP_CONFIG: { AUTH_API_URL: AUTH_URL }, showToast: (t) => avisos.push(t) };
  window.top = window;
  const DateFalso = class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(ahora); }
    static now() { return ahora; }
  };
  const setIntervalFalso = (fn) => { intervalos.push(fn); return intervalos.length; };

  new Function("window", "document", "fetch", "Date", "setInterval", "location", "console", CODIGO)(
    window, document, fetchFalso, DateFalso, setIntervalFalso, { pathname: "/prueba.html" }, { error() {}, warn() {}, log() {} }
  );
  return {
    AuthApp: window.AuthApp, window, document, pedidos, avisos, cookies,
    avanzar(ms) { ahora += ms; },
    tic() { intervalos.forEach(fn => fn()); }, // una vuelta del vigilante de la cookie
  };
}

const sesionCookie = (nav) => JSON.parse(decodeURIComponent(nav.cookies.get("salinas_auth").valor));

test("login: va por POST con la contraseña en el cuerpo, nunca en la URL", async () => {
  const nav = crearNavegador();
  const r = await nav.AuthApp.doLogin("capitan1", "secreta");
  assert.equal(r.ok, true);
  const p = nav.pedidos[0];
  assert.equal(p.url, AUTH_URL);
  assert.equal(p.init.method, "POST");
  assert.ok(!p.url.includes("secreta"));
  assert.deepEqual(JSON.parse(p.init.body), { op: "login", username: "capitan1", password: "secreta" });
  assert.match(p.init.headers["Content-Type"], /^text\/plain/, "text/plain evita el preflight de CORS");
});

test("login: guarda usuario, rol, nombre y tokens en la cookie (no la contraseña)", async () => {
  const nav = crearNavegador();
  await nav.AuthApp.doLogin("capitan1", "secreta");
  assert.equal(nav.AuthApp.isLogged(), true);
  assert.equal(nav.AuthApp.getRole(), "capitan");
  assert.equal(nav.AuthApp.getDisplayName(), "Juan Pérez");
  assert.equal(nav.AuthApp.getApiToken(), "api.firma");
  const c = sesionCookie(nav);
  assert.deepEqual(c, { u: "capitan1", r: "capitan", n: "Juan Pérez", t: "tok-cache", a: "api.firma" });
  assert.ok(!JSON.stringify(c).includes("secreta"));
});

test("login: clave incorrecta, red caída o servidor viejo -> no queda logueado", async () => {
  for (const [opciones, mensaje] of [
    [{ respuestaLogin: { ok: false } }, /inválidos/],
    [{ redCaida: true }, /red/],
    [{ respuestaLogin: { ok: false, error: "use_action_via_GET" } }, /no está actualizado/],
  ]) {
    const nav = crearNavegador(opciones);
    const r = await nav.AuthApp.doLogin("capitan1", "x");
    assert.equal(r.ok, false);
    assert.match(r.message, mensaje);
    assert.equal(nav.AuthApp.isLogged(), false);
    assert.equal(nav.cookies.has("salinas_auth"), false);
  }
});

test("login: sin AUTH_API_URL configurada no pega a la red", async () => {
  const nav = crearNavegador();
  nav.window.APP_CONFIG = {};
  const r = await nav.AuthApp.doLogin("a", "b");
  assert.equal(r.ok, false);
  assert.equal(nav.pedidos.length, 0);
});

test("sesión: vence a los 30 minutos sin actividad y el vigilante cierra la sesión", async () => {
  const nav = crearNavegador();
  await nav.AuthApp.doLogin("capitan1", "secreta");
  nav.avanzar(29 * 60 * 1000);
  nav.tic();
  assert.equal(nav.AuthApp.isLogged(), true, "a los 29 minutos sigue");
  nav.avanzar(2 * 60 * 1000);
  nav.tic();
  assert.equal(nav.AuthApp.isLogged(), false);
  assert.ok(nav.avisos.some(t => /expiró por inactividad/.test(t)));
  assert.equal(nav.AuthApp.getApiToken(), null);
});

test("sesión: el estado se recupera de la cookie al cargar otra página (restore)", async () => {
  const nav = crearNavegador();
  await nav.AuthApp.doLogin("capitan1", "secreta");
  const cookieGuardada = nav.cookies.get("salinas_auth");
  const otra = crearNavegador();
  otra.cookies.set("salinas_auth", cookieGuardada);
  assert.equal(otra.AuthApp.isLogged(), false, "antes de restore no hay estado en memoria");
  assert.equal(otra.AuthApp.getApiToken(), "api.firma", "pero el token se lee de la cookie");
  assert.deepEqual(otra.AuthApp.getSesionGuardada(), { username: "capitan1", role: "capitan", nombreCompleto: "Juan Pérez" });
  await otra.AuthApp.restore();
  assert.equal(otra.AuthApp.isLogged(), true);
  assert.equal(otra.AuthApp.getUsername(), "capitan1");
});

test("sesión: una cookie corrupta no rompe la página y cuenta como sin sesión", async () => {
  const nav = crearNavegador();
  nav.cookies.set("salinas_auth", { valor: "%7Bno-es-json", vence: Infinity });
  await nav.AuthApp.restore();
  assert.equal(nav.AuthApp.isLogged(), false);
  assert.equal(nav.AuthApp.getApiToken(), null);
  assert.equal(nav.AuthApp.getSesionGuardada(), null);
});

test("sesión: un login hecho en el portal lo toma un iframe que estaba sin sesión", async () => {
  const iframe = crearNavegador();
  await iframe.AuthApp.restore();
  let avisos = 0;
  iframe.AuthApp.onChange(() => avisos++);
  iframe.cookies.set("salinas_auth", { valor: encodeURIComponent(JSON.stringify({ u: "ana", r: "publicador", a: "tok" })), vence: Infinity });
  iframe.tic();
  assert.equal(iframe.AuthApp.isLogged(), true);
  assert.equal(iframe.AuthApp.getUsername(), "ana");
  assert.equal(avisos, 1);
});

test("logout: borra la cookie, avisa y anota el cierre de sesión", async () => {
  const nav = crearNavegador();
  await nav.AuthApp.doLogin("capitan1", "secreta");
  nav.AuthApp.logout();
  assert.equal(nav.AuthApp.isLogged(), false);
  assert.equal(nav.cookies.has("salinas_auth"), false);
  const log = nav.pedidos.find(p => p.url.includes("op=log"));
  assert.ok(log, "se anota en Accesos");
  assert.match(log.url, /evento=logout/);
  assert.match(log.url, /token=tok-cache/);
});

test("registro de accesos: la misma sección no se anota dos veces seguidas en menos de un minuto", async () => {
  const nav = crearNavegador();
  await nav.AuthApp.doLogin("capitan1", "secreta");
  const logs = () => nav.pedidos.filter(p => p.url.includes("op=log")).length;
  nav.AuthApp.registrarSeccion("Publicadores");
  nav.AuthApp.registrarSeccion("Publicadores");
  assert.equal(logs(), 1);
  nav.AuthApp.registrarSeccion("Mapa");
  assert.equal(logs(), 2);
  nav.avanzar(61 * 1000);
  nav.AuthApp.registrarSeccion("Mapa");
  assert.equal(logs(), 3);
});

test("registro de accesos: sin sesión no se manda nada", () => {
  const nav = crearNavegador();
  nav.AuthApp.registrarSeccion("Publicadores");
  assert.equal(nav.pedidos.length, 0);
});

test("restore: una página abierta suelta (fuera del portal) se anota como '(directo)'; el portal no", async () => {
  const valor = encodeURIComponent(JSON.stringify({ u: "ana", r: "publicador", t: "tok" }));
  const suelta = crearNavegador();
  suelta.cookies.set("salinas_auth", { valor, vence: Infinity });
  await suelta.AuthApp.restore();
  assert.ok(suelta.pedidos.some(p => /seccion=P%C3%A1gina%20de%20prueba%20\(directo\)/.test(p.url)));
  const portal = crearNavegador({ esPortal: true });
  portal.cookies.set("salinas_auth", { valor, vence: Infinity });
  await portal.AuthApp.restore();
  assert.equal(portal.pedidos.length, 0);
});
