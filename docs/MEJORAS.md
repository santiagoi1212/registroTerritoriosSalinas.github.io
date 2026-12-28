# Mejoras sugeridas

Ordenadas por prioridad. La columna **Estado** dice cuáles ya están hechas
(en el código y con tests) y cuáles faltan.

| # | Mejora | Por qué | Estado |
|---|---|---|---|
| S1 | Pedir sesión en el backend de Publicadores | Seguridad: datos personales y borrado accesibles sin login | ✅ Hecha (hay que configurar `TOKEN_SECRET` y publicar, ver S1) |
| S3 | Pedir sesión en Territorios y Traslado | Igual que S1, en los otros backends que escriben | ✅ Hecha (hay que cargar `TOKEN_SECRET` y publicar, ver S3) |
| S4 | Un publicador podía leer los datos personales de cualquiera | `?action=datosPersonales` solo pedía estar logueado | ⏸️ Apagada a pedido (05/12/2026): datos personales abiertos sin sesión; se vuelve con `DATOS_PERSONALES_REQUIERE_SESION = true` |
| S2 | Login por POST, no por GET | La contraseña viajaba en la URL | ✅ Hecha (hay que publicar Auth antes que el sitio) |
| M1 | Comprimir o partir la respuesta de `?action=cache` | Su caché del servidor no se usaba nunca | ✅ Hecha |
| M7 | Una sola caché de `?action=cache` en el navegador | 4 pantallas pedían lo mismo, 2 sin vencimiento | ✅ Hecha |
| M3 | Compartir el pedido en curso | Pedidos duplicados al loguearse | ✅ Hecha |
| M4 | No leer toda la pestaña Respuestas | Crecía con cada informe | ✅ Hecha |
| M5 | Abrir la planilla una sola vez por pedido | 2 aperturas por pedido | ✅ Hecha |
| M6 | Borrar la caché del servidor solo si se escribió algo | Los errores también la borraban | ✅ Hecha |
| M2 | Igual que M1 para Publicadores | Dejaba de servir a partir de ~220 personas | ✅ Hecha |
| M8 | Duplicados sin distinguir mayúsculas ni tildes en el servidor | Se podían cargar dos veces | ✅ Hecha |
| C1 | Una sola copia de la regla de actividad | Había 3 copias | ✅ Hecha |
| O1 | Correr los tests en GitHub en cada cambio | Que nada roto llegue a `main` | ✅ Hecha (`.github/workflows/tests.yml`) |
| O3 | Respaldo semanal de la planilla | "Eliminar" no tiene vuelta atrás | ✅ Hecha (hay que activarla una vez) |
| C2 | Partir `publicadores.html` en archivos | Archivo muy grande | ✅ Hecha (07/12/2026): `publicadores/` (6 JS + CSS); las 4 vistas y la ficha dan el mismo HTML que antes |
| A | "Recalcular ahora" solo con sesión de admin | Usaba una clave fija escrita en el código público de `informes-predicacion/index.html` | ✅ Hecha (publicar Informes) |
| D | Registro de manzanas de respaldo (JSONP) | El último intento del mapa recibía JSON plano y no se podía leer; además el `callback` no se validaba | ✅ Hecha y publicada (07/12/2026, Territorios versión 12) |
| B | Votaciones con sesión | Es el único script que todavía acepta cambios sin sesión | Pendiente |
| O2 | Publicar los Apps Script con `clasp` | Hoy es copiar y pegar a mano | ✅ Hecha (07/12/2026): `node scripts/publicar-apps-script.js <proyecto>`; configurados Auth, Publicadores, Informes, Territorios y Votaciones (falta Traslado, en pausa). Primera publicación real: Territorios |
| T1 | Registrar una manzana sin ID | El mapa (o cualquiera con sesión) podía dejar una fila sin ID en "Registro" | ✅ Hecha y publicada (07/12/2026, Territorios versión 12) |
| T2 | JSONP de Auth sin validar el `callback` | Igual que D, en el script de Auth | ✅ Hecha (05/12/2026, publicar Auth) |
| R1 | "Revisitas" del script de Auth abierto | `?action=list&user=X` y `?action=save` leen y escriben las revisitas de cualquier usuario sin sesión (nombres, direcciones, coordenadas). En este repo nada lo usa | ✅ Hecha (07/12/2026): se sacó del script; los datos siguen en la pestaña RevisitasEstudios. Publicar Auth |
| R2 | Admins del mapa por nombre de usuario | `isAdmin_` de Territorios da admin a las cuentas `sinchausti`, `santiagoi1212` y `santiago` aunque su rol no sea admin; y `?op=last` (último registro de una manzana) no pide sesión | Pendiente (bajo riesgo: las cuentas las crea solo el admin) |
| X1 | Nombres sin escapar en Departamentos | `app.js` (gestionDepartamentos.html) metía nombres y celulares en HTML sin escapar: un nombre con `<img onerror>` se ejecutaba | ✅ Hecha (07/12/2026) |
| X2 | Librerías de CDN sin verificar | Leaflet y Chart.js se cargaban sin `integrity`, y `territoriosSalinas.html` usaba siempre la última versión de Leaflet | ✅ Hecha (07/12/2026): fijadas en Leaflet 1.9.4 y Chart.js 4.4.1 con `integrity` |
| X3 | `npm test` no andaba con Node 22 o más nuevo | `node --test tests/` ya no acepta carpetas | ✅ Hecha (07/12/2026): `node --test tests/*.test.js` |
| O4 | Versiones `?v=` a mano | Si se cambiaba un JS y no su `?v=`, los celulares seguían con el viejo; el formulario de informes no tenía `?v=` | ✅ Hecha (07/12/2026): `node scripts/versiones.js` las pone solas y `tests/versiones.test.js` avisa si falta |
| S5 | Implementaciones viejas de Apps Script abiertas | Cada implementación corre el código de su versión: Auth tenía `@7` y `@8` con Revisitas sin sesión, e Informes la `@25` (cuya URL está en el historial público del repo) devolvía todo el historial de informes sin sesión | ✅ Hecha (07/12/2026): archivadas Auth `@6`, `@7`, `@8`, Informes `@25` y Publicadores `@8`, `@9`, `@13`, `@14`, `@15`, `@31`, `@32` (devolvían la lista de publicadores con detalle sin sesión). También Territorios `@1` y Votaciones `@1`, `@3`. Solo queda sin revisar Traslado (en pausa). `publicar-apps-script.js` avisa si quedan |
| P1 | Datos del mapa pesados | `poligonos_salinas.js` (232 KB) y `grupos_salinas.js` (172 KB, coordenadas con 15 decimales) estaban formateados con un número por línea | ✅ Hecha (07/12/2026): un polígono por línea y 6 decimales (~10 cm, diferencia máx. 5 cm). 404 KB → 148 KB; descargado con gzip 57 KB → 34 KB |
| P2 | `?action=cache` con menos meses | La respuesta trae todo el historial | ❌ Descartada (07/12/2026): Informes de predicación y la ficha en PDF muestran todos los años de servicio; harían falta dos cachés y la consulta ya se comparte entre pantallas |
| F1 | PDF de las fichas de un grupo | Exportar de a una era lento para el capitán | ✅ Hecha (07/12/2026): botón "📄 PDF del grupo" en cada grupo de Ver estado; une todas las fichas en un PDF |
| F2 | Aviso de informes faltantes | El capitán no tenía a mano quién faltaba ni cómo avisarle | ✅ Hecha (07/12/2026): `informes-predicacion/faltantes.html`, con botón de WhatsApp y mensaje armado. Los celulares salen de `?action=telefonos`: **publicar Publicadores** |
| F3 | Instalable como app | Entrar al portal desde el celular | ✅ Hecha (07/12/2026): `manifest.webmanifest` e íconos en `iconos/`. 28/12/2026: botón "Instalar app" y pasos para iPhone (`instalar.js`; `index.html#instalar` los abre directo), el botón Atrás vuelve al inicio, y `sw.js`, que solo muestra un aviso sin conexión: no guarda páginas, siempre se usa la versión publicada |
| F4 | Registro de cambios | No se sabía quién cambió qué | ✅ Hecha (07/12/2026): pestaña "Cambios" de la planilla de Publicadores y vista `publicadores.html?vista=cambios` (admin). **Publicar Publicadores**; anota desde ese momento |
| F5 | Registro de cambios del mapa | No se sabía quién registró o borró una manzana ni quién cambió un personal | ✅ Hecha (07/12/2026): pestaña "Cambios" de la planilla de Territorios (`?read=cambios`, solo admin según el token); la vista de cambios junta los dos. **Publicar Territorios** |
| F6 | Formulario de informes sin conexión | Sin señal el informe se perdía | ✅ Hecha (07/12/2026): se guarda en el celular y se manda solo al volver la señal; `informes/sw.js` deja abrir la página sin conexión (siempre usa la red si hay) |
| F7 | Transporte público para la despedida | Estaba oculto y con reuniones viejas | ✅ Hecha (07/12/2026): `traslado.html` público (en el menú y en la pantalla sin sesión), un evento (domingo 13/12, 13 h), celular con WhatsApp, emparejar y deshacer sin sesión. **Publicar Traslado** |
| O5 | Test de sintaxis de todos los JS | Un error en un archivo que ningún test carga dejaba la pantalla rota | ✅ Hecha (07/12/2026): `tests/sintaxis.test.js` |

