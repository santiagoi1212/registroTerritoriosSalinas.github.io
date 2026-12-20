(function () {
  "use strict";

  // ==========================
  // Helpers CSV (mismo patrón que app-map.authgated.js)
  // ==========================
  function parseCSVLine(row) {
    const out = []; let cur = ""; let inQ = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        if (inQ && row[i + 1] === '"') { cur += '"'; i++; }
        else { inQ = !inQ; }
      } else if (ch === ',' && !inQ) {
        out.push(cur); cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function parseCSV(text) {
    const rows = text.split(/\r?\n/).filter(l => l.trim() !== "");
    if (!rows.length) return [];
    const header = parseCSVLine(rows[0]).map(h => h.trim());
    const out = [];
    for (let r = 1; r < rows.length; r++) {
      const cols = parseCSVLine(rows[r]);
      const obj = {};
      header.forEach((h, i) => { obj[h] = (cols[i] ?? "").trim(); });
      out.push(obj);
    }
    return out;
  }

  async function fetchCSV(url) {
    if (!url) return [];
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const text = await res.text();
    return parseCSV(text);
  }

  // Google Apps Script devuelve de vez en cuando un 404/"Failed to fetch"
  // transitorio (propagación después de un deploy, o el límite de
  // ejecuciones simultáneas del script bajo uso real) que se resuelve solo
  // unos cientos de ms después. Reintentar UNA vez con una pausa chiquita
  // evita que ese blip se vea como un error real del lado del usuario.
  function esperar_(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  async function conReintento_(fn, intentos = 2, esperaMs = 700) {
    let ultimoError;
    for (let i = 0; i < intentos; i++) {
      try {
        return await fn();
      } catch (err) {
        ultimoError = err;
        if (i < intentos - 1) await esperar_(esperaMs);
      }
    }
    throw ultimoError;
  }

  // Vía preferida: el mismo Apps Script (PUBLICADORES_API_URL) que ya se usa
  // para subir documentos, corriendo con los permisos de quien lo desplegó.
  // Evita depender de "Publicar en la web", que algunas cuentas/organizaciones
  // terminan bloqueando (redirige a un login de Google en vez de servir el CSV).
  // Token firmado del login (AuthApp, app-auth.js) que exige el Apps Script
  // de Publicadores en cada pedido (salvo el envío de informes). "" si no
  // hay sesión: el backend responde "Iniciá sesión…".
  function tokenApi() {
    const auth = window.AuthApp;
    return (auth && typeof auth.getApiToken === "function" && auth.getApiToken()) || "";
  }

  async function fetchPublicadoresAPI(apiUrl) {
    return conReintento_(async () => {
      const res = await fetch(apiUrl + "?action=publicadoresDetalle&token=" + encodeURIComponent(tokenApi()) + "&t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || data.status !== "ok") throw new Error((data && data.message) || "Error al cargar publicadores");
      return data.publicadores || [];
    });
  }

  function normalizeName(s) {
    return String(s || "")
      .normalize("NFD").replace(/[̀-ͯ]/g, "") // sin acentos
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  // "No" / "No autoriza" en la columna UsoDatos: la persona decidió no
  // autorizar (distinto de "Pendiente", que es vacío / sin confirmar).
  function isNoAutoriza(v) {
    return /^no\b/.test(String(v || "").trim().toLowerCase());
  }

  function isSi(v) {
    return String(v || "").trim().toLowerCase().startsWith("si") ||
           String(v || "").trim().toLowerCase() === "s";
  }

  // ==========================
  // Estado (anciano / siervo ministerial / bautizado / publicador / publicador
  // no bautizado / precursor regular / precursor especial). "Bautizado" es el
  // hermano bautizado sin privilegio (el "BapBro" de TSWins): va con
  // Publicador o un precursor, como Anciano/Siervo. Una persona puede
  // tener hasta dos. En la planilla va en la columna "Estado", separados
  // por "," o "|".
  // ==========================
  const ESTADOS_VALIDOS = ["Anciano", "Siervo Ministerial", "Bautizado", "Publicador", "Publicador No Bautizado", "Precursor Regular", "Precursor Especial"];

  function normalizeEstado(v) {
    const norm = normalizeName(v);
    const match = ESTADOS_VALIDOS.find(e => normalizeName(e) === norm);
    return match || String(v || "").trim();
  }

  function parseEstados(raw) {
    return String(raw || "")
      .split(/[|,;]/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(normalizeEstado)
      .slice(0, 2);
  }

  // Qué estados NO se pueden combinar entre sí (una persona puede tener
  // hasta dos): Anciano, Siervo Ministerial y Bautizado son excluyentes entre sí;
  // Publicador no combina con ningún precursor ni con "Publicador No
  // Bautizado"; "Publicador No Bautizado" no combina con nada más (va solo).
  const ESTADO_INCOMPATIBLES = {
    "Anciano": ["Siervo Ministerial", "Bautizado", "Publicador No Bautizado"],
    "Siervo Ministerial": ["Anciano", "Bautizado", "Publicador No Bautizado"],
    "Bautizado": ["Anciano", "Siervo Ministerial", "Publicador No Bautizado"],
    "Publicador": ["Precursor Regular", "Precursor Especial", "Publicador No Bautizado"],
    "Precursor Regular": ["Publicador", "Publicador No Bautizado"],
    "Precursor Especial": ["Publicador", "Publicador No Bautizado"],
    "Publicador No Bautizado": ["Anciano", "Siervo Ministerial", "Bautizado", "Publicador", "Precursor Regular", "Precursor Especial"]
  };

  // ==========================
  // FechaVenceDPA: el DPA vence 2 años después de subirse.
  // Alerta amarilla si quedan <= 3 meses, roja si quedan <= 1 mes o ya venció.
  // ==========================
  function parseFecha(str) {
    const s = String(str || "").trim();
    if (!s) return null;
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function formatFecha(d) {
    if (!d) return "";
    const pad = n => String(n).padStart(2, "0");
    return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();
  }

  function diasHasta(d) {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const t = new Date(d); t.setHours(0, 0, 0, 0);
    return Math.round((t - hoy) / 86400000);
  }

  function calcularAlertaDPA(fechaVenceDPA) {
    if (!fechaVenceDPA) return { nivel: null, mensaje: "" };
    const dias = diasHasta(fechaVenceDPA);
    const fechaTxt = formatFecha(fechaVenceDPA);
    if (dias < 0) return { nivel: "roja", mensaje: `DPA vencido desde el ${fechaTxt}` };
    if (dias <= 30) return { nivel: "roja", mensaje: `Falta ${dias === 1 ? "1 día" : dias + " días"} para que venza el DPA (${fechaTxt})` };
    if (dias <= 90) return { nivel: "amarilla", mensaje: `Quedan menos de 3 meses para renovar el DPA (vence ${fechaTxt})` };
    return { nivel: null, mensaje: "" };
  }

  function alertaDpaHtml(alerta) {
    if (!alerta || !alerta.nivel) return "";
    const cls = alerta.nivel === "roja" ? "alerta-roja" : "alerta-amarilla";
    return ` <span class="alerta-dpa ${cls} tooltip" tabindex="0" data-tooltip="${alerta.mensaje}">⚠</span>`;
  }

  // ==========================
  // Estado de actividad (Activo / Irregular / Inactivo). La regla está en
  // UN solo lugar: informes-predicacion/estado-actividad.js
  // (window.EstadoActividad), que también usan Inactivos e irregulares, Por
  // grupo e Informes de predicación. Los datos salen de ?action=cache del
  // Apps Script de Informes, a través de la caché compartida
  // informes-predicacion/informes-cache.js (window.InformesCache) si la
  // página la cargó; si no, se piden directo.
  // ==========================

  // periodKey = año * 12 + mes (0-11), como en informes-predicacion.
  const MESES_LARGOS = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  function nombreMes(periodKey) {
    return periodKey == null ? "" : MESES_LARGOS[periodKey % 12] + " " + Math.floor(periodKey / 12);
  }

  async function traerInformes_(apiUrl, forzar) {
    if (window.InformesCache) return window.InformesCache.obtener(apiUrl, { forzar });
    const separador = apiUrl.includes("?") ? "&" : "?";
    return conReintento_(async () => {
      const res = await fetch(apiUrl + separador + "action=cache&token=" + encodeURIComponent(tokenApi() || "") + "&t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  // Map nombre-normalizado -> estado de EstadoActividad.calcular. Se agrupa
  // por nombre normalizado (sin tildes/mayúsculas) para cruzar con la
  // planilla de Publicadores aunque el nombre esté escrito distinto.
  function estadosPorNombre_(filas) {
    const filasNorm = filas.map(r => Object.assign({}, r, { nombre: normalizeName(r.nombre) }));
    const nombres = [...new Set(filasNorm.map(r => r.nombre))].map(nombre => ({ nombre }));
    return window.EstadoActividad.calcular(nombres, filasNorm);
  }

  // Devuelve un Map nombre-normalizado -> estado para todos los nombres
  // presentes en la caché de informes. Si no se puede cargar (URL sin
  // configurar, sin red, etc.) devuelve un Map vacío — el llamador
  // simplemente no muestra el ícono, sin romper nada.
  // opciones.forzar: no usar lo guardado (botón "Refrescar").
  async function cargarEstadoActividad(apiUrl, opciones) {
    if (!apiUrl) return new Map();
    try {
      if (!window.EstadoActividad) throw new Error("Falta cargar informes-predicacion/estado-actividad.js");
      const data = await traerInformes_(apiUrl, !!(opciones && opciones.forzar));
      return estadosPorNombre_(Array.isArray(data.rows) ? data.rows : []);
    } catch (err) {
      console.warn("No se pudo cargar el estado de actividad (Informes de predicación):", err);
      return new Map();
    }
  }

  function alertaActividadHtml(actividad) {
    if (!actividad || actividad.code === "activo" || actividad.code === "sin-info") return "";
    if (actividad.proximoInactivo) {
      return ` <span class="alerta-dpa alerta-roja tooltip" tabindex="0" data-tooltip="Irregular: 5 meses seguidos sin participar. Si no participa en ${nombreMes(actividad.mesSiguiente)}, pasa a Inactivo">⚠</span>`;
    }
    const cls = actividad.code === "inactivo" ? "alerta-roja" : "alerta-amarilla";
    return ` <span class="alerta-dpa ${cls} tooltip" tabindex="0" data-tooltip="${actividad.label} en la predicación">⚠</span>`;
  }

  // ==========================
  // Carga + cruce de datos
  // ==========================
  async function cargarPublicadores() {
    const cfg = window.APP_CONFIG || {};
    const rows = cfg.PUBLICADORES_API_URL
      ? await fetchPublicadoresAPI(cfg.PUBLICADORES_API_URL)
      : await fetchCSV(cfg.PUBLICADORES_CSV_URL);

    let respuestasPorNombre = null;
    if (cfg.DATOS_PERSONALES_RESPUESTAS_CSV_URL) {
      try {
        const respuestas = await fetchCSV(cfg.DATOS_PERSONALES_RESPUESTAS_CSV_URL);
        respuestasPorNombre = new Map();
        respuestas.forEach(r => {
          const nombre = r.Nombre || r.nombre || r["Nombre completo"] || "";
          const fecha  = r.Fecha  || r.fecha  || r["Marca temporal"] || "";
          if (!nombre) return;
          respuestasPorNombre.set(normalizeName(nombre), fecha);
        });
      } catch (err) {
        console.warn("No se pudo cargar la planilla de respuestas de Datos Personales:", err);
      }
    }

    return rows.map(r => {
      const dpa       = isSi(r.DPA);
      const usoDatos  = isSi(r.UsoDatos);
      const usoDatosNo = !usoDatos && isNoAutoriza(r.UsoDatos);
      let datosPersonales = isSi(r.DatosPersonales);
      let datosPersonalesFecha = "";

      if (respuestasPorNombre) {
        const hit = respuestasPorNombre.get(normalizeName(r.Nombre));
        if (hit !== undefined) {
          datosPersonales = true;
          datosPersonalesFecha = hit;
        }
      }

      const fechaVenceDPA = parseFecha(r.FechaVenceDPA);

      return {
        grupo: r.Grupo || "",
        nombre: r.Nombre || "",
        sexo: r.Sexo || "",
        estado: parseEstados(r.Estado),
        dpa, linkDpa: r.LinkDPA || "",
        fechaVenceDPA, alertaDPA: calcularAlertaDPA(fechaVenceDPA),
        usoDatos, usoDatosNo, linkAutorizacion: r.LinkAutorizacion || "",
        datosPersonales, datosPersonalesFecha,
        notas: r.Notas || "",
        // Última "Situación" que la persona reportó en su informe mensual
        // (pestaña "Respuestas"): Precursor Regular/Auxiliar 15h/Auxiliar
        // 30h/Especial/Publicador. Se usa para el gráfico de categorías en
        // Estadísticas — es independiente de "estado" (el rol que carga el
        // admin a mano: Anciano/Siervo Ministerial/etc).
        situacionInforme: r.SituacionInforme || ""
      };
    });
  }

  // ==========================
  // Caché en localStorage (Publicadores + actividad ya cruzados).
  //
  // publicadores.html vive como varias URLs distintas (?vista=grupos,
  // ?vista=estadisticas, etc.) que son recargas de página completas, así que
  // sin esto cada clic entre esas vistas volvía a pegarle a los dos Apps
  // Script (Publicadores + Informes de predicación) desde cero — el segundo
  // en particular es lento. Con la caché, mientras no pasen CACHE_TTL_MS
  // desde la última carga real, se usan los datos guardados en localStorage
  // sin red. Las acciones que modifican datos (agregar, eliminar, mover de
  // grupo, subir documento, etc.) actualizan la caché "in place" con
  // actualizarCachePublicadores para que la próxima carga no muestre algo
  // viejo, sin necesidad de volver a pedir todo por red.
  // ==========================
  // Una copia POR USUARIO (el servidor le devuelve a cada uno solo su grupo,
  // salvo al admin). Sin sesión (tests), la clave base.
  const CACHE_KEY_BASE = "salinas_publicadores_cache_v3"; // v3: agrega "situacionInforme"
  function claveCache_() {
    try {
      const s = window.AuthApp && window.AuthApp.getSesionGuardada && window.AuthApp.getSesionGuardada();
      return s && s.username ? CACHE_KEY_BASE + "__" + String(s.username).toLowerCase() : CACHE_KEY_BASE;
    } catch (err) { return CACHE_KEY_BASE; }
  }
  const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos

  function leerCache_() {
    try {
      const raw = localStorage.getItem(claveCache_());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.personas) || !parsed.timestamp) return null;
      // JSON.stringify/parse convierte fechaVenceDPA (un objeto Date) en un
      // string plano — hay que reconstruirlo como Date acá, si no
      // formatFecha() explota al llamar d.getDate() sobre un string.
      parsed.personas.forEach(p => {
        p.fechaVenceDPA = p.fechaVenceDPA ? new Date(p.fechaVenceDPA) : null;
      });
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function guardarCache_(personas) {
    try {
      localStorage.setItem(claveCache_(), JSON.stringify({ timestamp: Date.now(), personas }));
      // La copia sin usuario (de antes de separar por usuario) tenía todos los grupos.
      if (claveCache_() !== CACHE_KEY_BASE) localStorage.removeItem(CACHE_KEY_BASE);
    } catch (err) {
      // localStorage lleno, bloqueado (modo privado) o inexistente: seguimos
      // sin caché, no rompe nada.
    }
  }

  // Trae Publicadores + actividad, usando la caché si todavía está vigente.
  // opciones.forzar=true ignora la caché y siempre pega por red (se usa en
  // "Refrescar" y justo después de agregar un publicador nuevo).
  //
  // opciones.alActualizar(personas): si se pasa y la caché está VENCIDA, se
  // devuelve igual al instante (desdeCache:true, vencida:true) y la red se
  // pide de fondo; cuando llega, se llama alActualizar con los datos nuevos.
  // Así la página se ve enseguida en vez de esperar 2-4s al Apps Script.
  async function cargarDatosPublicadores(cfg, opciones) {
    opciones = opciones || {};
    if (!opciones.forzar) {
      const cache = leerCache_();
      if (cache && (Date.now() - cache.timestamp) < CACHE_TTL_MS) {
        return { personas: cache.personas, desdeCache: true };
      }
      if (cache && typeof opciones.alActualizar === "function") {
        cargarCompartido_(cfg)
          .then(opciones.alActualizar)
          .catch(err => console.warn("No se pudo refrescar Publicadores (se sigue con lo guardado):", err));
        return { personas: cache.personas, desdeCache: true, vencida: true };
      }
    }
    return { personas: await cargarCompartido_(cfg, !!opciones.forzar), desdeCache: false };
  }

  // No pedir dos veces lo mismo a la vez. Dentro de la página se comparte la
  // promesa en curso. Entre pestañas/iframes (al loguearse, el Inicio carga
  // Estadísticas en un iframe y a veces se abre otra sección enseguida) se
  // anota en localStorage desde cuándo se está cargando; el otro espera a
  // que aparezca la caché nueva en vez de salir a pedirla también. Si la
  // otra carga falla o tarda más de ESPERA_OTRA_MS, se pide igual.
  const claveCargando_ = () => claveCache_() + "_cargando";
  const ESPERA_OTRA_MS = 25 * 1000;
  let cargaEnCurso_ = null;

  function cargarCompartido_(cfg, forzar) {
    if (cargaEnCurso_) return cargaEnCurso_;
    cargaEnCurso_ = (async () => {
      const marca = leerMarcaCarga_();
      if (marca && Date.now() - marca < ESPERA_OTRA_MS) {
        const deOtra = await esperarOtraCarga_(marca);
        if (deOtra) return deOtra;
      }
      const mia = String(Date.now());
      try { localStorage.setItem(claveCargando_(), mia); } catch (err) {}
      try {
        return await cargarDesdeRed_(cfg, forzar);
      } finally {
        try { if (localStorage.getItem(claveCargando_()) === mia) localStorage.removeItem(claveCargando_()); } catch (err) {}
      }
    })();
    return cargaEnCurso_.finally(() => { cargaEnCurso_ = null; });
  }

  function leerMarcaCarga_() {
    try { return Number(localStorage.getItem(claveCargando_())) || 0; } catch (err) { return 0; }
  }

  async function esperarOtraCarga_(desde) {
    while (Date.now() - desde < ESPERA_OTRA_MS) {
      const cache = leerCache_();
      if (cache && cache.timestamp >= desde) return cache.personas;
      if (!leerMarcaCarga_()) return null; // la otra terminó sin guardar (falló o vino degradada)
      await esperar_(250);
    }
    return null;
  }

  async function cargarDesdeRed_(cfg, forzar) {
    const [personas, estadoActividad] = await Promise.all([
      cargarPublicadores(),
      cargarEstadoActividad(cfg.INFORMES_PREDICACION_API_URL, { forzar })
    ]);
    personas.forEach(p => {
      p.actividad = estadoActividad.get(normalizeName(p.nombre)) || null;
      // El Map sale solo de los informes (sin el Estado): un Precursor
      // Especial no informa por el sistema y nunca figura inactivo.
      if (estadoActividad.size) p.actividad = window.EstadoActividad.ajustarPorEstado(p.actividad, p.estado);
    });

    // Si hay INFORMES_PREDICACION_API_URL configurada pero el Map de
    // actividad vino vacío, seguramente fue un problema transitorio de red
    // (cargarEstadoActividad ya loguea el error y devuelve un Map vacío en
    // vez de tirar) — no conviene guardar esto en la caché: quedaría
    // "actividad vacía para todo el mundo" pegado ahí hasta que venza el
    // TTL (5 minutos), en vez de reintentar en la próxima carga.
    const actividadDegradada = !!cfg.INFORMES_PREDICACION_API_URL && estadoActividad.size === 0;
    if (!actividadDegradada) {
      guardarCache_(personas);
    }
    return personas;
  }

  // Para usar después de una edición local (ya reflejada en el array de
  // personas en memoria) sin tener que volver a pedir todo por red.
  function actualizarCachePublicadores(personas) {
    guardarCache_(personas);
  }

  // Devuelve lo guardado aunque ya esté vencido ({personas, timestamp, vigente})
  // o null: para páginas que prefieren mostrar algo al instante y refrescar
  // de fondo (ej. datos-personales.html), en vez de esperar la red.
  function leerCachePublicadores() {
    const cache = leerCache_();
    if (!cache) return null;
    return { personas: cache.personas, timestamp: cache.timestamp, vigente: (Date.now() - cache.timestamp) < CACHE_TTL_MS };
  }

  function invalidarCachePublicadores() {
    try { localStorage.removeItem(claveCache_()); } catch (err) {}
  }

  // Avisa cuando OTRA pestaña/ventana del mismo navegador (misma URL de
  // origen) cambia la caché de Publicadores — por ejemplo, un admin editó
  // algo en otra pestaña de publicadores.html, o alguien completó
  // datos-personales.html (que invalida la caché al enviar). El evento
  // "storage" del navegador solo llega a las OTRAS pestañas, nunca a la que
  // hizo el cambio (por eso no hace falta filtrar esa). callback recibe el
  // array de personas ya actualizado, o null si la caché se invalidó del
  // todo (hay que volver a pedir todo por red).
  //
  // Esto es sincronización entre pestañas del MISMO navegador vía
  // localStorage — no hay forma de empujar cambios a otro dispositivo/
  // navegador sin un backend con push en tiempo real, que este sitio (sin
  // servidor propio, solo Apps Script) no tiene.
  function suscribirseACambiosDeCache(callback) {
    window.addEventListener("storage", (e) => {
      if (e.key !== claveCache_()) return;
      if (!e.newValue) { callback(null); return; }
      try {
        const parsed = JSON.parse(e.newValue);
        if (!parsed || !Array.isArray(parsed.personas)) return;
        parsed.personas.forEach(p => {
          p.fechaVenceDPA = p.fechaVenceDPA ? new Date(p.fechaVenceDPA) : null;
        });
        callback(parsed.personas);
      } catch (err) {
        // JSON corrupto o lo que sea: no pasa nada, la próxima carga normal
        // (TTL o "Refrescar") lo arregla solo.
      }
    });
  }

  // ==========================
  // Render
  // ==========================
  function badge(ok, link, labelOk = "Sí", labelPend = "Pendiente") {
    if (ok && link) {
      return `<a class="badge badge-ok tooltip" href="${link}" target="_blank" rel="noopener" data-tooltip="Ver documento">✔ ${labelOk}</a>`;
    }
    if (ok) {
      return `<span class="badge badge-ok">✔ ${labelOk}</span>`;
    }
    return `<span class="badge badge-pend">${labelPend}</span>`;
  }

  // Uso de Datos tiene tres estados: Sí / Pendiente / No autoriza (rojo).
  function badgeUsoDatos(p) {
    if (!p.usoDatos && p.usoDatosNo) return `<span class="badge badge-no">✖ No autoriza</span>`;
    return badge(p.usoDatos, p.linkAutorizacion);
  }

  // Grupos contraídos en la tabla "Ver estado" (por nombre de grupo). Vive
  // en este módulo para persistir mientras dure la carga de la página, ya
  // que renderTabla se llama de nuevo en cada refresco / búsqueda y
  // reescribe todo el innerHTML.
  const gruposColapsadosTabla = new Set();

  // Un inactivo en la predicación (6 meses seguidos sin participar) deja de
  // contarse como publicador: no entra en totales ni porcentajes.
  function esInactivo(p) {
    return !!(p && p.actividad && p.actividad.code === "inactivo");
  }
  function sinInactivos(personas) {
    return (personas || []).filter(p => !esInactivo(p));
  }

  function renderResumen(el, todas) {
    const personas = sinInactivos(todas);
    const inactivos = (todas || []).length - personas.length;
    const total = personas.length;
    const c = {
      dpa: personas.filter(p => p.dpa).length,
      // "No autoriza" cuenta como resuelto: ya se notificó la decisión.
      usoDatos: personas.filter(p => p.usoDatos || p.usoDatosNo).length,
      datosPersonales: personas.filter(p => p.datosPersonales).length
    };
    el.innerHTML = `
      <div class="resumen-item"><span class="n">${total}</span><span class="l">Publicadores</span></div>
      <div class="resumen-item"><span class="n">${c.dpa}/${total}</span><span class="l">DPA</span></div>
      <div class="resumen-item"><span class="n">${c.usoDatos}/${total}</span><span class="l">Uso de Datos</span></div>
      <div class="resumen-item"><span class="n">${c.datosPersonales}/${total}</span><span class="l">Datos Personales</span></div>
      ${inactivos ? `<div class="resumen-item" title="6 meses seguidos sin participar en la predicación: no se cuentan como publicadores"><span class="n" style="color:#f87171;">${inactivos}</span><span class="l">Inactivos (no cuentan)</span></div>` : ""}
    `;
  }

  // Texto de la planilla (nombres, notas) antes de meterlo en innerHTML.
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // Si la página define PublicadoresApp.alPdfGrupo(grupo, personas), cada
  // grupo muestra un botón "PDF del grupo" (publicadores.html), solo a los
  // usuarios habilitados (ExportarPublicador.puedeExportar).
  function renderTabla(el, personas, filtro, onClickPersona) {
    const f = normalizeName(filtro || "");
    const puedePdf = !!(window.ExportarPublicador && window.ExportarPublicador.puedeExportar());
    const pdfGrupo = puedePdf && window.PublicadoresApp && window.PublicadoresApp.alPdfGrupo;
    const porGrupo = new Map();
    personas.forEach((p, idx) => {
      if (f && !normalizeName(p.nombre).includes(f)) return;
      const g = p.grupo || "Sin grupo";
      if (!porGrupo.has(g)) porGrupo.set(g, []);
      porGrupo.get(g).push({ ...p, __idx: idx });
    });

    const grupos = Array.from(porGrupo.keys()).sort((a, b) => {
      const na = parseInt(a, 10), nb = parseInt(b, 10);
      if (isFinite(na) && isFinite(nb)) return na - nb;
      return String(a).localeCompare(String(b));
    });

    if (!grupos.length) {
      el.innerHTML = `<p class="muted">Sin resultados.</p>`;
      return;
    }

    el.innerHTML = grupos.map(g => {
      const filas = porGrupo.get(g).map(p => {
        const estadoTxt = (p.estado && p.estado.length) ? ` <span class="estado-tag">(${escHtml(p.estado.join(", "))})</span>` : "";
        return `
        <tr class="fila-persona" data-idx="${p.__idx}" tabindex="0" role="button" aria-haspopup="dialog">
          <td>${escHtml(p.nombre)}${alertaActividadHtml(p.actividad)}${estadoTxt}${p.notas ? `<div class="notas">${escHtml(p.notas)}</div>` : ""}</td>
          <td>${badge(p.dpa, p.linkDpa)}${alertaDpaHtml(p.alertaDPA)}</td>
          <td>${badgeUsoDatos(p)}</td>
          <td>${badge(p.datosPersonales, "", "Sí", "Pendiente")}${p.datosPersonalesFecha ? `<div class="notas">${p.datosPersonalesFecha}</div>` : ""}</td>
        </tr>
      `;
      }).join("");

      const colapsado = gruposColapsadosTabla.has(String(g));
      return `
        <section class="grupo-block ${colapsado ? "colapsado" : ""}">
          <h2 class="grupo-toggle" data-grupo="${escHtml(g)}" tabindex="0" role="button" aria-expanded="${!colapsado}">
            <span class="grupo-toggle-caret">${colapsado ? "▸" : "▾"}</span> Grupo ${escHtml(g)}
            ${pdfGrupo && g !== "Sin grupo" ? `<button type="button" class="btn-pdf-grupo" data-grupo="${escHtml(g)}" title="Todas las fichas del grupo ${escHtml(g)} en un solo PDF">📄 PDF del grupo</button>` : ""}
          </h2>
          <div class="tabla-wrap">
            <table>
              <thead>
                <tr><th>Nombre</th><th>DPA</th><th>Uso de Datos</th><th>Datos Personales</th></tr>
              </thead>
              <tbody>${filas}</tbody>
            </table>
          </div>
        </section>
      `;
    }).join("");

    el.querySelectorAll(".btn-pdf-grupo").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation(); // no colapsar el grupo
        const g = btn.dataset.grupo;
        pdfGrupo(g, personas.filter(p => String(p.grupo || "") === g), btn);
      });
      btn.addEventListener("keydown", (e) => e.stopPropagation());
    });

    el.querySelectorAll(".grupo-toggle").forEach(h2 => {
      const toggle = () => {
        const g = h2.dataset.grupo;
        if (gruposColapsadosTabla.has(g)) gruposColapsadosTabla.delete(g);
        else gruposColapsadosTabla.add(g);
        renderTabla(el, personas, filtro, onClickPersona);
      };
      h2.addEventListener("click", toggle);
      h2.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
      });
    });

    if (onClickPersona) {
      el.querySelectorAll(".fila-persona").forEach(tr => {
        const persona = personas[Number(tr.dataset.idx)];
        tr.addEventListener("click", (e) => {
          if (e.target.closest("a")) return; // dejar que el link del badge abra el documento
          onClickPersona(persona);
        });
        tr.addEventListener("keydown", (e) => {
          if (e.target.closest("a")) return;
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickPersona(persona); }
        });
      });
    }
  }

  window.PublicadoresApp = {
    tokenApi,
    cargarPublicadores,
    renderResumen,
    renderTabla,
    normalizeName,
    badge,
    badgeUsoDatos,
    formatFecha,
    alertaDpaHtml,
    calcularAlertaDPA,
    ESTADOS_VALIDOS,
    ESTADO_INCOMPATIBLES,
    parseEstados,
    cargarEstadoActividad,
    alertaActividadHtml,
    nombreMes,
    esInactivo,
    sinInactivos,
    cargarDatosPublicadores,
    actualizarCachePublicadores,
    leerCachePublicadores,
    invalidarCachePublicadores,
    suscribirseACambiosDeCache
  };
})();
