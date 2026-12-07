// Publicadores: lo compartido por todas las vistas (token, avisos, roles,
// barra de sesión). Se carga primero.

// Cada pedido a PUBLICADORES_API_URL lleva el token firmado del login: el
// Apps Script de Publicadores rechaza los que no lo traen (ver
// verificarSesion_ en google-apps-script-publicadores.js).
function conToken(payload){
  return Object.assign({}, payload, { token: window.PublicadoresApp.tokenApi() });
}
(function(){
  const stack = document.getElementById('toast-stack');
  window.showToast = function(msg, type){
    if (!msg) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s ease'; }, 2600);
    setTimeout(() => { el.remove(); }, 2900);
  };
})();

// El login se hace desde el portal (index.html); esta página solo lee la
// sesión compartida (cookie) para decidir qué mostrar, y permite cerrarla.
const ROLES_PERMITIDOS = ['admin', 'capitan', 'territorios'];

// Solo el admin ve y edita todos los grupos. El capitán recibe del servidor
// solo su grupo (el que le corresponde por su nombre en la lista) y puede
// editar a esa gente y sacarla del grupo; mover a otro grupo, asignar
// pendientes, agregar y eliminar son del admin. El servidor lo exige igual.
function esAdmin(){
  return String((window.AuthApp && AuthApp.getRole && AuthApp.getRole()) || '').trim().toLowerCase() === 'admin';
}
// "territorios" ve a la gente de su grupo (Ver estado y la ficha, con su
// PDF) pero no cambia nada: sin botones de edición. El servidor tampoco se
// lo permite.
function soloLectura(){
  return String((window.AuthApp && AuthApp.getRole && AuthApp.getRole()) || '').trim().toLowerCase() === 'territorios';
}
// Vistas a las que entra "territorios" (la de por defecto es "Ver estado").
const VISTAS_SOLO_LECTURA = [null, 'estado'];
let personasCache = [];
const gruposColapsadosOrganizar = new Set();

document.getElementById('btnLogout').addEventListener('click', () => {
  if (window.AuthApp && typeof window.AuthApp.logout === "function"){
    window.AuthApp.logout();
  }
  refrescarVista();
});

function actualizarAuthBar(){
  const logged = !!(window.AuthApp && AuthApp.isLogged && AuthApp.isLogged());
  const role   = (window.AuthApp && AuthApp.getRole && AuthApp.getRole()) || '';
  const user   = (window.AuthApp && AuthApp.getUsername && AuthApp.getUsername()) || '';

  const authInfo = document.getElementById('auth-info');
  const btnOut   = document.getElementById('btnLogout');
  if (logged){
    authInfo.classList.remove('auth-hidden');
    authInfo.textContent = user + ' (' + role + ')';
    btnOut.classList.remove('auth-hidden');
  } else {
    authInfo.classList.add('auth-hidden');
    btnOut.classList.add('auth-hidden');
  }
  return { logged, role };
}

function escapeAttr(s){
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
