// Publicadores: ficha de un publicador (modal): documentos, uso de datos,
// estado, datos personales, exportar PDF y eliminar.

const modalPersonaOverlay = document.getElementById('modal-persona-overlay');
const modalPersonaTitulo  = document.getElementById('modal-persona-titulo');
const modalPersonaBody    = document.getElementById('modal-persona-body');

const MAX_ARCHIVO_BYTES = 8 * 1024 * 1024; // 8MB
let personaAbierta = null;

const DOC_CONFIG = {
  dpa:      { label: 'DPA',           ok: p => p.dpa,       link: p => p.linkDpa },
  usoDatos: { label: 'Uso de Datos',  ok: p => p.usoDatos,  link: p => p.linkAutorizacion }
};

function renderDocSection(tipo, p){
  const cfg = window.APP_CONFIG || {};
  const conf = DOC_CONFIG[tipo];
  const tieneDoc = conf.ok(p) && conf.link(p);

  if (!cfg.PUBLICADORES_API_URL){
    return `<div class="doc-section">
      ${window.PublicadoresApp.badge(conf.ok(p), conf.link(p))}
      <span class="doc-aviso">Para subir/borrar documentos desde acá falta configurar PUBLICADORES_API_URL en app-config.js.</span>
    </div>`;
  }

  if (soloLectura()){
    const fecha = (tipo === 'dpa' && p.fechaVenceDPA)
      ? `<span class="doc-fecha">Vence: ${window.PublicadoresApp.formatFecha(p.fechaVenceDPA)}</span>${window.PublicadoresApp.alertaDpaHtml(p.alertaDPA)}`
      : '';
    return `<div class="doc-section"><div class="doc-tiene">${window.PublicadoresApp.badge(conf.ok(p), conf.link(p))}${tieneDoc ? fecha : ''}</div></div>`;
  }

  if (tieneDoc){
    const fechaHtml = (tipo === 'dpa' && p.fechaVenceDPA)
      ? `<span class="doc-fecha">Vence: ${window.PublicadoresApp.formatFecha(p.fechaVenceDPA)}</span>${window.PublicadoresApp.alertaDpaHtml(p.alertaDPA)}`
      : '';
    return `<div class="doc-section">
      <div class="doc-tiene">
        ${window.PublicadoresApp.badge(true, conf.link(p))}
        ${fechaHtml}
        <button type="button" class="btn-borrar-doc" data-tipo="${tipo}">Borrar</button>
      </div>
    </div>`;
  }

  return `<div class="doc-section">
    <div class="dropzone" data-tipo="${tipo}" tabindex="0" role="button" aria-label="Subir documento de ${conf.label}">
      <input type="file" class="doc-file-input" data-tipo="${tipo}" accept=".pdf,image/*" hidden />
      <span>Arrastrá un archivo acá o hacé click para elegir (PDF o imagen, máx. 8MB)</span>
    </div>
  </div>`;
}

// Selector Sí / Pendiente / No autoriza del Uso de Datos (solo cambia la
// columna UsoDatos; el documento subido, si hay, no se toca).
function usoDatosValor(p){ return p.usoDatos ? 'Si' : (p.usoDatosNo ? 'No' : ''); }
function renderUsoDatosOpciones(p){
  if (soloLectura()) return '';
  const actual = usoDatosValor(p);
  const op = (valor, cls, texto) => `<button type="button" class="${cls}" data-uso-datos="${valor}" aria-pressed="${actual === valor}">${texto}</button>`;
  return `<div class="uso-datos-opciones" role="group" aria-label="Uso de Datos">
    ${op('Si', 'op-si', '✔ Sí')}${op('', 'op-pend', 'Pendiente')}${op('No', 'op-no', '✖ No autoriza')}
  </div>`;
}

function wireUsoDatosOpciones(){
  modalPersonaBody.querySelectorAll('[data-uso-datos]').forEach(btn => {
    btn.addEventListener('click', () => guardarUsoDatos(btn.getAttribute('data-uso-datos')));
  });
}

