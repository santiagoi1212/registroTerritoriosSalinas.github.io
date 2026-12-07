// Publica un Apps Script desde el repositorio, sin copiar y pegar:
//
//   node scripts/publicar-apps-script.js publicadores
//   node scripts/publicar-apps-script.js auth --solo-subir   (sin versión nueva)
//
// Qué hace, con clasp (la herramienta oficial de Google):
//   1. Baja el proyecto como está hoy (clasp pull) a una carpeta temporal,
//      para conservar su configuración (appsscript.json: permisos, quién
//      ejecuta, acceso) y los demás archivos que tenga.
//   2. Reemplaza SOLO el archivo de código por el del repositorio.
//   3. Lo sube (clasp push) y crea una versión nueva en la MISMA
//      implementación que usa el sitio (clasp deploy -i), así la URL de
//      app-config.js no cambia. Es lo mismo que "Gestionar implementaciones
//      > editar > Nueva versión".
//
// Una sola vez antes de usarlo: ver docs/PUBLICAR-APPS-SCRIPT.md.
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const RAIZ = path.join(__dirname, "..");
const CLASP = "@google/clasp@2.4.2"; // versión fija: los comandos cambian entre versiones

function leerProyectos() {
  const todos = JSON.parse(fs.readFileSync(path.join(__dirname, "apps-script.json"), "utf8"));
  delete todos._ayuda;
  return todos;
}

// ID de implementación = lo que va entre /macros/s/ y /exec en la URL.
function idImplementacion(clave, textoAppConfig) {
  const m = String(textoAppConfig).match(new RegExp(clave + "\\s*:\\s*['\"]https://script\\.google\\.com/macros/s/([\\w-]+)/exec"));
  return m ? m[1] : null;
}

// Archivo de código del proyecto (como lo deja clasp pull) a reemplazar.
function elegirArchivoRemoto(archivos, archivoRemoto) {
  const codigo = archivos.filter(a => /\.(js|gs)$/.test(a));
  if (archivoRemoto) {
    const hit = codigo.find(a => a.replace(/\.(js|gs)$/, "") === archivoRemoto);
    if (!hit) return { error: `El proyecto no tiene "${archivoRemoto}". Tiene: ${codigo.join(", ") || "(ninguno)"}` };
    return { archivo: hit };
  }
  if (codigo.length === 1) return { archivo: codigo[0] };
  return { error: `El proyecto tiene ${codigo.length} archivos de código (${codigo.join(", ")}): poné cuál reemplazar en "archivoRemoto" de scripts/apps-script.json` };
}

