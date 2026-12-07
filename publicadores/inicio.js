// Publicadores: vista "Ver estado", buscador, elegir la vista según la URL y
// arranque de la página. Se carga ÚLTIMO: es lo único que corre al cargar y
// usa funciones de los otros archivos.

const formAgregarPublicador = document.getElementById('form-agregar-publicador');

// El mismo formulario se usa en "Ver estado" y en "Organizar grupos": se
// mueve al lugar desde donde se abrió.
const slotFormEstado = formAgregarPublicador.parentNode;
const slotFormEstadoSig = formAgregarPublicador.nextSibling;
function toggleFormAgregar(enGrupos){
  if (enGrupos) document.getElementById('form-agregar-slot-grupos').appendChild(formAgregarPublicador);
  else slotFormEstado.insertBefore(formAgregarPublicador, slotFormEstadoSig);
  formAgregarPublicador.style.display = formAgregarPublicador.style.display === 'none' ? 'block' : 'none';
  if (formAgregarPublicador.style.display === 'block') document.getElementById('nuevo-nombre').focus();
}
document.getElementById('btnAgregarPublicador').addEventListener('click', () => toggleFormAgregar(false));
document.getElementById('btnAgregarPublicadorGrupos').addEventListener('click', () => toggleFormAgregar(true));

document.getElementById('btnCancelarAgregar').addEventListener('click', () => {
  formAgregarPublicador.style.display = 'none';
  document.getElementById('nuevo-nombre').value = '';
  document.getElementById('nuevo-grupo').value = '';
  document.getElementById('nuevo-sexo').value = '';
});

