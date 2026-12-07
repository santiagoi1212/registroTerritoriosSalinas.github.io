// Versiones (?v=) de los JS y CSS propios que cargan las páginas.
//
// El navegador guarda los .js/.css y no los vuelve a pedir mientras la URL
// sea la misma: si se cambia un archivo y no se cambia su ?v=, los celulares
// siguen usando el viejo. Este script lo resuelve solo:
//
//   node scripts/versiones.js        -> a cada archivo que cambió le pone
//                                       ?v=<fecha y hora> en TODOS los HTML
//                                       y anota su huella en versiones.json
//   node scripts/versiones.js --ver  -> solo muestra qué está desactualizado
//
// El test tests/versiones.test.js falla si alguno quedó sin actualizar.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const RAIZ = path.join(__dirname, "..");
const ARCHIVO_VERSIONES = path.join(__dirname, "versiones.json");
const IGNORAR = new Set(["node_modules", ".git", ".claude", "tests", "scripts"]);

// <script src="..."> y <link href="..."> a .js/.css locales.
const RE_ASSET = /(<(?:script[^>]*?\ssrc|link[^>]*?\shref)=")([^"]+?\.(?:js|css))(\?v=[^"]*)?(")/g;

function listarHtml(dir = RAIZ) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(listarHtml(p));
    else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

const rel = (p) => path.relative(RAIZ, p).split(path.sep).join("/");
const esLocal = (url) => !/^(https?:)?\/\//.test(url);

// Huella del contenido sin depender de los fines de línea (Windows/CRLF vs
// GitHub/LF): si no, el test fallaría en una compu y no en la otra.
function huella(archivo) {
  const texto = fs.readFileSync(archivo, "utf8").replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(texto).digest("hex").slice(0, 16);
}

// Todas las referencias: [{ html, asset (ruta del repo), v (sin "?v=") }]
function referencias() {
  const out = [];
  for (const html of listarHtml()) {
    const texto = fs.readFileSync(html, "utf8");
    for (const m of texto.matchAll(RE_ASSET)) {
      if (!esLocal(m[2])) continue;
      const asset = rel(path.resolve(path.dirname(html), m[2]));
      out.push({ html: rel(html), asset, v: m[3] ? m[3].slice(3) : null });
    }
  }
  return out;
}

function leerVersiones() {
  try { return JSON.parse(fs.readFileSync(ARCHIVO_VERSIONES, "utf8")); } catch (e) { return {}; }
}

// Problemas encontrados (lista de textos). Vacía = todo en orden.
function revisar() {
  const anotadas = leerVersiones();
  const problemas = [];
  const porAsset = new Map();
  for (const r of referencias()) {
    if (!porAsset.has(r.asset)) porAsset.set(r.asset, []);
    porAsset.get(r.asset).push(r);
  }
  for (const [asset, refs] of porAsset) {
    if (!fs.existsSync(path.join(RAIZ, asset))) { problemas.push(`${asset}: no existe (lo carga ${refs[0].html})`); continue; }
    const sinV = refs.filter(r => !r.v);
    if (sinV.length) problemas.push(`${asset}: sin ?v= en ${sinV.map(r => r.html).join(", ")}`);
    const vs = [...new Set(refs.filter(r => r.v).map(r => r.v))];
    if (vs.length > 1) problemas.push(`${asset}: versiones distintas (${vs.join(", ")}) entre ${refs.map(r => r.html).join(", ")}`);
    const a = anotadas[asset];
    if (!a) problemas.push(`${asset}: no está en scripts/versiones.json`);
    else {
      if (a.huella !== huella(path.join(RAIZ, asset))) problemas.push(`${asset}: cambió y su ?v= sigue en ${a.v}`);
      if (vs.length === 1 && vs[0] !== a.v) problemas.push(`${asset}: los HTML dicen ?v=${vs[0]} y versiones.json ${a.v}`);
    }
  }
  return problemas;
}

function sello(fecha = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return fecha.getFullYear() + p(fecha.getMonth() + 1) + p(fecha.getDate()) + p(fecha.getHours()) + p(fecha.getMinutes());
}

// Pone versión nueva a los archivos que cambiaron (o que no tenían) y la
// escribe en todos los HTML que los cargan.
function actualizar() {
  const anotadas = leerVersiones();
  const refs = referencias();
  const nuevo = sello();
  const cambiados = new Map(); // asset -> v
  for (const asset of new Set(refs.map(r => r.asset))) {
    const abs = path.join(RAIZ, asset);
    if (!fs.existsSync(abs)) continue;
    const h = huella(abs);
    const a = anotadas[asset];
    const vsHtml = new Set(refs.filter(r => r.asset === asset).map(r => r.v));
    const enOrden = a && a.huella === h && vsHtml.size === 1 && vsHtml.has(a.v);
    if (enOrden) continue;
    // Primera vez que se anota (sin huella previa): si todas las páginas ya
    // usan la misma versión, se respeta; si no, versión nueva.
    const unicaHtml = vsHtml.size === 1 && !vsHtml.has(null) ? [...vsHtml][0] : null;
    const v = a ? (a.huella === h ? a.v : nuevo) : (unicaHtml || nuevo);
    anotadas[asset] = { v, huella: h };
    cambiados.set(asset, v);
  }
  if (!cambiados.size) return [];
  for (const html of listarHtml()) {
    const texto = fs.readFileSync(html, "utf8");
    const nuevoTexto = texto.replace(RE_ASSET, (todo, ini, url, _v, fin) => {
      if (!esLocal(url)) return todo;
      const asset = rel(path.resolve(path.dirname(html), url));
      return cambiados.has(asset) ? ini + url + "?v=" + cambiados.get(asset) + fin : todo;
    });
    if (nuevoTexto !== texto) fs.writeFileSync(html, nuevoTexto);
  }
  const ordenadas = Object.fromEntries(Object.keys(anotadas).sort().map(k => [k, anotadas[k]]));
  fs.writeFileSync(ARCHIVO_VERSIONES, JSON.stringify(ordenadas, null, 2) + "\n");
  return [...cambiados].map(([a, v]) => `${a} -> ?v=${v}`);
}

module.exports = { revisar, actualizar, referencias, huella };

if (require.main === module) {
  if (process.argv.includes("--ver")) {
    const p = revisar();
    console.log(p.length ? p.join("\n") : "Todas las versiones están al día.");
    process.exit(p.length ? 1 : 0);
  }
  const hechos = actualizar();
  console.log(hechos.length ? "Versiones nuevas:\n  " + hechos.join("\n  ") : "Nada que actualizar.");
}
