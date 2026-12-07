// Publicadores: vista "Administradores" (publicadores.html?vista=usuarios):
// cuentas del portal, en el Apps Script de Auth.

// --- Administradores: ABM de las cuentas que pueden loguearse al portal ---
// Vive en AUTH_API_URL (google-apps-script-auth.js), no en PUBLICADORES_API_URL
// — es un backend/hoja distinto. Cada acción manda de nuevo la contraseña del
// admin logueado (adminAuthCache, solo en memoria — se pierde al recargar la
// página) porque el backend la exige para autorizar cambios sobre cuentas de
// login de todo el portal.
let usuariosInicializado = false;
let adminAuthCache = null;

async function llamarUsuariosAPI(action, datos){
  const cfg = window.APP_CONFIG || {};
  if (!cfg.AUTH_API_URL) return { ok:false, error:'Falta configurar AUTH_API_URL en app-config.js.' };
  try {
    const res = await fetch(cfg.AUTH_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...datos })
    });
    return await res.json();
  } catch (err){
    return { ok:false, error: (err && err.message) ? err.message : String(err) };
  }
}

function mostrarMsgUsuariosGate(texto, ok){
  const el = document.getElementById('usuarios-gate-msg');
  el.textContent = texto;
  el.className = 'msg show ' + (ok ? 'ok' : 'err');
  el.style.display = 'block';
}

function initVistaUsuarios(){
  if (usuariosInicializado) return;
  usuariosInicializado = true;

  const btnConfirmar = document.getElementById('btn-usuarios-confirmar');
  const passInput = document.getElementById('usuarios-admin-pass');

  const confirmar = async () => {
    const password = passInput.value;
    if (!password){ mostrarMsgUsuariosGate('Ingresá tu contraseña.', false); return; }
    const adminUsername = (window.AuthApp && window.AuthApp.getUsername && window.AuthApp.getUsername()) || '';
    if (!adminUsername){ mostrarMsgUsuariosGate('No se pudo detectar tu usuario logueado.', false); return; }

    btnConfirmar.disabled = true;
    const resultado = await llamarUsuariosAPI('listarUsuarios', { adminUsername, adminPassword: password });
    btnConfirmar.disabled = false;

    if (!resultado.ok){
      mostrarMsgUsuariosGate(resultado.error || 'No se pudo verificar.', false);
      return;
    }
    adminAuthCache = { adminUsername, adminPassword: password };
    document.getElementById('usuarios-gate').style.display = 'none';
    document.getElementById('usuarios-contenido').style.display = 'block';
    renderTablaUsuarios(resultado.usuarios);
  };

  // El usuario oculto del formulario es el que le dice al gestor de
  // contraseñas de quién es esta clave (y así la puede autocompletar acá).
  document.getElementById('usuarios-admin-user').value =
    (window.AuthApp && window.AuthApp.getUsername && window.AuthApp.getUsername()) || '';
  // submit (botón o Enter en la contraseña) sin recargar la página.
  document.getElementById('form-usuarios-gate').addEventListener('submit', (e) => {
    e.preventDefault();
    confirmar();
  });

  document.getElementById('btnRefrescarUsuarios').addEventListener('click', recargarUsuarios);

  document.getElementById('btnAgregarUsuario').addEventListener('click', () => {
    const form = document.getElementById('form-agregar-usuario');
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  });
  document.getElementById('btnCancelarAgregarUsuario').addEventListener('click', () => {
    document.getElementById('form-agregar-usuario').style.display = 'none';
    limpiarFormAgregarUsuario();
  });
  document.getElementById('btnConfirmarAgregarUsuario').addEventListener('click', confirmarAgregarUsuario);
}

async function recargarUsuarios(){
  if (!adminAuthCache) return;
  const resultado = await llamarUsuariosAPI('listarUsuarios', adminAuthCache);
  if (!resultado.ok){
    window.showToast('No se pudo refrescar: ' + resultado.error, 'error');
    return;
  }
  renderTablaUsuarios(resultado.usuarios);
}

function limpiarFormAgregarUsuario(){
  ['nuevo-usuario-username', 'nuevo-usuario-password', 'nuevo-usuario-nombre', 'nuevo-usuario-apellido', 'nuevo-usuario-role', 'nuevo-usuario-grupo'].forEach(id => {
    document.getElementById(id).value = '';
  });
}

