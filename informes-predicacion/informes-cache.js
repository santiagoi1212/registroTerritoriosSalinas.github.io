// Caché compartida, en el navegador, de ?action=cache (Informes de
// predicación): la usan Publicadores/Estadísticas (app-publicadores.js),
// Inactivos e irregulares, Por grupo e Informes de predicación. Antes cada
// pantalla tenía su propia copia y dos de ellas consultaban a Google en cada
// visita; ahora una sola consulta sirve para todas durante TTL_MS.
//
//   InformesCache.obtener(apiUrl, opciones) -> Promise<datos>
//     opciones.forzar: ignora lo guardado (botón "Actualizar").
//     opciones.alActualizar(datos): si lo guardado está vencido, se devuelve
//       igual al instante y se pide de fondo; al llegar se llama esto.
//   InformesCache.leer()      -> lo guardado (aunque esté vencido) o null
//   InformesCache.invalidar() -> borra lo guardado (después de editar algo)
//
// Tampoco se piden dos veces los mismos datos a la vez: un pedido en curso
// se comparte dentro de la página, y entre pestañas/iframes (el Inicio
// carga Estadísticas en un iframe mientras se abre otra sección) se anota
// en localStorage "cargando desde..." para que el otro espere el resultado
// en vez de salir a pedirlo también.
(function (global) {
  'use strict';

  // Una copia POR USUARIO: el servidor le devuelve a cada uno solo su grupo
  // (salvo al admin), así que en una compu compartida un capitán no puede
  // ver lo que quedó guardado de otro. Sin sesión (tests), la clave base.
  var CLAVE_BASE = 'salinas_informes_cache_v1';
  function sesion() {
    try {
      var A = global.AuthApp;
      return (A && A.getSesionGuardada && A.getSesionGuardada()) || null;
    } catch (e) { return null; }
  }
  function clave() {
    var s = sesion();
    return s && s.username ? CLAVE_BASE + '__' + String(s.username).toLowerCase() : CLAVE_BASE;
  }
  function claveCargando() { return clave() + '_cargando'; }
  function token() {
    try {
      var A = global.AuthApp;
      return (A && A.getApiToken && A.getApiToken()) || '';
    } catch (e) { return ''; }
  }
  var TTL_MS = 5 * 60 * 1000;
  var ESPERA_MAX_MS = 25 * 1000;   // cuánto esperar a que otra pestaña termine
  var CADA_MS = 250;
  var INTENTOS = 3;
  // Cachés que usaba cada pantalla antes de compartir esta: se borran para
  // liberar espacio de localStorage (el límite es por sitio, ~5 MB).
  var CLAVES_VIEJAS = ['salinas_inactivos_v1', 'salinas_informes_grupo_v6'];

  var enCurso = null;

  function storage() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function leer() {
    var ls = storage();
    if (!ls) return null;
    try {
      var g = JSON.parse(ls.getItem(clave()) || 'null');
      return g && g.datos && g.timestamp ? g : null;
    } catch (e) { return null; }
  }

  function guardar(datos) {
    var ls = storage();
    if (!ls) return;
    try {
      CLAVES_VIEJAS.forEach(function (k) { ls.removeItem(k); });
      // La copia sin usuario (de antes de separar por usuario) tenía todos los grupos.
      if (clave() !== CLAVE_BASE) ls.removeItem(CLAVE_BASE);
    } catch (e) {}
    try { ls.setItem(clave(), JSON.stringify({ timestamp: Date.now(), datos: datos })); } catch (e) {
      // localStorage lleno o bloqueado: se sigue sin caché.
    }
  }

  function invalidar() {
    var ls = storage();
    if (ls) try { ls.removeItem(clave()); } catch (e) {}
  }

  function vigente(g) { return !!g && (Date.now() - g.timestamp) < TTL_MS; }

  async function pedirAGoogle(apiUrl) {
    var ultimoError;
    for (var i = 0; i < INTENTOS; i++) {
      try {
        var url = apiUrl + (apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'action=cache&token=' +
          encodeURIComponent(token()) + '&t=' + Date.now();
        var res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var json = await res.json();
        if (json && json.error) {
          var err = new Error(json.error);
          err.codigo = json.codigo; // sin_sesion, sesion_vencida, sin_permiso...: no se reintenta
          throw err;
        }
        return json;
      } catch (e) {
        ultimoError = e;
        if (e && e.codigo) break;
        if (i < INTENTOS - 1) await esperar(700 * (i + 1));
      }
    }
    throw ultimoError;
  }

  // Si otra pestaña está cargando, espera a que deje datos nuevos. Devuelve
  // esos datos, o null si terminó sin dejarlos (falló) o tardó demasiado.
  async function esperarOtraPestana(desde) {
    var ls = storage();
    while (Date.now() - desde < ESPERA_MAX_MS) {
      var g = leer();
      if (g && g.timestamp >= desde) return g.datos;
      var marca = ls && Number(ls.getItem(claveCargando()));
      if (!marca) return null; // la otra terminó sin guardar nada
      await esperar(CADA_MS);
    }
    return null;
  }

  function cargar(apiUrl) {
    if (enCurso) return enCurso;
    enCurso = (async function () {
      var ls = storage();
      var marca = ls && Number(ls.getItem(claveCargando()));
      if (marca && Date.now() - marca < ESPERA_MAX_MS) {
        var deOtra = await esperarOtraPestana(marca);
        if (deOtra) return deOtra;
      }
      var mia = String(Date.now());
      try { if (ls) ls.setItem(claveCargando(), mia); } catch (e) {}
      try {
        var datos = await pedirAGoogle(apiUrl);
        guardar(datos);
        return datos;
      } finally {
        try { if (ls && ls.getItem(claveCargando()) === mia) ls.removeItem(claveCargando()); } catch (e) {}
      }
    })();
    return enCurso.finally(function () { enCurso = null; });
  }

  async function obtener(apiUrl, opciones) {
    opciones = opciones || {};
    if (!apiUrl) throw new Error('Falta configurar INFORMES_PREDICACION_API_URL en app-config.js');
    if (!opciones.forzar) {
      var g = leer();
      if (vigente(g)) return g.datos;
      if (g && typeof opciones.alActualizar === 'function') {
        cargar(apiUrl).then(opciones.alActualizar, function (err) {
          console.warn('No se pudo refrescar Informes de predicación (se sigue con lo guardado):', err);
        });
        return g.datos;
      }
    }
    return cargar(apiUrl);
  }

  // Texto para mostrar cuando no se pudo cargar: si el servidor dijo por qué
  // (sin sesión, vencida, sin permiso), ese motivo; si no, uno genérico.
  function mensajeError(err) {
    if (err && err.codigo === 'sin_sesion') return 'Iniciá sesión en el portal para ver los informes de tu grupo.';
    if (err && err.codigo) return err.message;
    return 'No se pudieron cargar los datos. Probá de nuevo en un rato.';
  }

  // El servidor le manda a cada uno (salvo al admin) solo su grupo, que
  // busca por el nombre de su cuenta. Padrón vacío = no lo encontró.
  var AVISO_SIN_GRUPO = 'No encontramos tu nombre en la lista de publicadores, así que no sabemos cuál es tu grupo. ' +
    'Pedile al admin que revise que el nombre y apellido de tu cuenta coincidan con los de la lista.';

  global.InformesCache = {
    mensajeError: mensajeError,
    AVISO_SIN_GRUPO: AVISO_SIN_GRUPO,
    obtener: obtener,
    leer: function () { var g = leer(); return g ? { datos: g.datos, timestamp: g.timestamp, vigente: vigente(g) } : null; },
    invalidar: invalidar,
    TTL_MS: TTL_MS
  };
})(typeof window !== 'undefined' ? window : this);
