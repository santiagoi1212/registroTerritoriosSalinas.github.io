// Publicadores: vista "Registro de cambios" (publicadores.html?vista=cambios,
// solo admin). Junta las hojas "Cambios" que van llenando los Apps Script de
// Publicadores y de Territorios (el mapa) con cada modificación: quién,
// cuándo, qué. Los últimos 300 de cada uno.

const NOMBRES_ACCION = {
  agregarPublicador: 'Agregar publicador',
  eliminarPublicador: 'Eliminar publicador',
  renombrarPublicador: 'Renombrar',
  cambiarGrupo: 'Cambio de grupo',
  cambiarEstado: 'Cambio de estado',
  cambiarUsoDatos: 'Uso de Datos',
  subirDocumento: 'Subir documento',
  borrarDocumento: 'Borrar documento',
  guardarDatosPersonales: 'Datos personales',
  actualizarDatosPersonalesAdmin: 'Datos personales',
  importarRespuestas: 'Cerrar mes',
  eliminarRespuestasDePersona: 'Borrar informes',
  // Territorios (mapa)
  registrar: 'Registrar manzana',
  registrarVarios: 'Registrar territorio',
  borrarRegistro: 'Borrar registro',
  asignarPersonal: 'Asignar personal',
  quitarPersonal: 'Quitar personal'
};

const ORIGENES_CAMBIOS = [
  { nombre: 'Publicadores', url: cfg => cfg.PUBLICADORES_API_URL && cfg.PUBLICADORES_API_URL + '?action=cambios&token=' },
  { nombre: 'Territorios', url: cfg => cfg.WEBHOOK_URL && cfg.WEBHOOK_URL + '?read=cambios&token=' }
];

let cambiosCache = null;
let cambiosErrores = [];

function escCambios(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fechaCambio(iso){
  const d = new Date(iso);
  if (isNaN(d)) return String(iso || '');
  return d.toLocaleString('es-UY', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderCambios(){
  const cont = document.getElementById('cambios-contenido');
  if (!cambiosCache) return;
  const q = window.PublicadoresApp.normalizeName(document.getElementById('cambios-filtro').value || '');
  const filas = cambiosCache.filter(c => !q || window.PublicadoresApp.normalizeName(
    [c.origen, c.persona, c.usuario, NOMBRES_ACCION[c.accion] || c.accion, c.detalle].join(' ')).includes(q));
  const avisos = cambiosErrores.map(e => `<p class="muted">⚠️ ${escCambios(e)}</p>`).join('');
  if (!cambiosCache.length){
    cont.innerHTML = avisos + '<p class="muted">Todavía no hay cambios registrados. Se anotan desde que se publicó esta función.</p>';
    return;
  }
  if (!filas.length){ cont.innerHTML = avisos + '<p class="muted">Sin resultados.</p>'; return; }
  cont.innerHTML = avisos + `
    <p class="muted" style="margin:0 0 8px;">${filas.length} de ${cambiosCache.length} cambios (los más recientes primero).</p>
    <div class="tabla-scroll"><table class="tabla-cambios">
      <thead><tr><th>Fecha</th><th>Dónde</th><th>Quién</th><th>Acción</th><th>Persona / manzana</th><th>Detalle</th></tr></thead>
      <tbody>${filas.map(c => `<tr>
        <td class="nowrap">${escCambios(fechaCambio(c.fecha))}</td>
        <td>${escCambios(c.origen)}</td>
        <td>${escCambios(c.usuario)}${c.rol ? ` <span class="muted">(${escCambios(c.rol)})</span>` : ''}</td>
        <td>${escCambios(NOMBRES_ACCION[c.accion] || c.accion)}</td>
        <td>${escCambios(c.persona)}</td>
        <td>${escCambios(c.detalle)}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
}

// Un origen: [{...cambio, origen}] o un Error con el motivo.
async function traerCambiosDe(origen, cfg){
  const base = origen.url(cfg);
  if (!base) throw new Error(origen.nombre + ': falta configurar su URL en app-config.js.');
  const res = await fetch(base + encodeURIComponent(window.PublicadoresApp.tokenApi() || ''), { credentials: 'omit' });
  const data = await res.json();
  const ok = data && (data.status === 'ok' || data.ok === true) && Array.isArray(data.cambios);
  if (!ok){
    const err = (data && (data.error || data.message)) || '';
    // Publicadores responde "Acción no reconocida"; Territorios viejo
    // devuelve los stats del mapa (no trae "cambios").
    if (/no reconocida/i.test(err) || (data && data.ok === true && !data.cambios)){
      throw new Error(origen.nombre + ': falta publicar la versión nueva de su Apps Script.');
    }
    throw new Error(origen.nombre + ': ' + (err || 'error desconocido'));
  }
  return data.cambios.map(c => Object.assign({}, c, { origen: origen.nombre }));
}

async function cargarCambios(){
  const cont = document.getElementById('cambios-contenido');
  const cfg = window.APP_CONFIG || {};
  cont.innerHTML = '<div class="cargando-inline"><span class="spinner-sm"></span> Cargando…</div>';
  const resultados = await Promise.allSettled(ORIGENES_CAMBIOS.map(o => traerCambiosDe(o, cfg)));
  cambiosErrores = [];
  let todos = [];
  resultados.forEach(r => {
    if (r.status === 'fulfilled') todos = todos.concat(r.value);
    else { console.error(r.reason); cambiosErrores.push((r.reason && r.reason.message) || 'No se pudo cargar.'); }
  });
  todos.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  cambiosCache = todos;
  renderCambios();
}

document.getElementById('cambios-filtro').addEventListener('input', renderCambios);
document.getElementById('btnRefrescarCambios').addEventListener('click', cargarCambios);