async function confirmarAgregarUsuario(){
  const username = document.getElementById('nuevo-usuario-username').value.trim();
  const password = document.getElementById('nuevo-usuario-password').value;
  const nombre = document.getElementById('nuevo-usuario-nombre').value.trim();
  const apellido = document.getElementById('nuevo-usuario-apellido').value.trim();
  const role = document.getElementById('nuevo-usuario-role').value.trim();
  const grupo = document.getElementById('nuevo-usuario-grupo').value.trim();

  if (!username){ window.showToast('Ingresá el usuario.', 'error'); return; }
  if (!password || password.length < 6){ window.showToast('La contraseña tiene que tener al menos 6 caracteres.', 'error'); return; }

  const btn = document.getElementById('btnConfirmarAgregarUsuario');
  btn.disabled = true;
  const resultado = await llamarUsuariosAPI('crearUsuario', { ...adminAuthCache, username, password, nombre, apellido, role, grupo });
  btn.disabled = false;

  if (!resultado.ok){
    window.showToast('No se pudo crear: ' + resultado.error, 'error');
    return;
  }
  window.showToast(`Usuario "${username}" creado`, 'success');
  document.getElementById('form-agregar-usuario').style.display = 'none';
  limpiarFormAgregarUsuario();
  recargarUsuarios();
}

function renderTablaUsuarios(usuarios){
  const cont = document.getElementById('tabla-usuarios');
  if (!usuarios || !usuarios.length){
    cont.innerHTML = '<p class="muted">Todavía no hay usuarios.</p>';
    return;
  }
  cont.innerHTML = `
    <div class="tabla-wrap">
      <table>
        <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Grupo</th><th>Congregación</th><th></th></tr></thead>
        <tbody>
          ${usuarios.map((u, idx) => `
            <tr data-idx="${idx}">
              <td>${u.username}</td>
              <td>${[u.nombre, u.apellido].filter(Boolean).join(' ') || '—'}</td>
              <td>${u.role || '—'}</td>
              <td>${u.grupo || '<span class="muted">por nombre</span>'}</td>
              <td>${u.congregacion}</td>
              <td style="white-space:nowrap;">
                <button type="button" class="btn-mini-usuario" data-accion="editar">Editar</button>
                <button type="button" class="btn-mini-usuario" data-accion="resetear">Resetear contraseña</button>
                <button type="button" class="btn-mini-usuario btn-mini-usuario-danger" data-accion="eliminar">Eliminar</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  cont.querySelectorAll('tr[data-idx]').forEach(tr => {
    const u = usuarios[Number(tr.dataset.idx)];
    tr.querySelectorAll('button[data-accion]').forEach(btn => {
      btn.addEventListener('click', () => {
        const accion = btn.dataset.accion;
        if (accion === 'editar') abrirEdicionUsuario(u);
        else if (accion === 'resetear') resetearPasswordUsuario(u);
        else if (accion === 'eliminar') eliminarUsuario(u);
      });
    });
  });
}

// --- Modal "Editar administrador" / "Resetear contraseña" ---
// Antes usaban prompt() encadenados (un cartel nativo por campo); ahora es
// un modal con inputs de verdad, mismo estilo que el de la ficha de
// publicador (#modal-persona-overlay).
const modalUsuarioOverlay = document.getElementById('modal-usuario-overlay');
const modalUsuarioTitulo = document.getElementById('modal-usuario-titulo');
const modalUsuarioBody = document.getElementById('modal-usuario-body');

function cerrarModalUsuario(){
  modalUsuarioOverlay.classList.remove('open');
}
document.getElementById('modal-usuario-close').addEventListener('click', cerrarModalUsuario);
modalUsuarioOverlay.addEventListener('click', (e) => { if (e.target === modalUsuarioOverlay) cerrarModalUsuario(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalUsuarioOverlay.classList.contains('open')) cerrarModalUsuario();
});

