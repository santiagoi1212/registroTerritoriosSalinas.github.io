# Cómo está armado el sistema

Portal de la congregación Salinas: territorios, publicadores, informes de
predicación, traslado y votaciones. Es un **sitio estático** publicado con
GitHub Pages: HTML, CSS y JavaScript sin frameworks ni compilación. Los datos
viven en **planillas de Google** y se leen y escriben a través de varios
**Google Apps Script** publicados como aplicación web.

```
Navegador (GitHub Pages)                 Google
───────────────────────                  ──────────────────────────────────────
index.html  (portal + login)  ──────►  Apps Script de Auth ──► planilla de usuarios
  └─ iframes con cada sección

publicadores.html  ─┐
datos-personales   ─┼────────────────►  Apps Script de Publicadores ──► planilla
informes/ (envío)  ─┘                    (google-apps-script-publicadores.js)   "Portal Salinas - Publicadores"
                                                                                (pestañas Publicadores,
publicadores.html  ─┐                                                            Respuestas, DatosPersonales)
informes-predicacion/*  ─┴──────────►  Apps Script de Informes ──► misma planilla
                                         (informes-predicacion/apps-script/Code.gs)   (pestañas Cache, Historico)

mapa.html, territoriosSalinas.html ──►  Apps Script de Territorios
traslado.html, transporte.html  ─────►  Apps Script de Traslado
votacion-*/  ────────────────────────►  Apps Script de Votaciones
```

Todas las URLs están en [`app-config.js`](../app-config.js). Ese archivo es
**público** (el repositorio y el sitio lo son): cualquier URL que esté ahí la
puede usar cualquiera.

## Secciones del portal

| Sección | Archivo | Quién la ve | Lee de |
|---|---|---|---|
| Mapa de territorios | `mapa.html` | todos | Territorios |
| Publicadores (estado de documentos) | `publicadores.html` | admin, capitán, territorios (solo ver) | Publicadores + Informes |
| Organizar grupos | `publicadores.html?vista=grupos` | admin, capitán | Publicadores + Informes |
| Usuarios | `publicadores.html?vista=usuarios` | admin | Auth |
| Registro de cambios | `publicadores.html?vista=cambios` | admin | Publicadores y Territorios (pestaña Cambios de cada planilla) |
| Estadísticas (se ve en el Inicio) | `publicadores.html?vista=estadisticas` | admin, capitán | Publicadores + Informes |
| Datos personales | `datos-personales.html` | todos, también sin sesión | Publicadores |
| Informes de predicación | `informes-predicacion/index.html` | admin, capitán | Informes |
| Por grupo | `informes-predicacion/grupo.html` | todos | Informes |
| Inactivos e irregulares | `informes-predicacion/inactivos.html` | admin, capitán, territorios | Informes |
| Informes faltantes (WhatsApp) | `informes-predicacion/faltantes.html` | admin, capitán, territorios | Informes + Publicadores (celulares) |
| Enviar informe | `informes/index.html` | todos | Publicadores |
| Transporte (anotarse, emparejar) | `traslado.html` (`transporte.html` redirige ahí) | todos, sin sesión | Traslado |

El menú de `index.html` y `app-auth.js` ocultan secciones según el rol, pero
eso es solo **en el navegador**. Lo que de verdad frena es el backend.

### Roles

| Rol | Qué ve |
|---|---|
| `admin` | Todo, de todos los grupos |
| `capitan` | Las secciones de administración, pero **solo de su grupo**: Publicadores, Organizar grupos (puede sacar a alguien del grupo; mover, asignar, agregar y eliminar son del admin), Estadísticas, Informes, Inactivos y datos personales de su grupo |
| `publicador` | Las secciones sin candado: Mapa, sus propios datos personales, Informes por grupo (solo el suyo), Informe de predicación |
| `territorios` | Lo mismo que un publicador (su grupo en Informes por grupo, sus datos personales, el informe), el **Mapa de Territorios completo** (ve los territorios y registra manzanas; borrar y asignar personales siguen siendo del admin) y, **de su grupo**: Publicadores **solo para ver** (ficha, datos personales y PDF, sin botones de edición; el servidor tampoco lo deja editar), Inactivos e irregulares e Informes faltantes. No entra a Organizar grupos, Estadísticas ni Informes de predicación. |

