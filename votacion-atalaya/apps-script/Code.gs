// Google Apps Script de las VOTACIONES (una sola planilla, una pestaña por votación).
// Lo usan estas páginas públicas:
//   votacion-atalaya/index.html        -> VOTACION_ATALAYA_API_URL       (pestaña "Votos")
//   votacion-conmemoracion/index.html  -> VOTACION_CONMEMORACION_API_URL (pestaña "Conmemoración 2027")
//   votacion-comite/index.html         -> VOTACION_COMITE_API_URL        (pestaña "Comité de dedicación")
//   votacion-reunion/index.html        -> VOTACION_REUNION_API_URL       (pestaña "Reunión fin de semana")
//   votacion-reunion/resultados.html   -> mismo, ?v=reunion&action=resultados&token=… (solo RESULTADOS_USUARIOS)
// Todas las variables de app-config.js apuntan a la MISMA URL /exec; la página
// de la Conmemoración agrega ?v=conmemoracion (y "votacion" en el POST). Sin
// parámetro, responde la Votación Atalaya (así sigue andando como antes).
//
// - Atalaya: cada uno ordena a los 4 hermanos del 1º al 4º. Puntos (Borda):
//   1º = 4 · 2º = 3 · 3º = 2 · 4º = 1. Empate: más votos en 1º, después en 2º…
// - Conmemoración: cada uno elige UN solo hermano. Gana el que tiene más votos.
// - Comité de dedicación: cada uno elige a 3 hermanos distintos, sin orden: los 3
//   reciben 1 voto. Ganan los que tienen más votos.
// - Reunión fin de semana: cada uno elige su grupo y su nombre de la lista y
//   vota Sábado 19.30 o Domingo 10.00. Es PRIVADA: la página pública no ve
//   ni el conteo ni quién votó; eso lo devuelve solo action=resultados con la
//   sesión firmada del login de un usuario de RESULTADOS_USUARIOS. Hace falta
//   la propiedad del script TOKEN_SECRET (mismo valor que en Auth).
// En todas: un voto por nombre (sin importar mayúsculas ni tildes).
//
// INSTALACIÓN / ACTUALIZACIÓN
// 1. En la planilla "Votación Atalaya" > Extensiones > Apps Script.
// 2. Reemplazar todo Código.gs por este archivo y guardar.
// 3. Implementar > Gestionar implementaciones > ✏️ > Versión: Nueva versión > Implementar
//    (Ejecutar como: Yo · Quién tiene acceso: Cualquier persona). La URL no cambia.
// La pestaña "Conmemoración 2027" se crea sola con el primer voto o consulta.
//
// Para cerrar una votación: poner abierta: false en VOTACIONES y desplegar
// "Nueva versión" (los resultados y la lista se siguen viendo).

const VOTACIONES = {
  atalaya: {
    tipo: 'orden',
    hoja: 'Votos',
    abierta: true,
    candidatos: ['Gastón Gerschuni', 'Lucas Avilés', 'Juan Carlos Haristoy', 'Camilo Urdiozola'],
    encabezados: ['Registrado', 'Nombre', '1º', '2º', '3º', '4º'],
  },
  conmemoracion: {
    tipo: 'unico',
    hoja: 'Conmemoración 2027',
    abierta: true,
    candidatos: [
      'Gonzalo Valle', 'Lucas Avilés', 'Carlos Carminati', 'Javier Martínez',
      'Gastón Gerschuni', 'Camilo Urdiozola', 'Julio Fernández', 'Julio Galarza',
      'Juan Carlos Haristoy', 'Luis López', 'Xavier Xaubet'
    ],
    encabezados: ['Registrado', 'Nombre', 'Voto'],
  },
  comite: {
    tipo: 'varios',
    cantidad: 3,
    hoja: 'Comité de dedicación',
    abierta: true,
    candidatos: [
      'Gonzalo Valle', 'Lucas Avilés', 'Carlos Carminati', 'Javier Martínez',
      'Gastón Gerschuni', 'Camilo Urdiozola', 'Julio Fernández', 'Julio Galarza',
      'Juan Carlos Haristoy', 'Luis López', 'Xavier Xaubet', 'Fabian De Olivera'
    ],
    encabezados: ['Registrado', 'Nombre', 'Voto 1', 'Voto 2', 'Voto 3'],
  },
  reunion: {
    tipo: 'unico',
    privada: true,
    pideGrupo: true,
    hoja: 'Reunión fin de semana',
    abierta: true,
    candidatos: ['Sábado 19.30', 'Domingo 10.00'],
    encabezados: ['Registrado', 'Nombre', 'Voto', 'Grupo'],
  },
};

// Usuarios del login (el "u" del token) que pueden ver los resultados de las
// votaciones privadas.
const RESULTADOS_USUARIOS = ['sinchausti'];