async function guardarUsoDatos(valor){
  const persona = personaAbierta;
  if (!persona || usoDatosValor(persona) === valor) return;
  const cfg = window.APP_CONFIG || {};
  if (!cfg.PUBLICADORES_API_URL){
    window.showToast('Falta configurar PUBLICADORES_API_URL en app-config.js.', 'error');
    return;
  }
  // Optimista, igual que guardarEstado: se ve al instante y si falla se deshace.
  const antes = { usoDatos: persona.usoDatos, usoDatosNo: persona.usoDatosNo };
  persona.usoDatos = valor === 'Si';
  persona.usoDatosNo = valor === 'No';
  window.PublicadoresApp.actualizarCachePublicadores(personasCache);
  reRenderTrasCambio();
  modalPersonaBody.querySelectorAll('[data-uso-datos]').forEach(b => { b.disabled = true; });

  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken({ action: 'cambiarUsoDatos', nombre: persona.nombre, valor }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al guardar el Uso de Datos');
    window.showToast('Uso de Datos: ' + (valor === 'Si' ? 'Sí' : (valor === 'No' ? 'No autoriza' : 'Pendiente')), 'success');
  } catch (err){
    console.error('guardarUsoDatos', err);
    persona.usoDatos = antes.usoDatos;
    persona.usoDatosNo = antes.usoDatosNo;
    window.PublicadoresApp.actualizarCachePublicadores(personasCache);
    reRenderTrasCambio();
    window.showToast('No se pudo guardar el Uso de Datos: ' + ((err && err.message) || err), 'error');
  } finally {
    modalPersonaBody.querySelectorAll('[data-uso-datos]').forEach(b => { b.disabled = false; });
  }
}

function renderEstadoSection(p){
  if (soloLectura()){
    const estados = (p.estado || []).filter(Boolean);
    return `<span class="v">${estados.length ? estados.map(escapeAttr).join(' · ') : '—'}</span>`;
  }
  let opciones = (window.PublicadoresApp && window.PublicadoresApp.ESTADOS_VALIDOS) || [];
  const esFemenino = p.sexo === 'Femenino';
  // Anciano, Siervo Ministerial y Bautizado (hermano bautizado) no aplican a una publicadora.
  if (esFemenino) opciones = opciones.filter(o => o !== 'Anciano' && o !== 'Siervo Ministerial' && o !== 'Bautizado');
  const actual = p.estado || [];
  const opcionesHtml = (seleccionado) => `<option value="">—</option>` +
    opciones.map(o => `<option value="${o}" ${o === seleccionado ? 'selected' : ''}>${o}</option>`).join('');
  // El segundo estado existe para combinar un rol (Anciano/Siervo Ministerial/Bautizado)
  // con una categoría (Publicador/Precursor); como ninguno de esos roles
  // aplica a una publicadora, para Femenino alcanza con un solo estado.
  const segundoSelect = esFemenino ? '' : `<select class="form-input sel-estado" data-slot="1">${opcionesHtml(actual[1] || '')}</select>`;
  return `
    <div class="estado-editar">
      <select class="form-input sel-estado" data-slot="0">${opcionesHtml(actual[0] || '')}</select>
      ${segundoSelect}
      <button type="button" class="btn-cancel" id="btn-guardar-estado">Guardar estado</button>
    </div>
  `;
}

function actividadTexto(actividad){
  if (!actividad || actividad.code === 'sin-info') return '<span class="v muted">Falta información (menos de 6 meses en Informes de predicación)</span>';
  const cls = actividad.code === 'inactivo' ? 'alerta-roja' : (actividad.code === 'irregular' ? 'alerta-amarilla' : '');
  const icono = cls ? `<span class="alerta-dpa ${cls}" style="margin-left:0;margin-right:6px;">⚠</span>` : '✅ ';
  return `<span class="v">${icono}${actividad.label}</span>`;
}

