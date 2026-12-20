// Google Apps Script: pegar este código en el editor de Apps Script
// (Extensiones > Apps Script) de la planilla de Google donde querés
// guardar las respuestas, y desplegarlo como Web App.
//
// Este archivo REEMPLAZA por completo tu script actual: es tu mismo código
// de informes (sin ningún cambio de comportamiento) más las funciones nuevas
// para subir/borrar DPA y Uso de Datos desde publicadores.html.
//
// Por qué está todo junto: Apps Script solo permite una función doPost(e)
// por proyecto. El envío de informes llega como FormData (queda en
// e.parameter) y la subida/borrado de documentos llega como JSON (queda en
// e.postData.contents) — doPost() de abajo mira cuál de los dos llegó y
// despacha a la lógica correspondiente, así no se pisan entre sí.
//
// Después de pegar y volver a desplegar (Implementar > Gestionar
// implementaciones > editar > Nueva versión), copiá la URL en
// PUBLICADORES_API_URL de app-config.js. Va a ser LA MISMA URL que ya usás
// para el envío de informes (SCRIPT_URL en informes/script.js).
//
// SESIÓN: este script exige el token firmado del login (ver
// verificarSesion_ más abajo). Antes de desplegar, cargar en Configuración
// del proyecto > Propiedades del script la propiedad TOKEN_SECRET con el
// MISMO valor que en el proyecto del login (google-apps-script-auth.js).

const NOMBRE_HOJA_RESPUESTAS = "Respuestas";

// Planilla donde está la lista de publicadores por grupo.
// Si es la MISMA planilla donde desplegás este script, podés dejar este ID
// (no hace falta cambiarlo) o directamente usar getActiveSpreadsheet().
const ID_PLANILLA_PUBLICADORES = "10iAtM2jSdqSOZ6ot0u-OILEm58BrO9dbnK_Lp4ks3qk";
const NOMBRE_HOJA_PUBLICADORES = "Publicadores";

// Carpeta de Drive donde se guardan los archivos subidos desde el modal de
// publicadores.html: https://drive.google.com/drive/folders/12Emr_Qz7OZVTJKQRHmx_FnMUx0M4JT2V
// Adentro se crean solas dos subcarpetas la primera vez que hace falta: "DPA"
// y "Uso de Datos".
const CARPETA_PUBLICADORES_ID = "12Emr_Qz7OZVTJKQRHmx_FnMUx0M4JT2V";
const SUBCARPETA_DPA = "DPA";
const SUBCARPETA_USO_DATOS = "Uso de Datos";

// Hoja nueva (dentro de la misma planilla de Publicadores) donde se guardan
// las respuestas del formulario de Datos Personales de datos-personales.html.
// Espeja las preguntas del Google Form que reemplaza. Se crea sola la
// primera vez que alguien envía el formulario.
const NOMBRE_HOJA_DATOS_PERSONALES = "DatosPersonales";
const ENCABEZADOS_DATOS_PERSONALES = [
  "Marca temporal",
  "Nombre completo",
  "Correo electronico",
  "Dirección",
  "Número de teléfono fijo",
  "Numero de teléfono celular",
  "Fecha de nacimiento",
  "Fecha de bautismo",
  "Dato adicional",
  "Servicio de salud - Mutualista",
  "Cuenta con emergencia móvil",
  "Nombre de la emergencia móvil / identificación como socio",
  "Cuenta con servicio de acompañante",
  "Medicación regular",
  "Tiene DPA vigente",
  "Otros datos de salud",
  "Nombre del familiar de contacto",
  "Relación con el familiar",
  "Teléfono del familiar",
  // Agregados 18/12/2026 (vienen de TSWins). Van al final: la planilla se lee
  // y se escribe por posición.
  "Nombre y apellidos completos",
  "Otro teléfono",
  "Cabeza de familia",
];

// Mapa encabezado de la hoja -> nombre del campo que manda datos-personales.html.
const CAMPO_POR_ENCABEZADO_DATOS_PERSONALES = {
  "Nombre completo": "nombre",
  "Correo electronico": "correo",
  "Dirección": "direccion",
  "Número de teléfono fijo": "telefonoFijo",
  "Numero de teléfono celular": "telefonoCelular",
  "Fecha de nacimiento": "fechaNacimiento",
  "Fecha de bautismo": "fechaBautismo",
  "Dato adicional": "datoAdicional",
  "Servicio de salud - Mutualista": "mutualista",
  "Cuenta con emergencia móvil": "emergenciaMovil",
  "Nombre de la emergencia móvil / identificación como socio": "nombreEmergenciaMovil",
  "Cuenta con servicio de acompañante": "servicioAcompanante",
  "Medicación regular": "medicacionRegular",
  "Tiene DPA vigente": "tieneDPAVigente",
  "Otros datos de salud": "otrosDatosSalud",
  "Nombre del familiar de contacto": "nombreFamiliar",
  "Relación con el familiar": "relacionFamiliar",
  "Teléfono del familiar": "telefonoFamiliar",
  "Nombre y apellidos completos": "nombreLegal",
  "Otro teléfono": "otroTelefono",
  "Cabeza de familia": "cabezaFamilia",
};

// Caché de publicadoresDetalle: armarlo lee "publicadores" + TODA la pestaña
// "Respuestas" y tardaba entre 10 y 60 segundos (a veces Google cortaba con
// 404). Se guarda el JSON ya armado una hora; cualquier doPost (informe
// nuevo, cambio de grupo, DPA, etc.) lo borra, así que después de un cambio
// hecho desde el sitio la próxima lectura ya trae los datos nuevos. Lo que
// se edite A MANO en la planilla tarda hasta una hora en verse.
const CACHE_KEY_DETALLE = "publicadoresDetalle";
const CACHE_SEGUNDOS_DETALLE = 3600;

// CacheService acepta como mucho 100 KB por clave (publicadoresDetalle pesa
// ~460 bytes por persona: pasaría el límite con ~220 publicadores). Los
// valores se guardan comprimidos con gzip y, si aun así no entran, partidos
// en varias claves: <clave>_n = cantidad de partes, <clave>_0.._(n-1).
const CACHE_PARTE_CARACTERES = 90 * 1024;
const CACHE_MAX_PARTES = 40;

function guardarEnCacheGrande_(cache, clave, texto, segundos) {
  const gz = Utilities.gzip(Utilities.newBlob(texto, "application/json"));
  const b64 = Utilities.base64Encode(gz.getBytes());
  const n = Math.max(1, Math.ceil(b64.length / CACHE_PARTE_CARACTERES));
  if (n > CACHE_MAX_PARTES) return false;
  const valores = {};
  for (let i = 0; i < n; i++) valores[clave + "_" + i] = b64.substr(i * CACHE_PARTE_CARACTERES, CACHE_PARTE_CARACTERES);
  cache.putAll(valores, segundos);
  cache.put(clave + "_n", String(n), segundos); // al final: nunca queda una entrada a medias
  return true;
}

function leerDeCacheGrande_(cache, clave) {
  const n = Number(cache.get(clave + "_n"));
  if (!n) return null;
  const claves = [];
  for (let i = 0; i < n; i++) claves.push(clave + "_" + i);
  const partes = cache.getAll(claves);
  let b64 = "";
  for (let j = 0; j < n; j++) {
    if (partes[claves[j]] == null) return null; // venció una parte: se rearma
    b64 += partes[claves[j]];
  }
  const gz = Utilities.newBlob(Utilities.base64Decode(b64), "application/x-gzip");
  return Utilities.ungzip(gz).getDataAsString();
}

function clavesCacheGrande_(clave) {
  const claves = [clave, clave + "_n"];
  for (let i = 0; i < CACHE_MAX_PARTES; i++) claves.push(clave + "_" + i);
  return claves;
}

// Lee de la caché o arma el valor con `armar()` y lo guarda.
function conCacheGrande_(clave, armar) {
  const cache = CacheService.getScriptCache();
  try {
    const guardado = leerDeCacheGrande_(cache, clave);
    if (guardado) return JSON.parse(guardado);
  } catch (err) {
    // caché dañada: se rearma
  }
  const valor = armar();
  try {
    guardarEnCacheGrande_(cache, clave, JSON.stringify(valor), CACHE_SEGUNDOS_DETALLE);
  } catch (err) {
    // no se pudo guardar: se sirve igual, sin cachear
  }
  return valor;
}

function obtenerPublicadoresDetalleConCache_() {
  return conCacheGrande_(CACHE_KEY_DETALLE, obtenerPublicadoresDetalle_);
}

// Misma idea para ?action=datosPersonales (el rellenado automático de
// datos-personales.html y el modal de Publicadores): se guarda la pestaña
// "DatosPersonales" entera ya armada como {nombre: datos}, así cada consulta
// no vuelve a abrir la planilla. Queda solo en la caché del servidor (nunca
// se manda entera al navegador) y también la borra cualquier doPost.
const CACHE_KEY_DATOS_PERSONALES = "datosPersonalesTodos";

// ?action=publicadores (lista simple grupo/nombre del formulario de
// informes/index.html): mismo esquema de caché.
const CACHE_KEY_PUBLICADORES_SIMPLE = "publicadoresSimple";

function obtenerPublicadoresConCache_() {
  return conCacheGrande_(CACHE_KEY_PUBLICADORES_SIMPLE, obtenerPublicadores);
}

function invalidarCacheDetalle_() {
  try {
    CacheService.getScriptCache().removeAll([].concat(
      clavesCacheGrande_(CACHE_KEY_DETALLE),
      clavesCacheGrande_(CACHE_KEY_DATOS_PERSONALES),
      clavesCacheGrande_(CACHE_KEY_PUBLICADORES_SIMPLE)
    ));
  } catch (err) {}
}

// Para correr A MANO desde el editor (elegir "limpiarCache" > Ejecutar)
// después de editar la planilla directamente: así el sitio ve el cambio ya,
// sin esperar la hora de CACHE_SEGUNDOS_DETALLE. La caché es del proyecto,
// así que sirve aunque la implementación del sitio sea una versión anterior.
function limpiarCache() {
  invalidarCacheDetalle_();
  Logger.log("Caché de publicadores borrada.");
}

