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
| `tests/apps-script-publicadores.test.js` | El backend de Publicadores corriendo sobre un Apps Script simulado: cuántas veces abre y lee la planilla, que la caché del servidor funcione y se borre al editar, y las acciones de Organizar grupos (mover, quitar del grupo, agregar, eliminar). También la **sesión** (S1): sin token, token vencido, firma falsificada, rol insuficiente, token válido, y que el token que firma el login lo acepte Publicadores. |
| `tests/estres.test.js` | **Pruebas de estrés**: miles de publicadores, años de informes, 50 cargas simultáneas con fallas, y dónde la respuesta deja de entrar en la caché de Google (100 KB). |

## Los simuladores

- `tests/helpers/google-falso.js` reemplaza `fetch` y **cuenta las consultas**
  que llegan a cada Apps Script (por `?action=`). Puede simular fallas y
  demoras.
- `tests/helpers/apps-script-falso.js` simula los servicios de Apps Script
  (`SpreadsheetApp`, `CacheService`, `PropertiesService`, `LockService`,
  `ContentService`, y de `Utilities` el HMAC y base64) para correr los `.gs` del backend bajo Node. Cuenta
  aperturas de planilla, lecturas y celdas leídas, y respeta el límite real de
  100 KB por clave de `CacheService`. No simula cuotas diarias ni tiempos de
  Google. `Date.now()` sigue al reloj simulado (`avanzarReloj`), para probar
  vencimientos.
- `tests/helpers/sesion-falsa.js` arma tokens de sesión firmados
  (`tokenFirmado`) con un secreto de prueba, por separado de los scripts.
- `tests/load-publicadores-app.js` y `tests/helpers/load-estado-actividad.js`
  cargan los scripts del navegador bajo Node, con un `window` y un
  `localStorage` falsos.

## Tests marcados "HOY:"

Algunos tests fijan un comportamiento actual que **gasta consultas de más**.
Pasan, pero cada uno tiene su mejora propuesta en [MEJORAS.md](MEJORAS.md).
Cuando se implemente la mejora, el test va a fallar: actualizar el número
esperado y sacarle el "HOY:".

| Test | Mejora |
|---|---|
| 3 cargas simultáneas hacen 6 consultas | M3 |
| con localStorage lleno no hay caché | (aceptable) |
| publicadoresDetalle abre la planilla 2 veces | M5 |
| un doPost que falla también borra la caché | M6 |
| agregarPublicador acepta un duplicado con otra mayúscula | M8 |
| ?action=cache no entra en 100 KB | M1 |
| arriba de ~220 publicadores no hay caché del servidor | M2 |
| publicadoresDetalle lee toda la pestaña Respuestas | M4 |

## Agregar un test

1. Crear `tests/<tema>.test.js` con `require("node:test")` y
   `require("node:assert/strict")`.
2. Para contar consultas del navegador: `instalarGoogleFalso(...)` y
   `google.total()` o `google.de("accion")`.
3. Para el backend: `crearEntorno({ <idPlanilla>: { <pestaña>: filas } })`,
   `cargarScript(archivo, entorno, ["doGet", "doPost"])` y mirar
   `entorno.contadores`.
