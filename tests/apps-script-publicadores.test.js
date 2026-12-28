// Backend de Publicadores (google-apps-script-publicadores.js) corriendo
// sobre un Apps Script simulado: verifica las acciones y, sobre todo, cuánto
// lee de la planilla cada pedido (aperturas, lecturas, celdas) y que la
// caché del servidor (CacheService) haga su trabajo.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");
const { PROPIEDADES_PRUEBA, tokenFirmado } = require("./helpers/sesion-falsa");

const ARCHIVO = path.join(__dirname, "..", "google-apps-script-publicadores.js");
const ARCHIVO_AUTH = path.join(__dirname, "..", "google-apps-script-auth.js");
const AHORA = 1_800_000_000_000; // reloj inicial del simulador
const UNA_HORA = 3600 * 1000;
const ID_PLANILLA = "10iAtM2jSdqSOZ6ot0u-OILEm58BrO9dbnK_Lp4ks3qk";
const ENCABEZADOS = ["Grupo", "Nombre", "Sexo", "Estado", "DPA", "LinkDPA", "FechaVenceDPA", "UsoDatos", "LinkAutorizacion", "DatosPersonales", "DatosPersonalesFecha", "Notas"];
const FUNCIONES = ["doGet", "doPost"];

function publicadores(n) {
  const filas = [ENCABEZADOS];
  for (let i = 1; i <= n; i++) {
    filas.push([String((i % 5) + 1), "Persona Numero " + i, i % 2 ? "Masculino" : "Femenino", "Publicador",
      "Si", "https://drive.google.com/file/d/" + "x".repeat(33) + "/view", new Date(2027, 0, 31), "Si",
      "https://drive.google.com/file/d/" + "y".repeat(33) + "/view", "Si", "01/02/2026", ""]);
  }
  return filas;
}

function respuestas(n, personas) {
  const filas = [["Fecha de envío", "Número de grupo", "Nombre y Apellido", "Mes", "Año", "Participó", "Situación", "Cursos", "Horas", "Comentarios", "Horas de crédito"]];
  for (let i = 0; i < n; i++) {
    filas.push([new Date(2026, 0, 1 + i), "1", "Persona Numero " + ((i % personas) + 1), "enero", "2026", "Si", "Publicador", "", "", "", ""]);
  }
  return filas;
}

function preparar(opciones) {
  opciones = opciones || {};
  const entorno = crearEntorno({
    [ID_PLANILLA]: {
      Publicadores: opciones.publicadores || publicadores(3),
      Respuestas: opciones.respuestas || respuestas(6, 3),
    },
  }, { propiedades: opciones.propiedades || PROPIEDADES_PRUEBA, archivos: opciones.archivos });
  // datosConSesion: prueba el modo S4 (DATOS_PERSONALES_REQUIERE_SESION = true).
  const transformar = opciones.datosConSesion
    ? (codigo) => {
        const viejo = "const DATOS_PERSONALES_REQUIERE_SESION = false;";
        if (codigo.indexOf(viejo) === -1) throw new Error("No está " + viejo);
        return codigo.replace(viejo, "const DATOS_PERSONALES_REQUIERE_SESION = true;");
      }
    : null;
  const gas = cargarScript(ARCHIVO, entorno, FUNCIONES, transformar);
  // Por defecto los pedidos van con sesión de admin válida; los tests de
  // sesión pasan su propio token (o null = sin token).
  const tokenAdmin = tokenFirmado({ rol: "admin", exp: AHORA + 12 * UNA_HORA });
  const get = (action, extra) => leerRespuesta(gas.doGet({ parameter: Object.assign({ action, token: tokenAdmin }, extra) }));
  const postCon = (token, data) => {
    const cuerpo = token === null ? data : Object.assign({}, data, { token });
    return leerRespuesta(gas.doPost({ postData: { type: "text/plain", contents: JSON.stringify(cuerpo) }, parameter: {} }));
  };
  const post = (data) => postCon(tokenAdmin, data);
  return { entorno, gas, get, post, postCon, hoja: () => entorno.planillas[ID_PLANILLA].hoja("Publicadores") };
}

// --- Datos personales sin sesión (DATOS_PERSONALES_REQUIERE_SESION = false) ---
test("datos personales abiertos: sin token se lee la lista, se leen y se guardan los datos de cualquiera", () => {
  const { get, postCon, entorno } = preparar();
  const lista = get("listaDatosPersonales", { token: undefined });
  assert.equal(lista.status, "ok");
  assert.equal(lista.publicadores.length, 3);
  assert.deepEqual(Object.keys(lista.publicadores[0]).sort(), ["Grupo", "Nombre", "UsoDatos"],
    "la lista pública no trae DPA, notas ni links");
  const datos = get("datosPersonales", { token: undefined, nombre: "Persona Numero 1" });
  assert.notEqual(datos.codigo, "sin_sesion");
  entorno.reiniciarContadores();
  const r = postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "Calle 1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(entorno.contadores.escrituras > 0);
});

test("datos personales: se guarda con cualquier campo suelto y lo que no se manda no se borra", () => {
  const { postCon, post, get, entorno } = preparar();
  const nombre = "Persona Numero 2";
  const guardar = (d) => assert.equal(postCon(null, Object.assign({ action: "guardarDatosPersonales", nombre }, d)).ok, true);
  const leer = () => get("datosPersonales", { nombre }).datos;
  guardar({ telefonoCelular: "099 111 222" });
  guardar({ mutualista: "CASMU" });
  assert.equal(leer().telefonoCelular, "099 111 222", "un guardado parcial conserva el resto");
  assert.equal(leer().mutualista, "CASMU");
  guardar({ mutualista: "" });
  assert.equal(leer().mutualista, "", "mandado vacío sí se borra");
  assert.equal(post({ action: "actualizarDatosPersonalesAdmin", nombre, direccion: "Calle 1" }).ok, true);
  assert.equal(leer().telefonoCelular, "099 111 222");
  assert.equal(leer().direccion, "Calle 1");
  assert.equal(entorno.planillas[ID_PLANILLA].hoja("DatosPersonales").getLastRow(), 2, "una sola fila por persona");
});