## Qué hay que hacer para que las mejoras hechas funcionen

0. **Sesión (S1)**: cargar el mismo `TOKEN_SECRET` en las Propiedades del
   script de **Auth** y de **Publicadores** y publicar los dos juntos (pasos
   detallados en S1, más abajo). Después todos tienen que volver a iniciar
   sesión.
1. **Apps Script de Informes de predicación**: copiar
   `informes-predicacion/apps-script/Code.gs` y publicar una versión nueva
   (M1).
2. **Apps Script de Publicadores**: copiar `google-apps-script-publicadores.js`
   y publicar una versión nueva (S1, M2, M4, M5, M6, M8). Junto con el de
   Auth (`google-apps-script-auth.js`), por S1.
3. **Respaldo semanal (O3)**: en el editor del Apps Script de Publicadores,
   elegir `crearActivadorRespaldoSemanal` → Ejecutar, y aceptar el permiso
   de Drive. Las copias quedan en la carpeta de Publicadores, subcarpeta
   "Respaldos" (se guardan las últimas 8).
4. **Sitio** (S1, M3, M7, C1, O1): unir la rama a `main` y subirla a GitHub.

---

## Seguridad

### S1. El backend de Publicadores pide sesión — **hecho**

Antes, el Apps Script de Publicadores respondía a cualquiera que tuviera su
URL (que está en `app-config.js`, público): sin entrar al portal se podían
leer datos personales y borrar o mover publicadores.

