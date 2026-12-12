// Reemplazá esta URL por la de tu Web App de Google Apps Script (ver README.md)
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyTNEI8IV_Fi7rMcE3TxUhUHiviEWsRHVe2MDz61aFmSjYhempUq892nZQ6QkCjCRPL/exec";

const form = document.getElementById("form-predicacion");
const grupoSelect = document.getElementById("grupo");
const restoFormulario = document.getElementById("resto-formulario");
const nombreSelect = document.getElementById("nombre");
const nombreOtro = document.getElementById("nombre-otro");
const camposParticipacion = document.getElementById("campos-participacion");
const situacion = document.getElementById("situacion");
const mensaje = document.getElementById("mensaje");
const btnEnviar = document.getElementById("btn-enviar");
const cursosInput = document.getElementById("cursos");
const horasInput = document.getElementById("horas");
const campoHoras = document.getElementById("campo-horas");
const horasAsterisco = document.getElementById("horas-asterisco");
const campoCredito = document.getElementById("campo-credito");
const campoCreditoHoras = document.getElementById("campo-credito-horas");
const creditoInput = document.getElementById("credito");
const mesSelect = document.getElementById("mes");
const anioSelect = document.getElementById("anio");

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

// Deja preseleccionados el mes anterior al actual (el informe siempre es
// sobre el mes que ya terminó) y su año correspondiente, si están entre las
// opciones disponibles del <select>.
function preseleccionarMesAnio() {
  const hoy = new Date();
  // day 1 evita problemas de "día 31 no existe en el mes anterior" al restar.
  const mesPasado = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const mesAMostrar = MESES[mesPasado.getMonth()];
  const anioAMostrar = String(mesPasado.getFullYear());

  if ([...mesSelect.options].some((o) => o.value === mesAMostrar)) {
    mesSelect.value = mesAMostrar;
  }
  if ([...anioSelect.options].some((o) => o.value === anioAMostrar)) {
    anioSelect.value = anioAMostrar;
  }
}

// grupo (string) -> [nombres...]
let publicadoresPorGrupo = {};

const TECLAS_PERMITIDAS = [
  "Backspace", "Delete", "Tab", "Escape", "Enter",
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End",
];

function soloEnteros(e) {
  if (TECLAS_PERMITIDAS.includes(e.key) || e.ctrlKey || e.metaKey) return;
  if (!/^[0-9]$/.test(e.key)) e.preventDefault();
}

function soloDecimales(e) {
  if (TECLAS_PERMITIDAS.includes(e.key) || e.ctrlKey || e.metaKey) return;
  if (e.key === "." || e.key === ",") {
    if (e.target.value.includes(".") || e.target.value.includes(",")) {
      e.preventDefault();
    }
    return;
  }
  if (!/^[0-9]$/.test(e.key)) e.preventDefault();
}

function sanearInput(e, permitirDecimal) {
  const regex = permitirDecimal ? /[^0-9.,]/g : /[^0-9]/g;
  const limpio = e.target.value.replace(regex, "");
  if (limpio !== e.target.value) e.target.value = limpio;
}

cursosInput.addEventListener("keydown", soloEnteros);
cursosInput.addEventListener("input", (e) => sanearInput(e, false));
cursosInput.addEventListener("paste", (e) => setTimeout(() => sanearInput(e, false)));

horasInput.addEventListener("keydown", soloDecimales);
horasInput.addEventListener("input", (e) => sanearInput(e, true));
horasInput.addEventListener("paste", (e) => setTimeout(() => sanearInput(e, true)));

creditoInput.addEventListener("keydown", soloDecimales);
creditoInput.addEventListener("input", (e) => sanearInput(e, true));
creditoInput.addEventListener("paste", (e) => setTimeout(() => sanearInput(e, true)));

// Token firmado del login del portal (app-auth.js), si hay sesión abierta.
function tokenSesion() {
  return (window.AuthApp && typeof AuthApp.getApiToken === "function" && AuthApp.getApiToken()) || "";
}

function urlPublicadores() {
  const separador = SCRIPT_URL.includes("?") ? "&" : "?";
  const token = tokenSesion();
  return SCRIPT_URL + separador + "action=publicadores" + (token ? "&token=" + encodeURIComponent(token) : "");
}

// Caché en localStorage de la lista grupo/nombre: es la que tarda en
// cargar (pega al Apps Script de Publicadores) y casi no cambia de un
// envío a otro, así que se reusa mientras no pasen CACHE_TTL_PUBLICADORES_MS
// desde la última carga real.
const CACHE_KEY_PUBLICADORES = "salinas_informe_publicadores_cache_v1";
const CACHE_TTL_PUBLICADORES_MS = 30 * 60 * 1000; // 30 minutos

