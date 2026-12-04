// Tokens de sesión para los tests del backend de Publicadores: mismo
// formato que firma el login (firmarTokenApi_ en google-apps-script-auth.js)
// y verifica verificarSesion_ en google-apps-script-publicadores.js:
//   base64(JSON {u, r, n, exp}) + "." + base64(HMAC-SHA256(parte1, TOKEN_SECRET))
// Implementado acá con node:crypto, por separado de los scripts, así un
// test de ida y vuelta (login -> Publicadores) detecta si los dos dejan de
// coincidir.
"use strict";

const crypto = require("node:crypto");

const SECRETO_PRUEBA = "secreto-de-prueba-no-usar-en-produccion";
const PROPIEDADES_PRUEBA = { TOKEN_SECRET: SECRETO_PRUEBA };

function tokenFirmado({ usuario = "admin1", rol = "admin", nombre = "", grupo, exp, secreto = SECRETO_PRUEBA }) {
  const datos = { u: usuario, r: rol, n: nombre };
  if (grupo) datos.g = String(grupo);
  datos.exp = exp;
  const parte = Buffer.from(JSON.stringify(datos), "utf8").toString("base64");
  const firma = crypto.createHmac("sha256", Buffer.from(secreto, "utf8")).update(Buffer.from(parte, "utf8")).digest("base64");
  return parte + "." + firma;
}

module.exports = { SECRETO_PRUEBA, PROPIEDADES_PRUEBA, tokenFirmado };