**Cómo quedó:**

- Al loguearse, el Apps Script de Auth (`firmarTokenApi_` en
  `google-apps-script-auth.js`) devuelve, además del `token` de siempre (el
  del registro de accesos), un **`apiToken` firmado**:
  `base64(JSON {u, r, exp}) + "." + base64(HMAC-SHA256)`, con el secreto
  `TOKEN_SECRET` de las *Propiedades del script*. Vence a las **12 horas**
  del login (no se renueva con el uso).
- `app-auth.js` lo guarda en la cookie de sesión (`a`) y lo expone como
  `AuthApp.getApiToken()`. Las páginas lo mandan como `token` en el JSON de
  cada `doPost`, como `&token=` en los GET, y como campo del FormData del
  informe.
- El Apps Script de Publicadores (`verificarSesion_`) verifica la firma con
  el mismo `TOKEN_SECRET` **antes** de tocar la planilla o la caché, y
  responde `{ ok:false, codigo, error }` con `codigo`: `sin_sesion`,
  `sesion_vencida`, `token_invalido`, `sin_permiso` o `sin_secreto`.

| Pedido | Quién puede |
|---|---|
| `eliminarPublicador`, `importarRespuestas` (Cerrar mes), `eliminarRespuestasDePersona`, acciones desconocidas | admin |
| `cambiarGrupo`, `agregarPublicador`, `renombrarPublicador`, `cambiarEstado`, `cambiarUsoDatos`, `subirDocumento`, `borrarDocumento`, `actualizarDatosPersonalesAdmin` | admin, capitán |
| `guardarDatosPersonales`, `?action=datosPersonales`, `?action=publicadoresDetalle` | cualquier usuario logueado |
| Envío de informe (FormData) y `?action=publicadores` (lista grupo/nombre) | **abierto**: el formulario de informes se usa sin iniciar sesión. Se cierra poniendo `INFORME_REQUIERE_SESION = true` (el formulario ya manda el token si hay sesión). |

Si falta `TOKEN_SECRET` en Publicadores, se rechaza todo lo protegido (no
queda abierto por olvido). Las cuentas de usuario (pestaña Usuarios) ya
pedían la contraseña del admin y viven en el script de Auth, sin cambios.