document.getElementById('btnConfirmarAgregar').addEventListener('click', async () => {
  const nombre = document.getElementById('nuevo-nombre').value.trim();
  const grupoElegido = document.getElementById('nuevo-grupo').value;
  const sinGrupo = grupoElegido === '__sin__';
  const grupo = sinGrupo ? '' : grupoElegido;
  const sexo = document.getElementById('nuevo-sexo').value;
  if (!nombre){ window.showToast('Ingresá el nombre.', 'error'); return; }
  if (!grupoElegido){ window.showToast('Elegí un grupo (o "Sin grupo").', 'error'); return; }
  if (personasCache.some(p => window.PublicadoresApp.normalizeName(p.nombre) === window.PublicadoresApp.normalizeName(nombre))){
    window.showToast(`Ya existe "${nombre}" en la lista.`, 'error'); return;
  }
  if (!sexo){ window.showToast('Elegí el sexo.', 'error'); return; }

  const cfg = window.APP_CONFIG || {};
  if (!cfg.PUBLICADORES_API_URL){
    window.showToast('Falta configurar PUBLICADORES_API_URL en app-config.js.', 'error');
    return;
  }

  const btn = document.getElementById('btnConfirmarAgregar');
  btn.disabled = true;
  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken(sinGrupo
        ? { action: 'agregarPublicador', nombre, sinGrupo: true, sexo }
        : { action: 'agregarPublicador', nombre, grupo, sexo }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al agregar');

    // Se agrega directo en memoria + caché en vez de volver a pedir toda la
    // planilla por red (que ya confirmó el alta, no hace falta releer todo
    // de nuevo para saber que esta fila nueva existe).
    personasCache.push({
      grupo, nombre, sexo, estado: [],
      dpa: false, linkDpa: '', fechaVenceDPA: null, alertaDPA: { nivel: null, mensaje: '' },
      usoDatos: false, linkAutorizacion: '',
      datosPersonales: false, datosPersonalesFecha: '',
      notas: '', actividad: null
    });
    window.PublicadoresApp.actualizarCachePublicadores(personasCache);
    window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
    window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
    renderOrganizarGrupos();
    renderEstadisticas();

    window.showToast(sinGrupo ? `${nombre} agregado (pendiente de asignar grupo)` : `${nombre} agregado al Grupo ${grupo}`, 'success');
    document.getElementById('nuevo-nombre').value = '';
    document.getElementById('nuevo-grupo').value = '';
    document.getElementById('nuevo-sexo').value = '';
    formAgregarPublicador.style.display = 'none';
  } catch (err){
    console.error(err);
    window.showToast('No se pudo agregar: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

async function cargarYRenderizar(opciones){
  opciones = opciones || {};
  const cfg = window.APP_CONFIG || {};
  const avisoEl = document.getElementById('avisoConfig');

  // "Administradores" no necesita nada de esto (planilla de Publicadores,
  // actividad de Informes de predicación) — solo el gate de contraseña.
  if (vistaActual === 'usuarios'){ initVistaUsuarios(); return; }
  if (vistaActual === 'cambios'){ cargarCambios(); return; }

  if (!cfg.PUBLICADORES_API_URL && !cfg.PUBLICADORES_CSV_URL){
    avisoEl.style.display = 'block';
    avisoEl.textContent = 'Falta configurar PUBLICADORES_API_URL (o PUBLICADORES_CSV_URL) en app-config.js.';
    document.getElementById('tablas').innerHTML = '';
    document.getElementById('resumen').innerHTML = '';
    return;
  }
  avisoEl.style.display = 'none';

  try {
    // Usa la caché en localStorage (ver app-publicadores.js) si todavía está
    // vigente, en vez de volver a pedir todo por red en cada navegación
    // entre "Ver estado" / "Organizar grupos" / "Estadísticas" (son recargas
    // de página distintas). opciones.forzar=true la ignora.
    // Si la caché está vencida se muestra igual al instante y se vuelve a
    // pintar cuando llegan los datos nuevos (alActualizar).
    const pintar = (personas) => {
      personasCache = personas;
      window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
      window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
      renderOrganizarGrupos();
      renderEstadisticas();
    };
    const { personas } = await window.PublicadoresApp.cargarDatosPublicadores(cfg, {
      forzar: !!opciones.forzar,
      alActualizar: pintar
    });
    pintar(personas);
    // Capitán cuyo nombre no está en la lista: el servidor no le manda a nadie.
    if (!esAdmin() && !personas.length){
      avisoEl.style.display = 'block';
      avisoEl.textContent = 'No encontramos tu nombre en la lista de publicadores, así que no sabemos cuál es tu grupo. Pedile al admin que revise que el nombre y apellido de tu cuenta coincidan con los de la lista.';
    }
  } catch (err){
    console.error(err);
    document.getElementById('tablas').innerHTML = `<p class="muted">No se pudo cargar la planilla de publicadores.</p>`;
  }
}

// El navegador a veces completa este campo solo con el usuario logueado en
// el portal (autocomplete="off" no alcanza: hay un input de contraseña más
// abajo en la página —el de "Administradores"— y algunos navegadores lo
// emparejan como si todo fuera un único formulario de login). Puede pasar
// por más de un mecanismo a la vez (autofill de contraseñas, o el propio
// historial de "búsquedas recientes" de los inputs type="search"), así que
// se cubren los dos: la animación CSS que Chrome dispara al autocompletar
// (bd-autofill-start, ver <style> más arriba) y, como red de seguridad
// genérica, cualquier evento "input" que llegue ANTES de que la persona
// haya tocado el campo a mano (keydown/paste) se trata como autocompletado
// y se descarta.
const inputBuscador = document.getElementById('buscador');
let buscadorTocadoPorUsuario = false;
inputBuscador.addEventListener('keydown', () => { buscadorTocadoPorUsuario = true; });
inputBuscador.addEventListener('paste', () => { buscadorTocadoPorUsuario = true; });
inputBuscador.addEventListener('animationstart', (e) => {
  if (e.animationName === 'bd-autofill-start') limpiarBuscador();
});

document.getElementById('buscador').addEventListener('input', (e) => {
  if (!buscadorTocadoPorUsuario && e.target.value){
    e.target.value = '';
  }
  window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, e.target.value, abrirModalPersona);
});

// Red de seguridad final: si a pesar de todo lo de arriba el campo sigue
// apareciendo con un valor puesto solo (pasó más de una vez, seguramente
// algún mecanismo del navegador que ni dispara la animación de autofill ni
// un evento "input" — ej. lo completa directo al construir la página),
// se lo controla e limpia a mano cada 200ms durante los primeros segundos,
// sin importar CÓMO haya llegado ahí. Se corta apenas la persona escribe
// o pega algo de verdad.
let intentosControlBuscador = 0;
const intervaloControlBuscador = setInterval(() => {
  if (buscadorTocadoPorUsuario || intentosControlBuscador >= 25){ // ~5s a 200ms
    clearInterval(intervaloControlBuscador);
    return;
  }
  intentosControlBuscador++;
  limpiarBuscador();
}, 200);

// --- Vista: "Ver estado", "Organizar grupos" o "Estadísticas" ---
// Son tres accesos separados en el sidebar del portal (index.html), cada uno
// apunta a esta misma página pero con una URL distinta: publicadores.html
// (estado), publicadores.html?vista=grupos y publicadores.html?vista=estadisticas.
// Acá adentro ya no hay forma de pasar de uno a otro: la vista queda fija
// según por dónde se entró.
const viewEstado = document.getElementById('view-estado');
const viewGrupos = document.getElementById('view-grupos');
const viewEstadisticas = document.getElementById('view-estadisticas');
const viewUsuarios = document.getElementById('view-usuarios');
const viewCambios = document.getElementById('view-cambios');
const vistaActual = new URLSearchParams(location.search).get('vista');

[viewEstado, viewGrupos, viewEstadisticas, viewUsuarios, viewCambios].forEach(v => v.style.display = 'none');
if (vistaActual === 'grupos'){
  viewGrupos.style.display = 'block';
  document.getElementById('pagina-titulo').textContent = 'Organizar grupos';
  document.getElementById('pagina-subtitulo').textContent = 'Mové publicadores de un grupo a otro.';
} else if (vistaActual === 'estadisticas'){
  viewEstadisticas.style.display = 'block';
  document.getElementById('pagina-titulo').textContent = 'Estadísticas';
  document.getElementById('pagina-subtitulo').textContent = 'Conteo de ancianos, siervos ministeriales, precursores y estado general por grupo.';
} else if (vistaActual === 'usuarios'){
  viewUsuarios.style.display = 'block';
  document.getElementById('pagina-titulo').textContent = 'Administradores';
  document.getElementById('pagina-subtitulo').textContent = 'Cuentas que pueden iniciar sesión en el portal.';
} else if (vistaActual === 'cambios'){
  viewCambios.style.display = 'block';
  document.getElementById('pagina-titulo').textContent = 'Registro de cambios';
  document.getElementById('pagina-subtitulo').textContent = 'Quién cambió qué y cuándo en Publicadores (grupos, estados, altas, bajas, documentos) y en el mapa de territorios.';
} else {
  viewEstado.style.display = 'block';
}

document.getElementById('btnRefrescar').addEventListener('click', () => cargarYRenderizar({ forzar: true }));

async function refrescarVista(){
  const { logged, role } = actualizarAuthBar();

  document.getElementById('locked').style.display    = logged ? 'none' : 'block';
  // "Administradores" es más sensible que el resto (crea/borra cuentas de
  // login): solo para el usuario sinchausti (el backend de login también lo
  // exige, ver USUARIO_GESTIONA_CUENTAS en google-apps-script-auth.js).
  const usuarioActual = String((window.AuthApp && AuthApp.getUsername && AuthApp.getUsername()) || '').trim().toLowerCase();
  const rolAlcanza = vistaActual === 'usuarios'
    ? usuarioActual === 'sinchausti'
    : vistaActual === 'cambios'
      ? role === 'admin'
      : role === 'territorios'
        ? VISTAS_SOLO_LECTURA.includes(vistaActual)
        : ROLES_PERMITIDOS.includes(role);
  const permitido = logged && rolAlcanza;
  document.getElementById('forbidden').style.display = (logged && !permitido) ? 'block' : 'none';
  document.getElementById('forbidden-texto').textContent = vistaActual === 'usuarios'
    ? 'La sección Administradores es solo para el usuario sinchausti.'
    : vistaActual === 'cambios'
      ? 'El registro de cambios es solo para el admin.'
      : role === 'territorios'
        ? 'Con tu usuario podés ver Publicadores (tu grupo), pero no esta sección.'
        : 'Esta sección es solo para administración / capitanes.';
  document.getElementById('contenido').style.display  = permitido ? 'block' : 'none';
  ['btnAgregarPublicador', 'btnAgregarPublicadorGrupos'].forEach(id => {
    document.getElementById(id).style.display = esAdmin() ? '' : 'none';
  });
  document.getElementById('subtitulo-grupos').textContent = esAdmin()
    ? 'Movés a alguien de un grupo a otro, lo quitás de su grupo (queda pendiente de asignar) o lo eliminás. Siempre se pide confirmación.'
    : 'Ves tu grupo. Podés quitar a alguien del grupo (queda pendiente y el admin lo asigna a otro). Para sumar gente o moverla a otro grupo, hablá con el admin.';

  if (permitido) await cargarYRenderizar();
}

// Ver el bloque de arriba (inputBuscador / buscadorTocadoPorUsuario) para el
// detalle de por qué hace falta esto. Además de vaciar el campo, tiene que
// volver a renderizar la tabla: si el navegador lo autocompletó DESPUÉS del
// render inicial (por eso no alcanza con limpiarlo solo al cargar la
// página), la tabla había quedado filtrada por ese valor y sin este re-render
// se ve "Sin resultados" con el campo ya vacío.
function limpiarBuscador(){
  const input = document.getElementById('buscador');
  if (input && input.value){
    input.value = '';
    if (personasCache.length){
      window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, '', abrirModalPersona);
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  limpiarBuscador();
  if (window.AuthApp && typeof window.AuthApp.onChange === "function"){
    window.AuthApp.onChange(refrescarVista);
  }
  if (window.AuthApp && typeof window.AuthApp.restore === "function"){
    await window.AuthApp.restore();
  }
  await refrescarVista();

  // Esta página vive embebida en un <iframe> (el de "Estadísticas" en
  // Inicio, o el que abre el sidebar del portal). Por si justo después de
  // loguearse el iframe llega a correr este script antes de que la cookie
  // de sesión esté visible acá adentro, se reintenta un par de segundos
  // (no solo una vez) antes de darlo por no-logueado de verdad. La causa
  // más común de "Iniciá sesión" pegado después de loguearse en realidad
  // era otra (ver btnLogout en index.html — el iframe no se recargaba al
  // volver a loguearse en la misma pestaña), pero este reintento no está
  // de más como red de seguridad adicional.
  let intentosAuth = 0;
  while (!(window.AuthApp && AuthApp.isLogged && AuthApp.isLogged()) && intentosAuth < 6){
    await new Promise(resolve => setTimeout(resolve, 300));
    if (window.AuthApp && typeof window.AuthApp.restore === "function"){
      await window.AuthApp.restore();
    }
    await refrescarVista();
    intentosAuth++;
  }

  limpiarBuscador();

  // Si otra pestaña de publicadores.html (o datos-personales.html, que
  // invalida la caché al enviar) cambia los datos, esta pantalla se
  // actualiza sola — sin esto, alguien mirando "Ver estado" no se enteraba
  // de un cambio hecho en otra pestaña hasta apretar "Refrescar" a mano.
  if (window.PublicadoresApp && typeof window.PublicadoresApp.suscribirseACambiosDeCache === 'function'){
    window.PublicadoresApp.suscribirseACambiosDeCache((personas) => {
      if (vistaActual === 'usuarios' || vistaActual === 'cambios') return; // esas vistas no usan personasCache
      if (personas){
        personasCache = personas;
        window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
        window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
        renderOrganizarGrupos();
        renderEstadisticas();
      } else {
        // Caché invalidada desde otra pestaña (ej: alguien completó
        // datos-personales.html) — pedir todo de nuevo.
        cargarYRenderizar({ forzar: true });
      }
    });
  }
});
