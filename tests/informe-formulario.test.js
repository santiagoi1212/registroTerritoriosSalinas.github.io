// Tests del formulario del informe de predicación (informes/script.js) con
// una página simulada mínima: qué lista de nombres muestra, qué campos se
// mandan según lo que se contesta, y el mes que viene preseleccionado.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const CODIGO = fs.readFileSync(path.join(__dirname, "..", "informes", "script.js"), "utf8");

function elemento(id, extra) {
  const clases = new Set(extra && extra.hidden ? ["hidden"] : []);
  const oyentes = {};
  const el = {
    id, value: "", textContent: "", className: "", disabled: false, required: false, style: {}, checked: false,
    _hijos: [],
    classList: {
      add: (c) => clases.add(c), remove: (c) => clases.delete(c), contains: (c) => clases.has(c),
      toggle: (c, si) => (si === undefined ? (clases.has(c) ? clases.delete(c) : clases.add(c)) : si ? clases.add(c) : clases.delete(c)),
    },
    addEventListener: (t, fn) => { (oyentes[t] = oyentes[t] || []).push(fn); },
    disparar: (t, ev) => (oyentes[t] || []).forEach(fn => fn(Object.assign({ preventDefault() {}, target: el }, ev))),
    appendChild(h) { el._hijos.push(h); },
    focus() {},
    set innerHTML(_) { el._hijos = []; },
    get options() { return el._hijos; },
  };
  return Object.assign(el, extra);
}

// opciones.publicadores: lo que responde ?action=publicadores
// opciones.ahora: fecha "de hoy"
function cargarFormulario(opciones) {
  opciones = opciones || {};
  const pedidos = [];
  const radios = {
    participo: ["Si", "No"].map(v => elemento("participo-" + v, { name: "participo", value: v })),
    "tiene-credito": ["Si", "No"].map(v => elemento("credito-" + v, { name: "tiene-credito", value: v })),
  };
  const mes = elemento("mes"); const anio = elemento("anio");
  mes._hijos = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"].map(v => ({ value: v }));
  anio._hijos = ["2025", "2026", "2027"].map(v => ({ value: v }));
  const els = { mes, anio };
  const form = elemento("form-predicacion", {
    checkValidity: () => true, reportValidity() {}, reset() {},
    querySelector(sel) {
      const m = sel.match(/name="([^"]+)"\]:checked/);
      return m ? (radios[m[1]] || []).find(r => r.checked) || null : null;
    },
    querySelectorAll(sel) {
      const m = sel.match(/name="([^"]+)"/);
      return m ? radios[m[1]] || [] : [];
    },
  });
  els["form-predicacion"] = form;
  ["campo-credito", "campo-credito-horas", "campos-participacion", "nombre-otro"].forEach(id => { els[id] = elemento(id, { hidden: true }); });
  const document = {
    getElementById: (id) => els[id] || (els[id] = elemento(id)),
    createElement: () => ({ value: "", textContent: "" }),
  };
  const almacen = new Map(opciones.cache ? [["salinas_informe_publicadores_cache_v1", JSON.stringify(opciones.cache)]] : []);
  if (opciones.pendientes) almacen.set("salinas_informes_pendientes_v1", JSON.stringify(opciones.pendientes));
  const localStorage = { getItem: (k) => (almacen.has(k) ? almacen.get(k) : null), setItem: (k, v) => almacen.set(k, String(v)) };
  const ahora = opciones.ahora || new Date(2026, 2, 15).getTime();
  const DateFalso = class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(ahora); }
    static now() { return ahora; }
  };
  const fetchFalso = async (url, init) => {
    pedidos.push({ url: String(url), init });
    if (init && init.method === "POST") {
      if (opciones.postSinRed && opciones.postSinRed()) throw new TypeError("Failed to fetch");
      return { json: async () => (opciones.respuestaEnvio || { status: "ok" }) };
    }
    return { json: async () => ({ status: "ok", publicadores: opciones.publicadores || [] }) };
  };
  const window = { AuthApp: opciones.token ? { getApiToken: () => opciones.token } : undefined };
  const listo = new Function("document", "window", "AuthApp", "localStorage", "fetch", "Date", "FormData", "setTimeout", "console",
    CODIGO + "\n;return { cargarPublicadores, poblarNombres, sanearInput, soloEnteros, soloDecimales };")(
    document, window, window.AuthApp, localStorage, fetchFalso, DateFalso, FormData, setTimeout, { error() {}, log() {} });
  const $ = (id) => document.getElementById(id);
  const esperar = () => new Promise(r => setImmediate(r));
  const enviar = async () => { $("form-predicacion").disparar("submit"); await esperar(); await esperar(); };
  const ultimoEnvio = () => {
    const p = pedidos.filter(x => x.init && x.init.method === "POST").pop();
    return p ? Object.fromEntries(p.init.body.entries()) : null;
  };
  return { $, radios, pedidos, almacen, listo, esperar, enviar, ultimoEnvio };
}

