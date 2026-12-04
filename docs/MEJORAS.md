# Mejoras sugeridas

Ordenadas por prioridad. Las que dicen **(test)** tienen un test marcado
"HOY:" que muestra el problema (ver [TESTS.md](TESTS.md)); al implementarlas,
ese test tiene que cambiar.

| # | Mejora | Por qué | Esfuerzo |
|---|---|---|---|
| S1 | Pedir sesión en el backend de Publicadores | Seguridad: datos personales y borrado accesibles sin login | Medio |
| S2 | Login por POST, no por GET | La contraseña viaja en la URL | Bajo |
| M1 | Comprimir o partir la respuesta de `?action=cache` | Hoy su caché del servidor no se usa nunca | Bajo |
| M7 | Una sola caché de `?action=cache` en el navegador | 4 pantallas piden lo mismo, 2 sin vencimiento | Bajo |
| M3 | Compartir el pedido en curso | Pedidos duplicados al loguearse | Bajo |
| M4 | No leer toda la pestaña Respuestas | Crece con cada informe | Medio |
| M5 | Abrir la planilla una sola vez por pedido | 2 aperturas por pedido | Muy bajo |
| M6 | Borrar la caché del servidor solo si se escribió algo | Errores también la borran | Muy bajo |
| M2 | Igual que M1 para Publicadores | Deja de servir a partir de ~220 personas | Bajo |
| M8 | Duplicados sin distinguir mayúsculas ni tildes en el servidor | Se pueden cargar dos veces | Muy bajo |
| C1 | Una sola copia de la regla de actividad | Hoy hay 3 copias | Medio |
| O1 | Correr los tests en GitHub en cada cambio | Que nada roto llegue a `main` | Bajo |
| O2 | Publicar los Apps Script con `clasp` | Hoy es copiar y pegar a mano | Medio |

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

### M1. `?action=cache` no entra en la caché del servidor **(test)**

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

### M7. Una sola caché de `?action=cache` en el navegador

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

### M3. Compartir el pedido en curso **(test)**

Si `cargarDatosPublicadores` se llama dos o tres veces mientras la primera
todavía no volvió, cada llamada sale a la red. Pasa al loguearse, cuando el
Inicio carga Estadísticas y enseguida se abre otra vista. Hoy son 6
consultas donde alcanzan 2. Esto además ya causó errores 404 por el límite
de ejecuciones simultáneas (ver la nota en `index.html`).

**Propuesta:** guardar la promesa en curso en `cargarDesdeRed_` y devolver
la misma a quien llegue mientras tanto. Para iframes distintos se puede
anotar en localStorage "cargando desde las HH:MM:SS" y que el otro espere el
evento `storage` (ya existe `suscribirseACambiosDeCache`).

### M4. Publicadores lee toda la pestaña Respuestas **(test)**

Para mostrar la "situación del último informe" de cada persona,
`obtenerPublicadoresDetalle_` lee **todas** las filas de Respuestas desde el
principio. Crece unas 150 filas por mes, para siempre.

**Propuesta:** leer solo las últimas filas, por ejemplo los últimos 3 meses
(`getRange(max(2, lastRow - 600), …)`), porque el último informe de cada
persona activa está ahí. Otra opción es que `doPostInforme_` actualice una
columna `SituacionInforme` en la pestaña Publicadores al recibir cada
informe, y no leer Respuestas nunca más.

### M5. Abrir la planilla una sola vez **(test)**

`getPublicadoresSheet_()` y `obtenerUltimosInformesPorPersona_()` hacen cada
uno su propio `SpreadsheetApp.openById` sobre la misma planilla. Abrirla una
vez y pasar el libro a las dos funciones ahorra una apertura por pedido.

### M6. Borrar la caché del servidor solo si hubo cambios **(test)**

`doPost` borra la caché siempre, incluso cuando la acción falló (nombre que
no existe, acción desconocida). Basta con borrarla solo si el resultado fue
`ok: true`.

### M2. Publicadores también tiene techo **(test)**

La respuesta de `publicadoresDetalle` pesa unos 460 bytes por persona, así
que a partir de unos 220 publicadores deja de entrar en la caché del
servidor. Hoy probablemente no se llega. Aplicar la misma solución que M1
cuando haga falta, o directamente junto con M1.

---

## Datos y código

### M8. Duplicados en `agregarPublicador` **(test)**

El servidor compara nombres exactos, así que "ana gomez" y "Ana Gomez" entran
como dos personas. La pantalla ya lo frena, pero el servidor debería comparar
con `normalizarNombre_` (también para `findRowByNombre_`).

### C1. Una sola regla de actividad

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

### O1. Tests automáticos en GitHub

Un workflow de GitHub Actions (`.github/workflows/tests.yml`) que corra
`npm test` en cada push y pull request. Así no llega a `main` (y al sitio)
algo que rompe los tests.

### O2. Publicar los Apps Script con `clasp`

Hoy cada cambio en el backend se copia y pega a mano en el editor, y es fácil
olvidarse (pasó con "Quitar del grupo"). Con
[`clasp`](https://github.com/google/clasp) se sube con `clasp push` y se crea
la versión con `clasp deploy`, desde la misma carpeta del repositorio.

### O3. Respaldo de las planillas

Un activador semanal de Apps Script que haga
`DriveApp.getFileById(id).makeCopy("Respaldo " + fecha)` de la planilla de
Publicadores. Hoy un "Eliminar" por error no tiene vuelta atrás salvo por el
historial de versiones de Google Sheets.