function leerCachePublicadores_() {
  try {
    const raw = localStorage.getItem(CACHE_KEY_PUBLICADORES);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.publicadoresPorGrupo || !parsed.timestamp) return null;
    return parsed;
  } catch (err) {
    return null;
  }
}

function guardarCachePublicadores_(datos) {
  try {
    localStorage.setItem(
      CACHE_KEY_PUBLICADORES,
      JSON.stringify({ timestamp: Date.now(), publicadoresPorGrupo: datos })
    );
  } catch (err) {
    // localStorage lleno/bloqueado: seguimos sin caché.
  }
}

function poblarSelectGrupos() {
  const grupos = Object.keys(publicadoresPorGrupo).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );

  grupoSelect.innerHTML = '<option value="" disabled selected>Elegir</option>';
  grupos.forEach((grupo) => {
    const opcion = document.createElement("option");
    opcion.value = grupo;
    opcion.textContent = "Grupo " + grupo;
    grupoSelect.appendChild(opcion);
  });
}

async function cargarPublicadores() {
  if (SCRIPT_URL.includes("PEGA_AQUI")) {
    return;
  }

  const cache = leerCachePublicadores_();
  if (cache && (Date.now() - cache.timestamp) < CACHE_TTL_PUBLICADORES_MS) {
    publicadoresPorGrupo = cache.publicadoresPorGrupo;
    poblarSelectGrupos();
    return;
  }

  // Caché vencida: se muestra igual al instante y se actualiza de fondo. Si
  // para entonces la persona ya eligió grupo, no se le tocan los combos
  // (la lista nueva queda guardada para la próxima vez).
  if (cache) {
    publicadoresPorGrupo = cache.publicadoresPorGrupo;
    poblarSelectGrupos();
    traerPublicadoresDeRed_().then((nuevos) => {
      if (!nuevos) return;
      if (!grupoSelect.value) {
        publicadoresPorGrupo = nuevos;
        poblarSelectGrupos();
      }
    });
    return;
  }

  const nuevos = await traerPublicadoresDeRed_();
  if (nuevos) {
    publicadoresPorGrupo = nuevos;
    poblarSelectGrupos();
  } else {
    mostrarMensaje(
      "No se pudo cargar la lista de grupos/publicadores. Se puede completar igual de forma manual.",
      "error"
    );
  }
}

// Devuelve {grupo: [nombres]} (y lo guarda en caché) o null si falló.
async function traerPublicadoresDeRed_() {
  try {
    const respuesta = await fetch(urlPublicadores());
    const datos = await respuesta.json();

    if (datos.status !== "ok") {
      throw new Error(datos.message || "No se pudo cargar la lista de publicadores");
    }

    const porGrupo = {};
    datos.publicadores.forEach(({ grupo, nombre }) => {
      if (!porGrupo[grupo]) {
        porGrupo[grupo] = [];
      }
      porGrupo[grupo].push(nombre);
    });

    guardarCachePublicadores_(porGrupo);
    return porGrupo;
  } catch (err) {
    console.error(err);
    return null;
  }
}

function poblarNombres(grupo) {
  const nombres = (publicadoresPorGrupo[grupo] || []).slice().sort((a, b) =>
    a.localeCompare(b, "es")
  );

  nombreSelect.innerHTML = '<option value="" disabled selected>Elegir</option>';
  nombres.forEach((nombre) => {
    const opcion = document.createElement("option");
    opcion.value = nombre;
    opcion.textContent = nombre;
    nombreSelect.appendChild(opcion);
  });

  const opcionOtro = document.createElement("option");
  opcionOtro.value = "__otro__";
  opcionOtro.textContent = "Otro (no está en la lista)";
  nombreSelect.appendChild(opcionOtro);
}

function actualizarPorGrupo() {
  const grupo = grupoSelect.value;

  if (grupo) {
    restoFormulario.disabled = false;
    poblarNombres(grupo);
  } else {
    restoFormulario.disabled = true;
    form.reset();
    nombreOtro.classList.add("hidden");
    nombreOtro.required = false;
    camposParticipacion.classList.add("hidden");
    campoHoras.classList.remove("hidden");
    campoCredito.classList.add("hidden");
    limpiarCredito();
    actualizarHorasObligatorias();
  }
}

grupoSelect.addEventListener("change", actualizarPorGrupo);

nombreSelect.addEventListener("change", () => {
  if (nombreSelect.value === "__otro__") {
    nombreOtro.classList.remove("hidden");
    nombreOtro.required = true;
    nombreOtro.focus();
  } else {
    nombreOtro.classList.add("hidden");
    nombreOtro.required = false;
    nombreOtro.value = "";
  }
});

function actualizarVisibilidadHoras() {
  if (situacion.value === "Publicador") {
    campoHoras.classList.add("hidden");
    horasInput.value = "";
  } else {
    campoHoras.classList.remove("hidden");
  }
  actualizarHorasObligatorias();
  actualizarVisibilidadCredito();
}

