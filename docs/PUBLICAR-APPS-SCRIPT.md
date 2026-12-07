# Publicar los Apps Script desde el repositorio

En vez de copiar el código, pegarlo en el editor y crear la versión nueva a
mano, se hace con un comando:

```
node scripts/publicar-apps-script.js publicadores
```

Proyectos: `auth`, `publicadores`, `informes`, `territorios`, `votaciones`,
`traslado` (están en [`scripts/apps-script.json`](../scripts/apps-script.json)).

El comando baja el proyecto como está hoy, cambia **solo** el archivo de
código por el del repositorio, lo sube y crea una **versión nueva en la misma
implementación** que usa el sitio. La URL de `app-config.js` no cambia y la
configuración del proyecto (permisos, quién lo ejecuta, quién tiene acceso)
queda igual. Con `--solo-subir` sube el código sin crear la versión (el sitio
sigue con la anterior).

Usa [clasp](https://github.com/google/clasp), la herramienta oficial de
Google, que se descarga sola con `npx` la primera vez.

## Una sola vez

1. **Activar la API de Apps Script** en tu cuenta:
   <https://script.google.com/home/usersettings> → "API de Google Apps
   Script" → Activada.
2. **Iniciar sesión** con la cuenta dueña de los scripts (abre el navegador
   para que aceptes):

   ```
   npx -y @google/clasp@2.4.2 login
   ```

   En PowerShell de Windows, si dice que `npx.ps1` "no está firmado
   digitalmente", usar `npx.cmd` en vez de `npx` (mismo comando). No hace
   falta cambiar la política de ejecución.

   Las credenciales quedan en tu usuario (`~/.clasprc.json`), no en el
   repositorio.
3. **Cargar el ID de cada proyecto** en `scripts/apps-script.json`, campo
   `scriptId`: en el editor de Apps Script de cada uno, *Configuración del
   proyecto* (engranaje) → *ID de la secuencia de comandos* → Copiar. No es
   secreto (solo sirve con tu sesión).
4. Si un proyecto tiene **más de un archivo de código**, poner en
   `archivoRemoto` cuál se reemplaza (el nombre como aparece en el editor,
   sin `.gs`). Auth ya dice `server`. Si no se pone y hay más de uno, el
   comando avisa y no toca nada.

## Si algo sale mal

- "Falló: clasp pull": falta el paso 1 o 2, o el `scriptId` está mal.
- La versión anterior sigue en *Gestionar implementaciones*: se puede volver
  a ella desde el editor, como siempre.