**Para desplegarlo** (los dos scripts a la vez; si se publica solo uno, el
portal deja de poder editar):

1. Generar un secreto largo al azar, por ejemplo en la consola del
   navegador: `crypto.randomUUID() + crypto.randomUUID()`.
2. En el proyecto de **Auth** y en el de **Publicadores**: *Configuración del
   proyecto (engranaje) → Propiedades del script → Agregar propiedad*,
   nombre `TOKEN_SECRET`, el **mismo valor** en los dos. No se pega en el
   código ni en el repositorio.
3. Copiar `google-apps-script-auth.js` y `google-apps-script-publicadores.js`
   a sus editores y en cada uno *Implementar → Gestionar implementaciones →
   editar → Nueva versión*.
4. Publicar el sitio (`main`).
5. **Todos tienen que volver a iniciar sesión**: las sesiones abiertas antes
   del cambio no tienen `apiToken` y Publicadores responde "Falta la sesión:
   cerrá sesión y volvé a entrar al portal".

Cambiar `TOKEN_SECRET` invalida todas las sesiones (sirve si se filtra).

### S3. Territorios y Traslado piden sesión ✅

Los dos scripts copian `verificarSesion_` (mismo token que Publicadores) y
necesitan la propiedad `TOKEN_SECRET` con el mismo valor que Auth.

- **Territorios** (`google-apps-script-territorios.js`, `WEBHOOK_URL`): el
  mapa solo se usa desde el portal, así que **toda escritura** pide sesión
  (registrar una manzana por POST o por GET/JSONP, `registrar_varios`,
  `delete_last`, `personal_asignar/quitar`). Borrar y asignar personales
  piden admin **según el token** (`isAdmin_(sesion.usuario, sesion.rol)`):
  antes alcanzaba con que el navegador mandara `role: "admin"`. Leer el mapa
  (`stats_rt`, `registros`, `op=last`) sigue abierto.
- **Traslado** (`google-apps-script-traslado.js`, `TRASLADO_API_URL`) —
  **en pausa, sin uso** (diciembre 2026): el código nuevo está en el
  repositorio pero el script publicado sigue con la versión anterior. Antes
  de volver a usarlo, cargarle `TOKEN_SECRET` y publicar la versión nueva:
  anotarse (`add`) queda **abierto**, porque `transporte.html` se comparte
  por link (`REGISTRO_TRANSPORTE_URL`, en la copia de ngdesignstudio.com) y
  puede usarse sin login. Modificar y borrar piden sesión. Para exigirla
  también al anotarse: `ANOTARSE_REQUIERE_SESION = true` (las páginas ya
  mandan el token si hay sesión).
- `mapa.html`, `traslado.html` y `transporte.html` mandan
  `AuthApp.getApiToken()` en cada escritura.

### S4. Datos personales: cada publicador solo los suyos ⏸️

> **Apagada el 05/12/2026 a pedido:** datos personales se completa desde la
> pantalla de inicio sin iniciar sesión, así que quedó abierto (cualquiera
> ve y cambia los datos de cualquiera). Todo lo de abajo sigue en el código
> y vuelve poniendo `DATOS_PERSONALES_REQUIERE_SESION = true` en el script
> de Publicadores.


`?action=datosPersonales` y `guardarDatosPersonales` aceptan admin/capitán
para cualquiera; los demás solo si el nombre pedido es **el suyo**: el
nombre y apellido de su cuenta de login (que ahora viaja firmado en el token,
campo `n`) coincide con el de la planilla sin importar mayúsculas, tildes ni
el orden de las palabras (`claveNombreSinOrden_`). Si no coincide, responde
`otra_persona`.

`datos-personales.html` le muestra a un publicador directamente su nombre,
sin poder elegir otro, y si no lo encuentra le avisa que pida al capitán que
revise el nombre de su cuenta (pestaña Usuarios de Auth) o el de la lista de
Publicadores.

Como cambia el token, hay que publicar **Auth y Publicadores juntos**, y
todos tienen que volver a iniciar sesión (un token sin `n` no ve datos
personales salvo admin/capitán).

### S2. La contraseña viajaba en la URL ✅

`app-auth.js` hacía el login con
`GET ...?op=login&username=...&password=...`, y las URLs quedan en el
historial del navegador, en registros de Google y en proxies. Ahora manda
`POST` con `{op:"login", username, password}` en el cuerpo (`text/plain`,
como `publicadores.html`, para evitar el preflight de CORS) y el `doPost` del
script de Auth lo atiende. El `GET ?op=login` ya no inicia sesión: contesta
`login_por_post`.