// En Windows npx es un .cmd y Node solo lo corre a través de la consola
// (shell), que NO escapa los argumentos: se arma la línea a mano, cada
// argumento entre comillas y sin caracteres que la consola interprete.
function lineaDeComando(args) {
  return ["npx", "-y", CLASP, ...args].map(a => {
    const s = String(a);
    if (!/^[\w@.\/:=-]+$/.test(s) && /["%^&|<>!\r\n]/.test(s)) throw new Error("Argumento no permitido: " + s);
    return /^[\w@.\/:=-]+$/.test(s) ? s : '"' + s + '"';
  }).join(" ");
}

function correrClasp(args, opciones) {
  return process.platform === "win32"
    ? spawnSync(lineaDeComando(args), Object.assign({ shell: true }, opciones))
    : spawnSync("npx", ["-y", CLASP, ...args], opciones);
}

function clasp(args, cwd) {
  const r = correrClasp(args, { cwd, stdio: "inherit" });
  if (r.status !== 0) throw new Error("Falló: clasp " + args.join(" "));
}

// Implementaciones con versión fija (no @HEAD, que solo usa el dueño) que no
// son la del sitio, a partir de la salida de `clasp deployments`.
function implementacionesViejas(salida, deploymentId) {
  return String(salida).split(/\r?\n/)
    .map(l => l.match(/^- (AKfyc[\w-]+) @(\d+)(.*)$/))
    .filter(m => m && m[1] !== deploymentId)
    .map(m => `${m[1]} @${m[2]}${m[3]}`.trim());
}

// Cada implementación vieja sigue corriendo el código de SU versión: si esa
// versión no pedía sesión, su URL sigue abierta aunque la del sitio esté
// cerrada (pasó con Auth e Informes en diciembre de 2026).
function avisarImplementacionesViejas(dir, deploymentId) {
  const r = correrClasp(["deployments"], { cwd: dir, encoding: "utf8" });
  const viejas = implementacionesViejas(r.stdout, deploymentId);
  if (!viejas.length) return;
  console.log("\n⚠ Este proyecto tiene otras implementaciones activas, con código viejo:\n  " + viejas.join("\n  ") +
    "\n  Si nadie las usa, archivarlas (Implementar > Gestionar implementaciones > Archivar).");
}

function versionDelRepo() {
  const r = spawnSync("git", ["log", "-1", "--format=%h %s"], { cwd: RAIZ, encoding: "utf8" });
  return descripcionSegura(r.stdout) || "desde el repositorio";
}

// Descripción de la versión: el último commit, solo con caracteres comunes
// (los demás podrían ser interpretados por la consola de Windows).
function descripcionSegura(texto) {
  return String(texto || "").replace(/[^\wáéíóúüñÁÉÍÓÚÜÑ .,:;()?¿\/+-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
}

function publicar(nombre, opciones) {
  const proyectos = leerProyectos();
  const p = proyectos[nombre];
  if (!p) throw new Error(`No existe "${nombre}". Opciones: ${Object.keys(proyectos).join(", ")}`);
  if (!p.scriptId) throw new Error(`Falta el scriptId de "${nombre}" en scripts/apps-script.json (ver docs/PUBLICAR-APPS-SCRIPT.md).`);
  const deploymentId = idImplementacion(p.urlEnAppConfig, fs.readFileSync(path.join(RAIZ, "app-config.js"), "utf8"));
  if (!deploymentId) throw new Error(`No encontré ${p.urlEnAppConfig} en app-config.js.`);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apps-script-" + nombre + "-"));
  try {
    fs.writeFileSync(path.join(dir, ".clasp.json"), JSON.stringify({ scriptId: p.scriptId, rootDir: dir }));
    console.log(`\n1/3 Bajando el proyecto "${nombre}" como está hoy...`);
    clasp(["pull"], dir);

    const archivos = fs.readdirSync(dir);
    const eleccion = elegirArchivoRemoto(archivos, p.archivoRemoto);
    if (eleccion.error) throw new Error(eleccion.error);
    if (!archivos.includes("appsscript.json")) throw new Error("El proyecto no trajo appsscript.json: no sigo, para no cambiarle la configuración.");
    fs.copyFileSync(path.join(RAIZ, p.archivo), path.join(dir, eleccion.archivo));
    console.log(`2/3 ${p.archivo} -> ${eleccion.archivo}. Subiendo...`);
    clasp(["push", "--force"], dir);

    if (opciones.soloSubir) {
      console.log("Subido sin versión nueva (--solo-subir): el sitio sigue usando la versión anterior.");
      return;
    }
    console.log("3/3 Creando versión nueva en la implementación del sitio...");
    clasp(["deploy", "-i", deploymentId, "-d", versionDelRepo()], dir);
    console.log(`\nListo: "${nombre}" publicado. La URL no cambia.`);
    avisarImplementacionesViejas(dir, deploymentId);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { idImplementacion, elegirArchivoRemoto, leerProyectos, implementacionesViejas, lineaDeComando, descripcionSegura };

if (require.main === module) {
  const nombre = process.argv[2];
  if (!nombre) {
    console.log("Uso: node scripts/publicar-apps-script.js <" + Object.keys(leerProyectos()).join("|") + "> [--solo-subir]");
    process.exit(1);
  }
  try {
    publicar(nombre, { soloSubir: process.argv.includes("--solo-subir") });
  } catch (e) {
    console.error("\n" + e.message);
    process.exit(1);
  }
}