// ===================================================================
// Sesión: token firmado que emite el login (google-apps-script-auth.js)
//
// La URL de este script es pública (está en app-config.js del repo), así
// que cada pedido que escribe algo o devuelve datos personales tiene que
// traer el `apiToken` que el backend de login le dio a la persona al
// iniciar sesión. Formato: base64(JSON {u, r, exp}) + "." + base64(HMAC-SHA256).
// Se verifica con el MISMO secreto que usa el login: Configuración del
// proyecto > Propiedades del script > TOKEN_SECRET (igual en los dos).
// ===================================================================
const ROLES_EDICION = ["admin", "capitan"];
const ROLES_SOLO_ADMIN = ["admin"];
const CUALQUIER_ROL = null; // cualquier usuario logueado, salvo los de ROLES_SIN_PUBLICADORES
// Asistencia a las reuniones (asistencia.html): la ven y la cargan solo estos
// usuarios, sin importar el rol (ni siquiera otro admin).
const USUARIOS_ASISTENCIA = ["laviles", "sinchausti"];
// PDF de publicadores (exportar-publicador.js): solo lo generan estos usuarios.
const USUARIOS_PDF = ["laviles", "sinchausti"];
const ACCIONES_ASISTENCIA = ["guardarAsistencia", "borrarAsistencia"];

// Roles que no entran a nada de Publicadores que pida sesión, aunque la
// acción sea "cualquier usuario". Hoy ninguno: "territorios" se trata como
// un publicador (su grupo, sus datos personales).
const ROLES_SIN_PUBLICADORES = [];

// Roles que VEN a la gente de su grupo como un capitán (ficha, Uso de Datos,
// celulares para los informes faltantes) pero no editan nada: las
// ediciones siguen siendo ROLES_EDICION.
const ROLES_VEN_SU_GRUPO = ["capitan", "territorios"];

// Rol mínimo por acción de doPost (JSON). Una acción que no está acá se
// rechaza (rol "admin" por las dudas) antes de llegar al switch.
const ROLES_POR_ACCION = {
  guardarDatosPersonales: CUALQUIER_ROL,          // datos-personales.html
  subirDocumento: ROLES_EDICION,                  // publicadores.html (modal)
  borrarDocumento: ROLES_EDICION,
  actualizarDatosPersonalesAdmin: ROLES_EDICION,
  cambiarGrupo: ROLES_EDICION,                    // Organizar grupos
  renombrarPublicador: ROLES_EDICION,
  cambiarEstado: ROLES_EDICION,
  cambiarUsoDatos: ROLES_EDICION,
  agregarPublicador: ROLES_SOLO_ADMIN,             // un capitán no suma gente: se lo pide al admin
  eliminarPublicador: ROLES_SOLO_ADMIN,
  importarRespuestas: ROLES_SOLO_ADMIN,           // "Cerrar mes" en informes-predicacion/grupo.html
  eliminarRespuestasDePersona: ROLES_SOLO_ADMIN,
  guardarAsistencia: CUALQUIER_ROL,               // asistencia.html: lo limita USUARIOS_ASISTENCIA
  borrarAsistencia: CUALQUIER_ROL,
};

// El formulario de informes (informes/index.html) se usa SIN iniciar sesión
// ("Ingresá acá, sin iniciar sesión" en el portal). Mientras sea así, el
// envío de informes (FormData) y ?action=publicadores (la lista de nombres
// de ese formulario) quedan abiertos. Para exigir sesión también ahí,
// poner esto en true (el formulario ya manda el token si hay sesión).
const INFORME_REQUIERE_SESION = false;

// Datos personales (datos-personales.html) también se usa SIN iniciar
// sesión (acceso desde la pantalla de inicio del portal, pedido del
// 05/12/2026). Mientras esté en false:
//  - ?action=listaDatosPersonales (grupo, nombre y Uso de Datos) queda abierta,
//  - ?action=datosPersonales devuelve los datos de cualquier persona,
//  - guardarDatosPersonales acepta el envío de cualquiera para cualquier nombre.
// O sea: cualquiera con el link puede ver y cambiar los datos de cualquiera.
// Para volver a exigir sesión (cada uno solo los suyos), poner esto en true.
const DATOS_PERSONALES_REQUIERE_SESION = false;

function firmaHmac_(texto, secreto) {
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(texto, secreto, Utilities.Charset.UTF_8));
}

function igualesSinFiltrarTiempo_(a, b) {
  a = String(a || "");
  b = String(b || "");
  if (a.length !== b.length) return false;
  let res = 0;
  for (let i = 0; i < a.length; i++) res |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return res === 0;
}

// roles: array de roles aceptados, o null = cualquier usuario logueado.
// Devuelve { ok: true, usuario, rol } o { ok: false, codigo, error }.
function verificarSesion_(token, roles) {
  const secreto = PropertiesService.getScriptProperties().getProperty("TOKEN_SECRET");
  if (!secreto) return { ok: false, codigo: "sin_secreto", error: "Falta configurar TOKEN_SECRET en las Propiedades del script de Publicadores." };
  if (!token) return { ok: false, codigo: "sin_sesion", error: "Falta la sesión: cerrá sesión y volvé a entrar al portal." };

  const partes = String(token).split(".");
  if (partes.length !== 2 || !partes[0] || !partes[1] ||
      !igualesSinFiltrarTiempo_(firmaHmac_(partes[0], secreto), partes[1])) {
    return { ok: false, codigo: "token_invalido", error: "Sesión inválida: volvé a iniciar sesión." };
  }

  let datos;
  try {
    datos = JSON.parse(Utilities.newBlob(Utilities.base64Decode(partes[0])).getDataAsString("UTF-8"));
  } catch (err) {
    return { ok: false, codigo: "token_invalido", error: "Sesión inválida: volvé a iniciar sesión." };
  }
  if (!datos || typeof datos.exp !== "number" || datos.exp <= Date.now()) {
    return { ok: false, codigo: "sesion_vencida", error: "Tu sesión venció: volvé a iniciar sesión." };
  }

  const rol = String(datos.r || "").trim().toLowerCase();
  if ((roles && roles.indexOf(rol) === -1) || (!roles && ROLES_SIN_PUBLICADORES.indexOf(rol) !== -1)) {
    return { ok: false, codigo: "sin_permiso", error: "Tu usuario no tiene permiso para esta acción." };
  }
  return { ok: true, usuario: String(datos.u || ""), rol: rol, nombre: String(datos.n || ""), grupo: String(datos.g || "").trim() };
}

// Sesión válida Y usuario de USUARIOS_ASISTENCIA.
function verificarSesionAsistencia_(token) {
  const auth = verificarSesion_(token, CUALQUIER_ROL);
  if (!auth.ok) return auth;
  if (USUARIOS_ASISTENCIA.indexOf(auth.usuario.trim().toLowerCase()) === -1) {
    return { ok: false, codigo: "sin_permiso", error: "Tu usuario no tiene permiso para ver la asistencia." };
  }
  return auth;
}

// S4: los datos personales (salud, dirección, teléfonos) de una persona los
// ven y guardan admin/capitán, o la persona misma. "La persona misma" =
// el nombre y apellido de su cuenta de login (n del token) coincide con el
// nombre de la planilla, sin importar mayúsculas, tildes ni el orden de las
// palabras ("Pérez Juan" = "juan perez").
function claveNombreSinOrden_(s) {
  return normalizarNombre_(s).split(" ").filter(Boolean).sort().join(" ");
}

// Alcance por grupo: el admin ve todo; los demás (capitán, publicador) solo
// su grupo: el que tiene cargado su cuenta (columna grupo de Usuarios en
// Auth, viaja en el token) o, si está vacío, el grupo en el que figuran ELLOS
// en la pestaña Publicadores, buscados por el nombre y apellido de su cuenta.
// "" = no se encontró (no ve a nadie).
// Usa la lista de detalle cacheada, así que no suma lecturas de planilla.
function grupoDeSesion_(auth) {
  if (auth.rol === "admin") return null;
  // El grupo cargado en la cuenta (Administradores) manda sobre el nombre.
  if (auth.grupo) return auth.grupo;
  const clave = claveNombreSinOrden_(auth.nombre);
  if (!clave) return "";
  const yo = obtenerPublicadoresDetalleConCache_().find(p => claveNombreSinOrden_(p.Nombre) === clave);
  return yo ? String(yo.Grupo || "").trim() : "";
}

function grupoDePersona_(nombre) {
  const clave = normalizarNombre_(nombre);
  const p = obtenerPublicadoresDetalleConCache_().find(x => normalizarNombre_(x.Nombre) === clave);
  return p ? String(p.Grupo || "").trim() : null;
}

function esDeSuGrupo_(auth, nombre) {
  const g = grupoDeSesion_(auth);
  if (g === null) return true;
  return !!g && grupoDePersona_(nombre) === g;
}

function puedeVerDatosDe_(auth, nombre) {
  if (auth.rol === "admin") return true;
  const propio = claveNombreSinOrden_(auth.nombre);
  if (propio && propio === claveNombreSinOrden_(nombre)) return true;
  return ROLES_VEN_SU_GRUPO.indexOf(auth.rol) !== -1 && esDeSuGrupo_(auth, nombre);
}

// Acciones de edición sobre UNA persona (data.nombre): un capitán solo las
// puede hacer sobre gente de su grupo.
const ACCIONES_SOBRE_PERSONA = ["subirDocumento", "borrarDocumento", "actualizarDatosPersonalesAdmin",
  "cambiarGrupo", "renombrarPublicador", "cambiarEstado", "cambiarUsoDatos"];

const RECHAZO_OTRO_GRUPO = {
  ok: false,
  codigo: "otro_grupo",
  error: "Solo podés editar a la gente de tu grupo. Para otros cambios, hablá con el admin.",
};