function abrirModalPersona(p){
  personaAbierta = p;
  modalPersonaTitulo.textContent = p.nombre;
  modalPersonaBody.innerHTML = `
    <div class="modal-row"><span class="l">Grupo</span><span class="v">${p.grupo || '—'}</span></div>
    <div class="modal-row"><span class="l">Sexo</span><span class="v">${p.sexo || '—'}</span></div>
    <div class="modal-row"><span class="l">Estado</span>${renderEstadoSection(p)}</div>
    <div class="modal-row"><span class="l">Actividad (Informes de predicación)</span>${actividadTexto(p.actividad)}</div>
    <div class="modal-row"><span class="l">DPA</span>${renderDocSection('dpa', p)}</div>
    <div class="modal-row"><span class="l">Uso de Datos</span><div>${!p.usoDatos && p.usoDatosNo ? window.PublicadoresApp.badgeUsoDatos(p) : renderDocSection('usoDatos', p)}${renderUsoDatosOpciones(p)}</div></div>
    <div class="modal-row"><span class="l">Datos Personales</span><span class="v">${window.PublicadoresApp.badge(p.datosPersonales, "", "Sí", "Pendiente")}${p.datosPersonalesFecha ? ` <span class="notas">${p.datosPersonalesFecha}</span>` : ''}${!p.datosPersonales && !soloLectura() ? ` <a class="badge badge-pend" href="./datos-personales.html?nombre=${encodeURIComponent(p.nombre)}" target="_blank" rel="noopener" style="text-decoration:none;">Completar formulario ↗</a>` : ''}</span></div>
    ${p.notas ? `<div class="modal-row"><span class="l">Notas</span><span class="v">${p.notas}</span></div>` : ''}
    ${muestraDatosPersonales(p) ? `<div id="datos-personales-detalle" class="dp-detalle"></div>` : ''}
    <div class="modal-row" style="border-top:1px solid var(--border);padding-top:14px;margin-top:4px;display:flex;gap:10px;flex-wrap:wrap;">
      ${window.ExportarPublicador.puedeExportar() ? `<button type="button" class="btn-primary" id="btn-exportar-pdf">📄 Exportar PDF</button>` : ''}
      ${esAdmin() ? `<button type="button" class="btn-eliminar-publicador" id="btn-eliminar-publicador">Eliminar publicador</button>` : ''}
    </div>
  `;
  wireDocSections();
  wireEstadoSection();
  wireUsoDatosOpciones();
  const btnEliminarPub = document.getElementById('btn-eliminar-publicador');
  if (btnEliminarPub) btnEliminarPub.addEventListener('click', eliminarPublicadorActual);
  const btnPdf = document.getElementById('btn-exportar-pdf');
  if (btnPdf) btnPdf.addEventListener('click', () => exportarPdfPersona(p));
  if (muestraDatosPersonales(p)) cargarDatosPersonalesDetalle(p);
  modalPersonaOverlay.classList.add('open');
}

// PDF con datos principales, historial de predicación, datos personales y
// la Autorización de Uso de Datos adjunta (exportar-publicador.js).
async function exportarPdfPersona(p){
  const btn = document.getElementById('btn-exportar-pdf');
  if (btn){ btn.disabled = true; btn.textContent = 'Generando PDF…'; }
  try {
    const r = await window.ExportarPublicador.exportar(p, {
      campos: CAMPOS_DATOS_PERSONALES,
      token: window.PublicadoresApp.tokenApi()
    });
    if (r.avisos.length) window.showToast('PDF generado, con avisos: ' + r.avisos.join(' · '), 'error');
    else window.showToast('PDF generado', 'success');
  } catch (err){
    console.error('exportarPdfPersona', err);
    window.showToast('No se pudo generar el PDF: ' + ((err && err.message) || err), 'error');
  } finally {
    const b = document.getElementById('btn-exportar-pdf');
    if (b){ b.disabled = false; b.textContent = '📄 Exportar PDF'; }
  }
}

// Botón "📄 PDF del grupo" de cada grupo en la tabla (lo dibuja renderTabla
// de app-publicadores.js si esto está definido): todas las fichas del grupo
// en un solo PDF. Pregunta antes, porque con mucha gente tarda.
let pdfGrupoEnCurso = false;
window.PublicadoresApp.alPdfGrupo = async function (grupo, personas, btn){
  if (pdfGrupoEnCurso) return;
  if (!personas.length) return;
  const seg = Math.max(5, Math.round(personas.length * 3));
  if (!confirm(`Se va a armar un PDF con las ${personas.length} fichas del grupo ${grupo}` +
    ` (historial, datos personales y Uso de Datos de cada uno).\n\nPuede tardar cerca de ${seg < 60 ? seg + ' segundos' : Math.round(seg / 60) + ' minutos'}. ¿Seguimos?`)) return;
  pdfGrupoEnCurso = true;
  const textoOriginal = btn ? btn.textContent : '';
  const progreso = (hechas, total) => { if (btn) btn.textContent = `Generando ${Math.min(hechas + 1, total)} de ${total}…`; };
  if (btn) btn.disabled = true;
  try {
    const r = await window.ExportarPublicador.exportarGrupo(personas, {
      campos: CAMPOS_DATOS_PERSONALES,
      token: window.PublicadoresApp.tokenApi(),
      grupo,
      alProgreso: progreso
    });
    if (r.avisos.length) window.showToast(`PDF del grupo ${grupo} generado (${r.incluidas} fichas), con avisos: ` + r.avisos.join(' · '), 'error');
    else window.showToast(`PDF del grupo ${grupo} generado (${r.incluidas} fichas)`, 'success');
  } catch (err){
    console.error('alPdfGrupo', err);
    window.showToast('No se pudo generar el PDF del grupo: ' + ((err && err.message) || err), 'error');
  } finally {
    pdfGrupoEnCurso = false;
    if (btn && btn.isConnected){ btn.disabled = false; btn.textContent = textoOriginal; }
  }
};

