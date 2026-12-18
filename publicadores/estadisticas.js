// Publicadores: vista "Estadísticas" (publicadores.html?vista=estadisticas).

// --- Estadísticas ---
let chartEstadosInstance = null;
let chartGruposInstance = null;

function renderEstadisticas(){
  const cont = document.getElementById('stats-contenido');
  if (!cont) return;

  if (!personasCache.length){
    cont.innerHTML = `<p class="muted">Todavía no hay publicadores cargados.</p>`;
    return;
  }

  // Los inactivos en la predicación dejan de contarse como publicadores: se
  // excluyen de todos los totales, gráficos y listados (solo se muestran en
  // "Actividad en la predicación").
  const personasStats = window.PublicadoresApp.sinInactivos(personasCache);
  const total = personasStats.length;
  const pct = (n) => total ? Math.round((n / total) * 100) : 0;

  // Anciano / Siervo Ministerial son un nombramiento en paralelo, no una
  // categoría de publicador (se cuentan aparte, countsRol) — esto sigue
  // viniendo del campo "Estado" que carga el admin a mano en el modal.
  const ROLES_PARALELOS = ['Anciano', 'Siervo Ministerial', 'Bautizado'];
  const countsRol = {};
  ROLES_PARALELOS.forEach(r => { countsRol[r] = personasStats.filter(p => p.estado && p.estado.includes(r)).length; });

  // La categoría de publicador sale del campo "Estado" de la pestaña
  // "publicadores" (lo que carga el admin a mano) — volvió acá porque la
  // mayoría todavía no envió ningún informe mensual, así que basarla en
  // situacionInforme (pestaña "Respuestas") dejaba a casi todos como "Sin
  // informe reciente" en vez de mostrar su categoría real.
  const ESTADOS = (window.PublicadoresApp && window.PublicadoresApp.ESTADOS_VALIDOS) || [];
  const CATEGORIAS = ESTADOS.filter(e => !ROLES_PARALELOS.includes(e));
  const CATEGORIAS_ESPECIFICAS = ['Precursor Especial', 'Precursor Regular', 'Precursor Auxiliar', 'Publicador No Bautizado'];

  function categoriaDePersona(p){
    const estado = p.estado || [];
    const especifica = CATEGORIAS_ESPECIFICAS.find(c => estado.includes(c));
    if (especifica) return especifica;
    if (estado.includes('Publicador')) return 'Publicador';
    if (estado.includes('Anciano') || estado.includes('Siervo Ministerial') || estado.includes('Bautizado')) return 'Publicador';
    return null;
  }

  const countsCategoria = {};
  CATEGORIAS.forEach(c => { countsCategoria[c] = 0; });
  let sinCategoria = 0;
  personasStats.forEach(p => {
    const cat = categoriaDePersona(p);
    if (cat && countsCategoria.hasOwnProperty(cat)) countsCategoria[cat]++; else sinCategoria++;
  });

  const countsGrupo = new Map();
  personasStats.forEach(p => {
    const g = p.grupo || 'Sin grupo';
    countsGrupo.set(g, (countsGrupo.get(g) || 0) + 1);
  });
  const gruposOrdenados = Array.from(countsGrupo.keys()).sort((a, b) => {
    const na = parseInt(a, 10), nb = parseInt(b, 10);
    if (isFinite(na) && isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b), 'es');
  });

  const dpaOk = personasStats.filter(p => p.dpa).length;
  // "No autoriza" cuenta como resuelto: ya se notificó la decisión.
  const usoDatosOk = personasStats.filter(p => p.usoDatos || p.usoDatosNo).length;
  const datosPersonalesOk = personasStats.filter(p => p.datosPersonales).length;
  const dpaAlertaAmarilla = personasStats.filter(p => p.alertaDPA && p.alertaDPA.nivel === 'amarilla').length;
  const dpaAlertaRoja = personasStats.filter(p => p.alertaDPA && p.alertaDPA.nivel === 'roja').length;

  // Activo/Irregular/Inactivo: ya se calcula por persona (p.actividad, ver
  // cargarEstadoActividad en app-publicadores.js, con datos de Informes de
  // predicación / la misma familia de hojas que "Respuestas"/"Historico"/
  // "Cache") — acá solo se suman para mostrar el total.
  const actividadCounts = { activo: 0, irregular: 0, inactivo: 0, 'sin-info': 0 };
  personasCache.forEach(p => {
    const code = (p.actividad && p.actividad.code) || 'sin-info';
    actividadCounts[code] = (actividadCounts[code] || 0) + 1;
  });

  // Listados de "requieren atención", uno por tema: DPA (sin DPA o
  // vencido), DPA por vencer, Uso de Datos pendiente y Datos Personales
  // pendiente. Una persona puede aparecer en más de uno. Cada listado muestra
  // hasta LIMITE_LISTA nombres; si hay más, el resto queda contraído detrás
  // de un botón "Ver todos".
  const LIMITE_LISTA = 5;
  const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  const listaDpa = personasStats.filter(p => !p.dpa || (p.alertaDPA && p.alertaDPA.nivel === 'roja')).sort(porNombre);
  const listaDpaPorVencer = personasStats.filter(p => p.dpa && p.alertaDPA && p.alertaDPA.nivel === 'amarilla').sort(porNombre);
  // "No autoriza" no cuenta como pendiente: ya se notificó la decisión.
  const listaUsoDatos = personasStats.filter(p => !p.usoDatos && !p.usoDatosNo).sort(porNombre);
  const listaDatosPersonales = personasStats.filter(p => !p.datosPersonales).sort(porNombre);
  // Irregulares con 5 meses seguidos sin participar: si el mes siguiente
  // tampoco participan, pasan a Inactivo.
  const listaProximosInactivos = personasStats.filter(p => p.actividad && p.actividad.proximoInactivo).sort(porNombre);

  function renderItemAlerta(p, nivel, razon){
    return `
      <div class="alerta-lista-item ${nivel}" data-nombre="${escapeAttr(p.nombre)}" tabindex="0" role="button">
        <span class="nombre">${p.nombre}${p.grupo ? ` <span class="muted" style="font-weight:400;">· Grupo ${p.grupo}</span>` : ''}</span>
        <span class="razones">${razon}</span>
      </div>
    `;
  }

  function renderListaAlerta(titulo, nivel, lista, razon){
    const items = lista.map(p => renderItemAlerta(p, nivel, typeof razon === 'function' ? razon(p) : razon));
    const visibles = items.slice(0, LIMITE_LISTA).join('');
    const resto = items.slice(LIMITE_LISTA).join('');
    return `
      <div class="alerta-lista-titulo"><span class="alerta-dpa alerta-${nivel}" style="margin-left:0;">⚠</span> ${titulo} (${lista.length})</div>
      ${lista.length
        ? `<div class="alerta-lista">${visibles}</div>${resto
            ? `<div class="alerta-lista alerta-lista-resto" hidden>${resto}</div>
               <button type="button" class="alerta-ver-todos" aria-expanded="false" data-mas="${lista.length - LIMITE_LISTA}">Ver todos (${lista.length - LIMITE_LISTA} más)</button>`
            : ''}`
        : `<p class="alerta-lista-vacio">✅ Nadie en esta situación.</p>`}
    `;
  }

  const htmlAlertas = `
    <div class="stats-box">
      <h3>Publicadores que requieren atención</h3>
      ${listaProximosInactivos.length ? renderListaAlerta('Pasan a inactivos el mes que viene si no participan', 'roja', listaProximosInactivos,
          p => `5 meses seguidos sin participar · falta ${window.PublicadoresApp.nombreMes(p.actividad.mesSiguiente)}`) : ''}
      ${renderListaAlerta('Sin DPA / DPA vencido', 'roja', listaDpa, p => p.dpa ? 'DPA vencido' : 'DPA pendiente')}
      ${renderListaAlerta('DPA por vencer pronto', 'amarilla', listaDpaPorVencer, 'DPA por vencer')}
      ${renderListaAlerta('Uso de Datos pendiente', 'roja', listaUsoDatos, 'Uso de Datos pendiente')}
      ${renderListaAlerta('Datos Personales pendiente', 'roja', listaDatosPersonales, 'Datos Personales pendiente')}
    </div>
  `;

  cont.innerHTML = `
    <div class="stats-cards">
      ${ROLES_PARALELOS.map(r => `<div class="stats-card"><span class="n">${countsRol[r]}</span><span class="l">${r}</span></div>`).join('')}
    </div>

    <div class="stats-cards">
      <div class="stats-card"><span class="n">${total}</span><span class="l">Total publicadores</span></div>
      ${CATEGORIAS.map(c => `<div class="stats-card"><span class="n">${countsCategoria[c]}</span><span class="l">${c}</span></div>`).join('')}
      <div class="stats-card"><span class="n">${sinCategoria}</span><span class="l">Sin categoría asignada</span></div>
    </div>

    <div class="stats-grid">
      <div class="stats-box">
        <h3>Personas por categoría de publicador</h3>
        <canvas id="chart-estados" height="220"></canvas>
      </div>
      <div class="stats-box">
        <h3>Publicadores por grupo</h3>
        <canvas id="chart-grupos" height="220"></canvas>
      </div>
    </div>

    <div class="stats-box">
      <h3>Documentación al día</h3>
      <div class="stats-progreso">
        <div>
          <span class="stats-progreso-label">DPA — ${dpaOk}/${total} (${pct(dpaOk)}%)</span>
          <div class="stats-barra"><div class="stats-barra-fill" style="width:${pct(dpaOk)}%"></div></div>
        </div>
        <div>
          <span class="stats-progreso-label">Uso de Datos — ${usoDatosOk}/${total} (${pct(usoDatosOk)}%)</span>
          <div class="stats-barra"><div class="stats-barra-fill" style="width:${pct(usoDatosOk)}%"></div></div>
        </div>
        <div>
          <span class="stats-progreso-label">Datos Personales — ${datosPersonalesOk}/${total} (${pct(datosPersonalesOk)}%)</span>
          <div class="stats-barra"><div class="stats-barra-fill" style="width:${pct(datosPersonalesOk)}%"></div></div>
        </div>
      </div>
      ${(dpaAlertaAmarilla + dpaAlertaRoja) > 0 ? `
        <p class="stats-alerta">
          ⚠️ ${dpaAlertaRoja ? `<b>${dpaAlertaRoja}</b> con DPA vencido o por vencer en menos de 30 días` : ''}
          ${dpaAlertaRoja && dpaAlertaAmarilla ? ' · ' : ''}
          ${dpaAlertaAmarilla ? `<b>${dpaAlertaAmarilla}</b> con DPA que vence en menos de 3 meses` : ''}
        </p>` : ''}
    </div>

    <div class="stats-box">
      <h3>Actividad en la predicación</h3>
      <div class="stats-cards">
        <div class="stats-card"><span class="n" style="color:#4ade80;">${actividadCounts.activo}</span><span class="l">Activo</span></div>
        <div class="stats-card"><span class="n" style="color:#facc15;">${actividadCounts.irregular}</span><span class="l">Irregular</span></div>
        <div class="stats-card"><span class="n" style="color:#f87171;">${actividadCounts.inactivo}</span><span class="l">Inactivo (no cuentan como publicadores)</span></div>
        <div class="stats-card"><span class="n">${actividadCounts['sin-info']}</span><span class="l">Falta información</span></div>
      </div>
      <p class="stats-alerta" style="margin-top:8px; padding-top:0; border-top:none;">Según Informes de predicación.</p>
    </div>

    ${htmlAlertas}
  `;

  cont.querySelectorAll('.alerta-ver-todos').forEach(btn => {
    btn.addEventListener('click', () => {
      const resto = btn.previousElementSibling;
      const abierto = btn.getAttribute('aria-expanded') === 'true';
      resto.hidden = abierto;
      btn.setAttribute('aria-expanded', String(!abierto));
      btn.textContent = abierto ? `Ver todos (${btn.dataset.mas} más)` : 'Mostrar menos';
    });
  });

  cont.querySelectorAll('.alerta-lista-item').forEach(item => {
    const persona = personasCache.find(p => p.nombre === item.dataset.nombre);
    if (!persona) return;
    const abrir = () => abrirModalPersona(persona);
    item.addEventListener('click', abrir);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  });

  if (typeof Chart === 'undefined') return; // CDN de Chart.js no cargó (sin internet, bloqueado, etc.)

  const colorTexto = '#94a3b8';
  const colorGrid = 'rgba(255,255,255,0.08)';

  if (chartEstadosInstance) chartEstadosInstance.destroy();
  chartEstadosInstance = new Chart(document.getElementById('chart-estados'), {
    type: 'bar',
    data: {
      labels: CATEGORIAS,
      datasets: [{ data: CATEGORIAS.map(c => countsCategoria[c]), backgroundColor: '#2563eb', borderRadius: 4 }]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: colorTexto, font: { size: 10 } }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: colorTexto, precision: 0 }, grid: { color: colorGrid } }
      }
    }
  });

  if (chartGruposInstance) chartGruposInstance.destroy();
  chartGruposInstance = new Chart(document.getElementById('chart-grupos'), {
    type: 'bar',
    data: {
      labels: gruposOrdenados.map(g => 'Grupo ' + g),
      datasets: [{ data: gruposOrdenados.map(g => countsGrupo.get(g)), backgroundColor: '#16a34a', borderRadius: 4 }]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: colorTexto }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: colorTexto, precision: 0 }, grid: { color: colorGrid } }
      }
    }
  });
}