const RECHAZO_OTRA_PERSONA = {
  ok: false,
  codigo: "otra_persona",
  error: "Solo podés ver y cargar tus propios datos. Si este es tu nombre, pedile a tu capitán que revise que coincida con el de tu cuenta.",
};

// Lee el token y la acción de un doPost, sea JSON (publicadores.html etc.)
// o FormData (informe mensual), sin ejecutar nada.
function leerPedidoPost_(e) {
  if (e && e.postData && (e.postData.type === "application/json" || e.postData.type === "text/plain")) {
    try {
      const data = JSON.parse(e.postData.contents);
      return { tipo: "json", accion: String(data.action || ""), token: data.token, nombre: data.nombre, datos: data };
    } catch (err) {
      // no era JSON: lo trata el flujo de informes (FormData)
    }
  }
  const p = (e && e.parameter) || {};
  return { tipo: "informe", accion: "", token: p.token };
}

function autorizarPost_(e) {
  const pedido = leerPedidoPost_(e);
  if (pedido.tipo === "informe") {
    return INFORME_REQUIERE_SESION ? verificarSesion_(pedido.token, CUALQUIER_ROL) : { ok: true };
  }
  if (pedido.accion === "guardarDatosPersonales" && !DATOS_PERSONALES_REQUIERE_SESION) {
    return { ok: true };
  }
  if (ACCIONES_ASISTENCIA.indexOf(pedido.accion) !== -1) return verificarSesionAsistencia_(pedido.token);
  const roles = Object.prototype.hasOwnProperty.call(ROLES_POR_ACCION, pedido.accion)
    ? ROLES_POR_ACCION[pedido.accion]
    : ROLES_SOLO_ADMIN;
  const auth = verificarSesion_(pedido.token, roles);
  if (!auth.ok) return auth;
  if (pedido.accion === "guardarDatosPersonales" && !puedeVerDatosDe_(auth, pedido.nombre)) {
    return RECHAZO_OTRA_PERSONA;
  }
  if (auth.rol !== "admin" && ACCIONES_SOBRE_PERSONA.indexOf(pedido.accion) !== -1) {
    if (!esDeSuGrupo_(auth, pedido.nombre)) return RECHAZO_OTRO_GRUPO;
    // Mover a otro grupo es del admin; el capitán solo puede sacar de su
    // grupo (queda pendiente de asignar).
    if (pedido.accion === "cambiarGrupo" && !(pedido.datos && pedido.datos.sinGrupo === true)) return RECHAZO_OTRO_GRUPO;
  }
  return auth;
}

function respuestaRechazo_(auth) {
  // ok/error para los fetch JSON del sitio; status/message para el
  // formulario de informes y los doGet.
  return respuesta({ ok: false, status: "error", codigo: auth.codigo, error: auth.error, message: auth.error });
}

// ¿La respuesta de doPost dice que se escribió algo? ({ok:true} de las
// acciones JSON o {status:"ok"} del informe mensual.)
function respuestaExitosa_(salida) {
  try {
    const r = JSON.parse(salida.getContent());
    return r.ok === true || r.status === "ok";
  } catch (err) {
    return true; // ante la duda, se invalida
  }
}

function doPost(e) {
  const auth = autorizarPost_(e);
  // Rechazado: no se toca la planilla NI la caché (si no, cualquiera con la
  // URL podría obligar a releer la planilla entera en cada pedido).
  if (!auth.ok) return respuestaRechazo_(auth);
  sesionEnCurso_ = auth; // quién carga (asistencia anota el usuario)

  // Una escritura puede cambiar lo que devuelve publicadoresDetalle.
  // Se invalida DESPUÉS de escribir: si fuera antes, una lectura que cayera
  // en el medio volvería a cachear los datos viejos. Si la acción falló
  // (nombre que no existe, acción desconocida, etc.) no se escribió nada y
  // la caché sigue siendo válida.
  const salida = doPostDespachar_(e);
  if (respuestaExitosa_(salida)) {
    invalidarCacheDetalle_();
    registrarCambio_(auth, leerPedidoPost_(e), salida);
  }
  return salida;
}

// ===================================================================
// Registro de cambios (pestaña "Cambios"): quién cambió qué y cuándo.
// Se anota cada escritura que salió bien, menos el envío del informe
// mensual. El detalle NUNCA guarda los valores de los datos personales ni
// los archivos: solo qué se hizo. Si anotar falla, el cambio queda igual.
// ===================================================================
const NOMBRE_HOJA_CAMBIOS = "Cambios";
const ENCABEZADOS_CAMBIOS = ["Fecha", "Usuario", "Rol", "Acción", "Persona", "Detalle"];
const CAMBIOS_A_DEVOLVER = 300;

function detalleCambio_(accion, d, r) {
  d = d || {}; r = r || {};
  switch (accion) {
    case "subirDocumento": return "Subió " + (d.tipo || "documento") + (d.fileName ? " (" + d.fileName + ")" : "");
    case "borrarDocumento": return "Borró " + (d.tipo || "documento");
    case "guardarDatosPersonales": return "Datos personales (formulario)";
    case "actualizarDatosPersonalesAdmin": return "Datos personales (ficha)";
    case "cambiarGrupo": return d.sinGrupo === true ? "Quitado del grupo" : "Pasó al grupo " + d.grupo;
    case "renombrarPublicador": return "Nuevo nombre: " + d.nuevoNombre;
    case "importarRespuestas": return "Cerrar mes: " + (Array.isArray(d.filas) ? d.filas.length : 0) + " informes";
    case "eliminarRespuestasDePersona": return "Informes borrados: " + (r.borradas || 0);
    case "cambiarEstado": return "Estado: " + ((Array.isArray(d.estados) ? d.estados.join(", ") : d.estados) || "(ninguno)");
    case "cambiarUsoDatos": return "Uso de Datos: " + (d.valor || "(vacío)");
    case "agregarPublicador": return d.sinGrupo ? "Agregado sin grupo" : "Agregado al grupo " + d.grupo;
    case "eliminarPublicador": return "Eliminado";
    // Sin el número: el registro de cambios lo ven otros admins, la asistencia no.
    case "guardarAsistencia": return "Asistencia " + d.reunion + " " + d.fecha;
    case "borrarAsistencia": return "Borró asistencia " + d.reunion + " " + d.fecha;
    default: return "";
  }
}

function hojaCambios_(libro) {
  libro = libro || SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  let hoja = libro.getSheetByName(NOMBRE_HOJA_CAMBIOS);
  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA_CAMBIOS);
    hoja.appendRow(ENCABEZADOS_CAMBIOS);
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function registrarCambio_(auth, pedido, salida) {
  if (!pedido || pedido.tipo !== "json" || !pedido.accion) return;
  try {
    let r = {};
    try { r = JSON.parse(salida.getContent()); } catch (err) { /* sin detalle extra */ }
    const d = pedido.datos || {};
    hojaCambios_().appendRow([
      new Date(),
      (auth && auth.usuario) || "(sin sesión)",
      (auth && auth.rol) || "",
      pedido.accion,
      String(d.nombre || ""),
      detalleCambio_(pedido.accion, d, r),
    ]);
  } catch (err) {
    console.error("No se pudo anotar el cambio: " + err);
  }
}

// Los últimos cambios, del más nuevo al más viejo (solo admin).
function leerCambios_(limite) {
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const hoja = libro.getSheetByName(NOMBRE_HOJA_CAMBIOS);
  if (!hoja || hoja.getLastRow() < 2) return [];
  const n = Math.min(limite || CAMBIOS_A_DEVOLVER, hoja.getLastRow() - 1);
  const desde = hoja.getLastRow() - n + 1;
  return hoja.getRange(desde, 1, n, ENCABEZADOS_CAMBIOS.length).getValues().reverse().map(f => ({
    fecha: esFecha_(f[0]) ? f[0].toISOString() : String(f[0] || ""),
    usuario: String(f[1] || ""), rol: String(f[2] || ""), accion: String(f[3] || ""),
    persona: String(f[4] || ""), detalle: String(f[5] || ""),
  }));
}

// ===================================================================
// Asistencia a las reuniones (asistencia.html): cuántos asistieron a cada
// reunión. Pestaña "Asistencia", una fila por reunión. El historial que vino
// de TSWins (jun 2022 - set 2026) son totales por mes: Fecha vacía y
// Reuniones = cuántas reuniones suma esa fila. Mes y Fecha van como TEXTO
// (formato "@"), así la planilla no los convierte en fechas.
// Cargan y ven: solo USUARIOS_ASISTENCIA. Cargar de nuevo la misma fecha y reunión
// reemplaza el número (corrige), no suma otra fila.
// ===================================================================
const NOMBRE_HOJA_ASISTENCIA = "Asistencia";
const ENCABEZADOS_ASISTENCIA = ["Mes", "Fecha", "Reunión", "Asistentes", "Reuniones", "Origen", "Cargado por", "Cargado el"];
const REUNIONES_ASISTENCIA = ["Entre semana", "Fin de semana"];
const ASISTENCIA_MAXIMA = 1000;

let sesionEnCurso_ = null;

function hojaAsistencia_() {
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  let hoja = libro.getSheetByName(NOMBRE_HOJA_ASISTENCIA);
  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA_ASISTENCIA);
    const texto = hoja.getRange(1, 1, 2000, 2);
    if (texto.setNumberFormat) texto.setNumberFormat("@");
    hoja.getRange(1, 1, 1, ENCABEZADOS_ASISTENCIA.length).setValues([ENCABEZADOS_ASISTENCIA]);
    hoja.setFrozenRows(1);
  }
  return hoja;
}

// "2026-12-17" / "2026-12" aunque la celda haya quedado como fecha.
function textoFechaAsistencia_(v, conDia) {
  if (esFecha_(v)) {
    const p = (n) => String(n).padStart(2, "0");
    return v.getFullYear() + "-" + p(v.getMonth() + 1) + (conDia ? "-" + p(v.getDate()) : "");
  }
  return String(v === null || v === undefined ? "" : v).trim();
}

