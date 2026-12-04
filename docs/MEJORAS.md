# Mejoras sugeridas

Ordenadas por prioridad. La columna **Estado** dice cuáles ya están hechas
(en el código y con tests) y cuáles faltan.

| # | Mejora | Por qué | Estado |
|---|---|---|---|
| S1 | Pedir sesión en el backend de Publicadores | Seguridad: datos personales y borrado accesibles sin login | En curso, en una rama aparte |
| S2 | Login por POST, no por GET | La contraseña viaja en la URL | Pendiente (después de S1: tocan los mismos archivos) |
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
| C2 | Partir `publicadores.html` en archivos | Archivo muy grande | Pendiente |
| O2 | Publicar los Apps Script con `clasp` | Hoy es copiar y pegar a mano | Pendiente (necesita tu cuenta de Google) |

## Qué hay que hacer para que las mejoras hechas funcionen

1. **Apps Script de Informes de predicación**: copiar
   `informes-predicacion/apps-script/Code.gs` y publicar una versión nueva
   (M1).
2. **Apps Script de Publicadores**: copiar `google-apps-script-publicadores.js`
   y publicar una versión nueva (M2, M4, M5, M6, M8).
3. **Respaldo semanal (O3)**: en el editor del Apps Script de Publicadores,
   elegir `crearActivadorRespaldoSemanal` → Ejecutar, y aceptar el permiso
   de Drive. Las copias quedan en la carpeta de Publicadores, subcarpeta
   "Respaldos" (se guardan las últimas 8).
4. **Sitio** (M3, M7, C1, O1): unir la rama a `main` y subirla a GitHub.

---

## Seguridad

### S1. El backend de Publicadores no pide sesión

`app-config.js` es público, y el Apps Script de Publicadores responde a
cualquiera que tenga su URL. No verifica que quien pide esté logueado ni su
rol. Por eso, sin entrar al portal, se puede:

- leer los **datos personales** de alguien (dirección, salud, contacto
  familiar) sabiendo su nombre;
- **borrar, mover o renombrar** publicadores, o cambiar su estado y
  documentos.

Los roles solo se controlan en el navegador, así que no frenan a quien llame
a la URL directamente.

**Propuesta:** que el Apps Script de Auth entregue al loguearse un token
firmado (`Utilities.computeHmacSha256Signature`) con usuario, rol y
vencimiento, usando un secreto guardado en las *Propiedades del script*. El
mismo secreto va también en las propiedades del script de Publicadores. Ese
script verifica la firma en cada `doPost` y en `?action=datosPersonales`, y
rechaza si no hay token, si venció, o si el rol no alcanza (por ejemplo,
eliminar solo admin). El sitio ya guarda `token` en la sesión
(`app-auth.js`); faltaría mandarlo en cada pedido.

Aplica lo mismo a los demás backends que escriben (Territorios, Traslado).

### S2. La contraseña viaja en la URL

`app-auth.js` hace el login con
`GET ...?op=login&username=...&password=...`. Las URLs quedan en el historial
del navegador, en registros de Google y en proxies. Conviene mandarlo por
`POST` con el cuerpo en `text/plain`, como ya hace `publicadores.html`, y que
`doPost` del script de Auth atienda `login`.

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

**A largo plazo:** las pantallas solo necesitan los últimos 6 a 12 meses para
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