function abrirEdicionUsuario(u){
  modalUsuarioTitulo.textContent = `Editar "${u.username}"`;
  modalUsuarioBody.innerHTML = `
    <div class="modal-row">
      <span class="l">Usuario</span>
      <input id="edit-usuario-username" class="form-input" type="text" value="${escapeAttr(u.username)}" style="width:100%;" autocomplete="off">
    </div>
    <div class="modal-row">
      <span class="l">Nombre</span>
      <input id="edit-usuario-nombre" class="form-input" type="text" value="${escapeAttr(u.nombre || '')}" style="width:100%;">
    </div>
    <div class="modal-row">
      <span class="l">Apellido</span>
      <input id="edit-usuario-apellido" class="form-input" type="text" value="${escapeAttr(u.apellido || '')}" style="width:100%;">
    </div>
    <div class="modal-row">
      <span class="l">Rol</span>
      <input id="edit-usuario-role" class="form-input" type="text" list="lista-roles" value="${escapeAttr(u.role || '')}" style="width:100%;">
    </div>
    <div class="modal-row">
      <span class="l">Grupo (qué grupo ve; vacío = se busca por su nombre en la lista)</span>
      <input id="edit-usuario-grupo" class="form-input" type="text" inputmode="numeric" placeholder="ej. 3" value="${escapeAttr(u.grupo || '')}" style="width:100%;">
    </div>
    <div style="display:flex; gap:8px;">
      <button type="button" id="btn-guardar-edicion-usuario" class="btn-primary" style="flex:1;">Guardar</button>
      <button type="button" id="btn-cancelar-edicion-usuario" class="btn-cancel">Cancelar</button>
    </div>
  `;
  document.getElementById('btn-cancelar-edicion-usuario').addEventListener('click', cerrarModalUsuario);
  document.getElementById('btn-guardar-edicion-usuario').addEventListener('click', () => guardarEdicionUsuario(u));
  modalUsuarioOverlay.classList.add('open');
}

async function guardarEdicionUsuario(u){
  const nuevoUsername = document.getElementById('edit-usuario-username').value.trim();
  const nombre = document.getElementById('edit-usuario-nombre').value.trim();
  const apellido = document.getElementById('edit-usuario-apellido').value.trim();
  const role = document.getElementById('edit-usuario-role').value.trim();
  const grupo = document.getElementById('edit-usuario-grupo').value.trim();
  if (!nuevoUsername){ window.showToast('Ingresá el usuario.', 'error'); return; }

  const btn = document.getElementById('btn-guardar-edicion-usuario');
  btn.disabled = true;
  const resultado = await llamarUsuariosAPI('actualizarUsuario', {
    ...adminAuthCache,
    usernameActual: u.username,
    nuevoUsername, nombre, apellido, role, grupo
  });
  if (btn) btn.disabled = false;

  if (!resultado.ok){
    window.showToast('No se pudo editar: ' + resultado.error, 'error');
    return;
  }
  window.showToast('Usuario actualizado', 'success');
  cerrarModalUsuario();
  recargarUsuarios();
}

function resetearPasswordUsuario(u){
  modalUsuarioTitulo.textContent = `Resetear contraseña de "${u.username}"`;
  modalUsuarioBody.innerHTML = `
    <div class="modal-row">
      <span class="l">Nueva contraseña</span>
      <input id="reset-usuario-password" class="form-input" type="text" placeholder="mínimo 6 caracteres" style="width:100%;" autocomplete="off">
    </div>
    <div style="display:flex; gap:8px;">
      <button type="button" id="btn-guardar-reset-usuario" class="btn-primary" style="flex:1;">Guardar</button>
      <button type="button" id="btn-cancelar-reset-usuario" class="btn-cancel">Cancelar</button>
    </div>
  `;
  document.getElementById('btn-cancelar-reset-usuario').addEventListener('click', cerrarModalUsuario);
  document.getElementById('btn-guardar-reset-usuario').addEventListener('click', () => guardarResetPasswordUsuario(u));
  modalUsuarioOverlay.classList.add('open');
  document.getElementById('reset-usuario-password').focus();
}

async function guardarResetPasswordUsuario(u){
  const nuevaPassword = document.getElementById('reset-usuario-password').value;
  if (!nuevaPassword || nuevaPassword.length < 6){ window.showToast('Mínimo 6 caracteres.', 'error'); return; }

  const btn = document.getElementById('btn-guardar-reset-usuario');
  btn.disabled = true;
  const resultado = await llamarUsuariosAPI('resetearPassword', { ...adminAuthCache, username: u.username, nuevaPassword });
  if (btn) btn.disabled = false;

  if (!resultado.ok){
    window.showToast('No se pudo resetear: ' + resultado.error, 'error');
    return;
  }
  window.showToast(`Contraseña de "${u.username}" actualizada`, 'success');
  cerrarModalUsuario();
}

async function eliminarUsuario(u){
  if (!confirm(`¿Eliminar la cuenta "${u.username}"? No va a poder iniciar sesión nunca más hasta que se la vuelva a crear.`)) return;

  const resultado = await llamarUsuariosAPI('eliminarUsuario', { ...adminAuthCache, username: u.username });
  if (!resultado.ok){
    window.showToast('No se pudo eliminar: ' + resultado.error, 'error');
    return;
  }
  window.showToast(`Usuario "${u.username}" eliminado`, 'success');
  recargarUsuarios();
}