// Precursor Auxiliar (15 o 30) y Regular tienen que poner las horas. Solo si
// participó: con "No" el campo está oculto y, si quedara obligatorio, el
// navegador frenaría el envío sin mostrar por qué.
function actualizarHorasObligatorias() {
  const participo = form.querySelector('input[name="participo"]:checked');
  const obligatorias = !!participo && participo.value === "Si" &&
    /^Precursor (Auxiliar|Regular)/.test(situacion.value);
  horasInput.required = obligatorias;
  horasAsterisco.classList.toggle("hidden", !obligatorias);
}

// Horas de crédito: solo para Precursor Regular. Si contesta "Si", se pide
// cuántas (obligatorio); si cambia de situación o contesta "No", se borra.
function tieneCredito() {
  const sel = form.querySelector('input[name="tiene-credito"]:checked');
  return sel ? sel.value === "Si" : false;
}

function limpiarCredito() {
  form.querySelectorAll('input[name="tiene-credito"]').forEach((r) => { r.checked = false; });
  creditoInput.value = "";
  creditoInput.required = false;
  campoCreditoHoras.classList.add("hidden");
}

function actualizarVisibilidadCredito() {
  if (situacion.value === "Precursor Regular") {
    campoCredito.classList.remove("hidden");
    const si = tieneCredito();
    campoCreditoHoras.classList.toggle("hidden", !si);
    creditoInput.required = si;
    if (!si) creditoInput.value = "";
  } else {
    campoCredito.classList.add("hidden");
    limpiarCredito();
  }
}

form.querySelectorAll('input[name="tiene-credito"]').forEach((radio) => {
  radio.addEventListener("change", actualizarVisibilidadCredito);
});

function actualizarVisibilidadParticipacion() {
  const seleccion = form.querySelector('input[name="participo"]:checked');
  const participo = seleccion ? seleccion.value : null;

  if (participo === "Si") {
    camposParticipacion.classList.remove("hidden");
  } else {
    camposParticipacion.classList.add("hidden");
    document.getElementById("cursos").value = "";
    document.getElementById("horas").value = "";
    document.getElementById("comentarios").value = "";
    limpiarCredito();
  }
  actualizarHorasObligatorias();
}

form.querySelectorAll('input[name="participo"]').forEach((radio) => {
  radio.addEventListener("change", actualizarVisibilidadParticipacion);
});

situacion.addEventListener("change", actualizarVisibilidadHoras);

function mostrarMensaje(texto, tipo) {
  mensaje.textContent = texto;
  mensaje.className = "mensaje " + tipo;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  if (SCRIPT_URL.includes("PEGA_AQUI")) {
    mostrarMensaje(
      "Falta configurar la URL de Google Apps Script en script.js",
      "error"
    );
    return;
  }

  const seleccion = form.querySelector('input[name="participo"]:checked');
  const participo = seleccion ? seleccion.value : "";
  const nombre =
    nombreSelect.value === "__otro__" ? nombreOtro.value.trim() : nombreSelect.value;

  const datos = {
    grupo: grupoSelect.value,
    nombre: nombre,
    mes: document.getElementById("mes").value,
    anio: document.getElementById("anio").value,
    participo: participo,
    situacion: situacion.value,
    cursos: participo === "Si" ? document.getElementById("cursos").value : "",
    horas: participo === "Si" ? document.getElementById("horas").value : "",
    credito: participo === "Si" && situacion.value === "Precursor Regular" && tieneCredito()
      ? creditoInput.value
      : "",
    comentarios: participo === "Si" ? document.getElementById("comentarios").value : "",
  };

  // El formulario se usa sin iniciar sesión, pero si hay una sesión abierta
  // en el portal se manda el token (por si el Apps Script se configura para
  // exigirla: INFORME_REQUIERE_SESION en google-apps-script-publicadores.js).
  const token = tokenSesion();
  if (token) datos.token = token;

  // Sin señal: se guarda en el celular y se manda solo después.
  if (sinConexion()) {
    guardarParaDespues(datos);
    return;
  }

  btnEnviar.disabled = true;
  mostrarMensaje("Enviando...", "");

  try {
    await mandarInforme(datos);
    mostrarMensaje("¡Datos guardados correctamente!", "ok");
    limpiarFormulario();
  } catch (err) {
    console.error(err);
    if (err.deRed) guardarParaDespues(datos);
    else mostrarMensaje("Hubo un error al guardar. Intentá de nuevo.", "error");
  } finally {
    btnEnviar.disabled = false;
  }
});