const PUBLICADORES = [
  { grupo: "2", nombre: "Zoe Zeta" }, { grupo: "2", nombre: "Ana Alfa" },
  { grupo: "10", nombre: "Diego Diez" }, { grupo: "1", nombre: "Uno Solo" },
];

test("formulario: preselecciona el mes anterior y su año (en enero, diciembre del año pasado)", () => {
  const marzo = cargarFormulario({ ahora: new Date(2026, 2, 31).getTime() });
  assert.equal(marzo.$("mes").value, "Febrero");
  assert.equal(marzo.$("anio").value, "2026");
  const enero = cargarFormulario({ ahora: new Date(2027, 0, 5).getTime() });
  assert.equal(enero.$("mes").value, "Diciembre");
  assert.equal(enero.$("anio").value, "2026");
});

test("formulario: los grupos se ordenan como números y los nombres alfabéticamente, con 'Otro' al final", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES });
  await f.esperar(); await f.esperar();
  assert.deepEqual(f.$("grupo").options.map(o => o.value), ["1", "2", "10"]);
  f.$("grupo").value = "2";
  f.$("grupo").disparar("change");
  assert.deepEqual(f.$("nombre").options.map(o => o.value), ["Ana Alfa", "Zoe Zeta", "__otro__"]);
  assert.equal(f.$("resto-formulario").disabled, false);
});

test("formulario: la lista se guarda en caché media hora; con caché vigente no se pide a Google", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES });
  await f.esperar(); await f.esperar();
  assert.equal(f.pedidos.length, 1);
  assert.match(f.pedidos[0].url, /action=publicadores/);
  const cache = JSON.parse(f.almacen.get("salinas_informe_publicadores_cache_v1"));
  const otra = cargarFormulario({ cache });
  await otra.esperar();
  assert.equal(otra.pedidos.length, 0);
  assert.deepEqual(otra.$("grupo").options.map(o => o.value), ["1", "2", "10"]);
});

test("formulario: participó 'No' -> no se mandan horas, cursos, crédito ni comentarios", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES });
  await f.esperar();
  Object.assign(f.$("grupo"), { value: "2" });
  Object.assign(f.$("nombre"), { value: "Ana Alfa" });
  f.$("situacion").value = "Precursor Regular";
  f.$("horas").value = "30"; f.$("cursos").value = "2"; f.$("comentarios").value = "nota"; f.$("credito").value = "5";
  f.radios.participo[1].checked = true;
  f.radios["tiene-credito"][0].checked = true;
  await f.enviar();
  const d = f.ultimoEnvio();
  assert.equal(d.participo, "No");
  assert.equal(d.horas, "");
  assert.equal(d.cursos, "");
  assert.equal(d.credito, "");
  assert.equal(d.comentarios, "");
  assert.equal(d.nombre, "Ana Alfa");
});

