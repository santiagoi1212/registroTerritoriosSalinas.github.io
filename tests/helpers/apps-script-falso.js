// Simulador mínimo de Google Apps Script para correr los .gs/.js del backend
// bajo Node y CONTAR lo que le cuesta a Google cada pedido: cuántas veces se
// abre una planilla, cuántas lecturas (getValues) y cuántas celdas se leen.
//
// Reproduce los límites reales que importan para el ahorro de consultas:
//   - CacheService rechaza valores de más de 100 KB por clave (put tira).
//   - Las claves de CacheService vencen a los N segundos.
// No simula cuotas diarias ni tiempos de Google.
"use strict";

const fs = require("node:fs");
const zlib = require("node:zlib");
const crypto = require("node:crypto");

const LIMITE_CACHE_BYTES = 100 * 1024;

function crearContadores() {
  return { aperturas: 0, lecturas: 0, celdasLeidas: 0, escrituras: 0, cachePutsRechazados: 0 };
}

// Apps Script maneja los bytes como Byte[] de Java: enteros con signo
// (-128..127). Se reproduce igual para no ocultar errores de conversión.
const aBytesConSigno = (buf) => Array.from(buf, b => (b > 127 ? b - 256 : b));
const aBuffer = (x) => (typeof x === "string" ? Buffer.from(x, "utf8") : Buffer.from(Array.from(x, b => b & 0xff)));

// --- Hojas y planillas en memoria ---
function crearHoja(nombre, filas, contadores, sheetId) {
  const datos = filas.map(f => f.slice());
  const ancho = () => datos.reduce((m, f) => Math.max(m, f.length), 0);

  function rango(fila, col, nFilas, nCols) {
    nFilas = nFilas || 1; nCols = nCols || 1;
    return {
      getValues() {
        contadores.lecturas++;
        contadores.celdasLeidas += nFilas * nCols;
        const out = [];
        for (let r = 0; r < nFilas; r++) {
          const f = datos[fila - 1 + r] || [];
          const linea = [];
          for (let c = 0; c < nCols; c++) linea.push(f[col - 1 + c] === undefined ? "" : f[col - 1 + c]);
          out.push(linea);
        }
        return out;
      },
      getDisplayValues() { return this.getValues().map(f => f.map(v => (v instanceof Date ? v.toISOString() : String(v)))); },
      setFontWeight() { return this; },
      clearContent() {
        contadores.escrituras++;
        for (let r = 0; r < nFilas; r++) {
          const f = datos[fila - 1 + r];
          if (f) for (let c = 0; c < nCols; c++) if (col - 1 + c < f.length) f[col - 1 + c] = "";
        }
        return this;
      },
      getValue() { return this.getValues()[0][0]; },
      setValue(v) {
        contadores.escrituras++;
        while (datos.length < fila) datos.push([]);
        datos[fila - 1][col - 1] = v;
        return this;
      },
      setValues(vals) {
        contadores.escrituras++;
        vals.forEach((v, r) => v.forEach((x, c) => {
          while (datos.length < fila + r) datos.push([]);
          datos[fila - 1 + r][col - 1 + c] = x;
        }));
        return this;
      },
    };
  }

  return {
    _datos: datos,
    getName: () => nombre,
    getSheetId: () => sheetId,
    getLastRow: () => datos.length,
    getLastColumn: () => ancho(),
    getMaxColumns: () => Math.max(ancho(), 26),
    setFrozenRows() { return this; },
    getRange: (f, c, nf, nc) => rango(f, c, nf, nc),
    getDataRange: () => rango(1, 1, datos.length, ancho()),
    appendRow(fila) { contadores.escrituras++; datos.push(fila.slice()); return this; },
    deleteRow(n) { contadores.escrituras++; datos.splice(n - 1, 1); return this; },
    insertRowsAfter(n, cant) { contadores.escrituras++; datos.splice(n, 0, ...Array.from({ length: cant }, () => [])); return this; },
  };
}

function crearPlanilla(hojasPorNombre, contadores) {
  // "Nombre#gid" fija el id de la pestaña (lo usan los scripts que buscan
  // por gid, como el padrón de Informes de predicación).
  let id = 1000;
  const hojas = Object.keys(hojasPorNombre).map(clave => {
    const [nombre, gid] = clave.split("#");
    return crearHoja(nombre, hojasPorNombre[clave], contadores, gid || String(id++));
  });
  return {
    getSheetByName: (n) => hojas.find(h => h.getName() === n) || null,
    getSheets: () => hojas,
    insertSheet(n) { const h = crearHoja(n, [], contadores, String(id++)); hojas.push(h); return h; },
    hoja: (n) => hojas.find(h => h.getName() === n),
  };
}