function leerAsistencia_() {
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const hoja = libro.getSheetByName(NOMBRE_HOJA_ASISTENCIA);
  if (!hoja || hoja.getLastRow() < 2) return [];
  return hoja.getRange(2, 1, hoja.getLastRow() - 1, 6).getValues().map(f => {
    const fecha = textoFechaAsistencia_(f[1], true);
    return {
      mes: textoFechaAsistencia_(f[0], false) || fecha.slice(0, 7),
      fecha: fecha,
      reunion: String(f[2] || "").trim(),
      asistentes: Number(f[3]) || 0,
      reuniones: Number(f[4]) || 1,
      origen: String(f[5] || ""),
    };
  }).filter(r => /^\d{4}-\d{2}$/.test(r.mes) && REUNIONES_ASISTENCIA.indexOf(r.reunion) !== -1);
}

function validarFechaReunion_(data) {
  const fecha = String(data.fecha || "").trim();
  const m = fecha.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  if (!d || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
    return { ok: false, error: "Fecha inválida." };
  }
  const reunion = String(data.reunion || "").trim();
  if (REUNIONES_ASISTENCIA.indexOf(reunion) === -1) return { ok: false, error: "Elegí la reunión: entre semana o fin de semana." };
  return { ok: true, fecha: fecha, reunion: reunion };
}

function filaAsistencia_(hoja, fecha, reunion) {
  const n = hoja.getLastRow() - 1;
  if (n < 1) return -1;
  const filas = hoja.getRange(2, 2, n, 2).getValues();
  for (let i = 0; i < filas.length; i++) {
    if (textoFechaAsistencia_(filas[i][0], true) === fecha && String(filas[i][1]).trim() === reunion) return i + 2;
  }
  return -1;
}

function guardarAsistencia(data) {
  const v = validarFechaReunion_(data);
  if (!v.ok) return v;
  const manana = new Date(Date.now() + 24 * 3600 * 1000);
  const [a, m, d] = v.fecha.split("-").map(Number);
  if (new Date(a, m - 1, d) > manana) return { ok: false, error: "La fecha todavía no llegó." };
  const asistentes = Number(data.asistentes);
  if (!Number.isInteger(asistentes) || asistentes < 1 || asistentes > ASISTENCIA_MAXIMA) {
    return { ok: false, error: "La asistencia tiene que ser un número entre 1 y " + ASISTENCIA_MAXIMA + "." };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const hoja = hojaAsistencia_();
    const fila = [v.fecha.slice(0, 7), v.fecha, v.reunion, asistentes, 1, "Portal",
      (sesionEnCurso_ && sesionEnCurso_.usuario) || "", new Date()];
    const existente = filaAsistencia_(hoja, v.fecha, v.reunion);
    if (existente === -1) hoja.appendRow(fila);
    else hoja.getRange(existente, 1, 1, fila.length).setValues([fila]);
    return { ok: true, reemplazada: existente !== -1 };
  } finally {
    lock.releaseLock();
  }
}

