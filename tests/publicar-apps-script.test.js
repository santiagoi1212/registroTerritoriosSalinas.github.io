// scripts/publicar-apps-script.js: la parte que no habla con Google.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { idImplementacion, elegirArchivoRemoto, leerProyectos, implementacionesViejas, lineaDeComando, descripcionSegura } = require("../scripts/publicar-apps-script.js");

const RAIZ = path.join(__dirname, "..");

test("toma el ID de implementación de la URL de app-config", () => {
  const texto = "AUTH_API_URL: 'https://script.google.com/macros/s/AKfycbABC_123-x/exec',\nOTRA: 'x'";
  assert.equal(idImplementacion("AUTH_API_URL", texto), "AKfycbABC_123-x");
  assert.equal(idImplementacion("NO_ESTA", texto), null);
});

test("cada proyecto apunta a un archivo y a una URL que existen", () => {
  const appConfig = fs.readFileSync(path.join(RAIZ, "app-config.js"), "utf8");
  for (const [nombre, p] of Object.entries(leerProyectos())) {
    assert.ok(fs.existsSync(path.join(RAIZ, p.archivo)), nombre + ": no existe " + p.archivo);
    assert.match(idImplementacion(p.urlEnAppConfig, appConfig) || "", /^AKfyc/, nombre + ": " + p.urlEnAppConfig);
  }
});

test("elige el archivo de código a reemplazar sin adivinar", () => {
  assert.deepEqual(elegirArchivoRemoto(["appsscript.json", "Code.js"], ""), { archivo: "Code.js" });
  assert.deepEqual(elegirArchivoRemoto(["appsscript.json", "server.js", "codigo.js"], "server"), { archivo: "server.js" });
  assert.match(elegirArchivoRemoto(["appsscript.json", "a.js", "b.js"], "").error, /2 archivos/);
  assert.match(elegirArchivoRemoto(["appsscript.json", "Code.js"], "server").error, /no tiene "server"/);
});

test("detecta implementaciones viejas activas (no la del sitio ni @HEAD)", () => {
  const salida = "3 Deployments.\n- AKfycbHEAD @HEAD \n- AKfycbVIEJA_1 @25 - prueba\n- AKfycbSITIO @29 \n";
  assert.deepEqual(implementacionesViejas(salida, "AKfycbSITIO"), ["AKfycbVIEJA_1 @25 - prueba"]);
  assert.deepEqual(implementacionesViejas("1 Deployment.\n- AKfycbSITIO @29\n", "AKfycbSITIO"), []);
});

test("la descripción de la versión no lleva caracteres que la consola interprete", () => {
  assert.equal(descripcionSegura("7974e9f Partir publicadores.html & versiones ?v= > nul | x \"y\" %PATH%\n"),
    "7974e9f Partir publicadores.html versiones ?v nul x y PATH");
  assert.equal(descripcionSegura(""), "");
});

test("la línea de comando de Windows queda entre comillas y rechaza lo peligroso", () => {
  assert.equal(lineaDeComando(["deploy", "-i", "AKfycb_x-1", "-d", "abc Partir publicadores.html"]),
    'npx -y @google/clasp@2.4.2 deploy -i AKfycb_x-1 -d "abc Partir publicadores.html"');
  assert.throws(() => lineaDeComando(["-d", "a & del x"]), /no permitido/);
  assert.throws(() => lineaDeComando(["-d", 'a" & calc "']), /no permitido/);
});