// --- Servicios de Apps Script ---
function crearCacheService(contadores, ahora) {
  const store = new Map();
  const vigente = (k) => {
    const e = store.get(k);
    if (!e) return null;
    if (e.vence <= ahora()) { store.delete(k); return null; }
    return e.valor;
  };
  const cache = {
    get: (k) => vigente(k),
    getAll(ks) {
      const out = {};
      ks.forEach(k => { const v = vigente(k); if (v != null) out[k] = v; });
      return out;
    },
    put(k, v, seg) {
      if (Buffer.byteLength(String(v), "utf8") > LIMITE_CACHE_BYTES) {
        contadores.cachePutsRechazados++;
        throw new Error("Argument too large: value");
      }
      store.set(k, { valor: String(v), vence: ahora() + (seg || 600) * 1000 });
    },
    putAll(valores, seg) {
      Object.keys(valores).forEach(k => cache.put(k, valores[k], seg));
    },
    remove: (k) => store.delete(k),
    removeAll: (ks) => ks.forEach(k => store.delete(k)),
  };
  return { getScriptCache: () => cache, _store: store };
}

// Blob: guarda un Buffer; getBytes() devuelve Byte[] con signo, como Apps Script.
function crearBlob(bytes, tipo) {
  return { _bytes: bytes, getBytes: () => aBytesConSigno(bytes), getDataAsString: () => bytes.toString("utf8"), getContentType: () => tipo };
}

function crearEntorno(planillasPorId, opciones) {
  opciones = opciones || {};
  const contadores = crearContadores();
  let reloj = opciones.ahora || 1_800_000_000_000;
  const ahora = () => reloj;
  const planillas = {};
  Object.keys(planillasPorId).forEach(id => { planillas[id] = crearPlanilla(planillasPorId[id], contadores); });
  const activa = planillas[opciones.activa || Object.keys(planillas)[0]];
  const props = new Map(Object.entries(opciones.propiedades || {}));

  const globals = {
    SpreadsheetApp: {
      openById(id) {
        contadores.aperturas++;
        if (!planillas[id]) throw new Error("No existe la planilla " + id);
        return planillas[id];
      },
      getActiveSpreadsheet() { contadores.aperturas++; return activa; },
      flush() {},
    },
    CacheService: crearCacheService(contadores, ahora),
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, String(v)); },
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: "application/json", JAVASCRIPT: "application/javascript" },
      createTextOutput(texto) {
        return { _texto: texto, setMimeType() { return this; }, getContent() { return this._texto; } };
      },
    },
    Utilities: {
      Charset: { UTF_8: "UTF-8" },
      DigestAlgorithm: { SHA_256: "sha256" },
      computeDigest: (algoritmo, valor) =>
        aBytesConSigno(crypto.createHash(algoritmo).update(aBuffer(valor)).digest()),
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (valor, clave) =>
        aBytesConSigno(crypto.createHmac("sha256", aBuffer(clave)).update(aBuffer(valor)).digest()),
      newBlob: (datos, tipo) => crearBlob(aBuffer(datos), tipo),
      gzip: (blob) => crearBlob(zlib.gzipSync(blob._bytes), "application/x-gzip"),
      ungzip: (blob) => crearBlob(zlib.gunzipSync(blob._bytes), "application/octet-stream"),
      base64Encode: (datos) => aBuffer(datos).toString("base64"),
      base64Decode: (texto) => aBytesConSigno(Buffer.from(String(texto), "base64")),
      formatDate: (d) => {
        const p = (n) => String(n).padStart(2, "0");
        return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
      },
    },
    // Date.now() y new Date() sin argumentos siguen al reloj simulado
    // (avanzarReloj), así se pueden probar vencimientos (tokens, caché).
    Date: class FechaSimulada extends Date {
      constructor(...args) { if (args.length) super(...args); else super(ahora()); }
      static now() { return ahora(); }
    },
    // Solo lectura de archivos: opciones.archivos = { id: { nombre, tipo, bytes } }.
    DriveApp: {
      getFileById(id) {
        const a = (opciones.archivos || {})[id];
        if (!a) throw new Error("No se encontró el archivo " + id);
        return { getName: () => a.nombre, getBlob: () => crearBlob(aBuffer(a.bytes), a.tipo) };
      },
    },
    Session: { getScriptTimeZone: () => "America/Montevideo" },
    Logger: { log: () => {} },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };

  return {
    globals,
    contadores,
    planillas,
    avanzarReloj(ms) { reloj += ms; },
    reiniciarContadores() { Object.assign(contadores, crearContadores()); },
  };
}

// Evalúa un archivo de Apps Script con los servicios falsos y devuelve las
// funciones pedidas.
// `transformar` (opcional) cambia el código antes de evaluarlo, p. ej. para
// probar el script con una constante de configuración en otro valor.
function cargarScript(archivo, entorno, funciones, transformar) {
  const nombres = Object.keys(entorno.globals);
  const fuente = fs.readFileSync(archivo, "utf8");
  const codigo = (transformar ? transformar(fuente) : fuente) +
    "\nreturn {" + funciones.join(",") + "};\n//# sourceURL=" + archivo;
  // eslint-disable-next-line no-new-func
  return new Function(...nombres, codigo)(...nombres.map(n => entorno.globals[n]));
}

// Respuesta de doGet/doPost -> objeto.
function leerRespuesta(salida) {
  return JSON.parse(salida.getContent());
}

module.exports = { crearEntorno, cargarScript, leerRespuesta, LIMITE_CACHE_BYTES };