function borrarAsistencia(data) {
  const v = validarFechaReunion_(data);
  if (!v.ok) return v;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const hoja = hojaAsistencia_();
    const fila = filaAsistencia_(hoja, v.fecha, v.reunion);
    if (fila === -1) return { ok: false, error: "No hay asistencia cargada para esa reunión." };
    hoja.deleteRow(fila);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// Celular de cada persona que la sesión puede ver (admin: todos; capitán:
// su grupo), para el aviso de informes faltantes. Sale de las cachés de
// detalle y de datos personales: no suma lecturas de planilla.
function telefonosVisibles_(auth) {
  const grupo = grupoDeSesion_(auth);
  const personas = obtenerPublicadoresDetalleConCache_()
    .filter(p => grupo === null || (!!grupo && String(p.Grupo || "").trim() === grupo));
  const datos = obtenerTodosLosDatosPersonalesConCache_();
  const porClave = {};
  Object.keys(datos).forEach(n => { porClave[normalizarNombre_(n)] = datos[n]; });
  return personas.map(p => {
    const dp = datos[String(p.Nombre || "").trim()] || porClave[normalizarNombre_(p.Nombre)] || {};
    return { nombre: String(p.Nombre || ""), grupo: String(p.Grupo || ""), celular: String(dp.telefonoCelular || "") };
  });
}

function doPostDespachar_(e) {
  // JSON (subir/borrar documento) vs FormData (envío de informe mensual).
  if (e.postData && e.postData.type === "application/json") {
    return doPostDocumentos_(e);
  }
  if (e.postData && e.postData.type === "text/plain") {
    // El fetch de publicadores.html manda text/plain a propósito (evita el
    // preflight CORS de application/json), pero el contenido es JSON igual.
    try {
      JSON.parse(e.postData.contents);
      return doPostDocumentos_(e);
    } catch (err) {
      // no era JSON válido: seguir al flujo de informes por las dudas
    }
  }
  return doPostInforme_(e);
}

// ===================================================================
// Informe mensual (código existente, sin cambios de comportamiento)
// ===================================================================
function doPostInforme_(e) {
  try {
    const hoja = obtenerHojaRespuestas();
    const p = e.parameter;
    asegurarColumnaCredito_(hoja);

    hoja.appendRow([
      new Date(),
      p.grupo || "",
      p.nombre || "",
      p.mes || "",
      p.anio || "",
      p.participo || "",
      p.situacion || "",
      p.cursos || "",
      p.horas || "",
      p.comentarios || "",
      p.credito || "", // K Horas de crédito (solo Precursor Regular)
    ]);

    return respuesta({ status: "ok" });
  } catch (err) {
    return respuesta({ status: "error", message: err.message });
  }
}

function doGet(e) {
  try {
    if (e.parameter.action === "publicadores") {
      // Solo grupo y nombre: la usa el formulario de informes, que hoy es
      // sin login (ver INFORME_REQUIERE_SESION).
      if (INFORME_REQUIERE_SESION) {
        const auth = verificarSesion_(e.parameter.token, CUALQUIER_ROL);
        if (!auth.ok) return respuestaRechazo_(auth);
      }
      return respuesta({ status: "ok", publicadores: obtenerPublicadoresConCache_() });
    }
    if (e.parameter.action === "publicadoresDetalle") {
      // Trae Estado, Notas y los links de Drive a los DPA: solo logueados.
      const auth = verificarSesion_(e.parameter.token, CUALQUIER_ROL);
      if (!auth.ok) return respuestaRechazo_(auth);
      // Admin: todos. Los demás: solo su grupo (sinGrupo: no se encontró su
      // nombre en la lista, así el sitio puede avisar en vez de mostrar vacío).
      const grupo = grupoDeSesion_(auth);
      const todos = obtenerPublicadoresDetalleConCache_();
      if (grupo === null) return respuesta({ status: "ok", publicadores: todos });
      return respuesta({
        status: "ok",
        grupo: grupo,
        sinGrupo: !grupo,
        publicadores: grupo ? todos.filter(p => String(p.Grupo || "").trim() === grupo) : [],
      });
    }
    if (e.parameter.action === "listaDatosPersonales") {
      // Lo mínimo para el formulario de datos personales sin sesión: a qué
      // grupo pertenece cada uno y si tiene el Uso de Datos aprobado.
      if (DATOS_PERSONALES_REQUIERE_SESION) {
        const auth = verificarSesion_(e.parameter.token, CUALQUIER_ROL);
        if (!auth.ok) return respuestaRechazo_(auth);
      }
      const lista = obtenerPublicadoresDetalleConCache_().map(p => ({
        Grupo: p.Grupo, Nombre: p.Nombre, UsoDatos: p.UsoDatos,
      }));
      return respuesta({ status: "ok", publicadores: lista, requiereUsoDatos: requiereUsoDatos_() });
    }
    if (e.parameter.action === "configDatosPersonales") {
      // Público y sin datos: solo si el formulario exige el Uso de Datos.
      return respuesta({ status: "ok", requiereUsoDatos: requiereUsoDatos_() });
    }
    if (e.parameter.action === "datosPersonales") {
      // Datos de salud, dirección y teléfonos. Con DATOS_PERSONALES_REQUIERE_SESION
      // en true: admin/capitán, o la persona misma (S4). En false: cualquiera.
      if (DATOS_PERSONALES_REQUIERE_SESION) {
        const auth = verificarSesion_(e.parameter.token, CUALQUIER_ROL);
        if (!auth.ok) return respuestaRechazo_(auth);
        if (!puedeVerDatosDe_(auth, e.parameter.nombre)) return respuestaRechazo_(RECHAZO_OTRA_PERSONA);
      }
      const r = obtenerDatosPersonalesDePersona_(e.parameter.nombre);
      return respuesta({ status: r.ok ? "ok" : "error", datos: r.datos, message: r.error });
    }
    if (e.parameter.action === "documentoUsoDatos") {
      // El archivo de la Autorización de Uso de Datos, en base64, para
      // adjuntarlo a la exportación en PDF de la ficha (el navegador no puede
      // bajarlo directo de Drive por CORS). Solo USUARIOS_PDF, y de la gente
      // que su rol les deja ver.
      const auth = verificarSesion_(e.parameter.token, CUALQUIER_ROL);
      if (!auth.ok) return respuestaRechazo_(auth);
      if (USUARIOS_PDF.indexOf(auth.usuario.trim().toLowerCase()) === -1) {
        return respuestaRechazo_({ ok: false, codigo: "sin_permiso", error: "Tu usuario no tiene permiso para generar el PDF." });
      }
      if (!puedeVerDatosDe_(auth, e.parameter.nombre)) return respuestaRechazo_(RECHAZO_OTRA_PERSONA);
      const r = obtenerDocumentoUsoDatos_(e.parameter.nombre);
      return respuesta(Object.assign({ status: r.ok ? "ok" : "error", message: r.error }, r.ok ? r : {}));
    }
    if (e.parameter.action === "telefonos") {
      // Aviso de informes faltantes: celulares de la gente que el capitán o
      // territorios (su grupo) o el admin (todos) pueden ver. Los publicadores, no.
      const auth = verificarSesion_(e.parameter.token, ["admin"].concat(ROLES_VEN_SU_GRUPO));
      if (!auth.ok) return respuestaRechazo_(auth);
      return respuesta({ status: "ok", telefonos: telefonosVisibles_(auth) });
    }
    if (e.parameter.action === "cambios") {
      // Registro de cambios: solo el admin.
      const auth = verificarSesion_(e.parameter.token, ROLES_SOLO_ADMIN);
      if (!auth.ok) return respuestaRechazo_(auth);
      return respuesta({ status: "ok", cambios: leerCambios_(Number(e.parameter.limite) || CAMBIOS_A_DEVOLVER) });
    }
    if (e.parameter.action === "asistencia") {
      // Asistencia a las reuniones: solo USUARIOS_ASISTENCIA.
      const auth = verificarSesionAsistencia_(e.parameter.token);
      if (!auth.ok) return respuestaRechazo_(auth);
      return respuesta({ status: "ok", reuniones: REUNIONES_ASISTENCIA, registros: leerAsistencia_() });
    }
    return respuesta({ status: "error", message: "Acción no reconocida" });
  } catch (err) {
    return respuesta({ status: "error", message: err.message });
  }
}

// Versión completa de obtenerPublicadores(), pensada para reemplazar al CSV
// público (PUBLICADORES_CSV_URL) que publicadores.html / app-publicadores.js
// usaban antes: cuando Google bloquea el "Publicar en la web" (redirige a
// login por política de la cuenta/organización), esta ruta sigue funcionando
// porque el script corre con los permisos de quien lo desplegó, sin depender
// de que la hoja esté publicada. Devuelve las mismas columnas que esperaba
// el parseo del CSV (por nombre de encabezado, no por posición).
// Mismo criterio de "sin acentos, minúscula" que normalizeName() del lado
// del cliente (app-publicadores.js) — se usa acá para cruzar nombres entre
// la pestaña "publicadores" y la pestaña "Respuestas" (informe mensual) sin
// que un tilde o una mayúscula distinta rompa el cruce.
function normalizarNombre_(s) {
  return String(s || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Último informe mensual (pestaña "Respuestas") de cada persona: el más
// reciente por "Fecha de envío". Devuelve un Map clave-normalizada ->
// {nombre, grupo, situacion}. Se usa para (a) el gráfico de categorías de
// Estadísticas (Precursor Regular/Auxiliar/Especial/Publicador, tal como la
// persona lo reportó ese mes) y (b) como respaldo del grupo para alguien
// que todavía no tiene fila en "publicadores".
// Antes se leía la pestaña entera (crece ~150 filas por mes, para siempre).
// Ahora se lee desde el final en bloques y se corta en cuanto aparecieron
// todas las personas de `clavesBuscadas` (las de la pestaña Publicadores),
// o al llegar a MAX_FILAS_RESPUESTAS. Quien no informó en todo ese tramo
// (unos 2 años) queda sin "situación del último informe", que solo se usa
// en el gráfico de categorías de Estadísticas.
const BLOQUE_FILAS_RESPUESTAS = 500;
const MAX_FILAS_RESPUESTAS = 4000;

function obtenerUltimosInformesPorPersona_(libro, clavesBuscadas) {
  libro = libro || SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const hoja = libro.getSheetByName(NOMBRE_HOJA_RESPUESTAS);
  const resultado = new Map();
  if (!hoja) return resultado;
  const lastRow = hoja.getLastRow();
  if (lastRow < 2) return resultado;

  // Columnas fijas (ver obtenerHojaRespuestas()): A Fecha envío, B Grupo,
  // C Nombre, D Mes, E Año, F Participó, G Situación, H Cursos, I Horas, J Comentarios.
  const primeraFila = Math.max(2, lastRow - MAX_FILAS_RESPUESTAS + 1);
  let hasta = lastRow;
  while (hasta >= primeraFila) {
    const desde = Math.max(primeraFila, hasta - BLOQUE_FILAS_RESPUESTAS + 1);
    agregarUltimosInformes_(resultado, hoja.getRange(desde, 1, hasta - desde + 1, 10).getValues());
    hasta = desde - 1;
    if (clavesBuscadas && clavesBuscadas.size && [...clavesBuscadas].every(c => resultado.has(c))) break;
  }
  return resultado;
}

function agregarUltimosInformes_(resultado, filas) {
  filas.forEach((fila) => {
    const nombre = String(fila[2] || "").trim();
    if (!nombre) return;
    const clave = normalizarNombre_(nombre);
    const fecha = fila[0];
    const fechaMs = esFecha_(fecha) ? fecha.getTime() : 0;

    const actual = resultado.get(clave);
    if (actual && actual.fechaMs > fechaMs) return; // ya hay uno más reciente

    resultado.set(clave, {
      fechaMs,
      nombre,
      grupo: fila[1] === "" || fila[1] === null || fila[1] === undefined ? "" : String(fila[1]),
      situacion: String(fila[6] || "").trim(),
    });
  });
}

// Combina la pestaña "publicadores" (DPA, Uso de Datos, Datos Personales,
// Sexo, Estado/rol — todo lo que se edita a mano desde el modal) con la
// pestaña "Respuestas" (informe mensual). La lista final son SOLO las
// personas de "publicadores": antes era la unión con "Respuestas", pero eso
// metía en Estadísticas a gente sin fila en "publicadores" con el grupo que
// puso en su informe (aparecían grupos 6, 7 y 8 que no existen). De
// "Respuestas" solo se toma la situación del último informe. SituacionInforme es la categoría (Precursor Regular/Auxiliar/
// Especial/Publicador) que esa persona reportó en su informe más reciente
// — se usa en el gráfico de categorías de Estadísticas en vez de "Estado".
function obtenerPublicadoresDetalle_() {
  // Una sola apertura de la planilla para las dos pestañas.
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const sheet = getPublicadoresSheet_(libro);
  const cols = getHeaderMap_(sheet);
  const lastRow = sheet.getLastRow();

  const leer = (fila, nombreCol) => {
    const idx = cols[nombreCol];
    if (!idx) return "";
    const v = fila[idx - 1];
    if (esFecha_(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), "dd/MM/yyyy");
    return v === null || v === undefined ? "" : String(v);
  };

  const porNombrePublicadores = new Map(); // clave normalizada -> fila cruda de "publicadores"
  if (lastRow >= 2) {
    const colNombre = cols["Nombre"];
    const filas = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
    filas.forEach((fila) => {
      const nombre = colNombre ? String(fila[colNombre - 1] || "").trim() : "";
      if (!nombre) return;
      porNombrePublicadores.set(normalizarNombre_(nombre), fila);
    });
  }

  const ultimosInformes = obtenerUltimosInformesPorPersona_(libro, new Set(porNombrePublicadores.keys()));
  const resultado = [];
  porNombrePublicadores.forEach((filaPub, clave) => {
    const ultimoInforme = ultimosInformes.get(clave);
    const leerPub = (nombreCol) => leer(filaPub, nombreCol);

    resultado.push({
      Grupo: leerPub("Grupo"),
      Nombre: leerPub("Nombre"),
      Sexo: leerPub("Sexo"),
      Estado: leerPub("Estado"),
      DPA: leerPub("DPA"),
      LinkDPA: leerPub("LinkDPA"),
      FechaVenceDPA: leerPub("FechaVenceDPA"),
      UsoDatos: leerPub("UsoDatos"),
      LinkAutorizacion: leerPub("LinkAutorizacion"),
      DatosPersonales: leerPub("DatosPersonales"),
      DatosPersonalesFecha: leerPub("DatosPersonalesFecha"),
      Notas: leerPub("Notas"),
      SituacionInforme: ultimoInforme ? ultimoInforme.situacion : "",
    });
  });

  return resultado;
}

function obtenerPublicadores() {
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const hoja = libro.getSheetByName(NOMBRE_HOJA_PUBLICADORES);

  if (!hoja) {
    throw new Error(
      'No se encontró la pestaña "' + NOMBRE_HOJA_PUBLICADORES + '"'
    );
  }

  const filas = hoja.getDataRange().getValues();
  const lista = [];

  // Se asume fila 1 = encabezados, columna A = grupo, columna B = nombre.
  for (let i = 1; i < filas.length; i++) {
    const grupo = filas[i][0];
    const nombre = filas[i][1];

    if (grupo !== "" && nombre !== "") {
      lista.push({ grupo: String(grupo).trim(), nombre: String(nombre).trim() });
    }
  }

  return lista;
}

function obtenerHojaRespuestas() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(NOMBRE_HOJA_RESPUESTAS);

  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA_RESPUESTAS);
    hoja.appendRow([
      "Fecha de envío",
      "Número de grupo",
      "Nombre y Apellido",
      "Mes",
      "Año",
      "Participó",
      "Situación",
      "Número de cursos bíblicos dirigidos",
      "Horas",
      "Comentarios",
      ENCABEZADO_CREDITO,
    ]);
  }

  return hoja;
}

// Columna K de "Respuestas": horas de crédito del Precursor Regular. Se
// suman a las horas (columna I) al calcular los totales (ver
// informes-predicacion/apps-script/Code.gs, parseRespuestasSheet_). Las
// hojas creadas antes no tienen el encabezado: se agrega solo.
const ENCABEZADO_CREDITO = "Horas de crédito";
function asegurarColumnaCredito_(hoja) {
  const celda = hoja.getRange(1, 11);
  if (!String(celda.getValue() || "").trim()) celda.setValue(ENCABEZADO_CREDITO);
}

