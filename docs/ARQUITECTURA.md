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
| Publicadores (estado de documentos) | `publicadores.html` | admin, capitán | Publicadores + Informes |
| Organizar grupos | `publicadores.html?vista=grupos` | admin, capitán | Publicadores + Informes |
| Usuarios | `publicadores.html?vista=usuarios` | admin | Auth |
| Estadísticas (se ve en el Inicio) | `publicadores.html?vista=estadisticas` | admin, capitán | Publicadores + Informes |
| Datos personales | `datos-personales.html` | todos | Publicadores |
| Informes de predicación | `informes-predicacion/index.html` | admin, capitán | Informes |
| Por grupo | `informes-predicacion/grupo.html` | todos | Informes |
| Inactivos e irregulares | `informes-predicacion/inactivos.html` | admin, capitán | Informes |
| Enviar informe | `informes/index.html` | todos | Publicadores |
| Traslado | `traslado.html` | todos | Traslado |

Los roles se controlan **en el navegador** (`app-auth.js` y el menú de
`index.html`). Ver la sección de seguridad en [MEJORAS.md](MEJORAS.md).

## Archivos principales

- `app-config.js`: URLs de los Apps Script y de las planillas publicadas.
- `app-auth.js`: login, sesión (cookie que vence a los 30 minutos sin
  actividad), roles y registro de accesos.
- `app-publicadores.js`: carga de Publicadores, cruce con el estado de
  actividad, caché en el navegador y armado de la tabla. Lo usan
  `publicadores.html` y `datos-personales.html`.
- `publicadores.html`: las vistas Ver estado, Organizar grupos, Estadísticas y
  Usuarios, y la ficha de cada persona.
- `informes-predicacion/estado-actividad.js`: la regla Activo / Irregular /
  Inactivo (ver abajo).
- `google-apps-script-*.js` y `*/apps-script/Code.gs`: código de los backends.
  **No se publican solos**: hay que copiarlos al editor de Apps Script y crear
  una versión nueva de la implementación.

## Estado de actividad

La regla está en `informes-predicacion/estado-actividad.js` y repetida en
`app-publicadores.js` y en `informes-predicacion/index.html`:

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
| Lista para el formulario de informes | `informes/script.js` | 30 min | |
| Registros de traslado | `transporte.html` | 2 min | |
| Inactivos e irregulares | `informes-predicacion/inactivos.html` | sin vencimiento | Muestra lo guardado, pero **siempre** vuelve a consultar. |
| Por grupo | `informes-predicacion/grupo.html` | sin vencimiento | Igual que el anterior. |

### En el servidor (CacheService de Apps Script)

| Respuesta | Dura | Se borra |
|---|---|---|
| Publicadores `?action=publicadoresDetalle` y `?action=publicadores` | 1 hora | con cualquier `doPost` (cualquier cambio desde el sitio) |
| Datos personales | 1 hora | con cualquier `doPost` |
| Informes `?action=cache` | 10 min | al recalcular |

**Límite importante:** CacheService no guarda valores de más de **100 KB**.
Si la respuesta es más grande, no se guarda y **cada pedido vuelve a leer la
planilla entera**. Los tests de estrés miden dónde está ese límite (ver
[TESTS.md](TESTS.md)):

- Publicadores: unos 460 bytes por persona, así que la caché deja de servir a
  partir de unos **220 publicadores**.
- Informes `?action=cache`: unos 215 bytes por informe, así que con 150
  publicadores entran **unos 3 meses** de historial. Con el historial real
  esta caché probablemente **no se está usando nunca**.

### Cuántas consultas hace cada pantalla

| Pantalla | Consultas por visita |
|---|---|
| Inicio (admin/capitán) | 2 (Estadísticas: Publicadores + Informes), 0 si la caché tiene menos de 5 min |
| Publicadores / Organizar grupos / Estadísticas | igual que el Inicio; comparten la caché |
| Inactivos e irregulares | 1 (`?action=cache`), siempre |
| Por grupo | 1 (`?action=cache`), siempre |
| Cada edición (mover, quitar, agregar, eliminar, subir documento) | 1 `doPost`, y borra la caché del servidor |
| Cada sección abierta | 1 registro de acceso (como mucho 1 por minuto por sección) |

## Cómo publicar un cambio

1. **Sitio**: unir los cambios a `main` y subirlos a GitHub. GitHub Pages
   publica solo en uno o dos minutos.
2. **Apps Script** (solo si cambió un `google-apps-script-*.js` o un
   `Code.gs`): copiar el archivo al editor de Apps Script, guardar, y en
   *Implementar → Gestionar implementaciones → editar → Nueva versión*. La URL
   no cambia.
3. Correr los tests antes: `npm test` (ver [TESTS.md](TESTS.md)).
