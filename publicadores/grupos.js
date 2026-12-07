// Publicadores: vista "Organizar grupos" (publicadores.html?vista=grupos).

// --- Organizar grupos: mover, quitar del grupo (queda pendiente) o eliminar ---
function renderOrganizarGrupos(){
  const cont = document.getElementById('grupos-organizar');
  if (!cont) return;

  if (!personasCache.length){
    cont.innerHTML = `<p class="muted">Todavía no hay publicadores cargados.</p>`;
    return;
  }

  const gruposDisponibles = [...new Set(personasCache.map(p => p.grupo).filter(Boolean))]
    .sort((a, b) => {
      const na = parseInt(a, 10), nb = parseInt(b, 10);
      if (isFinite(na) && isFinite(nb)) return na - nb;
      return String(a).localeCompare(String(b), 'es');
    });

  const porGrupo = new Map();
  personasCache.forEach((p, idx) => {
    const g = p.grupo || 'Sin grupo';
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g).push({ ...p, __idx: idx });
  });

  // "Sin grupo" va primero: son los que quedaron pendientes de asignar.
  const admin = esAdmin();
  // El capitán no ve "Pendientes de asignar" (los asigna el admin); si acaba
  // de sacar a alguien de su grupo, deja de verlo.
  if (!admin) porGrupo.delete('Sin grupo');
  const grupos = Array.from(porGrupo.keys()).sort((a, b) => {
    if (a === 'Sin grupo') return -1;
    if (b === 'Sin grupo') return 1;
    const na = parseInt(a, 10), nb = parseInt(b, 10);
    if (isFinite(na) && isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b), 'es');
  });

  cont.innerHTML = grupos.map(g => {
    const esSinGrupo = g === 'Sin grupo';
    const filas = porGrupo.get(g).map(p => {
      const opciones = gruposDisponibles
        .filter(dest => dest !== g)
        .map(dest => `<option value="${dest}">Grupo ${dest}</option>`)
        .join('');
      return `
        <div class="persona-mover" data-idx="${p.__idx}">
          <span class="p-nombre">${p.nombre}</span>
          ${admin ? `<select class="form-input sel-grupo-destino">${opciones || '<option value="">No hay otro grupo</option>'}</select>
          <button type="button" class="btn-mover btn-mover-grupo">${esSinGrupo ? 'Asignar' : 'Mover'}</button>` : ''}
          ${esSinGrupo ? '' : '<button type="button" class="btn-mover btn-quitar-grupo" title="Lo saca del grupo y queda pendiente de asignar">Quitar del grupo</button>'}
          ${admin ? '<button type="button" class="btn-mover btn-eliminar-org" title="Borra su fila de la planilla">Eliminar</button>' : ''}
        </div>
      `;
    }).join('');

    const colapsado = gruposColapsadosOrganizar.has(String(g));
    const titulo = esSinGrupo ? 'Pendientes de asignar grupo' : `Grupo ${g}`;
    return `
      <div class="grupo-organizar-card ${colapsado ? 'colapsado' : ''} ${esSinGrupo ? 'grupo-pendiente' : ''}">
        <h2 class="grupo-toggle" data-grupo="${g}" tabindex="0" role="button" aria-expanded="${!colapsado}">
          <span class="grupo-toggle-caret">${colapsado ? '▸' : '▾'}</span> ${titulo} <span class="muted">(${porGrupo.get(g).length})</span>
        </h2>
        <div class="grupo-organizar-body">${filas}</div>
      </div>
    `;
  }).join('');

  cont.querySelectorAll('.grupo-toggle').forEach(h2 => {
    const toggle = () => {
      const g = h2.dataset.grupo;
      if (gruposColapsadosOrganizar.has(g)) gruposColapsadosOrganizar.delete(g);
      else gruposColapsadosOrganizar.add(g);
      renderOrganizarGrupos();
    };
    h2.addEventListener('click', toggle);
    h2.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
  });

  cont.querySelectorAll('.persona-mover').forEach(fila => {
    const persona = personasCache[Number(fila.dataset.idx)];
    const sel = fila.querySelector('.sel-grupo-destino');
    const btn = fila.querySelector('.btn-mover-grupo');

    if (btn) btn.addEventListener('click', async () => {
      const destino = sel.value;
      if (!destino) return;
      const pregunta = persona.grupo
        ? `¿Mover a ${persona.nombre} del Grupo ${persona.grupo} al Grupo ${destino}?`
        : `¿Asignar a ${persona.nombre} al Grupo ${destino}?`;
      if (!confirm(pregunta)) return;
      await moverPersonaDeGrupo(persona, destino, btn);
    });

    const btnQuitar = fila.querySelector('.btn-quitar-grupo');
    if (btnQuitar) btnQuitar.addEventListener('click', async () => {
      const despues = esAdmin() ? 'hasta que lo asignes a otro' : 'hasta que el admin lo asigne a otro';
      if (!confirm(`¿Quitar a ${persona.nombre} del Grupo ${persona.grupo}? Queda en "Pendientes de asignar grupo" ${despues}.`)) return;
      await moverPersonaDeGrupo(persona, '', btnQuitar);
    });

    const btnEliminar = fila.querySelector('.btn-eliminar-org');
    if (btnEliminar) btnEliminar.addEventListener('click', () => eliminarPublicador(persona));
  });
}

async function moverPersonaDeGrupo(persona, grupoDestino, btn){
  const cfg = window.APP_CONFIG || {};
  if (!cfg.PUBLICADORES_API_URL){
    window.showToast('Falta configurar PUBLICADORES_API_URL en app-config.js.', 'error');
    return;
  }

  // Optimista: se ve el cambio de grupo ya mismo (mueve a la persona de
  // sección en "Organizar grupos" al toque); recién después se confirma en
  // segundo plano. Si falla, vuelve a su grupo anterior y avisa.
  const grupoAnterior = persona.grupo;
  persona.grupo = grupoDestino;
  window.PublicadoresApp.actualizarCachePublicadores(personasCache);
  window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
  window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
  renderOrganizarGrupos();
  renderEstadisticas();

  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken(grupoDestino
        ? { action: 'cambiarGrupo', nombre: persona.nombre, grupo: grupoDestino }
        : { action: 'cambiarGrupo', nombre: persona.nombre, sinGrupo: true }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al mover de grupo');
    window.showToast(grupoDestino
      ? `${persona.nombre} pasó al Grupo ${grupoDestino}`
      : `${persona.nombre} quedó sin grupo (pendiente de asignar)`, 'success');
  } catch (err){
    console.error('moverPersonaDeGrupo', err);
    persona.grupo = grupoAnterior;
    window.PublicadoresApp.actualizarCachePublicadores(personasCache);
    window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
    window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
    renderOrganizarGrupos();
    renderEstadisticas();
    window.showToast(`No se pudo mover a ${persona.nombre}: ` + ((err && err.message) || err), 'error');
  }
}
