// Tests del menú del portal (index.html): qué secciones ve cada rol y que
// los links del menú y de la pantalla sin sesión apunten a páginas que
// existen. La definición (ACCESOS) y accesoPermitido viven en un <script>
// de la página: se extraen del HTML y se evalúan solas.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const HTML = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");

function extraer(desde, hasta) {
  const i = HTML.indexOf(desde);
  assert.ok(i !== -1, "no se encontró " + desde);
  const j = HTML.indexOf(hasta, i);
  return HTML.slice(i, j + hasta.length);
}

const codigo = [
  extraer("const ACCESOS = [", "\n];"),
  extraer("const ACCESOS_POR_ROL =", ";"),
  extraer("function rolNormalizado(", "\n}"),
  extraer("function accesoPermitido(", "\n}"),
].join("\n");
const { ACCESOS, accesoPermitido } = new Function(codigo + "\nreturn { ACCESOS, accesoPermitido };")();

// Lo mismo que filtra renderSidebarNav: lo que aparece en el menú, y si está habilitado.
function menu(rol, usuario) {
  return ACCESOS
    .filter(a => !a.oculto && (!a.usuarios || a.usuarios.includes(usuario)))
    .map(a => ({ titulo: a.title, habilitado: accesoPermitido(a, rol) }));
}
const habilitados = (rol, usuario) => menu(rol, usuario).filter(x => x.habilitado).map(x => x.titulo);

test("portal: todos los links del menú apuntan a archivos que existen", () => {
  ACCESOS.forEach(a => {
    const archivo = a.href.split("?")[0];
    assert.ok(fs.existsSync(path.join(RAIZ, archivo)), a.title + " -> " + archivo);
  });
});

test("portal: los links de la pantalla sin sesión existen y son el informe, los datos personales y Transporte", () => {
  const bloque = extraer('<div id="locked"', '<div id="home"');
  const links = [...bloque.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(links.sort(), ["./datos-personales.html", "./informes/index.html", "./traslado.html"]);
  links.forEach(l => assert.ok(fs.existsSync(path.join(RAIZ, l)), l));
});

test("portal: el publicador ve las secciones sin candado, no las de administración", () => {
  const ve = habilitados("publicador", "ana");
  ["Mapa de Territorios", "Llenar datos personales", "Informes por grupo", "Informe de predicación"].forEach(t => assert.ok(ve.includes(t), t));
  ["Publicadores", "Organizar grupos", "Informes de predicación", "Inactivos e irregulares"].forEach(t => assert.ok(!ve.includes(t), t));
});

test("portal: el rol territorios ve lo de un publicador más Publicadores, Inactivos e Informes faltantes", () => {
  const extra = ["Publicadores", "Inactivos e irregulares", "Informes faltantes"];
  assert.deepEqual(habilitados("territorios", "x").filter(t => !extra.includes(t)), habilitados("publicador", "x"));
  extra.forEach(t => assert.ok(habilitados(" Territorios ", "x").includes(t), t + " (sin importar mayúsculas ni espacios)"));
  ["Organizar grupos", "Informes de predicación", "Registro de cambios"].forEach(t => assert.ok(!habilitados("territorios", "x").includes(t), t));
});

test("portal: el capitán ve además la administración, pero no Administradores", () => {
  const ve = habilitados("capitan", "juan");
  ["Publicadores", "Organizar grupos", "Informes de predicación", "Inactivos e irregulares"].forEach(t => assert.ok(ve.includes(t), t));
  assert.ok(!ve.includes("Administradores"));
});

test("portal: Administradores y Registro de accesos aparecen solo para sinchausti", () => {
  const titulos = (u) => menu("admin", u).map(x => x.titulo);
  assert.ok(titulos("sinchausti").includes("Administradores"));
  assert.ok(titulos("sinchausti").includes("Registro de accesos"));
  assert.ok(!titulos("otroadmin").includes("Administradores"));
  assert.ok(!titulos("otroadmin").includes("Registro de accesos"));
});

test("portal: Asistencia a las reuniones aparece solo para laviles y sinchausti, con cualquier rol", () => {
  ["admin", "capitan", "territorios", "publicador"].forEach(rol => {
    ["laviles", "sinchausti"].forEach(u => assert.ok(habilitados(rol, u).includes("Asistencia a las reuniones"), rol + " " + u));
    assert.ok(!menu(rol, "otro").some(x => x.titulo === "Asistencia a las reuniones"), rol);
  });
});

test("portal: Registro de Transporte está oculto para todos", () => {
  ["admin", "capitan", "publicador"].forEach(r => assert.ok(!menu(r, "sinchausti").some(x => x.titulo === "Registro de Transporte"), r));
});

test("portal: cada página del menú carga app-auth.js con versión (para no usar una copia vieja guardada)", () => {
  ACCESOS.forEach(a => {
    const archivo = path.join(RAIZ, a.href.split("?")[0]);
    const html = fs.readFileSync(archivo, "utf8");
    const tag = html.match(/<script[^>]+src="[^"]*app-auth\.js[^"]*"/);
    if (!tag) return; // página que no usa sesión
    assert.match(tag[0], /app-auth\.js\?v=/, a.href);
  });
});
