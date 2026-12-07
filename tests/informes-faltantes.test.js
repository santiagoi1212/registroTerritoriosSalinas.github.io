// informes-predicacion/faltantes.js: quién falta informar y el link de WhatsApp.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../informes-predicacion/faltantes.js");

const pk = (anio, mes) => anio * 12 + (mes - 1); // mes 1..12

test("el mes que se informa es el anterior", () => {
  assert.equal(F.mesAnterior(new Date(2026, 11, 7)), pk(2026, 11));
  assert.equal(F.mesAnterior(new Date(2027, 0, 3)), pk(2026, 12), "en enero, diciembre del año anterior");
  assert.equal(F.mesTexto(pk(2026, 11)), "noviembre 2026");
});

test("faltan los que no tienen registro ese mes, sin contar precursores especiales", () => {
  const roster = [
    { grupo: 2, nombre: "Beto Díaz", estado: "" },
    { grupo: 1, nombre: "Ana Gómez", estado: "Precursor Regular" },
    { grupo: 1, nombre: "Carla Ruiz", estado: "Precursor Especial" },
    { grupo: 1, nombre: "Dino Paz", estado: "" },
  ];
  const rows = [
    { nombre: "ana gomez", periodKey: pk(2026, 11) },   // informó (sin tildes ni mayúsculas igual cuenta)
    { nombre: "Dino Paz", periodKey: pk(2026, 10) },    // informó otro mes
  ];
  assert.deepEqual(F.faltantes(roster, rows, pk(2026, 11)).map(p => p.nombre), ["Dino Paz", "Beto Díaz"],
    "ordenados por grupo y nombre");
});

test("celulares uruguayos a número de WhatsApp", () => {
  assert.equal(F.numeroWhatsApp("099 123 456"), "59899123456");
  assert.equal(F.numeroWhatsApp("99123456"), "59899123456");
  assert.equal(F.numeroWhatsApp("+598 99 123 456"), "59899123456");
  assert.equal(F.numeroWhatsApp("2622 1234"), null, "fijo");
  assert.equal(F.numeroWhatsApp(""), null);
});

test("mensaje y link de WhatsApp", () => {
  const texto = F.mensaje("Ana María Gómez", pk(2026, 11), "https://ejemplo/informes/");
  assert.match(texto, /^Hola Ana! .* informe de predicación de noviembre 2026\. Lo podés cargar acá: https:\/\/ejemplo\/informes\/ /);
  const link = F.linkWhatsApp("099123456", texto);
  assert.ok(link.startsWith("https://wa.me/59899123456?text="));
  assert.equal(decodeURIComponent(link.split("text=")[1]), texto);
  assert.equal(F.linkWhatsApp("", texto), null);
});

test("busca el teléfono por nombre sin tildes ni mayúsculas", () => {
  const tel = F.indiceTelefonos([{ nombre: "Beto Díaz", celular: "099111222" }]);
  assert.equal(tel("beto diaz"), "099111222");
  assert.equal(tel("Nadie"), "");
});