Orden para publicar: **primero Auth** (nueva versión de la implementación
existente) y **después el sitio**. Si el sitio sale antes, nadie puede entrar
hasta que se publique Auth (el portal avisa "El servidor de login no está
actualizado"). Tests en `tests/apps-script-auth.test.js`.

---

## Menos consultas a Google

### M1. `?action=cache` no entraba en la caché del servidor ✅

**Hecho:** `guardarEnCacheGrande_` / `leerDeCacheGrande_` en `Code.gs`
guardan la respuesta comprimida con gzip (en las pruebas, 1,9 MB quedan en
una sola clave) y, si no alcanza, partida en hasta 40 claves. Si vence una
parte, se rearma desde la planilla. Tests en `tests/estres.test.js`.

Lo que sigue es el análisis original.

La respuesta de Informes de predicación trae **todo el historial**, unos 215
bytes por informe. CacheService acepta como mucho 100 KB por clave, o sea
unos 475 informes: menos de 4 meses de 150 publicadores. Por eso la caché de
10 minutos que tiene el código **nunca se guarda**, y cada pedido relee
completas las pestañas Cache y padrón (3 a 4 segundos). Es la consulta más
usada: Publicadores, Estadísticas, Inactivos, Por grupo e Informes.

**Propuesta**, en `informes-predicacion/apps-script/Code.gs`, en
`handleCacheRequest_`. Una de estas dos, o ambas:

1. **Comprimir**:
   `Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(texto)).getBytes())`.
   Un JSON repetitivo como este se reduce unas 8 a 10 veces. Al leerlo de la
   caché se hace lo inverso con `Utilities.ungzip`.
2. **Partir en pedazos**: guardar `parte_0`, `parte_1`, … de menos de 100 KB
   con `cache.putAll(...)`, más una clave con la cantidad de partes, y
   juntarlas con `cache.getAll(...)`.

Con eso, el segundo pedido de los 10 minutos responde sin abrir la planilla.

**A largo plazo** (descartado, ver P2): las pantallas solo necesitan los últimos 6 a 12 meses para
el estado de actividad. Un `?action=cache&meses=12` que mande menos datos
achica todo: red, caché y tiempo.

### M7. Una sola caché de `?action=cache` en el navegador ✅

**Hecho:** `informes-predicacion/informes-cache.js` (5 minutos, pedido en
curso compartido también entre pestañas). La usan Publicadores, Inactivos,
Por grupo e Informes, y borra las cachés viejas de cada pantalla. Tests en
`tests/informes-cache.test.js`.

Cuatro pantallas piden exactamente la misma respuesta, cada una con su propia
caché:

- `app-publicadores.js` (5 minutos);
- `inactivos.html` y `grupo.html`, que muestran lo guardado pero **siempre**
  vuelven a consultar;
- `informes-predicacion/index.html`.

**Propuesta:** un archivo compartido (por ejemplo `informes-cache.js`) con
una sola clave de localStorage y la misma regla de 5 minutos que ya usa
Publicadores: vigente → no consulta; vencida → muestra y refresca de fondo.
Un admin que pasa por Inicio → Inactivos → Por grupo haría 1 consulta en vez
de 3.

### M3. Compartir el pedido en curso ✅

**Hecho** en `app-publicadores.js` (`cargarCompartido_`): dentro de la página
se comparte la promesa, y entre pestañas/iframes se espera a la otra carga
(como mucho 25 s; si falla, se pide igual).

Si `cargarDatosPublicadores` se llama dos o tres veces mientras la primera
todavía no volvió, cada llamada sale a la red. Pasa al loguearse, cuando el
Inicio carga Estadísticas y enseguida se abre otra vista. Hoy son 6
consultas donde alcanzan 2. Esto además ya causó errores 404 por el límite
de ejecuciones simultáneas (ver la nota en `index.html`).

**Propuesta:** guardar la promesa en curso en `cargarDesdeRed_` y devolver
la misma a quien llegue mientras tanto. Para iframes distintos se puede
anotar en localStorage "cargando desde las HH:MM:SS" y que el otro espere el
evento `storage` (ya existe `suscribirseACambiosDeCache`).

### M4. Publicadores leía toda la pestaña Respuestas ✅

**Hecho:** se lee desde el final en bloques de 500 filas y se corta cuando
aparecieron todos los de la pestaña Publicadores, o a las 4.000 filas (unos
2 años). Quien no informó en ese tramo queda sin "situación del último
informe" (solo se usa en el gráfico de categorías).

Para mostrar la "situación del último informe" de cada persona,
`obtenerPublicadoresDetalle_` lee **todas** las filas de Respuestas desde el
principio. Crece unas 150 filas por mes, para siempre.

**Propuesta:** leer solo las últimas filas, por ejemplo los últimos 3 meses
(`getRange(max(2, lastRow - 600), …)`), porque el último informe de cada
persona activa está ahí. Otra opción es que `doPostInforme_` actualice una
columna `SituacionInforme` en la pestaña Publicadores al recibir cada
informe, y no leer Respuestas nunca más.

### M5. Abrir la planilla una sola vez ✅

`getPublicadoresSheet_()` y `obtenerUltimosInformesPorPersona_()` hacen cada
uno su propio `SpreadsheetApp.openById` sobre la misma planilla. Abrirla una
vez y pasar el libro a las dos funciones ahorra una apertura por pedido.

### M6. Borrar la caché del servidor solo si hubo cambios ✅

`doPost` borra la caché siempre, incluso cuando la acción falló (nombre que
no existe, acción desconocida). Basta con borrarla solo si el resultado fue
`ok: true`.

### M2. Publicadores también tenía techo ✅

**Hecho:** mismo mecanismo que M1, también para la lista simple y los datos
personales.

La respuesta de `publicadoresDetalle` pesa unos 460 bytes por persona, así
que a partir de unos 220 publicadores deja de entrar en la caché del
servidor. Hoy probablemente no se llega. Aplicar la misma solución que M1
cuando haga falta, o directamente junto con M1.

---

## Datos y código

### M8. Duplicados en `agregarPublicador` ✅

**Hecho:** `findRowByNombre_` busca primero el nombre exacto y después sin
mayúsculas, tildes ni espacios de más. Lo usan todas las acciones; renombrar
deja corregir mayúsculas y tildes del mismo nombre.

El servidor compara nombres exactos, así que "ana gomez" y "Ana Gomez" entran
como dos personas. La pantalla ya lo frena, pero el servidor debería comparar
con `normalizarNombre_` (también para `findRowByNombre_`).

### C1. Una sola regla de actividad ✅

**Hecho:** `app-publicadores.js` e `informes-predicacion/index.html` usan
`estado-actividad.js`; se borraron las otras dos copias.

La regla Activo / Irregular / Inactivo está escrita tres veces:

- `informes-predicacion/estado-actividad.js`;
- `app-publicadores.js` (`calcularEstadoActividad`);
- `informes-predicacion/index.html` (`personStatus`).

Si cambia la regla, hay que acordarse de las tres. **Propuesta:** que
`publicadores.html` e `informes-predicacion/index.html` carguen
`estado-actividad.js` y usen esa. Los tests de `estado-actividad.test.js` ya
la cubren.

### C2. `publicadores.html` es muy grande

Tiene unos 95 KB, con 4 vistas, la ficha, usuarios y estadísticas en un solo
archivo. Pasar el JavaScript de cada vista a su propio `.js` facilitaría
cambiarlo y testearlo, sin agregar herramientas de compilación.

---

## Operación

### O1. Tests automáticos en GitHub ✅

Un workflow de GitHub Actions (`.github/workflows/tests.yml`) que corra
`npm test` en cada push y pull request. Así no llega a `main` (y al sitio)
algo que rompe los tests.

### O2. Publicar los Apps Script con `clasp`

Hoy cada cambio en el backend se copia y pega a mano en el editor, y es fácil
olvidarse (pasó con "Quitar del grupo"). Con
[`clasp`](https://github.com/google/clasp) se sube con `clasp push` y se crea
la versión con `clasp deploy`, desde la misma carpeta del repositorio.

### O3. Respaldo de las planillas ✅

**Hecho:** `respaldarPlanilla` y `crearActivadorRespaldoSemanal` en
`google-apps-script-publicadores.js`. Hay que activarlo una vez (ver arriba).

Un activador semanal de Apps Script que haga
`DriveApp.getFileById(id).makeCopy("Respaldo " + fecha)` de la planilla de
Publicadores. Hoy un "Eliminar" por error no tiene vuelta atrás salvo por el
historial de versiones de Google Sheets.