async function eliminarPublicadorActual(){
  if (personaAbierta) await eliminarPublicador(personaAbierta);
}

async function eliminarPublicador(persona){
  if (!persona) return;
  if (!confirm(`¿Eliminar a ${persona.nombre} de la planilla de Publicadores? Esto borra su fila entera (grupo, DPA, estado, etc.) y no se puede deshacer.`)) return;

  const cfg = window.APP_CONFIG || {};
  if (!cfg.PUBLICADORES_API_URL){
    window.showToast('Falta configurar PUBLICADORES_API_URL en app-config.js.', 'error');
    return;
  }

  // Optimista: desaparece de la lista y del modal ya mismo; recién después
  // se confirma en segundo plano. Si falla, se la vuelve a insertar (en su
  // posición original) y se avisa — mejor eso que dejarla "borrada" en
  // pantalla cuando en realidad no se borró en la planilla.
  const indiceOriginal = personasCache.indexOf(persona);
  personasCache = personasCache.filter(p => p !== persona);
  window.PublicadoresApp.actualizarCachePublicadores(personasCache);
  cerrarModalPersona();
  window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
  window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
  renderOrganizarGrupos();
  renderEstadisticas();

  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken({ action: 'eliminarPublicador', nombre: persona.nombre }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al eliminar');
    window.showToast(`${persona.nombre} eliminado`, 'success');
  } catch (err){
    console.error('eliminarPublicador', err);
    personasCache.splice(Math.min(indiceOriginal, personasCache.length), 0, persona);
    window.PublicadoresApp.actualizarCachePublicadores(personasCache);
    window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
    window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
    renderOrganizarGrupos();
    renderEstadisticas();
    window.showToast(`No se pudo eliminar a ${persona.nombre}: ` + ((err && err.message) || err), 'error');
  }
}

function wireEstadoSection(){
  const btn = document.getElementById('btn-guardar-estado');
  if (btn) btn.addEventListener('click', guardarEstado);

  const incompatibles = (window.PublicadoresApp && window.PublicadoresApp.ESTADO_INCOMPATIBLES) || {};
  const selects = [...modalPersonaBody.querySelectorAll('.sel-estado')];
  if (selects.length !== 2) return;

  // Deshabilita en cada select las opciones que no pueden combinarse con lo
  // que está elegido en el OTRO select (Anciano/Siervo Ministerial
  // excluyentes entre sí, Publicador no combina con precursores ni con "No
  // Bautizado", y "Publicador No Bautizado" no combina con nada más).
  function actualizarRestricciones(){
    selects.forEach((sel, i) => {
      const otro = selects[1 - i];
      const bloqueadas = incompatibles[otro.value] || [];
      [...sel.options].forEach(opt => {
        if (!opt.value) return; // "—" siempre disponible
        opt.disabled = bloqueadas.includes(opt.value) || opt.value === otro.value;
      });
    });
  }

  selects.forEach((sel, i) => {
    sel.addEventListener('change', () => {
      const otro = selects[1 - i];
      const bloqueadas = incompatibles[sel.value] || [];
      if (otro.value && bloqueadas.includes(otro.value)) otro.value = '';
      actualizarRestricciones();
    });
  });

  actualizarRestricciones();
}

