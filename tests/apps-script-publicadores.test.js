// Backend de Publicadores (google-apps-script-publicadores.js) corriendo
// sobre un Apps Script simulado: verifica las acciones y, sobre todo, cuánto
// lee de la planilla cada pedido (aperturas, lecturas, celdas) y que la
// caché del servidor (CacheService) haga su trabajo.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearEntorno, cargarScript, leerRespuesta } = require("./helpers/apps-script-falso");

const ARCHIVO = path.join(__dirname, "..", "google-apps-script-publicadores.js");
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
  });
  const gas = cargarScript(ARCHIVO, entorno, FUNCIONES);
  const get = (action) => leerRespuesta(gas.doGet({ parameter: { action } }));
  const post = (data) => leerRespuesta(gas.doPost({ postData: { type: "text/plain", contents: JSON.stringify(data) }, parameter: {} }));
  return { entorno, gas, get, post, hoja: () => entorno.planillas[ID_PLANILLA].hoja("Publicadores") };
}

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