**El grupo de cada uno** es el que tiene cargado su cuenta (columna
*Grupo* en Administradores; viaja firmado en el token). Si está vacío, se
busca el nombre y apellido de la cuenta en la lista de Publicadores, sin
importar mayúsculas, tildes ni orden de las palabras, y se toma ese grupo.
Si tampoco aparece, no ve a nadie y la pantalla lo avisa. Cambiar el grupo
de una cuenta vale desde su próximo inicio de sesión. Lo
filtran **los servidores** (Publicadores en `publicadoresDetalle`, datos
personales y cada edición; Informes en `?action=cache`), así que no alcanza
con tocar el navegador. Las cachés del navegador son una por usuario.

El rol se pone en *Administradores* (`publicadores.html?vista=usuarios`).
Para un rol que vea SOLO algunas secciones: agregarlo a `ACCESOS_POR_ROL` en
`index.html` y, si no debe ver nada de Publicadores ni de Informes, a
`ROLES_SIN_PUBLICADORES` (`google-apps-script-publicadores.js`) y
`ROLES_SIN_INFORMES` (`informes-predicacion/apps-script/Code.gs`).

## Sesión y permisos en los backends

- **Auth** (`google-apps-script-auth.js`): el login va por `POST` (la
  contraseña no viaja en la URL) y devuelve `token` (vive
  en la caché de ese script; se usa para el registro de accesos) y
  `apiToken`, un token **firmado con HMAC-SHA256** con usuario, rol y
  vencimiento (12 h), usando la propiedad del script `TOKEN_SECRET`.