async function guardarEstado(){
  const persona = personaAbierta;
  if (!persona) return;
  const cfg = window.APP_CONFIG || {};
  if (!cfg.PUBLICADORES_API_URL){
    window.showToast('Falta configurar PUBLICADORES_API_URL en app-config.js.', 'error');
    return;
  }

  const seleccionados = [...modalPersonaBody.querySelectorAll('.sel-estado')].map(s => s.value).filter(Boolean);
  const estados = [...new Set(seleccionados)]; // por si eligieron el mismo en los dos selects
  const estadoAnterior = persona.estado;

  // Actualización optimista: se aplica YA en memoria + caché + UI (se ve al
  // instante, sin esperar la ida y vuelta al Apps Script, que puede tardar
  // un par de segundos) y recién después se confirma en segundo plano. Si el
  // guardado falla, se deshace el cambio y se avisa con un toast — antes,
  // un error acá (red, JSON inválido, lo que sea) podía quedar sin mostrarse
  // porque pasaba después de que el modal ya se había vuelto a dibujar con
  // otro botón "Guardar estado" (el de la corrida anterior, ya desconectado
  // del DOM).
  persona.estado = estados;
  window.PublicadoresApp.actualizarCachePublicadores(personasCache);
  reRenderTrasCambio();

  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken({ action: 'cambiarEstado', nombre: persona.nombre, estados }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al guardar el estado');
    window.showToast('Estado actualizado', 'success');
  } catch (err){
    console.error('guardarEstado', err);
    persona.estado = estadoAnterior;
    window.PublicadoresApp.actualizarCachePublicadores(personasCache);
    reRenderTrasCambio();
    window.showToast('No se pudo guardar el estado: ' + ((err && err.message) || err), 'error');
  }
}

const CAMPOS_DATOS_PERSONALES = [
  { campo: 'nombreLegal', label: 'Nombre y apellidos completos', tipo: 'text' },
  { campo: 'correo', label: 'Correo electronico', tipo: 'email' },
  { campo: 'direccion', label: 'Dirección', tipo: 'text' },
  { campo: 'telefonoFijo', label: 'Teléfono fijo', tipo: 'text' },
  { campo: 'telefonoCelular', label: 'Teléfono celular', tipo: 'text' },
  { campo: 'otroTelefono', label: 'Otro teléfono', tipo: 'text' },
  { campo: 'fechaNacimiento', label: 'Fecha de nacimiento', tipo: 'text' },
  { campo: 'fechaBautismo', label: 'Fecha de bautismo', tipo: 'text' },
  { campo: 'cabezaFamilia', label: 'Cabeza de familia', tipo: 'text' },
  { campo: 'datoAdicional', label: 'Dato adicional', tipo: 'text' },
  { campo: 'mutualista', label: 'Mutualista', tipo: 'text' },
  { campo: 'emergenciaMovil', label: '¿Emergencia móvil?', tipo: 'radio' },
  { campo: 'nombreEmergenciaMovil', label: 'Emergencia móvil (nombre / socio)', tipo: 'text' },
  { campo: 'servicioAcompanante', label: '¿Servicio de acompañante?', tipo: 'radio' },
  { campo: 'medicacionRegular', label: 'Medicación regular', tipo: 'text' },
  { campo: 'tieneDPAVigente', label: 'Tiene DPA vigente', tipo: 'radio' },
  { campo: 'otrosDatosSalud', label: 'Otros datos de salud', tipo: 'text' },
  { campo: 'nombreFamiliar', label: 'Familiar de contacto', tipo: 'text' },
  { campo: 'relacionFamiliar', label: 'Relación con el familiar', tipo: 'text' },
  { campo: 'telefonoFamiliar', label: 'Teléfono del familiar', tipo: 'text' }
];

// También si la persona todavía no envió el formulario ("Pendiente"): puede
// haber datos cargados de TSWins, y así se completan desde acá. Quien no
// autorizó el Uso de Datos no, salvo que ya los hubiera enviado.
function muestraDatosPersonales(p){
  return !!p.datosPersonales || !p.usoDatosNo;
}

function leerDatosPersonalesDetalle(cont){
  const valores = {};
  cont.querySelectorAll('.dp-input').forEach(inp => { valores[inp.dataset.campo] = inp.value.trim(); });
  CAMPOS_DATOS_PERSONALES.filter(f => f.tipo === 'radio').forEach(f => {
    const checked = cont.querySelector(`input[name="dp-${f.campo}"]:checked`);
    valores[f.campo] = checked ? checked.value : '';
  });
  return valores;
}
// Valores al abrir la ficha: se guardan solo los que se cambiaron.
let datosPersonalesIniciales = {};