function limpiarFormulario() {
  form.reset();
  restoFormulario.disabled = true;
  nombreOtro.classList.add("hidden");
  camposParticipacion.classList.add("hidden");
  campoHoras.classList.remove("hidden");
  campoCredito.classList.add("hidden");
  limpiarCredito();
  actualizarHorasObligatorias();
  preseleccionarMesAnio();
}

// ---- Informes guardados sin conexión ----
// Si no hay señal (o el pedido no llega a Google), el informe queda en
// localStorage y se manda solo: al volver la conexión con la página
// abierta, o la próxima vez que se abra. Un error que SÍ respondió Google
// (por ejemplo, datos rechazados) no se guarda: se avisa como siempre.
const CLAVE_PENDIENTES = "salinas_informes_pendientes_v1";
let enviandoPendientes = false;

function leerPendientes() {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_PENDIENTES) || "[]");
    return Array.isArray(lista) ? lista : [];
  } catch (err) {
    return [];
  }
}

function guardarPendientes(lista) {
  try {
    localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(lista));
  } catch (err) {
    // localStorage lleno/bloqueado: no hay dónde guardarlo.
  }
}

function sinConexion() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

// Manda un informe. Si no llegó a Google tira un Error con deRed = true.
async function mandarInforme(datos) {
  const cuerpo = new FormData();
  Object.keys(datos).forEach((k) => cuerpo.append(k, datos[k]));
  let respuesta;
  try {
    respuesta = await fetch(SCRIPT_URL, { method: "POST", body: cuerpo });
  } catch (err) {
    const sinRed = new Error("Sin conexión");
    sinRed.deRed = true;
    throw sinRed;
  }
  const resultado = await respuesta.json();
  if (resultado.status !== "ok") throw new Error(resultado.message || "Error desconocido");
}

function descripcionInforme(d) {
  return d.nombre + " (" + d.mes + " " + d.anio + ")";
}

function guardarParaDespues(datos) {
  const lista = leerPendientes();
  lista.push({ datos: datos, guardado: Date.now() });
  guardarPendientes(lista);
  limpiarFormulario();
  mostrarMensaje(
    "📴 Sin conexión: el informe de " + descripcionInforme(datos) + " quedó guardado en este celular y se envía solo " +
      "cuando vuelva la señal (con esta página abierta o la próxima vez que la abras). No hace falta cargarlo de nuevo.",
    "ok"
  );
  actualizarAvisoPendientes();
}

function actualizarAvisoPendientes() {
  const aviso = document.getElementById("pendientes");
  if (!aviso) return;
  const n = leerPendientes().length;
  aviso.classList.toggle("hidden", n === 0);
  const texto = document.getElementById("pendientes-texto");
  if (texto) {
    texto.textContent = n === 1
      ? "📤 Hay 1 informe guardado sin enviar."
      : "📤 Hay " + n + " informes guardados sin enviar.";
  }
}

async function enviarPendientes() {
  if (enviandoPendientes || sinConexion()) return;
  let lista = leerPendientes();
  if (!lista.length) return;
  enviandoPendientes = true;
  const enviados = [], rechazados = [];
  try {
    while (lista.length) {
      const item = lista[0];
      try {
        await mandarInforme(item.datos);
        enviados.push(descripcionInforme(item.datos));
      } catch (err) {
        if (err.deRed) break; // sigue sin señal: queda para la próxima
        rechazados.push(descripcionInforme(item.datos) + ": " + err.message);
      }
      lista = lista.slice(1);
      guardarPendientes(lista);
    }
  } finally {
    enviandoPendientes = false;
  }
  if (rechazados.length) {
    mostrarMensaje("No se pudo guardar el informe de " + rechazados.join("; ") + ". Cargalo de nuevo, por favor.", "error");
  } else if (enviados.length) {
    mostrarMensaje("✅ Se envió el informe guardado de " + enviados.join(", ") + ".", "ok");
  }
  actualizarAvisoPendientes();
}

const btnReenviar = document.getElementById("btn-reenviar");
if (btnReenviar && btnReenviar.addEventListener) btnReenviar.addEventListener("click", enviarPendientes);
if (window.addEventListener) window.addEventListener("online", enviarPendientes);

// La página también abre sin señal: sw.js guarda una copia (siempre se
// usa la de la red cuando hay).
if (typeof navigator !== "undefined" && navigator.serviceWorker && window.isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch((err) => console.error(err));
}

// No se muestra el formulario hasta que el combo de Grupo termine de
// cargar (haya salido bien o mal) — mientras tanto se ve "Cargando
// página…" en vez de un formulario con el select de grupo vacío.
(async () => {
  await cargarPublicadores();
  document.getElementById("pagina-cargando").style.display = "none";
  document.getElementById("header-formulario").style.display = "";
  document.getElementById("contenedor-formulario").style.display = "";
  actualizarAvisoPendientes();
  enviarPendientes();
})();
preseleccionarMesAnio();
