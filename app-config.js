window.APP_CONFIG = {
      AUTH_API_URL: 'https://script.google.com/macros/s/AKfycbwXu2ue7iLYsFtOMm8rEj6wEgcwEBYYcoiqlb3qpcYGtq0uanj5F9BXEUSupB-RJVg/exec',
      SHEETS_TERRITORIOS_CSV_URL: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vS-TxyDU1xvaMwDjc5GQxjglSfBUYTUyu2_NDcAsJ_v0ngaD8g_-WcmxsUd9921RF2q5I4bcscjsf6N/pub?gid=0&single=true&output=csv',
      WEBHOOK_URL: 'https://script.google.com/macros/s/AKfycbzroVoGmG6WJ9IONSNYMzfT9D7d381eTjzOOp5QiiRZypDlnVLeXBHSjQeMntbP6A/exec',

      // ===== Portal (nuevo) =====
      // Accesos del portal principal (portal.html).
      MAPA_TERRITORIOS_URL: 'https://registroterritoriossalinas.ngdesignstudio.com/',
      REGISTRO_TRANSPORTE_URL: 'https://registroterritoriossalinas.ngdesignstudio.com/transporte.html',

      // Planilla "Portal Salinas - Publicadores" (DPA / Uso de Datos / Datos Personales).
      // https://docs.google.com/spreadsheets/d/10iAtM2jSdqSOZ6ot0u-OILEm58BrO9dbnK_Lp4ks3qk/edit
      PUBLICADORES_CSV_URL: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRJha4oCj-GTyUJ3Zjxv8z2pmyaRogbq9A5wpG5TjO8doOjmMj2XbH7juSVapquALxWmARt_TAZTGU5/pub?gid=1214544104&single=true&output=csv',

      // URL del Apps Script (ver google-apps-script-publicadores.js) que permite
      // subir/borrar el DPA y el Uso de Datos desde el modal de Publicadores.
      // Dejar vacío si todavía no se desplegó: el modal muestra los datos igual,
      // solo sin la opción de subir/borrar.
      PUBLICADORES_API_URL: 'https://script.google.com/macros/s/AKfycbyTNEI8IV_Fi7rMcE3TxUhUHiviEWsRHVe2MDz61aFmSjYhempUq892nZQ6QkCjCRPL/exec',

      // Apps Script del widget "Informes de predicación" (ver
      // informes-predicacion/apps-script/Code.gs). Se usa acá para leer el
      // estado de actividad (Activo/Irregular/Inactivo) de cada publicador
      // y mostrarlo en el listado de Publicadores.
      INFORMES_PREDICACION_API_URL: 'https://script.google.com/macros/s/AKfycby7gYOXXCOk6BJVfV3nh1oz9D0kOWoKWJz0ECZ7FS1as4WEKVXlkRKfuKo23TI4RCEK/exec',

      // Apps Script de Traslado (ver google-apps-script-traslado.js): guarda
      // Pedidos, Ofrecimientos y Asignaciones en pestañas separadas. Lo usan
      // traslado.html y transporte.html. Vacío = siguen usando el script
      // anterior (una sola hoja mezclada) hasta que se despliegue el nuevo.
      TRASLADO_API_URL: 'https://script.google.com/macros/s/AKfycbxUDcsP5rupgSZzTEn7gLQFkl_zLiWJb8wnHxxmxdc-DgToy6kNxFLn_6S73gd9KAYb/exec',

      // Apps Script de la Votación Atalaya (ver votacion-atalaya/apps-script/Code.gs).
      // Vacío = la página muestra "todavía no está habilitada".
      VOTACION_ATALAYA_API_URL: 'https://script.google.com/macros/s/AKfycbwl5sTBTaEMWIoFm2e5D9pkL6en82WqAMEDq3mC55b_JcE_scy80qVPOaxAjIYmBYHG/exec',

      // Apps Script de la Votación para Discursante de la Conmemoración 2027
      // Es el MISMO script que la Atalaya (votacion-atalaya/apps-script/Code.gs).
      VOTACION_CONMEMORACION_API_URL: 'https://script.google.com/macros/s/AKfycbwl5sTBTaEMWIoFm2e5D9pkL6en82WqAMEDq3mC55b_JcE_scy80qVPOaxAjIYmBYHG/exec',

      // Votación Comité de dedicación (votacion-comite/): cada uno elige a 3.
      // También es el MISMO script (?v=comite).
      VOTACION_COMITE_API_URL: 'https://script.google.com/macros/s/AKfycbwl5sTBTaEMWIoFm2e5D9pkL6en82WqAMEDq3mC55b_JcE_scy80qVPOaxAjIYmBYHG/exec',

      // Votación día de Reunión del fin de semana (votacion-reunion/). También
      // es el MISMO script (?v=reunion). Privada: los resultados solo los ve
      // sinchausti (votacion-reunion/resultados.html, con sesión).
      VOTACION_REUNION_API_URL: 'https://script.google.com/macros/s/AKfycbwl5sTBTaEMWIoFm2e5D9pkL6en82WqAMEDq3mC55b_JcE_scy80qVPOaxAjIYmBYHG/exec',

      // Ya NO hace falta: el backend (google-apps-script-publicadores.js,
      // guardarDatosPersonales) marca sola la columna "DatosPersonales" (y
      // "DatosPersonalesFecha" si existe) en la hoja Publicadores cuando
      // alguien envía datos-personales.html. Dejar SIEMPRE vacío: la hoja
      // "DatosPersonales" tiene datos sensibles (salud, dirección, contacto
      // familiar) y este archivo es público (repo *.github.io) — si se
      // publica esa hoja como CSV y se pega el link acá, queda accesible
      // por internet para cualquiera.
      DATOS_PERSONALES_RESPUESTAS_CSV_URL: ''
};