// Convierte "31/08/2026" (o "31/8/2026") a un objeto Date real — para que
// esFecha_() lo reconozca como fecha más adelante (igual que hacen los
// informes que se envían uno por uno desde informes/index.html, donde la
// fecha la pone `new Date()` en el momento del envío).
function parsearFechaDDMMYYYY_(s) {
  const m = String(s || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

// ===================================================================
// Importación en bloque de informes mensuales (nuevo): a diferencia del
// envío normal de informes/index.html (uno por vez, vía FormData), esto
// agrega MUCHAS filas de una sola vez a "Respuestas" con una única llamada
// a setValues — pensado para volcar un historial que ya existía en otro
// lado (otra planilla) sin mandar un pedido HTTP por fila, que además de
// lento puede chocar con el límite de ejecuciones simultáneas de Apps
// Script si son muchas.
// data.filas: array de { fecha, grupo, nombre, mes, anio, participo,
// situacion, cursos, horas, comentarios }.
// ===================================================================
function importarRespuestas(data) {
  const filas = Array.isArray(data.filas) ? data.filas : [];
  if (!filas.length) return { ok: false, error: "No hay filas para importar" };

  const hoja = obtenerHojaRespuestas();
  asegurarColumnaCredito_(hoja);
  const valores = filas.map((f) => [
    parsearFechaDDMMYYYY_(f.fecha) || new Date(),
    f.grupo || "",
    f.nombre || "",
    f.mes || "",
    f.anio || "",
    f.participo || "",
    f.situacion || "",
    f.cursos || "",
    f.horas || "",
    f.comentarios || "",
    f.credito || "",
  ]);

  const primeraFilaLibre = hoja.getLastRow() + 1;
  hoja.getRange(primeraFilaLibre, 1, valores.length, 11).setValues(valores);

  return { ok: true, agregadas: valores.length };
}

// ===================================================================
// Borra TODAS las filas de "Respuestas" de una persona (nuevo): para
// cuando un informe importado resultó ser un duplicado de alguien que ya
// está cargado bajo otro nombre, y esa persona no tiene fila propia en
// "publicadores" — su única aparición en el listado es vía la unión con
// "Respuestas" (obtenerUltimosInformesPorPersona_), así que borrar sus
// informes es lo que hace que deje de aparecer con un grupo inválido.
// Recorre de abajo hacia arriba para que borrar una fila no corra el
// número de las que faltan revisar.
// ===================================================================
function eliminarRespuestasDePersona(data) {
  const nombre = String(data.nombre || "").trim();
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  const clave = normalizarNombre_(nombre);

  const hoja = obtenerHojaRespuestas();
  const lastRow = hoja.getLastRow();
  if (lastRow < 2) return { ok: true, borradas: 0 };

  const valores = hoja.getRange(2, 1, lastRow - 1, 10).getValues();
  let borradas = 0;
  for (let i = valores.length - 1; i >= 0; i--) {
    if (normalizarNombre_(String(valores[i][2] || "")) === clave) {
      hoja.deleteRow(i + 2);
      borradas++;
    }
  }
  return { ok: true, borradas };
}

// Chequeo de "es una fecha" más confiable que `instanceof Date`: los valores
// que devuelve getValues() para celdas de fecha a veces no pasan
// `instanceof Date` en el contexto de una web app (aunque se comporten como
// fecha), así que se compara por el nombre interno del tipo en vez de por
// identidad de constructor.
function esFecha_(v) {
  return v !== null && typeof v === "object" && Object.prototype.toString.call(v) === "[object Date]";
}

function respuesta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

// ===================================================================
// Subir / borrar DPA y Uso de Datos (nuevo, para publicadores.html)
//
// Requiere que la pestaña "Publicadores" tenga, en la fila 1, columnas con
// estos nombres exactos (en cualquier orden): Nombre, DPA, LinkDPA,
// FechaVenceDPA, UsoDatos, LinkAutorizacion.
// ===================================================================
function doPostDocumentos_(e) {
  let result;
  try {
    const data = JSON.parse(e.postData.contents);
    switch (data.action) {
      case "subirDocumento":         result = subirDocumento(data); break;
      case "borrarDocumento":        result = borrarDocumento(data); break;
      case "guardarDatosPersonales":       result = guardarDatosPersonales(data); break;
      case "actualizarDatosPersonalesAdmin": result = actualizarDatosPersonalesAdmin(data); break;
      case "cambiarGrupo":                 result = cambiarGrupoPublicador(data); break;
      case "renombrarPublicador":          result = renombrarPublicador(data); break;
      case "importarRespuestas":           result = importarRespuestas(data); break;
      case "eliminarRespuestasDePersona":  result = eliminarRespuestasDePersona(data); break;
      case "cambiarEstado":                result = cambiarEstadoPublicador(data); break;
      case "cambiarUsoDatos":              result = cambiarUsoDatosPublicador(data); break;
      case "agregarPublicador":            result = agregarPublicador(data); break;
      case "eliminarPublicador":           result = eliminarPublicador(data); break;
      case "guardarAsistencia":            result = guardarAsistencia(data); break;
      case "borrarAsistencia":             result = borrarAsistencia(data); break;
      default:                       result = { ok: false, error: "Acción desconocida" };
    }
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err) };
  }
  return respuesta(result);
}

function getPublicadoresSheet_(libro) {
  libro = libro || SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  const hoja = libro.getSheetByName(NOMBRE_HOJA_PUBLICADORES);
  if (!hoja) throw new Error('No se encontró la pestaña "' + NOMBRE_HOJA_PUBLICADORES + '"');
  return hoja;
}

function getHeaderMap_(sheet) {
  if (sheet.getLastColumn() < 1) return {}; // hoja completamente vacía, sin encabezados todavía
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const map = {};
  header.forEach((h, i) => { if (h) map[String(h).trim()] = i + 1; });
  return map;
}

// Busca primero el nombre exacto; si no está, el mismo nombre sin
// distinguir mayúsculas, tildes ni espacios de más ("ana  gómez" = "Ana Gomez").
function findRowByNombre_(sheet, colNombre, nombre) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const values = sheet.getRange(2, colNombre, lastRow - 1, 1).getValues();
  const exacto = String(nombre).trim();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === exacto) return i + 2;
  }
  const clave = normalizarNombre_(nombre);
  if (!clave) return -1;
  for (let i = 0; i < values.length; i++) {
    if (normalizarNombre_(values[i][0]) === clave) return i + 2;
  }
  return -1;
}

function getOrCreateSubfolder_(parent, nombre) {
  const it = parent.getFoldersByName(nombre);
  if (it.hasNext()) return it.next();
  return parent.createFolder(nombre);
}

function guardarArchivo_(subcarpetaNombre, fileName, mimeType, base64) {
  const carpetaPadre = DriveApp.getFolderById(CARPETA_PUBLICADORES_ID);
  const folder = getOrCreateSubfolder_(carpetaPadre, subcarpetaNombre);
  const bytes = Utilities.base64Decode(base64);
  const blob = Utilities.newBlob(bytes, mimeType || "application/octet-stream", fileName || "documento");
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getUrl();
}

function subirDocumento(data) {
  const nombre = data.nombre, tipo = data.tipo, fileBase64 = data.fileBase64;
  if (!nombre || !tipo || !fileBase64) return { ok: false, error: "Faltan datos (nombre, tipo o archivo)" };
  if (tipo !== "dpa" && tipo !== "usoDatos") return { ok: false, error: "Tipo inválido: " + tipo };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  const subcarpeta = tipo === "dpa" ? SUBCARPETA_DPA : SUBCARPETA_USO_DATOS;
  const url = guardarArchivo_(subcarpeta, data.fileName, data.mimeType, fileBase64);

  let fechaVenceTxt = "";
  if (tipo === "dpa") {
    if (cols["DPA"])      sheet.getRange(row, cols["DPA"]).setValue("Si");
    if (cols["LinkDPA"])  sheet.getRange(row, cols["LinkDPA"]).setValue(url);
    if (cols["FechaVenceDPA"]) {
      const vence = new Date();
      vence.setFullYear(vence.getFullYear() + 2);
      sheet.getRange(row, cols["FechaVenceDPA"]).setValue(vence);
      fechaVenceTxt = Utilities.formatDate(vence, Session.getScriptTimeZone(), "dd/MM/yyyy");
    }
  } else {
    if (cols["UsoDatos"])         sheet.getRange(row, cols["UsoDatos"]).setValue("Si");
    if (cols["LinkAutorizacion"]) sheet.getRange(row, cols["LinkAutorizacion"]).setValue(url);
  }

  return { ok: true, link: url, fechaVenceDPA: fechaVenceTxt };
}

function borrarDocumento(data) {
  const nombre = data.nombre, tipo = data.tipo;
  if (!nombre || !tipo) return { ok: false, error: "Faltan datos (nombre o tipo)" };
  if (tipo !== "dpa" && tipo !== "usoDatos") return { ok: false, error: "Tipo inválido: " + tipo };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  if (tipo === "dpa") {
    if (cols["DPA"])           sheet.getRange(row, cols["DPA"]).setValue("");
    if (cols["LinkDPA"])       sheet.getRange(row, cols["LinkDPA"]).setValue("");
    if (cols["FechaVenceDPA"]) sheet.getRange(row, cols["FechaVenceDPA"]).setValue("");
  } else {
    if (cols["UsoDatos"])         sheet.getRange(row, cols["UsoDatos"]).setValue("");
    if (cols["LinkAutorizacion"]) sheet.getRange(row, cols["LinkAutorizacion"]).setValue("");
  }

  return { ok: true };
}

// ===================================================================
// Formulario de Datos Personales (nuevo, para datos-personales.html)
//
// Reemplaza al Google Form: las respuestas se guardan en la hoja
// "DatosPersonales" de esta misma planilla, una fila por persona (si la
// persona ya había enviado el formulario antes, se actualiza su fila en
// vez de duplicarla). Si REQUIERE_USO_DATOS está activo (ver
// requiereUsoDatos_), solo se acepta el envío si esa persona ya tiene el
// Uso de Datos cargado y aprobado (columna UsoDatos = "Si") — se vuelve a
// validar acá aunque el front ya lo chequee, por si alguien llama a la API
// directo.
// ===================================================================
function verificarUsoDatosListo_(nombre) {
  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja "' + NOMBRE_HOJA_PUBLICADORES + '" no tiene columna "Nombre"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla de Publicadores' };

  const usoDatos = cols["UsoDatos"] ? String(sheet.getRange(row, cols["UsoDatos"]).getValue() || "").trim().toLowerCase() : "";
  const linkAutorizacion = cols["LinkAutorizacion"] ? String(sheet.getRange(row, cols["LinkAutorizacion"]).getValue() || "").trim() : "";
  // Alcanza con que la columna diga "Si": hay personas cargadas a mano en la
  // planilla (antes de que existiera la subida de archivo) que tienen el
  // "Si" pero nunca un LinkAutorizacion, y no corresponde bloquearlas por eso.
  const listo = (usoDatos === "si" || usoDatos === "sí");

  return { ok: true, listo, usoDatos, linkAutorizacion };
}