// Caché corta: las páginas consultan cada 30 s. Además se borra sola al editar
// la planilla a mano (onEdit) y se puede borrar con limpiarCache().
const CACHE_SEGUNDOS = 15;
const cacheKey_ = id => 'votacion_' + id;

function limpiarCache() {
  CacheService.getScriptCache().removeAll(Object.keys(VOTACIONES).map(cacheKey_));
}

// Se ejecuta sola cuando alguien edita la planilla (ej. borrar un voto de prueba).
function onEdit() {
  limpiarCache();
}

function votacion_(id) {
  const key = VOTACIONES[id] ? id : 'atalaya';
  return Object.assign({ id: key }, VOTACIONES[key]);
}

function hoja_(v) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(v.hoja);
  if (!h) h = ss.insertSheet(v.hoja);
  if (h.getLastRow() === 0) {
    h.appendRow(v.encabezados);
    h.getRange(1, 1, 1, v.encabezados.length).setFontWeight('bold');
    h.setFrozenRows(1);
  }
  return h;
}

function filas_(v) {
  const h = hoja_(v);
  const last = h.getLastRow();
  if (last < 2) return [];
  return h.getRange(2, 1, last - 1, v.encabezados.length).getValues().filter(f => f[1]);
}

function normalizar_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function armarEstado_(v) {
  const filas = filas_(v);
  const cands = v.candidatos;
  let ranking;

  if (v.tipo === 'orden') {
    const puntos = {}, posiciones = {};
    cands.forEach(c => { puntos[c] = 0; posiciones[c] = cands.map(() => 0); });
    filas.forEach(f => {
      for (let i = 0; i < cands.length; i++) {
        const c = String(f[2 + i]);
        if (puntos[c] === undefined) continue;
        puntos[c] += cands.length - i;
        posiciones[c][i]++;
      }
    });
    ranking = cands.map(c => ({ nombre: c, puntos: puntos[c], posiciones: posiciones[c] }))
      .sort((a, b) => {
        if (b.puntos !== a.puntos) return b.puntos - a.puntos;
        for (let i = 0; i < cands.length; i++) if (b.posiciones[i] !== a.posiciones[i]) return b.posiciones[i] - a.posiciones[i];
        return a.nombre.localeCompare(b.nombre, 'es');
      });
  } else {
    const votos = {};
    cands.forEach(c => { votos[c] = 0; });
    // 'unico' tiene una columna de voto; 'varios', una por elegido (todas valen 1).
    const columnas = v.tipo === 'varios' ? v.cantidad : 1;
    filas.forEach(f => {
      for (let i = 0; i < columnas; i++) {
        const c = String(f[2 + i]);
        if (votos[c] !== undefined) votos[c]++;
      }
    });
    ranking = cands.map(c => ({ nombre: c, votos: votos[c] }))
      .sort((a, b) => (b.votos - a.votos) || a.nombre.localeCompare(b.nombre, 'es'));
  }

  const votantes = filas.map(f => {
    const o = {
      nombre: String(f[1]),
      fecha: f[0] instanceof Date ? f[0].toISOString() : String(f[0] || ''),
    };
    // Las privadas también dicen qué votó cada uno (solo llegan a RESULTADOS_USUARIOS).
    if (v.privada) { o.voto = String(f[2]); o.grupo = String(f[3] || ''); }
    return o;
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return { ok: true, votacion: v.id, abierta: v.abierta, candidatos: cands, totalVotos: filas.length, ranking: ranking, votantes: votantes };
}

function estado_(v) {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(cacheKey_(v.id));
  if (guardado) return JSON.parse(guardado);
  const est = armarEstado_(v);
  try { cache.put(cacheKey_(v.id), JSON.stringify(est), CACHE_SEGUNDOS); } catch (e) {}
  return est;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Lo único que ve la página pública de una votación privada.
function estadoPublico_(v) {
  return { ok: true, votacion: v.id, abierta: v.abierta, privada: true, candidatos: v.candidatos };
}

/* ======================= Sesión ======================= */
// Mismo token firmado que emite el login (google-apps-script-auth.js,
// firmarTokenApi_): base64(JSON {u, r, n, exp}) + "." + base64(HMAC-SHA256).
// Hace falta la propiedad del script TOKEN_SECRET (Configuración del
// proyecto > Propiedades del script) con EXACTAMENTE el mismo valor que en Auth.
function firmaHmac_(texto, secreto) {
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(texto, secreto, Utilities.Charset.UTF_8));
}

function igualesSinFiltrarTiempo_(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a.length !== b.length) return false;
  let res = 0;
  for (let i = 0; i < a.length; i++) res |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return res === 0;
}

// Devuelve { ok: true, usuario, rol, nombre } o { ok: false, codigo, error }.
function verificarSesion_(token) {
  const secreto = PropertiesService.getScriptProperties().getProperty('TOKEN_SECRET');
  if (!secreto) return { ok: false, codigo: 'sin_secreto', error: 'Falta configurar TOKEN_SECRET en las Propiedades del script de Votaciones.' };
  if (!token) return { ok: false, codigo: 'sin_sesion', error: 'Falta la sesión: iniciá sesión en el portal.' };

  const partes = String(token).split('.');
  if (partes.length !== 2 || !partes[0] || !partes[1] ||
      !igualesSinFiltrarTiempo_(firmaHmac_(partes[0], secreto), partes[1])) {
    return { ok: false, codigo: 'token_invalido', error: 'Sesión inválida: volvé a iniciar sesión.' };
  }
  let datos;
  try {
    datos = JSON.parse(Utilities.newBlob(Utilities.base64Decode(partes[0])).getDataAsString('UTF-8'));
  } catch (err) {
    return { ok: false, codigo: 'token_invalido', error: 'Sesión inválida: volvé a iniciar sesión.' };
  }
  if (!datos || typeof datos.exp !== 'number' || datos.exp <= Date.now()) {
    return { ok: false, codigo: 'sesion_vencida', error: 'Tu sesión venció: volvé a iniciar sesión.' };
  }
  return { ok: true, usuario: String(datos.u || ''), rol: String(datos.r || '').trim().toLowerCase(), nombre: String(datos.n || '') };
}

function puedeVerResultados_(sesion) {
  const u = String(sesion.usuario || '').trim().toLowerCase();
  return RESULTADOS_USUARIOS.some(x => x.toLowerCase() === u);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const v = votacion_(p.v);
  if (!v.privada) return json_(estado_(v));
  if (p.action !== 'resultados') return json_(estadoPublico_(v));
  const sesion = verificarSesion_(p.token);
  if (!sesion.ok) return json_({ ok: false, codigo: sesion.codigo, error: sesion.error });
  if (!puedeVerResultados_(sesion)) return json_({ ok: false, codigo: 'sin_permiso', error: 'Tu usuario no puede ver estos resultados.' });
  return json_(estado_(v));
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const v = votacion_(data.votacion || (e && e.parameter && e.parameter.v));
    if (!v.abierta) return json_({ ok: false, error: 'La votación está cerrada.' });

    const nombre = String(data.nombre || '').replace(/\s+/g, ' ').trim();
    if (nombre.length < 3 || nombre.indexOf(' ') < 0) return json_({ ok: false, error: 'Poné tu nombre y apellido.' });
    if (nombre.length > 80) return json_({ ok: false, error: 'El nombre es demasiado largo.' });
    const grupo = String(data.grupo || '').trim();
    if (v.pideGrupo && (!grupo || grupo.length > 20)) return json_({ ok: false, error: 'Elegí tu grupo.' });

    let fila;
    if (v.tipo === 'orden') {
      const orden = Array.isArray(data.orden) ? data.orden.map(String) : [];
      const valido = orden.length === v.candidatos.length && v.candidatos.every(c => orden.indexOf(c) >= 0);
      if (!valido) return json_({ ok: false, error: 'Ordená a los ' + v.candidatos.length + ' hermanos del 1º al ' + v.candidatos.length + 'º.' });
      fila = orden;
    } else if (v.tipo === 'varios') {
      const votos = Array.isArray(data.votos) ? data.votos.map(String) : [];
      const valido = votos.length === v.cantidad &&
        votos.every((c, i) => v.candidatos.indexOf(c) >= 0 && votos.indexOf(c) === i);
      if (!valido) return json_({ ok: false, error: 'Elegí a ' + v.cantidad + ' hermanos distintos.' });
      fila = votos;
    } else {
      const voto = String(data.voto || '');
      if (v.candidatos.indexOf(voto) < 0) return json_({ ok: false, error: 'Elegí a un hermano.' });
      fila = [voto];
    }

    const clave = normalizar_(nombre);
    if (filas_(v).some(f => normalizar_(f[1]) === clave)) {
      return json_({ ok: false, codigo: 'ya_voto', error: 'Ya hay un voto registrado con ese nombre.' });
    }

    if (v.pideGrupo) fila = fila.concat([grupo]);
    hoja_(v).appendRow([new Date(), nombre].concat(fila));
    CacheService.getScriptCache().remove(cacheKey_(v.id));
    // Las privadas no devuelven el conteo a quien vota.
    if (v.privada) return json_(Object.assign(estadoPublico_(v), { votoRegistrado: true }));
    return json_(Object.assign(armarEstado_(v), { votoRegistrado: true }));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