test("datos personales: un teléfono que empieza con + se guarda como texto, no como fórmula", () => {
  const { postCon, entorno } = preparar();
  postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 1", telefonoFamiliar: "+598 99 123 456", telefonoCelular: "099 111 222" });
  const fila = entorno.planillas[ID_PLANILLA].hoja("DatosPersonales")._datos[1];
  assert.equal(fila[18], "'+598 99 123 456");
  assert.equal(fila[5], "099 111 222", "el resto queda igual");
});

test("datos personales: el formulario, la ficha y el servidor tienen los mismos campos", () => {
  const { postCon, get, entorno } = preparar();
  const leerArchivo = (f) => require("node:fs").readFileSync(require("node:path").join(__dirname, "..", f), "utf8");
  const html = leerArchivo("datos-personales.html");
  const campos = [...html.matchAll(/ id="f-(\w+)"/g)].map(m => m[1]).filter(c => c !== "nombre")
    .concat([...new Set([...html.matchAll(/data-campo="(\w+)"/g)].map(m => m[1]))]).sort();
  const ficha = [...leerArchivo("publicadores/ficha.js").matchAll(/\{ campo: '(\w+)', label/g)].map(m => m[1]).sort();
  assert.deepEqual(ficha, campos);
  ["nombreLegal", "otroTelefono", "cabezaFamilia"].forEach(c => assert.ok(campos.includes(c), c));

  const nombre = "Persona Numero 1", datos = {};
  campos.forEach(c => { datos[c] = "valor " + c; });
  assert.equal(postCon(null, Object.assign({ action: "guardarDatosPersonales", nombre }, datos)).ok, true);
  assert.deepEqual(get("datosPersonales", { nombre }).datos, Object.assign({ nombre }, datos));
  assert.deepEqual(entorno.planillas[ID_PLANILLA].hoja("DatosPersonales")._datos[0].slice(19),
    ["Nombre y apellidos completos", "Otro teléfono", "Cabeza de familia"]);
});

test("datos personales abiertos: el resto de Publicadores sigue pidiendo sesión", () => {
  const { get, postCon } = preparar();
  assert.equal(get("publicadoresDetalle", { token: undefined }).codigo, "sin_sesion");
  ["actualizarDatosPersonalesAdmin", "cambiarGrupo", "eliminarPublicador"].forEach(action => {
    assert.equal(postCon(null, { action, nombre: "Persona Numero 1" }).codigo, "sin_sesion", action);
  });
});

// Persona 1: Uso de Datos "Si"; 2: vacío (sin cargar); 3: "No" (no autorizó).
function publicadoresConUsoDatos() {
  const filas = publicadores(3);
  filas[2][7] = "";
  filas[3][7] = "No";
  return filas;
}

test("requisito Uso de Datos: por defecto no se exige, salvo a quien dijo que No", () => {
  const { get, postCon } = preparar({ publicadores: publicadoresConUsoDatos() });
  assert.equal(get("configDatosPersonales", { token: undefined }).requiereUsoDatos, false);
  assert.equal(get("listaDatosPersonales", { token: undefined }).requiereUsoDatos, false);
  assert.equal(postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 1", direccion: "x" }).ok, true);
  assert.equal(postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "x" }).ok, true);
  const no = postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 3", direccion: "x" });
  assert.equal(no.ok, false);
  assert.match(no.error, /no autorizaste/);
});

test("requisito Uso de Datos: con REQUIERE_USO_DATOS = si, sin Uso de Datos no se guarda", () => {
  const { get, postCon } = preparar({
    publicadores: publicadoresConUsoDatos(),
    propiedades: Object.assign({}, PROPIEDADES_PRUEBA, { REQUIERE_USO_DATOS: "si" }),
  });
  assert.equal(get("configDatosPersonales", { token: undefined }).requiereUsoDatos, true);
  assert.equal(postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 1", direccion: "x" }).ok, true);
  const sin = postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "x" });
  assert.equal(sin.ok, false);
  assert.match(sin.error, /Todavía no tenés el Uso de Datos/);
});

test("requisito Uso de Datos: activar/desactivar desde el editor cambia la propiedad", () => {
  const entorno = crearEntorno({ [ID_PLANILLA]: { Publicadores: publicadores(3), Respuestas: respuestas(6, 3) } },
    { propiedades: PROPIEDADES_PRUEBA });
  const gas = cargarScript(ARCHIVO, entorno, ["doGet", "activarRequisitoUsoDatos", "desactivarRequisitoUsoDatos"]);
  const config = () => leerRespuesta(gas.doGet({ parameter: { action: "configDatosPersonales" } })).requiereUsoDatos;
  assert.equal(config(), false);
  gas.activarRequisitoUsoDatos();
  assert.equal(config(), true);
  gas.desactivarRequisitoUsoDatos();
  assert.equal(config(), false);
});

test("datos personales con sesión: la lista pública también pide sesión", () => {
  const { get } = preparar({ datosConSesion: true });
  assert.equal(get("listaDatosPersonales", { token: undefined }).codigo, "sin_sesion");
  assert.equal(get("listaDatosPersonales").status, "ok");
});

// --- Caché del servidor: cuánto se lee de la planilla ---

test("publicadoresDetalle: la primera lectura abre la planilla; las siguientes salen de la caché", () => {
  const { entorno, get } = preparar();
  const r1 = get("publicadoresDetalle");
  assert.equal(r1.status, "ok");
  assert.equal(r1.publicadores.length, 3);
  const aperturasPrimera = entorno.contadores.aperturas;
  assert.ok(aperturasPrimera >= 1);

  entorno.reiniciarContadores();
  for (let i = 0; i < 20; i++) get("publicadoresDetalle");
  assert.equal(entorno.contadores.aperturas, 0, "20 pedidos más sin tocar la planilla");
  assert.equal(entorno.contadores.lecturas, 0);
});

test("armar publicadoresDetalle abre la planilla una sola vez (Publicadores y Respuestas juntas)", () => {
  const { entorno, get } = preparar();
  get("publicadoresDetalle");
  assert.equal(entorno.contadores.aperturas, 1);
});