function getOrCreateDatosPersonalesSheet_() {
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  let hoja = libro.getSheetByName(NOMBRE_HOJA_DATOS_PERSONALES);
  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA_DATOS_PERSONALES);
  }
  // Por si la hoja ya existía pero vacía (de alguna prueba anterior): escribe
  // los encabezados igual, no solo cuando se acaba de crear la hoja.
  if (hoja.getLastRow() === 0) {
    hoja.appendRow(ENCABEZADOS_DATOS_PERSONALES);
    hoja.getRange(1, 1, 1, ENCABEZADOS_DATOS_PERSONALES.length).setFontWeight("bold");
  }
  return hoja;
}

// Un texto que empieza con "+", "-", "=" o "@" (ej. "+598 99 123 456") Google lo toma
// como fórmula y queda #ERROR!. El apóstrofo inicial lo fuerza a texto y no
// se ve ni vuelve al leer la celda.
function comoTexto_(v) {
  return typeof v === "string" && /^\s*[=+@-]/.test(v) ? "'" + v : v;
}

// Escribe/actualiza la fila de una persona en la hoja DatosPersonales.
// Compartido entre el envío propio (guardarDatosPersonales, con gate de Uso
// de Datos) y la edición desde el modal de admin (actualizarDatosPersonalesAdmin,
// sin gate).
// Ningún campo es obligatorio. Un campo que NO viene en data conserva lo que
// ya estaba en la planilla; para borrarlo hay que mandarlo vacío ("").
function guardarFilaDatosPersonales_(nombre, data) {
  const hoja = getOrCreateDatosPersonalesSheet_();
  const cols = getHeaderMap_(hoja);
  const colNombre = cols["Nombre completo"];

  const filaExistente = colNombre ? findRowByNombre_(hoja, colNombre, nombre) : -1;
  const actual = filaExistente === -1 ? []
    : hoja.getRange(filaExistente, 1, 1, ENCABEZADOS_DATOS_PERSONALES.length).getValues()[0];

  const fila = ENCABEZADOS_DATOS_PERSONALES.map((encabezado, i) => {
    if (encabezado === "Marca temporal") return new Date();
    const campo = CAMPO_POR_ENCABEZADO_DATOS_PERSONALES[encabezado];
    if (campo && data[campo] === undefined && filaExistente !== -1) return actual[i];
    return (campo && data[campo]) || "";
  }).map(comoTexto_);

  if (filaExistente === -1) {
    hoja.appendRow(fila);
  } else {
    hoja.getRange(filaExistente, 1, 1, fila.length).setValues([fila]);
  }
}

// ¿Hace falta el Uso de Datos aprobado para llenar los datos personales?
// Se decide con la propiedad del script REQUIERE_USO_DATOS ("si" = se exige;
// sin cargar o cualquier otro valor = no). Se cambia sin volver a publicar:
// correr activarRequisitoUsoDatos / desactivarRequisitoUsoDatos desde el
// editor, o editarla en Configuración del proyecto > Propiedades del script.
// Aun sin requisito, quien figura con "No" (no autorizó) sigue bloqueado.
const PROP_REQUIERE_USO_DATOS = "REQUIERE_USO_DATOS";

function requiereUsoDatos_() {
  const v = PropertiesService.getScriptProperties().getProperty(PROP_REQUIERE_USO_DATOS);
  return /^s[ií]$/i.test(String(v || "").trim());
}

function activarRequisitoUsoDatos() {
  PropertiesService.getScriptProperties().setProperty(PROP_REQUIERE_USO_DATOS, "si");
  Logger.log("Ahora hace falta el Uso de Datos aprobado para llenar los datos personales.");
}

function desactivarRequisitoUsoDatos() {
  PropertiesService.getScriptProperties().setProperty(PROP_REQUIERE_USO_DATOS, "no");
  Logger.log("Ya no hace falta el Uso de Datos para llenar los datos personales (salvo quien figura con \"No\").");
}

function guardarDatosPersonales(data) {
  const nombre = data.nombre;
  if (!nombre) return { ok: false, error: "Falta el nombre" };

  const estado = verificarUsoDatosListo_(nombre);
  if (!estado.ok) return estado;
  if (/^no\b/.test(estado.usoDatos)) {
    return { ok: false, error: "Figura que no autorizaste el Uso de Datos, así que no se pueden cargar datos personales. Si querés cambiarlo, hablá con tu capitán/admin." };
  }
  if (!estado.listo && requiereUsoDatos_()) {
    return { ok: false, error: "Todavía no tenés el Uso de Datos cargado y aprobado. Pedile a tu capitán/admin que lo suba primero en Publicadores." };
  }

  guardarFilaDatosPersonales_(nombre, data);
  marcarDatosPersonalesEnPublicadores_(nombre);

  return { ok: true };
}

// Edición desde el modal de publicadores.html (admin/capitán viendo la ficha
// de la persona). No exige el gate de Uso de Datos: si ya está viendo el
// modal con "Datos Personales: Sí" es porque ya existe el registro y lo está
// corrigiendo, no enviándolo por primera vez.
function actualizarDatosPersonalesAdmin(data) {
  const nombre = data.nombre;
  if (!nombre) return { ok: false, error: "Falta el nombre" };

  guardarFilaDatosPersonales_(nombre, data);
  marcarDatosPersonalesEnPublicadores_(nombre);

  return { ok: true };
}

// Devuelve las respuestas guardadas de una persona (para mostrarlas/editarlas
// en el modal de publicadores.html). datos:null si todavía no envió nada.
// Archivo de la Autorización de Uso de Datos (columna LinkAutorizacion) en
// base64. Sin link (cargado a mano con "Si" o pendiente) -> sinDocumento.
// El ID se saca de cualquier forma de link de Drive (/file/d/ID/, ?id=ID).
function obtenerDocumentoUsoDatos_(nombre) {
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  const clave = normalizarNombre_(nombre);
  const p = obtenerPublicadoresDetalleConCache_().find(x => normalizarNombre_(x.Nombre) === clave);
  if (!p) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };
  const link = String(p.LinkAutorizacion || "").trim();
  if (!link) return { ok: true, sinDocumento: true };
  const m = link.match(/\/d\/([-\w]{20,})/) || link.match(/[?&]id=([-\w]{20,})/);
  if (!m) return { ok: false, error: "El link del Uso de Datos no es de Drive: " + link };
  const file = DriveApp.getFileById(m[1]);
  const blob = file.getBlob();
  return {
    ok: true,
    nombreArchivo: file.getName(),
    mimeType: blob.getContentType(),
    base64: Utilities.base64Encode(blob.getBytes()),
    link: link,
  };
}

// Ejecutar UNA vez desde el editor (Ejecutar > autorizarDrive) si subir un
// documento o el PDF de la ficha dicen "No tienes permiso para llamar a
// DriveApp...": Google pide el permiso de Drive para el proyecto y, después
// de publicar una versión nueva, la aplicación web ya puede leer y subir
// documentos. Crea y borra un archivo de prueba para exigir el permiso
// COMPLETO (ver, editar y crear), no solo el de ver: con el permiso a medias
// leer anda pero subir falla (DriveApp.Folder.createFile).
function autorizarDrive() {
  const carpeta = DriveApp.getFolderById(CARPETA_PUBLICADORES_ID);
  const prueba = carpeta.createFile("prueba-permiso-drive.txt", "Se borra sola.");
  prueba.setTrashed(true);
  Logger.log("Drive autorizado (ver y crear). Carpeta de documentos: " + carpeta.getName());
}

function obtenerDatosPersonalesDePersona_(nombre) {
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  const todos = obtenerTodosLosDatosPersonalesConCache_();
  const datos = todos[String(nombre).trim()];
  return { ok: true, datos: datos || null };
}

function obtenerTodosLosDatosPersonalesConCache_() {
  return conCacheGrande_(CACHE_KEY_DATOS_PERSONALES, leerTodosLosDatosPersonales_);
}

// Toda la pestaña "DatosPersonales" en UNA lectura -> {nombre: {campo: valor}}.
// La clave es el nombre sin espacios de más, mismo criterio que
// findRowByNombre_ (si hubiera dos filas con el mismo nombre, gana la
// primera, igual que antes).
function leerTodosLosDatosPersonales_() {
  const hoja = getOrCreateDatosPersonalesSheet_();
  const cols = getHeaderMap_(hoja);
  const colNombre = cols["Nombre completo"];
  const lastRow = hoja.getLastRow();
  const todos = {};
  if (!colNombre || lastRow < 2) return todos;

  const tz = Session.getScriptTimeZone();
  const filas = hoja.getRange(2, 1, lastRow - 1, ENCABEZADOS_DATOS_PERSONALES.length).getValues();
  filas.forEach((valores) => {
    const clave = String(valores[colNombre - 1] || "").trim();
    if (!clave || todos[clave]) return;
    const datos = {};
    ENCABEZADOS_DATOS_PERSONALES.forEach((encabezado, i) => {
      const campo = CAMPO_POR_ENCABEZADO_DATOS_PERSONALES[encabezado];
      if (!campo) return; // "Marca temporal" no tiene campo de formulario
      let v = valores[i];
      if (esFecha_(v)) v = Utilities.formatDate(v, tz, "dd/MM/yyyy");
      datos[campo] = v === null || v === undefined ? "" : String(v);
    });
    todos[clave] = datos;
  });
  return todos;
}