test("formulario: el crédito solo viaja si es Precursor Regular y contestó que tiene crédito", async () => {
  const casos = [
    { situacion: "Precursor Regular", credito: true, esperado: "5" },
    { situacion: "Precursor Regular", credito: false, esperado: "" },
    { situacion: "Precursor Auxiliar 30 horas", credito: true, esperado: "" },
  ];
  for (const c of casos) {
    const f = cargarFormulario({ publicadores: PUBLICADORES });
    await f.esperar();
    f.$("grupo").value = "2"; f.$("nombre").value = "Ana Alfa";
    f.$("situacion").value = c.situacion;
    f.$("horas").value = "40"; f.$("credito").value = "5";
    f.radios.participo[0].checked = true;
    f.radios["tiene-credito"][c.credito ? 0 : 1].checked = true;
    await f.enviar();
    const d = f.ultimoEnvio();
    assert.equal(d.credito, c.esperado, JSON.stringify(c));
    assert.equal(d.horas, "40");
  }
});

test("formulario: las horas son obligatorias para Precursor Auxiliar y Regular, solo si participó", async () => {
  const casos = [
    ["Precursor Auxiliar 15 horas", true], ["Precursor Auxiliar 30 horas", true], ["Precursor Regular", true],
    ["Precursor Especial", false], ["Publicador", false],
  ];
  const f = cargarFormulario({ publicadores: PUBLICADORES });
  await f.esperar();
  const participo = (si) => {
    f.radios.participo[0].checked = si; f.radios.participo[1].checked = !si;
    f.radios.participo[si ? 0 : 1].disparar("change");
  };
  for (const [situacion, obligatorias] of casos) {
    f.$("situacion").value = situacion;
    f.$("situacion").disparar("change");
    participo(true);
    assert.equal(f.$("horas").required, obligatorias, situacion);
    assert.equal(f.$("horas-asterisco").classList.contains("hidden"), !obligatorias, situacion);
    participo(false);
    assert.equal(f.$("horas").required, false, situacion + " sin participar");
  }
  // También si la situación se cambia después de contestar que participó.
  participo(true);
  f.$("situacion").value = "Precursor Regular"; f.$("situacion").disparar("change");
  assert.equal(f.$("horas").required, true);
  f.$("situacion").value = "Publicador"; f.$("situacion").disparar("change");
  assert.equal(f.$("horas").required, false);
});

test("formulario: 'Otro (no está en la lista)' manda el nombre escrito a mano", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES });
  await f.esperar();
  f.$("grupo").value = "2";
  f.$("nombre").value = "__otro__";
  f.$("nombre").disparar("change");
  assert.equal(f.$("nombre-otro").classList.contains("hidden"), false);
  assert.equal(f.$("nombre-otro").required, true);
  f.$("nombre-otro").value = "  Nueva Persona  ";
  f.radios.participo[1].checked = true;
  await f.enviar();
  assert.equal(f.ultimoEnvio().nombre, "Nueva Persona");
});

test("formulario: sin sesión no manda token; con sesión del portal lo manda", async () => {
  const sin = cargarFormulario({ publicadores: PUBLICADORES });
  await sin.esperar();
  sin.radios.participo[1].checked = true;
  await sin.enviar();
  assert.equal(sin.ultimoEnvio().token, undefined);
  const con = cargarFormulario({ publicadores: PUBLICADORES, token: "tok.firma" });
  await con.esperar();
  assert.match(con.pedidos[0].url, /&token=tok\.firma/);
  con.radios.participo[1].checked = true;
  await con.enviar();
  assert.equal(con.ultimoEnvio().token, "tok.firma");
});

test("formulario: si Google responde error, avisa y deja enviar de nuevo", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES, respuestaEnvio: { status: "error", message: "x" } });
  await f.esperar();
  f.radios.participo[1].checked = true;
  await f.enviar();
  assert.match(f.$("mensaje").textContent, /error al guardar/);
  assert.equal(f.$("btn-enviar").disabled, false);
});