test("Respuestas se lee desde el final y se corta cuando aparecieron todos", () => {
  // 3 publicadores; 2.000 informes donde los últimos 300 ya los incluyen a los 3.
  const { entorno, get } = preparar({ respuestas: respuestas(2000, 3) });
  const r = get("publicadoresDetalle");
  assert.equal(r.publicadores.filter(p => p.SituacionInforme === "Publicador").length, 3);
  assert.ok(entorno.contadores.celdasLeidas < 2000 * 10 / 2, `leyó ${entorno.contadores.celdasLeidas} celdas`);
});

test("Respuestas: gana el informe más reciente aunque esté en otro bloque", () => {
  const filas = respuestas(1200, 3);
  // El informe más nuevo de Persona Numero 1 dice Precursor Regular.
  filas.push([new Date(2030, 0, 1), "1", "Persona Numero 1", "enero", "2030", "Si", "Precursor Regular", "", "", "", ""]);
  // Y un informe viejo con otra fecha más antigua al final (importado) no lo pisa.
  filas.push([new Date(2020, 0, 1), "1", "Persona Numero 1", "enero", "2020", "Si", "Publicador", "", "", "", ""]);
  const { get } = preparar({ respuestas: filas });
  const r = get("publicadoresDetalle");
  assert.equal(r.publicadores.find(p => p.Nombre === "Persona Numero 1").SituacionInforme, "Precursor Regular");
});

test("Respuestas: quien no informó en las últimas 4.000 filas queda sin situación (no se lee todo el historial)", () => {
  const filas = respuestas(1, 1); // un informe viejo de Persona Numero 1
  for (let i = 0; i < 4100; i++) filas.push([new Date(2027, 0, 1), "1", "Otra Persona " + i, "enero", "2027", "Si", "Publicador", "", "", "", ""]);
  const { get } = preparar({ respuestas: filas });
  const r = get("publicadoresDetalle");
  assert.equal(r.publicadores.find(p => p.Nombre === "Persona Numero 1").SituacionInforme, "");
});

test("la caché del servidor vence a la hora", () => {
  const { entorno, get } = preparar();
  get("publicadoresDetalle");
  entorno.avanzarReloj(59 * 60 * 1000);
  entorno.reiniciarContadores();
  get("publicadoresDetalle");
  assert.equal(entorno.contadores.aperturas, 0, "a los 59 minutos sigue en caché");
  entorno.avanzarReloj(2 * 60 * 1000);
  get("publicadoresDetalle");
  assert.ok(entorno.contadores.aperturas > 0, "a los 61 minutos vuelve a leer");
});

