// "Google falso" para los tests del navegador: reemplaza global.fetch y
// cuenta cuántas consultas llegan a cada Apps Script (por ?action=...).
// Sirve para fijar en tests cuántas veces el sitio le pega a Google en cada
// situación (primera carga, recarga, caché vencida, errores, etc.).
"use strict";

const URL_PUBLICADORES = "https://google.falso/publicadores/exec";
const URL_INFORMES = "https://google.falso/informes/exec";

function accionDe(url) {
  const m = String(url).match(/[?&]action=([^&]+)/);
  return m ? m[1] : "(sin action)";
}

// opciones.publicadores: filas de ?action=publicadoresDetalle
// opciones.cache: {roster, rows} de ?action=cache
// opciones.fallar(accion, nroDeConsulta): true -> esa consulta tira error de red
// opciones.demoraMs: demora de cada respuesta (para probar concurrencia)
function instalarGoogleFalso(opciones) {
  opciones = opciones || {};
  const consultas = [];
  const porAccion = {};

  global.fetch = async (url) => {
    const accion = accionDe(url);
    porAccion[accion] = (porAccion[accion] || 0) + 1;
    consultas.push({ url: String(url), accion });
    if (opciones.demoraMs) await new Promise(r => setTimeout(r, opciones.demoraMs));
    if (opciones.fallar && opciones.fallar(accion, porAccion[accion])) {
      throw new TypeError("Failed to fetch");
    }
    if (accion === "publicadoresDetalle") {
      return { ok: true, json: async () => ({ status: "ok", publicadores: opciones.publicadores || [] }) };
    }
    if (accion === "cache") {
      return { ok: true, json: async () => opciones.cache || { roster: [], rows: [] } };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  return {
    consultas,
    total: () => consultas.length,
    de: (accion) => porAccion[accion] || 0,
  };
}

function configurar(window) {
  const cfg = { PUBLICADORES_API_URL: URL_PUBLICADORES, INFORMES_PREDICACION_API_URL: URL_INFORMES };
  window.APP_CONFIG = cfg;
  return cfg;
}

// Una caché de Informes de predicación mínima, con 6 meses para `nombres`.
function cacheInformes(nombres, meses) {
  meses = meses || 6;
  const rows = [];
  nombres.forEach(nombre => {
    for (let i = 0; i < meses; i++) rows.push({ nombre, periodKey: 2026 * 12 + i, participo: true, horas: 10 });
  });
  return { roster: nombres.map(nombre => ({ grupo: 1, nombre })), rows };
}

module.exports = { instalarGoogleFalso, configurar, cacheInformes, URL_PUBLICADORES, URL_INFORMES };
