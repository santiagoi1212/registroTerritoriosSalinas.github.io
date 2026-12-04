// app-publicadores.js está escrito para el navegador (se cuelga de
// `window.PublicadoresApp`, no usa module.exports). Este helper lo carga
// bajo Node para poder testearlo, con el mínimo de "DOM" simulado que
// necesitan las funciones puras: un `window` con APP_CONFIG y un
// localStorage en memoria. No se levanta un DOM real (jsdom ni similar) a
// propósito — las funciones que sí tocan el DOM real (renderTabla,
// renderResumen) se testean pasándoles un objeto "elemento" falso mínimo,
// ver app-publicadores.test.js.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function crearLocalStorageEnMemoria() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); }
  };
}

// Stub mínimo de addEventListener/dispatchEvent (para suscribirseACambiosDeCache,
// que escucha el evento "storage" del navegador) — no hace falta un
// EventTarget real, solo guardar los handlers por tipo de evento y poder
// dispararlos a mano desde un test.
function crearWindowFalso() {
  const handlers = {};
  return {
    APP_CONFIG: {},
    addEventListener(tipo, fn) {
      (handlers[tipo] = handlers[tipo] || []).push(fn);
    },
    dispatchEvent(evento) {
      (handlers[evento.type] || []).forEach(fn => fn(evento));
    }
  };
}

// Scripts que en la página se cargan ANTES de app-publicadores.js: la regla
// de actividad y (opcional) la caché compartida de Informes de predicación.
function cargarEnWindow(relativo, window) {
  const archivo = path.join(__dirname, "..", relativo);
  new Function("window", fs.readFileSync(archivo, "utf8") + "\n//# sourceURL=" + archivo)(window);
}

// opciones.localStorage: reusar uno (para simular dos pestañas/iframes del
//   mismo sitio, que comparten localStorage).
// opciones.informesCache: true carga también informes-cache.js.
function loadPublicadoresApp(opciones) {
  opciones = opciones || {};
  // Siempre uno nuevo (no reusar entre tests): así los listeners de
  // "storage" que registra suscribirseACambiosDeCache en un test no quedan
  // pegados y no interfieren con el siguiente.
  global.window = crearWindowFalso();
  global.localStorage = opciones.localStorage || crearLocalStorageEnMemoria();
  cargarEnWindow("informes-predicacion/estado-actividad.js", global.window);
  if (opciones.informesCache) cargarEnWindow("informes-predicacion/informes-cache.js", global.window);

  // Vuelve a ejecutar el archivo cada vez (en vez de servir del cache de
  // require) para que cada test empiece con los Sets/estado interno del
  // módulo (ej: gruposColapsadosTabla) limpios.
  const archivo = path.join(__dirname, "..", "app-publicadores.js");
  delete require.cache[require.resolve(archivo)];
  require(archivo);

  return global.window.PublicadoresApp;
}

module.exports = { loadPublicadoresApp, crearLocalStorageEnMemoria };