test("formulario: los campos de horas solo aceptan números (y una sola coma o punto)", () => {
  const f = cargarFormulario();
  const evento = (key, value) => { let frenado = false; return { e: { key, target: { value }, preventDefault() { frenado = true; } }, frenado: () => frenado }; };
  let x = evento("a", ""); f.listo.soloEnteros(x.e); assert.equal(x.frenado(), true);
  x = evento("7", ""); f.listo.soloEnteros(x.e); assert.equal(x.frenado(), false);
  x = evento(",", "3,5"); f.listo.soloDecimales(x.e); assert.equal(x.frenado(), true, "segunda coma");
  x = evento(".", "3"); f.listo.soloDecimales(x.e); assert.equal(x.frenado(), false);
  const pegado = { target: { value: "1a2,5h" } };
  f.listo.sanearInput(pegado, true);
  assert.equal(pegado.target.value, "12,5");
  const entero = { target: { value: "1.5" } };
  f.listo.sanearInput(entero, false);
  assert.equal(entero.target.value, "15");
});

// --- Sin conexión: el informe se guarda y se manda después ---
function sinRed(f) {
  // A partir de ahora los POST fallan como sin señal (fetch rechaza).
  f.redCaida = true;
}

test("formulario sin conexión: si el envío no llega a Google, se guarda en el celular y se manda al volver la señal", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES, postSinRed: () => f.redCaida });
  await f.esperar();
  sinRed(f);
  f.$("grupo").value = "2"; f.$("nombre").value = "Ana Alfa";
  f.radios.participo[1].checked = true;
  await f.enviar();
  assert.match(f.$("mensaje").textContent, /Sin conexión.*Ana Alfa \(Febrero 2026\).*guardado/);
  const guardados = JSON.parse(f.almacen.get("salinas_informes_pendientes_v1"));
  assert.equal(guardados.length, 1);
  assert.equal(guardados[0].datos.nombre, "Ana Alfa");
  assert.equal(f.$("pendientes").classList.contains("hidden"), false);
  assert.match(f.$("pendientes-texto").textContent, /1 informe guardado/);

  // Botón "Enviar ahora" todavía sin señal: sigue guardado.
  f.$("btn-reenviar").disparar("click"); await f.esperar(); await f.esperar();
  assert.equal(JSON.parse(f.almacen.get("salinas_informes_pendientes_v1")).length, 1);

  // Vuelve la señal.
  f.redCaida = false;
  f.$("btn-reenviar").disparar("click"); await f.esperar(); await f.esperar(); await f.esperar();
  assert.equal(f.ultimoEnvio().nombre, "Ana Alfa");
  assert.deepEqual(JSON.parse(f.almacen.get("salinas_informes_pendientes_v1")), []);
  assert.match(f.$("mensaje").textContent, /Se envió el informe guardado de Ana Alfa/);
  assert.equal(f.$("pendientes").classList.contains("hidden"), true);
});

test("formulario sin conexión: lo guardado se manda solo al abrir la página; si Google lo rechaza, se avisa y se saca", async () => {
  const pendientes = [
    { datos: { grupo: "2", nombre: "Ana Alfa", mes: "Enero", anio: "2026", participo: "No" }, guardado: 1 },
  ];
  const ok = cargarFormulario({ publicadores: PUBLICADORES, pendientes });
  for (let i = 0; i < 6; i++) await ok.esperar();
  assert.equal(ok.ultimoEnvio().mes, "Enero");
  assert.deepEqual(JSON.parse(ok.almacen.get("salinas_informes_pendientes_v1")), []);

  const mal = cargarFormulario({ publicadores: PUBLICADORES, pendientes, respuestaEnvio: { status: "error", message: "rechazado" } });
  for (let i = 0; i < 6; i++) await mal.esperar();
  assert.match(mal.$("mensaje").textContent, /No se pudo guardar el informe de Ana Alfa \(Enero 2026\): rechazado/);
  assert.deepEqual(JSON.parse(mal.almacen.get("salinas_informes_pendientes_v1")), []);
});

test("formulario: un error que respondió Google no se guarda para después", async () => {
  const f = cargarFormulario({ publicadores: PUBLICADORES, respuestaEnvio: { status: "error", message: "x" } });
  await f.esperar();
  f.radios.participo[1].checked = true;
  await f.enviar();
  assert.equal(f.almacen.has("salinas_informes_pendientes_v1"), false);
});
