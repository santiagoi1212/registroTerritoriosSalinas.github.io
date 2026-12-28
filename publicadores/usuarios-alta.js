// Publicadores: alta masiva de cuentas (vista "Administradores"): propone una
// cuenta de capitán para cada Anciano / Siervo Ministerial que no tenga.
// Nada se crea hasta que el admin revisa la lista y confirma.
//
// OJO: este repo es público. La terminación de las contraseñas la escribe el
// admin en la pantalla; no ponerla acá ni en los comentarios.
(function(){
  'use strict';

  const ESTADOS_CAPITAN = ['Anciano', 'Siervo Ministerial'];
  const ROL = 'capitan';
  const PARTICULAS = ['de', 'da', 'do', 'dos', 'del', 'la', 'las', 'los'];

  // --- Lógica pura (tests/usuarios-alta.test.js) ---
  function sinTildes(s){
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function palabras(s){
    return sinTildes(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  }
  const clave = s => palabras(s).sort().join(' ');

  // "César De Brum" -> ['cesar', 'debrum']: las partículas van con el apellido.
  function partes(nombre){
    const out = [];
    let pendiente = '';
    palabras(nombre).forEach(p => {
      if (out.length && PARTICULAS.includes(p)) { pendiente += p; return; }
      out.push(pendiente + p);
      pendiente = '';
    });
    return out;
  }

  // Inicial + último apellido (como las cuentas que ya existen). Si está
  // ocupado, se suman letras del nombre y, en última instancia, un número.
  function proponerUsuario(nombre, ocupados){
    const p = partes(nombre);
    if (!p.length) return '';
    const primero = p[0], apellido = p.length > 1 ? p[p.length - 1] : '';
    if (!apellido) {
      let u = primero;
      for (let n = 2; ocupados.has(u); n++) u = primero + n;
      return u;
    }
    for (let i = 1; i <= primero.length; i++) {
      const u = primero.slice(0, i) + apellido;
      if (!ocupados.has(u)) return u;
    }
    let n = 2;
    while (ocupados.has(primero + apellido + n)) n++;
    return primero + apellido + n;
  }

  // Cuenta que ya tiene la persona. seguro: mismo nombre y apellido.
  // Si no, "posible": comparten dos palabras o el usuario es inicial + alguno
  // de sus apellidos (cuentas viejas sin nombre cargado).
  function buscarCuenta(nombre, usuarios){
    const k = clave(nombre);
    const completo = u => [u.nombre, u.apellido].filter(Boolean).join(' ');
    const exacta = usuarios.find(u => clave(completo(u)) === k);
    if (exacta) return { cuenta: exacta, seguro: true };
    const mias = new Set(palabras(nombre));
    const p = partes(nombre);
    const posiblesUsuarios = new Set([p.join('')]);
    p.slice(1).forEach(a => { posiblesUsuarios.add(p[0][0] + a); posiblesUsuarios.add(p[0] + a); });
    const posible = usuarios.find(u =>
      palabras(completo(u)).filter(x => mias.has(x) && !PARTICULAS.includes(x)).length >= 2 ||
      posiblesUsuarios.has(palabras(u.username).join('')));
    return posible ? { cuenta: posible, seguro: false } : null;
  }

  function planificar(personas, usuarios){
    const ocupados = new Set(usuarios.map(u => String(u.username || '').trim().toLowerCase()));
    return personas
      .filter(p => p.nombre && (p.estado || []).some(e => ESTADOS_CAPITAN.includes(e)))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      .map(p => {
        const hallada = buscarCuenta(p.nombre, usuarios);
        const fila = { persona: p.nombre, estado: p.estado.find(e => ESTADOS_CAPITAN.includes(e)), hallada };
        if (hallada && hallada.seguro) return fila;
        fila.username = proponerUsuario(p.nombre, ocupados);
        ocupados.add(fila.username);
        // Nombre y apellido tal cual la planilla: con eso el servidor
        // encuentra el grupo del capitán (por eso "grupo" va vacío).
        const trozos = p.nombre.trim().split(/\s+/);
        fila.nombre = trozos[0];
        fila.apellido = trozos.slice(1).join(' ');
        return fila;
      });
  }

  const armarPassword = (fila, terminacion) => sinTildes(fila.nombre).toLowerCase() + terminacion;

  window.AltaCapitanes = { planificar, proponerUsuario, buscarCuenta, armarPassword };
  if (typeof document === 'undefined') return;

  // --- Pantalla ---
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  let plan = [];

  $('btnAltaCapitanes').addEventListener('click', abrir);
  $('btnCancelarAlta').addEventListener('click', () => { $('alta-capitanes').style.display = 'none'; });
  $('btnCrearAlta').addEventListener('click', crear);
  $('alta-terminacion').addEventListener('input', pintarPasswords);
  $('alta-lista').addEventListener('change', actualizarBoton);

  async function abrir(){
    if (!adminAuthCache) return;
    const btn = $('btnAltaCapitanes');
    btn.disabled = true;
    $('alta-capitanes').style.display = 'block';
    $('alta-lista').innerHTML = '<div class="cargando-inline"><span class="spinner-sm"></span> Buscando quiénes no tienen cuenta…</div>';
    plan = [];
    actualizarBoton();
    try {
      // Las dos listas recién pedidas: con datos viejos se podría duplicar.
      const [datos, cuentas] = await Promise.all([
        window.PublicadoresApp.cargarDatosPublicadores(window.APP_CONFIG || {}, { forzar: true }),
        llamarUsuariosAPI('listarUsuarios', adminAuthCache)
      ]);
      if (!cuentas.ok) throw new Error(cuentas.error);
      plan = planificar(datos.personas, cuentas.usuarios);
      pintar();
    } catch (err) {
      $('alta-lista').innerHTML = '<p class="muted">No se pudo armar la lista: ' + esc(err.message) + '</p>';
    }
    btn.disabled = false;
  }

  function pintar(){
    const nuevas = plan.filter(f => f.username);
    const conCuenta = plan.filter(f => !f.username);
    $('alta-lista').innerHTML =
      '<p class="muted">' + plan.length + ' entre ancianos y siervos ministeriales · ' + conCuenta.length + ' ya tienen cuenta (no se tocan).</p>' +
      (nuevas.length ? '<div class="tabla-wrap"><table><thead><tr><th>Crear</th><th>Persona</th><th>Usuario</th><th>Contraseña</th><th></th></tr></thead><tbody>' +
        plan.map((f, i) => !f.username ? '' :
          '<tr data-i="' + i + '">' +
          '<td><input type="checkbox" class="alta-crear" aria-label="Crear cuenta de ' + esc(f.persona) + '"' + (f.hallada ? '' : ' checked') + '></td>' +
          '<td>' + esc(f.persona) + '<br><span class="muted">' + esc(f.estado) + '</span></td>' +
          '<td><input class="form-input alta-usuario" autocomplete="off" aria-label="Usuario de ' + esc(f.persona) + '" value="' + esc(f.username) + '"></td>' +
          '<td class="alta-pass"></td>' +
          '<td class="alta-estado">' + (f.hallada ? 'Parece que ya tiene: <b>' + esc(f.hallada.cuenta.username) + '</b>' : '') + '</td></tr>').join('') +
        '</tbody></table></div>' : '<p>Todos tienen cuenta: no hay nada para crear.</p>') +
      (conCuenta.length ? '<p class="muted">Ya tienen: ' + conCuenta.map(f => esc(f.persona) + ' (' + esc(f.hallada.cuenta.username) + ', ' + esc(f.hallada.cuenta.role || 'sin rol') + ')').join(' · ') + '</p>' : '');
    pintarPasswords();
  }

  const filas = () => [...$('alta-lista').querySelectorAll('tr[data-i]')];
  const elegidas = () => filas().filter(tr => tr.querySelector('.alta-crear').checked && !tr.querySelector('.alta-crear').disabled);

  function pintarPasswords(){
    const t = $('alta-terminacion').value.trim();
    filas().forEach(tr => {
      if (tr.querySelector('.alta-crear').disabled) return; // ya creada
      tr.querySelector('.alta-pass').textContent = t ? armarPassword(plan[tr.dataset.i], t) : '—';
    });
    actualizarBoton();
  }

  function actualizarBoton(){
    const n = elegidas().length;
    $('btnCrearAlta').textContent = 'Crear ' + n + (n === 1 ? ' cuenta' : ' cuentas');
    $('btnCrearAlta').disabled = !n || !$('alta-terminacion').value.trim();
  }

  async function crear(){
    const terminacion = $('alta-terminacion').value.trim();
    const trs = elegidas();
    if (!trs.length || !terminacion) return;
    if (!confirm('¿Crear ' + trs.length + ' cuentas con rol capitán?')) return;

    const controles = [$('btnCrearAlta'), $('btnCancelarAlta'), $('btnAltaCapitanes'), $('alta-terminacion')];
    controles.forEach(c => { c.disabled = true; });
    let creadas = 0, fallas = 0;
    // De a una: el Apps Script no bloquea la hoja y en paralelo se pisarían.
    for (const tr of trs) {
      const f = plan[tr.dataset.i];
      const username = tr.querySelector('.alta-usuario').value.trim().toLowerCase();
      const estado = tr.querySelector('.alta-estado');
      estado.textContent = 'Creando…';
      const r = await llamarUsuariosAPI('crearUsuario', {
        ...adminAuthCache, username, password: armarPassword(f, terminacion),
        nombre: f.nombre, apellido: f.apellido, role: ROL, grupo: ''
      });
      if (r.ok) {
        creadas++;
        estado.textContent = '✅ Creada';
        tr.querySelector('.alta-crear').disabled = true;
        tr.querySelector('.alta-usuario').disabled = true;
      } else {
        fallas++;
        estado.textContent = '❌ ' + (r.error || 'No se pudo crear');
      }
    }
    controles.forEach(c => { c.disabled = false; });
    actualizarBoton();
    window.showToast(creadas + ' creadas' + (fallas ? ', ' + fallas + ' con error' : ''), fallas ? 'error' : 'success');
    recargarUsuarios();
  }
})();
