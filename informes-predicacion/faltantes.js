// Informes faltantes (faltantes.html): quién no informó un mes y el link de
// WhatsApp para recordárselo. Misma regla que "Informes por grupo"
// (grupo.html): falta quien no tiene NINGÚN registro ese mes; no cuentan
// los inactivos (se sacan antes, con EstadoActividad.sinInactivos) ni los
// precursores especiales (no informan por el sistema).
(function (global) {
  'use strict';

  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function normalizar(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function mesTexto(pk) { return MESES[pk % 12] + ' ' + Math.floor(pk / 12); }

  // El mes que se está informando: el anterior al actual (en diciembre se
  // mandan los informes de noviembre).
  function mesAnterior(hoy) {
    hoy = hoy || new Date();
    return hoy.getFullYear() * 12 + hoy.getMonth() - 1;
  }

  function esEspecial(p) { return normalizar(p.estado).indexOf('especial') !== -1; }

  // roster: [{grupo, nombre, estado}] SIN inactivos; rows: [{nombre, periodKey}]
  // -> [{grupo, nombre, estado}] de quienes no tienen registro en pk.
  function faltantes(roster, rows, pk) {
    var informaron = {};
    (rows || []).forEach(function (r) { if (Number(r.periodKey) === pk) informaron[normalizar(r.nombre)] = true; });
    return (roster || [])
      .filter(function (p) { return !informaron[normalizar(p.nombre)] && !esEspecial(p); })
      .sort(function (a, b) { return (Number(a.grupo) - Number(b.grupo)) || String(a.nombre).localeCompare(String(b.nombre), 'es'); });
  }

  // Celular uruguayo -> número para wa.me (598 + número sin el 0).
  // "099 123 456" -> "59899123456". Fijos y números raros -> null.
  function numeroWhatsApp(celular) {
    var d = String(celular || '').replace(/\D/g, '');
    if (/^5989\d{7}$/.test(d)) return d;
    if (/^09\d{7}$/.test(d)) return '598' + d.slice(1);
    if (/^9\d{7}$/.test(d)) return '598' + d;
    return null;
  }

  function primerNombre(nombre) { return String(nombre || '').trim().split(/\s+/)[0] || ''; }

  function mensaje(nombre, pk, urlFormulario) {
    return 'Hola ' + primerNombre(nombre) + '! 👋 Te recuerdo enviar tu informe de predicación de ' + mesTexto(pk) + '.' +
      (urlFormulario ? ' Lo podés cargar acá: ' + urlFormulario : '') + ' ¡Muchas gracias!';
  }

  function linkWhatsApp(celular, texto) {
    var n = numeroWhatsApp(celular);
    return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(texto) : null;
  }

  // [{nombre, celular}] del backend -> buscador por nombre (sin tildes ni mayúsculas).
  function indiceTelefonos(lista) {
    var idx = {};
    (lista || []).forEach(function (t) { idx[normalizar(t.nombre)] = t.celular || ''; });
    return function (nombre) { return idx[normalizar(nombre)] || ''; };
  }

  var api = { mesTexto: mesTexto, mesAnterior: mesAnterior, faltantes: faltantes, numeroWhatsApp: numeroWhatsApp,
    mensaje: mensaje, linkWhatsApp: linkWhatsApp, indiceTelefonos: indiceTelefonos };
  global.InformesFaltantes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
