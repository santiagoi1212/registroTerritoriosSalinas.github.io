// Publicadores: vista "Registro de cambios" (publicadores.html?vista=cambios,
// solo admin). Muestra la hoja "Cambios" que va llenando el Apps Script de
// Publicadores con cada modificación (quién, cuándo, qué). Los últimos 300.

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
  eliminarRespuestasDePersona: 'Borrar informes'
};

let cambiosCache = null;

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
    [c.persona, c.usuario, NOMBRES_ACCION[c.accion] || c.accion, c.detalle].join(' ')).includes(q));
  if (!cambiosCache.length){
    cont.innerHTML = '<p class="muted">Todavía no hay cambios registrados. Se anotan desde que se publicó esta función.</p>';
    return;
  }
  if (!filas.length){ cont.innerHTML = '<p class="muted">Sin resultados.</p>'; return; }
  cont.innerHTML = `
    <p class="muted" style="margin:0 0 8px;">${filas.length} de ${cambiosCache.length} cambios (los más recientes primero).</p>
    <div class="tabla-scroll"><table class="tabla-cambios">
      <thead><tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Persona</th><th>Detalle</th></tr></thead>
      <tbody>${filas.map(c => `<tr>
        <td class="nowrap">${escCambios(fechaCambio(c.fecha))}</td>
        <td>${escCambios(c.usuario)}${c.rol ? ` <span class="muted">(${escCambios(c.rol)})</span>` : ''}</td>
        <td>${escCambios(NOMBRES_ACCION[c.accion] || c.accion)}</td>
        <td>${escCambios(c.persona)}</td>
        <td>${escCambios(c.detalle)}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
}

async function cargarCambios(){
  const cont = document.getElementById('cambios-contenido');
  const cfg = window.APP_CONFIG || {};
  cont.innerHTML = '<div class="cargando-inline"><span class="spinner-sm"></span> Cargando…</div>';
  try {
    const url = cfg.PUBLICADORES_API_URL + '?action=cambios&token=' + encodeURIComponent(window.PublicadoresApp.tokenApi() || '');
    const res = await fetch(url, { credentials: 'omit' });
    const data = await res.json();
    if (!data || data.status !== 'ok'){
      const err = (data && (data.error || data.message)) || '';
      cont.innerHTML = /no reconocida/i.test(err)
        ? '<p class="muted">Falta publicar la versión nueva del Apps Script de Publicadores para ver el registro de cambios.</p>'
        : `<p class="muted">No se pudo cargar el registro: ${escCambios(err || 'error desconocido')}</p>`;
      return;
    }
    cambiosCache = data.cambios || [];
    renderCambios();
  } catch (err){
    console.error(err);
    cont.innerHTML = '<p class="muted">No se pudo cargar el registro de cambios.</p>';
  }
}

document.getElementById('cambios-filtro').addEventListener('input', renderCambios);
document.getElementById('btnRefrescarCambios').addEventListener('click', cargarCambios);