// Marca "DatosPersonales" = "Si" (y la fecha, si existe esa columna) en la
// hoja Publicadores — la misma hoja que ya se publica como CSV público para
// que el sitio muestre el estado. Así el estado "hecho/pendiente" se ve sin
// tener que publicar la hoja "DatosPersonales" (que sí tiene datos
// sensibles: salud, dirección, contacto familiar, etc.) en ningún lado.
function marcarDatosPersonalesEnPublicadores_(nombre) {
  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return;
  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return;

  if (cols["DatosPersonales"]) sheet.getRange(row, cols["DatosPersonales"]).setValue("Si");
  if (cols["DatosPersonalesFecha"]) {
    sheet.getRange(row, cols["DatosPersonalesFecha"]).setValue(
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy")
    );
  }
}

// ===================================================================
// Organizar grupos (nuevo, para la pestaña "Organizar grupos" de
// publicadores.html): mueve a una persona de su grupo actual a otro,
// simplemente reescribiendo la columna "Grupo" de su fila.
// ===================================================================
function cambiarGrupoPublicador(data) {
  const nombre = data.nombre;
  // sinGrupo: true lo saca de su grupo (celda "Grupo" vacía) y queda
  // pendiente de asignar en "Organizar grupos".
  const grupo = data.sinGrupo === true ? "" : data.grupo;
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  if (!grupo && grupo !== 0 && data.sinGrupo !== true) return { ok: false, error: "Falta el grupo destino" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };
  if (!cols["Grupo"]) return { ok: false, error: 'La hoja no tiene columna "Grupo"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  sheet.getRange(row, cols["Grupo"]).setValue(grupo);
  return { ok: true };
}

// ===================================================================
// Renombrar (nuevo): corrige el nombre de alguien que ya está cargado (ej.
// un apodo tipo "Nelly" en vez del nombre completo "Nelida") sin perder el
// resto de su fila (DPA, Uso de Datos, Estado, etc.) — a diferencia de
// borrar y volver a agregar, que dejaría esos campos en blanco.
// ===================================================================
function renombrarPublicador(data) {
  const nombre = data.nombre;
  const nuevoNombre = String(data.nuevoNombre || "").trim();
  if (!nombre) return { ok: false, error: "Falta el nombre actual" };
  if (!nuevoNombre) return { ok: false, error: "Falta el nombre nuevo" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  // (Si encuentra la misma fila es solo una corrección de mayúsculas/tildes.)
  const filaNuevoNombre = findRowByNombre_(sheet, cols["Nombre"], nuevoNombre);
  if (nombre.trim() !== nuevoNombre && filaNuevoNombre !== -1 && filaNuevoNombre !== row) {
    return { ok: false, error: 'Ya existe alguien llamado "' + nuevoNombre + '" en la planilla' };
  }

  sheet.getRange(row, cols["Nombre"]).setValue(nuevoNombre);
  return { ok: true };
}

// ===================================================================
// Estado (nuevo, para el modal de publicadores.html): asigna/quita hasta
// dos estados (Anciano, Siervo Ministerial, Bautizado, Publicador, Publicador No
// Bautizado, Precursor Regular, Precursor Especial), reescribiendo la
// columna "Estado" de la fila de esa persona. data.estados es un array
// (0, 1 o 2 elementos); se guarda uno por otro, separados por ", ", igual
// formato que ya venía usando la planilla (ej: "Anciano, Precursor Regular").
// Un array vacío borra el estado.
//
// Si la persona es Femenino (columna "Sexo"), se rechaza Anciano/Siervo
// Ministerial — son estados que no aplican a una publicadora. Esto es
// además de la restricción que ya aplica publicadores.html en el modal;
// queda acá también por si alguna vez se llama a esta acción de otro lado.
// ===================================================================
function cambiarEstadoPublicador(data) {
  const nombre = data.nombre;
  const estados = Array.isArray(data.estados) ? data.estados.filter(Boolean).slice(0, 2) : [];
  if (!nombre) return { ok: false, error: "Falta el nombre" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };
  if (!cols["Estado"]) return { ok: false, error: 'La hoja no tiene columna "Estado"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  if (cols["Sexo"]) {
    const sexo = String(sheet.getRange(row, cols["Sexo"]).getValue() || "").trim();
    if (sexo === "Femenino" && estados.some(e => e === "Anciano" || e === "Siervo Ministerial" || e === "Bautizado")) {
      return { ok: false, error: "Anciano, Siervo Ministerial y Bautizado (hermano bautizado) no aplican a una publicadora" };
    }
  }

  sheet.getRange(row, cols["Estado"]).setValue(estados.join(", "));
  return { ok: true };
}

// Uso de Datos: "Si" / "" (Pendiente) / "No" (no autoriza). Solo cambia la
// columna UsoDatos — el documento subido (LinkAutorizacion), si hay, queda.
function cambiarUsoDatosPublicador(data) {
  const nombre = data.nombre;
  const valor = data.valor === "Si" ? "Si" : (data.valor === "No" ? "No" : "");
  if (!nombre) return { ok: false, error: "Falta el nombre" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };
  if (!cols["UsoDatos"]) return { ok: false, error: 'La hoja no tiene columna "UsoDatos"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  sheet.getRange(row, cols["UsoDatos"]).setValue(valor);
  return { ok: true };
}

// ===================================================================
// ABM de publicadores (nuevo, para el formulario "Agregar publicador" y el
// botón "Eliminar" del modal en publicadores.html).
// ===================================================================
function agregarPublicador(data) {
  const nombre = String(data.nombre || "").trim();
  // sinGrupo: true lo da de alta sin grupo (queda pendiente de asignar en
  // "Organizar grupos").
  const grupo = data.sinGrupo === true ? "" : data.grupo;
  const sexo = String(data.sexo || "").trim();
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  if (!grupo && grupo !== 0 && data.sinGrupo !== true) return { ok: false, error: "Falta el grupo" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };
  if (!cols["Grupo"]) return { ok: false, error: 'La hoja no tiene columna "Grupo"' };

  if (findRowByNombre_(sheet, cols["Nombre"], nombre) !== -1) {
    return { ok: false, error: 'Ya existe "' + nombre + '" en la planilla' };
  }

  const fila = new Array(sheet.getLastColumn()).fill("");
  fila[cols["Nombre"] - 1] = nombre;
  fila[cols["Grupo"] - 1] = grupo;
  if (sexo && cols["Sexo"]) fila[cols["Sexo"] - 1] = sexo;
  sheet.appendRow(fila);

  return { ok: true };
}

function eliminarPublicador(data) {
  const nombre = data.nombre;
  if (!nombre) return { ok: false, error: "Falta el nombre" };

  const sheet = getPublicadoresSheet_();
  const cols = getHeaderMap_(sheet);
  if (!cols["Nombre"]) return { ok: false, error: 'La hoja no tiene columna "Nombre"' };

  const row = findRowByNombre_(sheet, cols["Nombre"], nombre);
  if (row === -1) return { ok: false, error: 'No se encontró a "' + nombre + '" en la planilla' };

  sheet.deleteRow(row);
  return { ok: true };
}

// ===================================================================
// Diagnóstico (no lo usa la web app): correrlo a mano desde el editor de
// Apps Script (elegir "diagnosticoVelocidad" en el desplegable > Ejecutar)
// y mirar el "Registro de ejecución". Mide cuánto tarda abrir la planilla
// y leer cada pestaña, y muestra el tamaño de cada una (filas/columnas con
// datos vs. el máximo de la grilla, y cantidad de fórmulas).
// ===================================================================
function diagnosticoVelocidad() {
  let t = Date.now();
  const libro = SpreadsheetApp.openById(ID_PLANILLA_PUBLICADORES);
  Logger.log("Abrir planilla: " + (Date.now() - t) + " ms");

  libro.getSheets().forEach((hoja) => {
    t = Date.now();
    const rango = hoja.getDataRange();
    const valores = rango.getValues();
    const msLectura = Date.now() - t;
    const formulas = rango.getFormulas().reduce((n, fila) => n + fila.filter(Boolean).length, 0);
    Logger.log(
      '"' + hoja.getName() + '": ' + msLectura + " ms | datos " +
      valores.length + "x" + (valores[0] ? valores[0].length : 0) +
      " | grilla " + hoja.getMaxRows() + "x" + hoja.getMaxColumns() +
      " | fórmulas " + formulas
    );
  });

  t = Date.now();
  obtenerPublicadoresDetalle_();
  Logger.log("obtenerPublicadoresDetalle_ completo: " + (Date.now() - t) + " ms");
}

// ===================================================================
// Respaldo semanal de la planilla (no lo usa la web app).
//
// Un "Eliminar" por error borra la fila entera; con esto queda una copia
// completa de la planilla por semana en la carpeta de Publicadores, dentro
// de la subcarpeta "Respaldos" (se guardan las últimas RESPALDOS_A_GUARDAR;
// las más viejas van a la papelera de Drive).
//
// Activarlo UNA vez: en el editor elegir "crearActivadorRespaldoSemanal" en
// el desplegable > Ejecutar (pide permiso para Drive). Para probarlo al
// momento, ejecutar "respaldarPlanilla".
// ===================================================================
const SUBCARPETA_RESPALDOS = "Respaldos";
const RESPALDOS_A_GUARDAR = 8;

function respaldarPlanilla() {
  const carpeta = getOrCreateSubfolder_(DriveApp.getFolderById(CARPETA_PUBLICADORES_ID), SUBCARPETA_RESPALDOS);
  const fecha = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  DriveApp.getFileById(ID_PLANILLA_PUBLICADORES).makeCopy("Respaldo Publicadores " + fecha, carpeta);

  const copias = [];
  const it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf("Respaldo Publicadores ") === 0) copias.push(f);
  }
  copias.sort((a, b) => b.getDateCreated().getTime() - a.getDateCreated().getTime());
  copias.slice(RESPALDOS_A_GUARDAR).forEach(f => f.setTrashed(true));
}

function crearActivadorRespaldoSemanal() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "respaldarPlanilla")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("respaldarPlanilla").timeBased().everyWeeks(1).onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(4).create();
}
