// Instalar el portal como app en el celular (se carga en el <head> de
// index.html para no perderse "beforeinstallprompt", que llega temprano).
//   Android / Chrome: el botón abre el cartel de instalación del sistema.
//   iPhone / iPad: Apple no permite abrirlo desde la página; se muestran los pasos.
// index.html#instalar abre esta ayuda directo (para mandar el link por WhatsApp).
(function(){
  'use strict';
  let pedido = null; // evento beforeinstallprompt guardado

  function instalada(){
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }
  function plataforma(){
    const ua = navigator.userAgent;
    // El iPad se presenta como Mac: se distingue por la pantalla táctil.
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return /Android/.test(ua) ? 'android' : 'otro';
  }

  const PASOS = {
    ios: ['Abrí esta página en <b>Safari</b>.',
          'Tocá <b>Compartir</b> (el cuadrado con la flecha hacia arriba). Si no lo ves, está dentro de <b>⋯</b>.',
          'Bajá y elegí <b>Agregar a inicio</b>.',
          'Tocá <b>Agregar</b>. Queda el ícono <b>Salinas</b> junto a tus otras apps.'],
    android: ['Abrí esta página en <b>Chrome</b>.',
              'Tocá el menú <b>⋮</b>, arriba a la derecha.',
              'Elegí <b>Instalar app</b> o <b>Agregar a pantalla principal</b>.',
              'Confirmá. Queda el ícono <b>Salinas</b> junto a tus otras apps.'],
    otro: ['Abrí esta página desde el celular: en <b>Chrome</b> si es Android, en <b>Safari</b> si es iPhone.',
           'Ahí tocá <b>Instalar app</b> y seguí los pasos.']
  };

  function actualizar(){
    const mostrar = !instalada() && (!!pedido || plataforma() !== 'otro');
    document.querySelectorAll('.btn-instalar').forEach(b => { b.hidden = !mostrar; });
    const directo = document.getElementById('instalar-directo');
    if (directo) directo.hidden = !pedido;
    const pasos = document.getElementById('instalar-pasos');
    if (pasos) pasos.hidden = !!pedido;
  }

  async function lanzarPedido(){
    const p = pedido;
    pedido = null; // el navegador deja usarlo una sola vez
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === 'accepted') cerrar();
    actualizar();
  }

  function abrirAyuda(){
    document.getElementById('instalar-pasos').innerHTML = PASOS[plataforma()].map(p => '<li>' + p + '</li>').join('');
    actualizar();
    document.getElementById('instalar-overlay').classList.add('show');
    document.getElementById('instalar-close').focus();
  }
  function cerrar(){
    document.getElementById('instalar-overlay').classList.remove('show');
    if (location.hash === '#instalar') history.replaceState(history.state, '', location.pathname + location.search);
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedido = e; actualizar(); });
  window.addEventListener('appinstalled', () => {
    pedido = null;
    cerrar();
    document.querySelectorAll('.btn-instalar').forEach(b => { b.hidden = true; });
    if (window.showToast) window.showToast('App instalada: buscá el ícono "Salinas"', 'success');
  });

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.btn-instalar').forEach(b =>
      b.addEventListener('click', () => pedido ? lanzarPedido() : abrirAyuda()));
    document.getElementById('instalar-directo').addEventListener('click', () => { if (pedido) lanzarPedido(); });
    document.getElementById('instalar-close').addEventListener('click', cerrar);
    const overlay = document.getElementById('instalar-overlay');
    overlay.addEventListener('click', e => { if (e.target === overlay) cerrar(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('show')) cerrar(); });
    const porLink = () => { if (location.hash === '#instalar' && !instalada()) abrirAyuda(); };
    window.addEventListener('hashchange', porLink);
    actualizar();
    porLink();
  });

  if (navigator.serviceWorker && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.error(err));
  }

  window.InstalarApp = { instalada, plataforma };
})();