function inputDatosPersonalesHtml(campo, label, tipo, valor){
  if (tipo === 'radio'){
    const opts = ['Si', 'No'].map(v => `
      <label class="radio-opt-dp ${valor === v ? 'selected' : ''}">
        <input type="radio" name="dp-${campo}" value="${v}" ${valor === v ? 'checked' : ''}>${v === 'Si' ? 'Sí' : 'No'}
      </label>`).join('');
    return `<div class="modal-row"><span class="l">${label}</span><div class="radio-group-dp">${opts}</div></div>`;
  }
  return `<div class="modal-row"><span class="l">${label}</span><input class="form-input dp-input" data-campo="${campo}" type="${tipo}" value="${escapeAttr(valor)}" style="margin:0;"></div>`;
}

async function cargarDatosPersonalesDetalle(p){
  const cont = document.getElementById('datos-personales-detalle');
  const cfg = window.APP_CONFIG || {};
  if (!cont || !cfg.PUBLICADORES_API_URL) return;

  cont.innerHTML = `<div class="cargando-inline"><span class="spinner-sm"></span> Cargando datos personales…</div>`;
  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL + '?action=datosPersonales&nombre=' + encodeURIComponent(p.nombre) + '&token=' + encodeURIComponent(window.PublicadoresApp.tokenApi()) + '&t=' + Date.now(), { cache: 'no-store' });
    const data = await res.json();
    if (!data || data.status !== 'ok') throw new Error(data && data.message || 'Error al cargar');
    const datos = data.datos || {};

    if (soloLectura()){
      cont.innerHTML = `
        <h3 style="font-size:14px; margin:18px 0 10px; color:#93c5fd;">Datos personales</h3>
        ${CAMPOS_DATOS_PERSONALES.map(f => `<div class="modal-row"><span class="l">${f.label}</span><span class="v">${
          datos[f.campo] ? escapeAttr(f.tipo === 'radio' ? (datos[f.campo] === 'Si' ? 'Sí' : datos[f.campo]) : datos[f.campo]).replace(/</g, '&lt;') : '—'}</span></div>`).join('')}`;
      return;
    }
    cont.innerHTML = `
      <h3 style="font-size:14px; margin:18px 0 10px; color:#93c5fd;">Datos personales</h3>
      ${CAMPOS_DATOS_PERSONALES.map(f => inputDatosPersonalesHtml(f.campo, f.label, f.tipo, datos[f.campo])).join('')}
      <button type="button" class="btn-primary" id="btn-guardar-dp" style="margin-top:6px; width:100%;">Guardar cambios</button>
    `;

    cont.querySelectorAll('.radio-opt-dp').forEach(opt => {
      opt.addEventListener('click', () => {
        opt.closest('.radio-group-dp').querySelectorAll('.radio-opt-dp').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        opt.querySelector('input').checked = true;
      });
    });

    datosPersonalesIniciales = leerDatosPersonalesDetalle(cont);
    document.getElementById('btn-guardar-dp').addEventListener('click', () => guardarDatosPersonalesDetalle(p));
  } catch (err){
    console.error(err);
    cont.innerHTML = `<p class="muted">No se pudieron cargar los datos personales.</p>`;
  }
}

async function guardarDatosPersonalesDetalle(p){
  const cfg = window.APP_CONFIG || {};
  const cont = document.getElementById('datos-personales-detalle');
  const btn = document.getElementById('btn-guardar-dp');
  if (!cont || !btn) return;

  const actuales = leerDatosPersonalesDetalle(cont);
  const cambiados = Object.keys(actuales).filter(c => actuales[c] !== datosPersonalesIniciales[c]);
  if (!cambiados.length){
    window.showToast('No hay cambios para guardar', 'info');
    return;
  }
  btn.disabled = true;

  const payload = { action: 'actualizarDatosPersonalesAdmin', nombre: p.nombre };
  cambiados.forEach(c => { payload[c] = actuales[c]; });

  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken(payload))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al guardar');

    // El backend también actualiza DatosPersonales="Si" y la fecha en la
    // planilla al editar (marcarDatosPersonalesEnPublicadores_) — se refleja
    // acá mismo para que la fecha mostrada no quede vieja hasta el próximo
    // refresco, y para que la caché (y otras pestañas, vía
    // suscribirseACambiosDeCache) se enteren.
    datosPersonalesIniciales = actuales;
    p.datosPersonales = true;
    p.datosPersonalesFecha = window.PublicadoresApp.formatFecha(new Date());
    window.showToast('Datos personales actualizados', 'success');
    reRenderTrasCambio();
  } catch (err){
    console.error(err);
    window.showToast('No se pudo guardar: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

function cerrarModalPersona(){
  modalPersonaOverlay.classList.remove('open');
  personaAbierta = null;
}

function wireDocSections(){
  modalPersonaBody.querySelectorAll('.dropzone').forEach(zone => {
    const tipo = zone.dataset.tipo;
    const input = zone.querySelector('.doc-file-input');

    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', () => {
      if (input.files && input.files[0]) manejarArchivo(tipo, input.files[0]);
    });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) manejarArchivo(tipo, file);
    });
  });

  modalPersonaBody.querySelectorAll('.btn-borrar-doc').forEach(btn => {
    btn.addEventListener('click', () => borrarDocumento(btn.dataset.tipo));
  });
}