test("cualquier cambio desde el sitio (doPost) borra la caché: la próxima lectura trae lo nuevo", () => {
  const { entorno, get, post } = preparar();
  get("publicadoresDetalle");
  assert.equal(post({ action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).ok, true);
  entorno.reiniciarContadores();
  const r = get("publicadoresDetalle");
  assert.ok(entorno.contadores.aperturas > 0);
  assert.equal(r.publicadores.find(p => p.Nombre === "Persona Numero 1").Grupo, "5");
});

test("un doPost que falla (acción desconocida, nombre inexistente) NO borra la caché", () => {
  const { entorno, get, post } = preparar();
  get("publicadoresDetalle");
  assert.equal(post({ action: "algoQueNoExiste" }).ok, false);
  assert.equal(post({ action: "cambiarGrupo", nombre: "Nadie", grupo: "1" }).ok, false);
  entorno.reiniciarContadores();
  get("publicadoresDetalle");
  assert.equal(entorno.contadores.aperturas, 0);
});

test("enviar un informe mensual (FormData) sí borra la caché", () => {
  const { entorno, gas, get } = preparar();
  get("publicadoresDetalle");
  const salida = gas.doPost({ postData: { type: "application/x-www-form-urlencoded", contents: "" },
    parameter: { grupo: "1", nombre: "Persona Numero 1", mes: "diciembre", anio: "2026", participo: "Si", situacion: "Precursor Regular" } });
  assert.equal(JSON.parse(salida.getContent()).status, "ok");
  entorno.reiniciarContadores();
  const r = get("publicadoresDetalle");
  assert.ok(entorno.contadores.aperturas > 0);
  assert.equal(r.publicadores.find(p => p.Nombre === "Persona Numero 1").SituacionInforme, "Precursor Regular");
});

test("?action=publicadores (lista simple del formulario de informes) también usa caché", () => {
  const { entorno, get } = preparar();
  const r = get("publicadores");
  assert.equal(r.publicadores.length, 3);
  entorno.reiniciarContadores();
  for (let i = 0; i < 10; i++) get("publicadores");
  assert.equal(entorno.contadores.aperturas, 0);
});

test("acción desconocida en doGet: responde error sin abrir la planilla", () => {
  const { entorno, get } = preparar();
  assert.equal(get("cualquiera").status, "error");
  assert.equal(entorno.contadores.aperturas, 0);
});

// --- Acciones de Organizar grupos / alta / baja ---

test("cambiarGrupo con sinGrupo: deja la celda Grupo vacía", () => {
  const { post, hoja } = preparar();
  assert.equal(post({ action: "cambiarGrupo", nombre: "Persona Numero 2", sinGrupo: true }).ok, true);
  assert.equal(hoja()._datos[2][0], "");
});

test("cambiarGrupo sin grupo ni sinGrupo: error, no escribe", () => {
  const { entorno, post } = preparar();
  const r = post({ action: "cambiarGrupo", nombre: "Persona Numero 2" });
  assert.equal(r.ok, false);
  assert.equal(entorno.contadores.escrituras, 0);
});

test("cambiarGrupo de alguien que no existe: error claro", () => {
  const { post } = preparar();
  assert.match(post({ action: "cambiarGrupo", nombre: "Nadie", grupo: "1" }).error, /No se encontró/);
});

test("agregarPublicador: agrega la fila al final, con grupo o sin grupo", () => {
  const { post, hoja } = preparar();
  assert.equal(post({ action: "agregarPublicador", nombre: "Nueva Persona", grupo: "2", sexo: "Femenino" }).ok, true);
  assert.equal(post({ action: "agregarPublicador", nombre: "Sin Grupo", sinGrupo: true }).ok, true);
  const filas = hoja()._datos;
  assert.deepEqual(filas[filas.length - 2].slice(0, 3), ["2", "Nueva Persona", "Femenino"]);
  assert.deepEqual(filas[filas.length - 1].slice(0, 2), ["", "Sin Grupo"]);
});

test("agregarPublicador: rechaza el mismo nombre exacto", () => {
  const { post } = preparar();
  assert.match(post({ action: "agregarPublicador", nombre: "Persona Numero 1", grupo: "1" }).error, /Ya existe/);
});

test("agregarPublicador: rechaza el mismo nombre con otra mayúscula, tilde o espacios", () => {
  const { post } = preparar();
  assert.match(post({ action: "agregarPublicador", nombre: "persona  númerO 1", grupo: "1" }).error, /Ya existe/);
});

test("las acciones encuentran a la persona aunque el nombre llegue con otra mayúscula o tilde", () => {
  const { post, hoja } = preparar();
  assert.equal(post({ action: "cambiarGrupo", nombre: "persona número 2", grupo: "4" }).ok, true);
  assert.equal(hoja()._datos[2][0], "4");
});

test("renombrar: corregir solo mayúsculas o tildes del mismo nombre está permitido", () => {
  const { post, hoja } = preparar();
  assert.equal(post({ action: "renombrarPublicador", nombre: "Persona Numero 3", nuevoNombre: "Persona Número 3" }).ok, true);
  assert.equal(hoja()._datos[3][1], "Persona Número 3");
});

test("renombrar: no deja usar el nombre de otra persona", () => {
  const { post } = preparar();
  assert.match(post({ action: "renombrarPublicador", nombre: "Persona Numero 3", nuevoNombre: "persona numero 1" }).error, /Ya existe/);
});

test("eliminarPublicador: borra solo esa fila", () => {
  const { post, hoja } = preparar();
  assert.equal(post({ action: "eliminarPublicador", nombre: "Persona Numero 2" }).ok, true);
  const nombres = hoja()._datos.slice(1).map(f => f[1]);
  assert.deepEqual(nombres, ["Persona Numero 1", "Persona Numero 3"]);
});

// --- Sesión: token firmado del login (mejora S1 de docs/MEJORAS.md) ---

const token = (rol, venceEn, nombre) => tokenFirmado({ usuario: "persona", rol, nombre: nombre || "", exp: AHORA + (venceEn === undefined ? UNA_HORA : venceEn) });

test("sesión: sin token, toda acción de doPost se rechaza y no escribe nada", () => {
  const { entorno, postCon, hoja } = preparar({ datosConSesion: true });
  const acciones = [
    { action: "eliminarPublicador", nombre: "Persona Numero 1" },
    { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" },
    { action: "agregarPublicador", nombre: "Intruso", grupo: "1" },
    { action: "guardarDatosPersonales", nombre: "Persona Numero 1", direccion: "x" },
    { action: "subirDocumento", nombre: "Persona Numero 1", tipo: "DPA", fileBase64: "" },
    { action: "importarRespuestas", filas: [] },
    { action: "algoQueNoExiste" },
  ];
  acciones.forEach(a => {
    const r = postCon(null, a);
    assert.equal(r.ok, false, a.action);
    assert.equal(r.codigo, "sin_sesion", a.action);
  });
  assert.equal(entorno.contadores.escrituras, 0);
  assert.equal(entorno.contadores.aperturas, 0, "ni siquiera abre la planilla");
  assert.equal(hoja()._datos.length, 4);
});

test("sesión: un pedido rechazado no borra la caché del servidor", () => {
  const { entorno, get, postCon } = preparar();
  get("publicadoresDetalle");
  postCon(null, { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" });
  entorno.reiniciarContadores();
  get("publicadoresDetalle");
  assert.equal(entorno.contadores.aperturas, 0);
});

test("sesión: token vencido se rechaza", () => {
  const { postCon, entorno } = preparar();
  const t = token("admin", UNA_HORA);
  assert.equal(postCon(t, { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).ok, true, "todavía vigente");
  entorno.avanzarReloj(UNA_HORA + 1);
  const r = postCon(t, { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "4" });
  assert.equal(r.ok, false);
  assert.equal(r.codigo, "sesion_vencida");
});

test("sesión: firma inválida (otro secreto, o datos cambiados a mano) se rechaza", () => {
  const { postCon } = preparar();
  const otroSecreto = tokenFirmado({ rol: "admin", exp: AHORA + UNA_HORA, secreto: "otro" });
  assert.equal(postCon(otroSecreto, { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "token_invalido");

  // Un publicador se "asciende" a admin cambiando el JSON: la firma ya no coincide.
  const [, firma] = token("publicador").split(".");
  const falsificado = Buffer.from(JSON.stringify({ u: "persona", r: "admin", exp: AHORA + UNA_HORA })).toString("base64") + "." + firma;
  assert.equal(postCon(falsificado, { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "token_invalido");

  assert.equal(postCon("basura", { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "token_invalido");
});

test("sesión: rol insuficiente", () => {
  const { postCon, hoja } = preparar();
  const capitan = token("capitan");
  const publicador = token("publicador");

  // eliminar e importar respuestas: solo admin
  assert.equal(postCon(capitan, { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "sin_permiso");
  assert.equal(postCon(capitan, { action: "importarRespuestas", filas: [] }).codigo, "sin_permiso");
  // ediciones: admin o capitán, no publicador
  assert.equal(postCon(publicador, { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).codigo, "sin_permiso");
  assert.equal(postCon(publicador, { action: "agregarPublicador", nombre: "X", grupo: "1" }).codigo, "sin_permiso");
  // acción desconocida: se trata como solo admin
  assert.equal(postCon(capitan, { action: "algoQueNoExiste" }).codigo, "sin_permiso");
  assert.equal(hoja()._datos.length, 4, "nada se borró ni agregó");
});

test("sesión: token válido con el rol justo pasa", () => {
  const { postCon, hoja } = preparar();
  assert.equal(postCon(token("admin"), { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).ok, true);
  assert.equal(postCon(token("Admin"), { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "4" }).ok, true, "el rol no distingue mayúsculas");
  assert.equal(postCon(token("admin"), { action: "eliminarPublicador", nombre: "Persona Numero 3" }).ok, true);
  assert.equal(hoja()._datos.length, 3);
});

// --- Capitán: solo su grupo ---
// En publicadores(n), "Persona Numero i" está en el grupo (i % 5) + 1:
// con 7 personas, el grupo 2 tiene a la 1 y la 6; el 3, a la 2 y la 7.

const capitanDe = (nombre) => token("capitan", undefined, nombre);

test("capitán: publicadoresDetalle trae solo su grupo; admin, todos", () => {
  const { get } = preparar({ publicadores: publicadores(7) });
  const r = get("publicadoresDetalle", { token: capitanDe("Persona Numero 1") });
  assert.equal(r.grupo, "2");
  assert.deepEqual(r.publicadores.map(p => p.Nombre).sort(), ["Persona Numero 1", "Persona Numero 6"]);
  assert.equal(get("publicadoresDetalle", { token: token("admin") }).publicadores.length, 7);
});

test("capitán cuyo nombre no está en la lista: no ve a nadie y se avisa", () => {
  const { get } = preparar();
  for (const t of [capitanDe("Nadie Conocido"), token("capitan")]) {
    const r = get("publicadoresDetalle", { token: t });
    assert.equal(r.status, "ok");
    assert.equal(r.sinGrupo, true);
    assert.deepEqual(r.publicadores, []);
  }
});

test("el grupo cargado en la cuenta manda sobre el nombre (y sirve sin nombre en la lista)", () => {
  const { get, postCon } = preparar({ publicadores: publicadores(7) });
  // Persona Numero 1 está en el grupo 2, pero su cuenta dice grupo 3.
  const t = tokenFirmado({ usuario: "ngunaris", rol: "capitan", nombre: "Persona Numero 1", grupo: "3", exp: AHORA + UNA_HORA });
  const r = get("publicadoresDetalle", { token: t });
  assert.equal(r.grupo, "3");
  assert.deepEqual(r.publicadores.map(p => p.Nombre).sort(), ["Persona Numero 2", "Persona Numero 7"]);
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 2", estado: "Publicador" }).codigo, undefined);
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 6", estado: "Publicador" }).codigo, "otro_grupo");
  const sinNombre = tokenFirmado({ usuario: "prueba", rol: "capitan", nombre: "No Esta En La Lista", grupo: "3", exp: AHORA + UNA_HORA });
  assert.equal(get("publicadoresDetalle", { token: sinNombre }).publicadores.length, 2);
});

test("publicador: publicadoresDetalle trae solo su grupo", () => {
  const { get } = preparar({ publicadores: publicadores(7) });
  const r = get("publicadoresDetalle", { token: token("publicador", undefined, "Persona Numero 2") });
  assert.deepEqual(r.publicadores.map(p => p.Nombre).sort(), ["Persona Numero 2", "Persona Numero 7"]);
});

test("capitán: edita a la gente de su grupo, no la de otros", () => {
  const { postCon } = preparar({ publicadores: publicadores(7) });
  const t = capitanDe("Persona Numero 1");
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 6", estado: "Publicador" }).codigo, undefined, "mismo grupo");
  for (const cuerpo of [
    { action: "cambiarEstado", nombre: "Persona Numero 2", estado: "Publicador" },
    { action: "renombrarPublicador", nombre: "Persona Numero 2", nuevoNombre: "Otro" },
    { action: "borrarDocumento", nombre: "Persona Numero 2", tipo: "DPA" },
    { action: "cambiarUsoDatos", nombre: "Persona Numero 2", valor: "Si" },
    { action: "actualizarDatosPersonalesAdmin", nombre: "Persona Numero 2" },
    { action: "cambiarGrupo", nombre: "Persona Numero 2", sinGrupo: true },
  ]) {
    assert.equal(postCon(t, cuerpo).codigo, "otro_grupo", cuerpo.action);
  }
});

test("capitán: puede sacar a alguien de su grupo, pero no moverlo a otro grupo", () => {
  const { postCon, hoja } = preparar({ publicadores: publicadores(7) });
  const t = capitanDe("Persona Numero 1");
  assert.equal(postCon(t, { action: "cambiarGrupo", nombre: "Persona Numero 6", grupo: "4" }).codigo, "otro_grupo");
  const r = postCon(t, { action: "cambiarGrupo", nombre: "Persona Numero 6", sinGrupo: true });
  assert.equal(r.ok, true, r.error);
  const fila = hoja()._datos.find(f => f[1] === "Persona Numero 6");
  assert.equal(String(fila[0]), "", "queda pendiente de asignar");
});

test("capitán: agregar y eliminar publicadores son del admin", () => {
  const { postCon } = preparar();
  const t = capitanDe("Persona Numero 1");
  assert.equal(postCon(t, { action: "agregarPublicador", nombre: "Nuevo", grupo: "2" }).codigo, "sin_permiso");
  assert.equal(postCon(t, { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "sin_permiso");
  assert.equal(postCon(token("admin"), { action: "agregarPublicador", nombre: "Nuevo", grupo: "2" }).ok, true);
});

test("capitán: datos personales solo de su grupo", () => {
  const { get } = preparar({ datosConSesion: true, publicadores: publicadores(7) });
  const t = capitanDe("Persona Numero 1");
  assert.equal(get("datosPersonales", { token: t, nombre: "Persona Numero 6" }).codigo, undefined);
  assert.equal(get("datosPersonales", { token: t, nombre: "Persona Numero 2" }).codigo, "otra_persona");
});

test("sesión: guardarDatosPersonales alcanza con cualquier usuario logueado, si son sus datos", () => {
  const { postCon } = preparar();
  const r = postCon(token("publicador", undefined, "Persona Numero 1"), { action: "guardarDatosPersonales", nombre: "Persona Numero 1", direccion: "Calle 1" });
  assert.notEqual(r.codigo, "sin_permiso");
  assert.notEqual(r.codigo, "sin_sesion");
  assert.notEqual(r.codigo, "otra_persona");
});

// --- Rol "territorios": es un capitán (y maneja el mapa) ---

test("rol territorios: ve y edita a su grupo, como un capitán", () => {
  const { get, postCon } = preparar({ datosConSesion: true, publicadores: publicadores(7) });
  const t = token("territorios", undefined, "Persona Numero 1");
  assert.deepEqual(get("publicadoresDetalle", { token: t }).publicadores.map(p => p.Nombre).sort(), ["Persona Numero 1", "Persona Numero 6"]);
  assert.equal(get("datosPersonales", { token: t, nombre: "Persona Numero 1" }).codigo, undefined);
  assert.equal(get("datosPersonales", { token: t, nombre: "Persona Numero 6" }).codigo, undefined, "los de su grupo, sí");
  assert.equal(get("datosPersonales", { token: t, nombre: "Persona Numero 2" }).codigo, "otra_persona", "los de otro grupo, no");
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 6", estados: ["Publicador"] }).ok, true, "edita a su grupo");
  for (const action of ["cambiarEstado", "subirDocumento", "actualizarDatosPersonalesAdmin", "cambiarUsoDatos", "renombrarPublicador"]) {
    assert.equal(postCon(t, { action, nombre: "Persona Numero 2" }).codigo, "otro_grupo", action);
  }
  assert.equal(postCon(t, { action: "cambiarGrupo", nombre: "Persona Numero 6", grupo: "1" }).codigo, "otro_grupo", "mover es del admin");
  for (const action of ["agregarPublicador", "eliminarPublicador", "importarRespuestas"]) {
    assert.equal(postCon(t, { action, nombre: "Persona Numero 6" }).codigo, "sin_permiso", action);
  }
  assert.equal(get("cambios", { token: t }).codigo, "sin_permiso");
});

// --- S4: un publicador solo ve y guarda sus propios datos personales ---

test("S4: un publicador no puede leer los datos personales de otro", () => {
  const { get } = preparar({ datosConSesion: true });
  const propio = token("publicador", undefined, "Persona Numero 1");
  assert.equal(get("datosPersonales", { token: propio, nombre: "Persona Numero 2" }).codigo, "otra_persona");
  assert.equal(get("datosPersonales", { token: propio, nombre: "Persona Numero 1" }).codigo, undefined, "los propios pasan");
});

test("S4: el propio nombre coincide sin importar mayúsculas, tildes ni orden", () => {
  const { get } = preparar({ datosConSesion: true });
  for (const n of ["persona numero 1", "PERSONA NÚMERO 1", "Numero 1 Persona", "  Persona   Numero 1 "]) {
    assert.equal(get("datosPersonales", { token: token("publicador", undefined, n), nombre: "Persona Numero 1" }).codigo, undefined, n);
  }
  assert.equal(get("datosPersonales", { token: token("publicador", undefined, "Persona Numero"), nombre: "Persona Numero 1" }).codigo,
    "otra_persona", "un nombre incompleto no alcanza");
});

test("S4: cuenta sin nombre (o token viejo sin n) no ve datos de nadie", () => {
  const { get } = preparar({ datosConSesion: true });
  assert.equal(get("datosPersonales", { token: token("publicador"), nombre: "Persona Numero 1" }).codigo, "otra_persona");
  assert.equal(get("datosPersonales", { token: token("publicador"), nombre: "" }).codigo, "otra_persona");
});

test("S4: el admin ve y guarda los datos de cualquiera", () => {
  const { get, postCon } = preparar({ datosConSesion: true });
  assert.equal(get("datosPersonales", { token: token("admin"), nombre: "Persona Numero 2" }).codigo, undefined);
  assert.notEqual(postCon(token("admin"), { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "x" }).codigo, "otra_persona");
});

test("S4: un publicador no puede guardar datos personales a nombre de otro (y no se escribe nada)", () => {
  const { postCon, entorno } = preparar({ datosConSesion: true });
  const antes = entorno.contadores.escrituras;
  const r = postCon(token("publicador", undefined, "Persona Numero 1"), { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "x" });
  assert.equal(r.codigo, "otra_persona");
  assert.equal(entorno.contadores.escrituras, antes);
});

test("sesión: ?action=datosPersonales y publicadoresDetalle exigen token; ?action=publicadores no", () => {
  const { get } = preparar({ datosConSesion: true });
  ["datosPersonales", "publicadoresDetalle"].forEach(action => {
    const r = get(action, { token: undefined, nombre: "Persona Numero 1" });
    assert.equal(r.status, "error", action);
    assert.equal(r.codigo, "sin_sesion", action);
    assert.equal(get(action, { token: token("publicador", -1), nombre: "Persona Numero 1" }).codigo, "sesion_vencida", action);
    assert.equal(get(action, { token: token("publicador", undefined, "Persona Numero 1"), nombre: "Persona Numero 1" }).codigo, undefined, action + ": pasa la sesión");
  });
  assert.equal(get("publicadoresDetalle", { token: token("publicador") }).status, "ok");
  // lista grupo/nombre del formulario de informes, que se usa sin login
  assert.equal(get("publicadores", { token: undefined }).status, "ok");
});

test("sesión: el envío de informes (FormData) sigue abierto sin login", () => {
  const { gas, entorno } = preparar();
  const r = leerRespuesta(gas.doPost({
    postData: { type: "multipart/form-data", contents: "" },
    parameter: { grupo: "1", nombre: "Persona Numero 1", mes: "enero", anio: "2027", participo: "Si" },
  }));
  assert.equal(r.status, "ok");
  assert.equal(entorno.planillas[ID_PLANILLA].hoja("Respuestas")._datos.length, 8);
});

test("sesión: sin TOKEN_SECRET configurado se rechaza todo (no queda abierto por olvido)", () => {
  const { postCon, get } = preparar({ datosConSesion: true, propiedades: {} });
  assert.equal(postCon(token("admin"), { action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).codigo, "sin_secreto");
  assert.equal(get("datosPersonales", { nombre: "Persona Numero 1" }).codigo, "sin_secreto");
});

test("sesión: el token que firma el login (google-apps-script-auth.js) lo acepta Publicadores", () => {
  const { entorno, postCon } = preparar();
  const auth = cargarScript(ARCHIVO_AUTH, entorno, ["firmarTokenApi_", "API_TOKEN_HORAS"]);
  const t = auth.firmarTokenApi_("capitan1", "capitan", "Persona Numero 1");
  assert.ok(t, "con TOKEN_SECRET cargado, el login emite apiToken");
  assert.equal(t, tokenFirmado({ usuario: "capitan1", rol: "capitan", nombre: "Persona Numero 1", exp: AHORA + auth.API_TOKEN_HORAS * UNA_HORA }),
    "mismo formato que el helper de los tests");
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 1", estado: "Publicador" }).ok, true);
  assert.equal(postCon(t, { action: "eliminarPublicador", nombre: "Persona Numero 1" }).codigo, "sin_permiso");
  entorno.avanzarReloj(auth.API_TOKEN_HORAS * UNA_HORA);
  assert.equal(postCon(t, { action: "cambiarEstado", nombre: "Persona Numero 1", estado: "Publicador" }).codigo, "sesion_vencida");
});

test("sesión: sin TOKEN_SECRET el login no emite apiToken (y no se rompe)", () => {
  const entorno = crearEntorno({ [ID_PLANILLA]: { Publicadores: publicadores(1) } });
  const auth = cargarScript(ARCHIVO_AUTH, entorno, ["firmarTokenApi_"]);
  assert.equal(auth.firmarTokenApi_("x", "admin"), "");
});

// --- Exportación en PDF: ?action=documentoUsoDatos ---

const tokenPdf = (usuario = "sinchausti", rol = "admin", extra) => tokenFirmado(Object.assign({ usuario, rol, exp: AHORA + UNA_HORA }, extra));

test("documentoUsoDatos: devuelve el archivo del Uso de Datos en base64", () => {
  const archivos = { ["y".repeat(33)]: { nombre: "uso.pdf", tipo: "application/pdf", bytes: "%PDF-1.4 prueba" } };
  const { get } = preparar({ archivos });
  const r = get("documentoUsoDatos", { token: tokenPdf(), nombre: "persona numero 1" });
  assert.equal(r.status, "ok", JSON.stringify(r));
  assert.equal(r.nombreArchivo, "uso.pdf");
  assert.equal(r.mimeType, "application/pdf");
  assert.equal(Buffer.from(r.base64, "base64").toString("utf8"), "%PDF-1.4 prueba");
});

test("documentoUsoDatos: sin link avisa sinDocumento; nombre inexistente da error", () => {
  const filas = publicadores(2);
  filas[1][8] = "";
  const { get } = preparar({ publicadores: filas });
  assert.equal(get("documentoUsoDatos", { token: tokenPdf(), nombre: "Persona Numero 1" }).sinDocumento, true);
  assert.equal(get("documentoUsoDatos", { token: tokenPdf(), nombre: "Nadie" }).status, "error");
});

test("documentoUsoDatos: solo laviles y sinchausti, sin importar el rol", () => {
  const archivos = { ["y".repeat(33)]: { nombre: "uso.jpg", tipo: "image/jpeg", bytes: "x" } };
  const { get } = preparar({ archivos, publicadores: publicadores(7) });
  const pedir = (token, nombre = "Persona Numero 1") => get("documentoUsoDatos", { token, nombre });
  assert.equal(pedir(undefined).codigo, "sin_sesion");
  ["sinchausti", " LAviles "].forEach(u => assert.equal(pedir(tokenPdf(u)).status, "ok", u));
  ["admin", "capitan", "territorios", "publicador"].forEach(rol => assert.equal(pedir(tokenPdf("otro", rol)).codigo, "sin_permiso", rol));
  assert.equal(pedir(capitanDe("Persona Numero 1")).codigo, "sin_permiso", "ni el capitán de su grupo");
  assert.equal(pedir(tokenPdf("laviles", "publicador")).codigo, "otra_persona", "el rol sigue limitando de quién");
});

// --- Registro de cambios (pestaña "Cambios") ---
test("registro de cambios: anota quién hizo cada escritura que salió bien, sin valores de datos personales", () => {
  const { get, post, postCon, gas, entorno } = preparar();
  const tokenCapitan = tokenFirmado({ usuario: "capi", rol: "capitan", grupo: "2", exp: AHORA + UNA_HORA });
  assert.equal(post({ action: "cambiarGrupo", nombre: "Persona Numero 1", grupo: "5" }).ok, true);
  assert.equal(post({ action: "cambiarGrupo", nombre: "Nadie", grupo: "1" }).ok, false, "falla: no se anota");
  assert.equal(postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 2", direccion: "Calle Secreta 123", telefonoCelular: "099111222" }).ok, true);
  assert.equal(postCon(tokenCapitan, { action: "cambiarEstado", nombre: "Persona Numero 1", estados: ["Anciano"] }).ok, false, "ya no es de su grupo");
  assert.equal(post({ action: "cambiarEstado", nombre: "Persona Numero 3", estados: ["Anciano", "Precursor Regular"] }).ok, true);
  gas.doPost({ postData: { type: "multipart/form-data", contents: "" },
    parameter: { grupo: "1", nombre: "Persona Numero 1", mes: "diciembre", anio: "2026", participo: "Si" } });

  const hoja = entorno.planillas[ID_PLANILLA].hoja("Cambios");
  assert.ok(hoja, "crea la pestaña Cambios");
  const todo = JSON.stringify(hoja._datos);
  assert.ok(!todo.includes("Calle Secreta") && !todo.includes("099111222"), "no guarda los valores de los datos personales");

  const r = get("cambios");
  assert.equal(r.status, "ok");
  assert.deepEqual(r.cambios.map(c => [c.usuario, c.accion, c.persona, c.detalle]), [
    ["admin1", "cambiarEstado", "Persona Numero 3", "Estado: Anciano, Precursor Regular"],
    ["(sin sesión)", "guardarDatosPersonales", "Persona Numero 2", "Datos personales (formulario)"],
    ["admin1", "cambiarGrupo", "Persona Numero 1", "Pasó al grupo 5"],
  ], "del más nuevo al más viejo; ni el error, ni el rechazo, ni el informe mensual");
  assert.ok(!isNaN(Date.parse(r.cambios[0].fecha)));
});

test("registro de cambios: solo el admin lo puede leer", () => {
  const { get } = preparar();
  assert.equal(get("cambios", { token: undefined }).codigo, "sin_sesion");
  const capitan = tokenFirmado({ rol: "capitan", grupo: "2", exp: AHORA + UNA_HORA });
  assert.equal(get("cambios", { token: capitan }).codigo, "sin_permiso");
  assert.deepEqual(get("cambios").cambios, [], "sin pestaña todavía: lista vacía");
});

// --- Teléfonos para el aviso de informes faltantes ---
test("teléfonos: el capitán y territorios ven los de su grupo, el admin todos, el publicador ninguno", () => {
  const { get, postCon } = preparar();
  assert.equal(postCon(null, { action: "guardarDatosPersonales", nombre: "Persona Numero 1", telefonoCelular: "099 123 456" }).ok, true);
  const capitan = tokenFirmado({ rol: "capitan", grupo: "2", exp: AHORA + UNA_HORA });
  assert.deepEqual(get("telefonos", { token: capitan }).telefonos,
    [{ nombre: "Persona Numero 1", grupo: "2", celular: "099 123 456" }]);
  const todos = get("telefonos").telefonos;
  assert.equal(todos.length, 3);
  assert.equal(todos.find(t => t.nombre === "Persona Numero 2").celular, "", "sin datos personales: vacío");
  const territorios = tokenFirmado({ rol: "territorios", grupo: "2", exp: AHORA + UNA_HORA });
  assert.deepEqual(get("telefonos", { token: territorios }).telefonos.map(t => t.nombre), ["Persona Numero 1"], "territorios: su grupo");
  const publicador = tokenFirmado({ rol: "publicador", nombre: "Persona Numero 1", exp: AHORA + UNA_HORA });
  assert.equal(get("telefonos", { token: publicador }).codigo, "sin_permiso");
  assert.equal(get("telefonos", { token: undefined }).codigo, "sin_sesion");
});

// --- Asistencia a las reuniones (asistencia.html) ---
const tokenAsistencia = (usuario, rol) => tokenFirmado({ usuario, rol, exp: AHORA + UNA_HORA });
// Como preparar(), pero con la sesión de un usuario habilitado para la asistencia.
function prepararAsistencia() {
  const p = preparar();
  const token = tokenAsistencia("sinchausti", "admin");
  return Object.assign({}, p, {
    get: (accion, extra) => p.get(accion, Object.assign({ token }, extra)),
    post: (data) => p.postCon(token, data),
  });
}

test("asistencia: un usuario habilitado carga, corrige y borra; la lectura suma el historial mensual", () => {
  const { get, post, entorno } = prepararAsistencia();
  assert.deepEqual(get("asistencia").registros, [], "sin pestaña todavía: vacío");

  let r = post({ action: "guardarAsistencia", fecha: "2026-12-03", reunion: "Entre semana", asistentes: 95 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.reemplazada, false);
  r = post({ action: "guardarAsistencia", fecha: "2026-12-03", reunion: "Entre semana", asistentes: 97 });
  assert.equal(r.reemplazada, true, "misma fecha y reunión: corrige, no suma otra fila");
  post({ action: "guardarAsistencia", fecha: "2026-12-06", reunion: "Fin de semana", asistentes: 110 });

  const hoja = entorno.planillas[ID_PLANILLA].hoja("Asistencia");
  assert.equal(hoja.getLastRow(), 3);
  assert.deepEqual(hoja._datos[1].slice(0, 6), ["2026-12", "2026-12-03", "Entre semana", 97, 1, "Portal"]);
  hoja.appendRow(["2022-06", "", "Fin de semana", 332, 4, "TSWins"]); // historial mensual

  const regs = get("asistencia").registros;
  assert.equal(regs.length, 3);
  assert.deepEqual(regs[2], { mes: "2022-06", fecha: "", reunion: "Fin de semana", asistentes: 332, reuniones: 4, origen: "TSWins" });

  assert.equal(post({ action: "borrarAsistencia", fecha: "2026-12-03", reunion: "Entre semana" }).ok, true);
  assert.equal(get("asistencia").registros.length, 2);
  assert.equal(post({ action: "borrarAsistencia", fecha: "2026-12-03", reunion: "Entre semana" }).ok, false);

  const cambios = entorno.planillas[ID_PLANILLA].hoja("Cambios")._datos.map(f => f[5]);
  assert.ok(cambios.includes("Asistencia Entre semana 2026-12-03"), "sin el número: ese registro lo ven otros admins");
});

test("asistencia: rechaza datos inválidos", () => {
  const { post } = prepararAsistencia();
  [
    { fecha: "2026-02-30", reunion: "Entre semana", asistentes: 10 },
    { fecha: "2026-12-03", reunion: "Domingo", asistentes: 10 },
    { fecha: "2026-12-03", reunion: "Entre semana", asistentes: 0 },
    { fecha: "2026-12-03", reunion: "Entre semana", asistentes: 12.5 },
    { fecha: "2099-01-01", reunion: "Entre semana", asistentes: 10 },
  ].forEach(d => assert.equal(post(Object.assign({ action: "guardarAsistencia" }, d)).ok, false, JSON.stringify(d)));
});

test("asistencia: solo laviles y sinchausti la ven y la cargan, sin importar el rol", () => {
  const { get, postCon } = preparar();
  const carga = { action: "guardarAsistencia", fecha: "2026-12-03", reunion: "Entre semana", asistentes: 10 };
  const borrado = { action: "borrarAsistencia", fecha: "2026-12-03", reunion: "Entre semana" };
  [["laviles", "capitan"], ["sinchausti", "admin"], [" LAviles ", "publicador"]].forEach(([u, rol]) => {
    const token = tokenAsistencia(u, rol);
    assert.equal(postCon(token, carga).ok, true, u);
    assert.equal(get("asistencia", { token }).registros.length, 1, u);
    assert.equal(postCon(token, borrado).ok, true, u);
  });
  ["admin", "capitan", "territorios", "publicador"].forEach((rol) => {
    const token = tokenAsistencia("otro", rol);
    [get("asistencia", { token }), postCon(token, carga), postCon(token, borrado)]
      .forEach(r => assert.equal(r.codigo, "sin_permiso", rol));
  });
  assert.equal(get("asistencia", { token: undefined }).codigo, "sin_sesion");
  assert.equal(postCon(null, carga).codigo, "sin_sesion");
});
