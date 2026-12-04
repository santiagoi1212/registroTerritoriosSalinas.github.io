# Tests

Los tests usan el runner que ya trae Node (no hay que instalar nada):

```bash
npm test
```

Para ver los números que miden las pruebas de estrés (tiempos, tamaños y
límites de caché):

```bash
node --test tests/estres.test.js
```

Necesita Node 18 o más nuevo.

## Qué cubre cada archivo

| Archivo | Qué prueba |
|---|---|
| `tests/app-publicadores.test.js` | Funciones de `app-publicadores.js`: parseo, DPA, badges, tabla, resumen, caché. |
| `tests/estado-actividad.test.js` | La regla Activo / Irregular / Inactivo, el aviso "pasa a inactivo el mes que viene" y la lista de inactivos que se sacan del padrón. |
| `tests/consultas-google.test.js` | **Cuántas consultas a Google** hace el sitio al cargar Publicadores: primera carga, recargas, caché vencida, Refrescar, ediciones, errores y reintentos. |
| `tests/apps-script-publicadores.test.js` | El backend de Publicadores corriendo sobre un Apps Script simulado: cuántas veces abre y lee la planilla, que la caché del servidor funcione y se borre al editar, y las acciones de Organizar grupos (mover, quitar del grupo, agregar, eliminar). También la **sesión** (S1): sin token, token vencido, firma falsificada, rol insuficiente, token válido, y que el token que firma el login lo acepte Publicadores; y S4: un publicador solo lee y guarda sus propios datos personales. Alcance por grupo: el capitán solo ve y edita su grupo (y no mueve, asigna, agrega ni elimina). |
| `tests/apps-script-auth.test.js` | El login del backend de Auth: va por POST, rechaza claves incorrectas, el GET ya no inicia sesión, se anota en Accesos y devuelve el `apiToken` firmado. |
| `tests/apps-script-sesion-otros.test.js` | S3: Territorios y Traslado sobre el Apps Script simulado: escrituras sin sesión rechazadas, borrar/asignar exigen admin según el token (no según lo que manda el navegador), anotarse en Traslado sigue abierto, leer el mapa sigue abierto. |
| `tests/informes-cache.test.js` | La caché compartida de Informes de predicación (`informes-cache.js`): una consulta sirve para todas las pantallas, pedidos simultáneos y entre pestañas, errores. |
| `tests/estres.test.js` | **Pruebas de estrés**: miles de publicadores, años de informes, 50 cargas simultáneas con fallas, y que las respuestas grandes entren comprimidas (o partidas) en la caché de Google. También que Informes pida sesión y le devuelva a cada capitán o publicador solo su grupo, compartiendo una sola caché del servidor. |

## Los simuladores

- `tests/helpers/google-falso.js` reemplaza `fetch` y **cuenta las consultas**
  que llegan a cada Apps Script (por `?action=`). Puede simular fallas y
  demoras.
- `tests/helpers/apps-script-falso.js` simula los servicios de Apps Script
  (`SpreadsheetApp`, `CacheService`, `PropertiesService`, `LockService`,
  `ContentService`, y de `Utilities` el HMAC, SHA-256, UUID y base64) para correr los `.gs` del backend bajo Node. Cuenta
  aperturas de planilla, lecturas y celdas leídas, y respeta el límite real de
  100 KB por clave de `CacheService`. No simula cuotas diarias ni tiempos de
  Google. `Date.now()` sigue al reloj simulado (`avanzarReloj`), para probar
  vencimientos.
- `tests/helpers/sesion-falsa.js` arma tokens de sesión firmados
  (`tokenFirmado`) con un secreto de prueba, por separado de los scripts.
- `tests/load-publicadores-app.js` y `tests/helpers/load-estado-actividad.js`
  cargan los scripts del navegador bajo Node, con un `window` y un
  `localStorage` falsos.

## Tests automáticos en GitHub

`.github/workflows/tests.yml` corre `npm test` en cada push y en cada pull
request. El resultado aparece en la pestaña **Actions** del repositorio y al
lado de cada commit.

Los tests que antes estaban marcados "HOY:" (comportamientos que gastaban
consultas de más) se actualizaron cuando se hicieron las mejoras de
[MEJORAS.md](MEJORAS.md). Queda uno: con localStorage lleno o bloqueado no
hay caché en el navegador, y es aceptable.

## Agregar un test

1. Crear `tests/<tema>.test.js` con `require("node:test")` y
   `require("node:assert/strict")`.
2. Para contar consultas del navegador: `instalarGoogleFalso(...)` y
   `google.total()` o `google.de("accion")`.
3. Para el backend: `crearEntorno({ <idPlanilla>: { <pestaña>: filas } })`,
   `cargarScript(archivo, entorno, ["doGet", "doPost"])` y mirar
   `entorno.contadores`.