function manejarArchivo(tipo, file){
  if (file.size > MAX_ARCHIVO_BYTES){
    window.showToast('El archivo supera el máximo de 8MB', 'error');
    return;
  }
  subirDocumento(tipo, file);
}

function fileToBase64(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',').pop());
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function subirDocumento(tipo, file){
  const persona = personaAbierta;
  if (!persona) return;
  const cfg = window.APP_CONFIG || {};
  const zone = modalPersonaBody.querySelector(`.dropzone[data-tipo="${tipo}"]`);
  if (zone) zone.classList.add('subiendo');

  try {
    const fileBase64 = await fileToBase64(file);
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken({ action: 'subirDocumento', nombre: persona.nombre, tipo, fileName: file.name, mimeType: file.type, fileBase64 }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al subir el documento');

    if (tipo === 'dpa'){
      persona.dpa = true; persona.linkDpa = data.link;
      if (data.fechaVenceDPA) {
        const [dd, mm, yyyy] = data.fechaVenceDPA.split('/').map(Number);
        persona.fechaVenceDPA = new Date(yyyy, mm - 1, dd);
        persona.alertaDPA = window.PublicadoresApp.calcularAlertaDPA(persona.fechaVenceDPA);
      }
    } else {
      persona.usoDatos = true; persona.linkAutorizacion = data.link;
    }
    window.showToast('Documento subido', 'success');
    reRenderTrasCambio();
  } catch (err){
    console.error(err);
    window.showToast('No se pudo subir el documento: ' + err.message, 'error');
  } finally {
    if (zone) zone.classList.remove('subiendo');
  }
}

async function borrarDocumento(tipo){
  const persona = personaAbierta;
  if (!persona) return;
  if (!confirm(`¿Borrar el documento de ${DOC_CONFIG[tipo].label} de ${persona.nombre}? Queda en estado Pendiente.`)) return;

  const cfg = window.APP_CONFIG || {};
  try {
    const res = await fetch(cfg.PUBLICADORES_API_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(conToken({ action: 'borrarDocumento', nombre: persona.nombre, tipo }))
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Error al borrar el documento');

    if (tipo === 'dpa'){
      persona.dpa = false; persona.linkDpa = ''; persona.fechaVenceDPA = null; persona.alertaDPA = { nivel: null, mensaje: '' };
    } else {
      persona.usoDatos = false; persona.linkAutorizacion = '';
    }
    window.showToast('Documento borrado', 'success');
    reRenderTrasCambio();
  } catch (err){
    console.error(err);
    window.showToast('No se pudo borrar el documento: ' + err.message, 'error');
  }
}

function reRenderTrasCambio(){
  // El cambio ya está aplicado sobre el objeto en personasCache (dpa, estado,
  // etc.) — se guarda en la caché de localStorage acá mismo, sin red, para
  // que la próxima navegación entre vistas no muestre el dato viejo.
  window.PublicadoresApp.actualizarCachePublicadores(personasCache);
  window.PublicadoresApp.renderResumen(document.getElementById('resumen'), personasCache);
  window.PublicadoresApp.renderTabla(document.getElementById('tablas'), personasCache, document.getElementById('buscador').value, abrirModalPersona);
  renderEstadisticas();
  if (personaAbierta) abrirModalPersona(personaAbierta);
}

// --- Alta de publicador ---

document.getElementById('modal-persona-close').addEventListener('click', cerrarModalPersona);
modalPersonaOverlay.addEventListener('click', (e) => { if (e.target === modalPersonaOverlay) cerrarModalPersona(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalPersonaOverlay.classList.contains('open')) cerrarModalPersona();
});