- **Publicadores** (`google-apps-script-publicadores.js`): verifica el
  `apiToken` con el mismo `TOKEN_SECRET` (`verificarSesion_`) en cada
  `doPost` y en `?action=datosPersonales` / `?action=publicadoresDetalle`, y
  rechaza si falta, venció, la firma no coincide o el rol no alcanza (tabla
  de permisos en [MEJORAS.md](MEJORAS.md#s1-el-backend-de-publicadores-pide-sesión--hecho)).
  Quedan abiertos, a propósito, el envío de informes y la lista
  `?action=publicadores`, porque el formulario de informes se usa sin login
  (`INFORME_REQUIERE_SESION` los cierra).
- En el sitio, `AuthApp.getApiToken()` da el token; `app-publicadores.js`
  lo expone como `PublicadoresApp.tokenApi()` y `publicadores.html` lo
  agrega a cada pedido con `conToken()`.
- `?action=documentoUsoDatos` (Publicadores) devuelve en base64 el archivo
  de la Autorización de Uso de Datos para adjuntarlo al **PDF de la ficha**
  (botón *Exportar PDF*, `exportar-publicador.js`). Pide sesión siempre:
  admin, capitán de su grupo o la persona misma.
- `?action=telefonos` (Publicadores, admin y capitán de su grupo) da nombre,
  grupo y celular para `informes-predicacion/faltantes.html`.
- Cada cambio hecho por `doPost` se anota en la pestaña **Cambios** de la
  planilla de Publicadores (fecha, usuario, rol, acción, persona y un detalle
  sin datos personales). `?action=cambios` (solo admin) devuelve los últimos
  300 para `publicadores.html?vista=cambios`.
- **Datos personales quedan abiertos sin sesión** (decisión del 05/12/2026,
  `DATOS_PERSONALES_REQUIERE_SESION = false`): cualquiera con el link ve y
  guarda los datos de cualquiera. `?action=listaDatosPersonales` da grupo,
  nombre y Uso de Datos sin sesión. Con la constante en `true` vuelve S4:
  admin/capitán, o la persona misma (nombre y apellido de la cuenta = nombre
  en la planilla).
- **Territorios** anota cada escritura (registrar, registrar varias, borrar
  el último registro, asignar o quitar personales) en la pestaña **Cambios**
  de su planilla; `?read=cambios&token=` la devuelve solo al admin (por el
  rol del token, no por el nombre de usuario).
- **Territorios** pide sesión para toda escritura y admin (según el token)
  para borrar y asignar personales. Leer sigue abierto (S3).
- **Traslado** es **público a propósito** (07/12/2026): anotarse, emparejar,
  modificar y borrar sin sesión, y los celulares se ven en la página para
  que conductor y pasajero se contacten. Cada anotado guarda su evento;
  `traslado.html` muestra solo los del evento de `EVENTO` (hoy la despedida
  de los Taroco, 13/12/2026 13 h). Para otro evento, cambiar `EVENTO`.
  `MODIFICAR_REQUIERE_SESION` vuelve a pedir sesión para modificar y borrar.
- **Informes** (`informes-predicacion/apps-script/Code.gs`) pide sesión en
  `?action=cache` (admin: todo; los demás: su grupo; `territorios`: nada) y
  en el modo crudo `?id=&gid=` (solo admin). "Informes por grupo" ya no se
  puede ver sin iniciar sesión.
- Votaciones todavía **no** pide sesión.

`TOKEN_SECRET` va en *Configuración del proyecto → Propiedades del script*
de **cinco** proyectos (Auth, Publicadores, Informes, Territorios y Traslado) con el
mismo valor; nunca en el código.

## Archivos principales

- `app-config.js`: URLs de los Apps Script y de las planillas publicadas.
- `app-auth.js`: login, sesión (cookie que vence a los 30 minutos sin
  actividad), roles y registro de accesos.
- `app-publicadores.js`: carga de Publicadores, cruce con el estado de
  actividad, caché en el navegador y armado de la tabla. Lo usan
  `publicadores.html` y `datos-personales.html`.
- `publicadores.html`: las vistas Ver estado, Organizar grupos, Estadísticas,
  Usuarios y Registro de cambios, y la ficha de cada persona. La página tiene solo el HTML; el
  código está en `publicadores/` y se carga en este orden: `comun.js`
  (token, avisos, roles), `ficha.js`, `estadisticas.js`, `grupos.js`,
  `usuarios.js`, `cambios.js` e `inicio.js` (vista "Ver estado" y arranque). Lo que corre
  al cargar va en `inicio.js`, el último, porque usa funciones de los otros.
  Estilos en `publicadores/publicadores.css`.
- `informes/script.js`: formulario del informe. Si no hay señal, guarda el
  informe en `localStorage` (`salinas_informes_pendientes_v1`) y lo manda
  solo al volver la conexión o al abrir la página de nuevo. `informes/sw.js`
  (service worker, solo para `informes/`) deja abrir la página sin conexión:
  primero la red, la copia guardada solo si no hay red.
- `informes-predicacion/estado-actividad.js`: la regla Activo / Irregular /
  Inactivo (ver abajo). Es la única copia: la usan todas las pantallas.
- `informes-predicacion/informes-cache.js`: caché compartida en el navegador
  de `?action=cache` (ver abajo).
- `google-apps-script-*.js` y `*/apps-script/Code.gs`: código de los backends.
  **No se publican solos**: `node scripts/publicar-apps-script.js <proyecto>`
  (ver [PUBLICAR-APPS-SCRIPT.md](PUBLICAR-APPS-SCRIPT.md)) o copiarlos al
  editor de Apps Script y crear una versión nueva de la implementación.
- `scripts/versiones.js`: pone el `?v=` de los JS/CSS propios en todos los
  HTML (ver "Cómo publicar un cambio").

## Estado de actividad

La regla está en `informes-predicacion/estado-actividad.js`, y la usan
Publicadores, Estadísticas, Informes, Por grupo e Inactivos:

- Se miran los **últimos 6 meses** en los que alguien informó.
- Un mes cuenta como "no participó" si no informó, si informó "No", o si dejó
  el campo en blanco sin horas.
- **Inactivo**: los 6 meses seguidos sin participar. Deja de contarse como
  publicador en totales y gráficos.
- **Irregular**: 2 o más meses sin participar en la ventana.
- **Pasa a inactivo el mes que viene**: irregular con los 5 meses más
  recientes sin participar. Se avisa en Estadísticas (Inicio) y en Inactivos
  e irregulares.
- **Falta información**: todavía no tiene 6 meses de informes.

## Consultas a Google y cachés

Cada consulta a un Apps Script tarda entre 1 y 4 segundos y cuenta para las
cuotas diarias de Google, que además limita a unas 30 ejecuciones simultáneas
por script. Por eso hay cachés en dos lugares.

### En el navegador (localStorage)

| Qué | Dónde | Dura | Comportamiento |
|---|---|---|---|
| Publicadores + actividad | `app-publicadores.js` | 5 min | Dentro de los 5 min no consulta. Vencida: muestra lo guardado y refresca de fondo. Las ediciones actualizan la caché sin volver a consultar. |
| Informes de predicación (`?action=cache`) | `informes-predicacion/informes-cache.js` | 5 min | Una sola copia para Publicadores, Estadísticas, Informes, Por grupo e Inactivos. Misma regla de vencimiento. |
| Lista para el formulario de informes | `informes/script.js` | 30 min | |
| Registros de traslado | `transporte.html` | 2 min | |

Las dos primeras tampoco piden lo mismo dos veces a la vez: un pedido en
curso se comparte dentro de la página, y entre pestañas o iframes (el Inicio
carga Estadísticas en un iframe) se anota en localStorage para que la otra
espere el resultado.

### En el servidor (CacheService de Apps Script)

| Respuesta | Dura | Se borra |
|---|---|---|
| Publicadores `?action=publicadoresDetalle` y `?action=publicadores` | 1 hora | con cada `doPost` que cambió algo (no con los que fallan) |
| Datos personales | 1 hora | igual que la anterior |
| Informes `?action=cache` | 10 min | al recalcular |

CacheService no guarda valores de más de **100 KB** por clave. Sin
comprimir, Publicadores pasaría ese límite con unos 220 publicadores, e
Informes con apenas 3 meses de historial. Por eso las respuestas se guardan
**comprimidas con gzip** y, si aun así no entran, **partidas** en varias
claves (`guardarEnCacheGrande_` en los dos scripts). Los tests de estrés lo
comprueban con 5 años de historial (ver [TESTS.md](TESTS.md)).

### Cuántas consultas hace cada pantalla

| Pantalla | Consultas por visita |
|---|---|
| Inicio (admin/capitán) | 2 (Estadísticas: Publicadores + Informes), 0 si la caché tiene menos de 5 min |
| Publicadores / Organizar grupos / Estadísticas | igual que el Inicio; comparten la caché |
| Inactivos e irregulares / Por grupo / Informes | 0 si alguna pantalla pidió los informes hace menos de 5 min; si no, 1 (`?action=cache`) |
| Cada edición (mover, quitar, agregar, eliminar, subir documento) | 1 `doPost`, y borra la caché del servidor |
| Cada sección abierta | 1 registro de acceso (como mucho 1 por minuto por sección) |

## Cómo publicar un cambio

1. **Sitio**: si cambió un `.js` o `.css` propio, correr
   `node scripts/versiones.js` (le pone `?v=` nuevo en todos los HTML para
   que los celulares no sigan con la copia vieja; el test
   `tests/versiones.test.js` falla si se olvida). Después unir los cambios a
   `main` y subirlos a GitHub. GitHub Pages publica solo en uno o dos
   minutos.
2. **Apps Script** (solo si cambió un `google-apps-script-*.js` o un
   `Code.gs`): `node scripts/publicar-apps-script.js <proyecto>` (ver
   [PUBLICAR-APPS-SCRIPT.md](PUBLICAR-APPS-SCRIPT.md)), o a mano: copiar el
   archivo al editor de Apps Script, guardar, y en *Implementar → Gestionar
   implementaciones → editar → Nueva versión*. La URL no cambia.
   Si cambia el formato del token de sesión, publicar **Auth y Publicadores
   juntos**; si es un proyecto nuevo, cargarle antes `TOKEN_SECRET`.
3. Correr los tests antes: `npm test` (ver [TESTS.md](TESTS.md)). GitHub
   también los corre solo en cada push.
