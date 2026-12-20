// Exportación en PDF de la ficha de un publicador (botón "Exportar PDF" de
// la ficha en publicadores.html), o de las fichas de todo un grupo en un
// solo PDF (botón "PDF del grupo" en la tabla de Publicadores).
//
// El PDF tiene, en este orden:
//   1. Datos principales (grupo, sexo, estado, actividad, DPA, Uso de Datos…)
//   2. Historial de predicación (todos los meses desde su primer informe;
//      los meses sin informe figuran como "No informó")
//   3. Datos personales (el formulario de datos-personales.html)
//   4. La Autorización de Uso de Datos adjunta: si es PDF se agregan sus
//      páginas; si es imagen va en una página propia.
//
// Las librerías (jsPDF + autotable, y pdf-lib solo si hay que unir un PDF)
// se bajan recién al exportar, para no cargarle peso a la página.
(function (global) {
  'use strict';

  var LIBS = {
    jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    autotable: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
    pdflib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js'
  };
  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  var cargados = {};
  function cargarScript(url) {
    if (!cargados[url]) {
      cargados[url] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = url;
        s.onload = resolve;
        s.onerror = function () { delete cargados[url]; reject(new Error('No se pudo cargar ' + url)); };
        document.head.appendChild(s);
      });
    }
    return cargados[url];
  }

  function normalizar(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function mesTexto(pk) { return MESES[pk % 12] + ' ' + Math.floor(pk / 12); }

  function participo(r) {
    if (!r) return false;
    if (r.participo === true) return true;
    if (r.participo === false) return false;
    return typeof r.horas === 'number' && r.horas > 0;
  }

  // Filas de ?action=cache de esa persona -> meses del más nuevo al más
  // viejo, desde su primer informe hasta el último mes con informes de
  // alguien (así se ven también los meses que no informó).
  function armarHistorial(nombre, rows) {
    var clave = normalizar(nombre);
    var todos = (rows || []).filter(function (r) { return r && r.periodKey != null && !isNaN(Number(r.periodKey)); });
    var suyos = {};
    todos.forEach(function (r) {
      if (normalizar(r.nombre) !== clave) return;
      var pk = Number(r.periodKey);
      // Si hubiera dos filas del mismo mes, gana la que dice que participó.
      if (!suyos[pk] || (!participo(suyos[pk]) && participo(r))) suyos[pk] = r;
    });
    var propios = Object.keys(suyos).map(Number);
    if (!propios.length) return { meses: [], resumen: { informados: 0, participo: 0, horas: 0, cursos: 0 } };

    var desde = Math.min.apply(null, propios);
    var hasta = Math.max.apply(null, todos.map(function (r) { return Number(r.periodKey); }));
    var meses = [];
    var resumen = { informados: 0, participo: 0, horas: 0, cursos: 0 };
    for (var pk = hasta; pk >= desde; pk--) {
      var r = suyos[pk] || null;
      var part = participo(r);
      if (r) resumen.informados++;
      if (part) resumen.participo++;
      if (r && typeof r.horas === 'number') resumen.horas += r.horas;
      if (r && typeof r.cursos === 'number') resumen.cursos += r.cursos;
      meses.push({
        periodKey: pk,
        mes: mesTexto(pk),
        informo: !!r,
        participo: part,
        situacion: r ? String(r.situacion || '') : '',
        cursos: r && typeof r.cursos === 'number' ? r.cursos : null,
        horas: r && typeof r.horas === 'number' ? r.horas : null,
        credito: r && typeof r.credito === 'number' ? r.credito : null,
        comentario: r && r.comentario ? String(r.comentario) : ''
      });
    }
    return { meses: meses, resumen: resumen };
  }

  function nombreArchivo(nombre, prefijo) {
    var hoy = new Date();
    var f = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0');
    return (prefijo || 'Ficha') + ' ' + String(nombre).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ' + f + '.pdf';
  }

  function base64ABytes(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // Cualquier imagen que el navegador sepa mostrar -> JPEG (lo que jsPDF
  // embebe seguro), con sus medidas.
  function imagenAJpeg(base64, mimeType) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        resolve({ dataUrl: c.toDataURL('image/jpeg', 0.9), ancho: c.width, alto: c.height });
      };
      img.onerror = function () { reject(new Error('El navegador no pudo abrir la imagen (' + mimeType + ')')); };
      img.src = 'data:' + mimeType + ';base64,' + base64;
    });
  }

  // ---------------------------------------------------------------
  // Pedidos
  // ---------------------------------------------------------------
  async function traerJson(url) {
    var res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function traerDatosPersonales(cfg, nombre, token) {
    var data = await traerJson(cfg.PUBLICADORES_API_URL + '?action=datosPersonales&nombre=' + encodeURIComponent(nombre) +
      '&token=' + encodeURIComponent(token || '') + '&t=' + Date.now());
    if (!data || data.status !== 'ok') throw new Error((data && (data.message || data.error)) || 'Error al cargar los datos personales');
    return data.datos || null;
  }

  async function traerHistorial(cfg, nombre) {
    if (!cfg.INFORMES_PREDICACION_API_URL || !global.InformesCache) throw new Error('Falta configurar Informes de predicación');
    var data = await global.InformesCache.obtener(cfg.INFORMES_PREDICACION_API_URL, {});
    return armarHistorial(nombre, data && data.rows);
  }

  async function traerDocumentoUsoDatos(cfg, nombre, token) {
    var data = await traerJson(cfg.PUBLICADORES_API_URL + '?action=documentoUsoDatos&nombre=' + encodeURIComponent(nombre) +
      '&token=' + encodeURIComponent(token || '') + '&t=' + Date.now());
    if (!data || data.status !== 'ok') {
      var msg = (data && (data.message || data.error)) || 'Error al traer el documento';
      if (/no reconocida/i.test(msg)) msg = 'falta publicar la versión nueva del Apps Script de Publicadores';
      else if (/DriveApp/i.test(msg)) msg = 'el Apps Script de Publicadores no tiene permiso de Drive: en el editor ejecutá autorizarDrive y publicá una versión nueva';
      throw new Error(msg);
    }
    return data;
  }

  // ---------------------------------------------------------------
  // Armado del PDF
  // ---------------------------------------------------------------
  var COLOR = [30, 64, 175];
  var MARGEN = 14;

  function titulo(doc, texto, y) {
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(COLOR[0], COLOR[1], COLOR[2]);
    doc.text(texto, MARGEN, y);
    doc.setDrawColor(COLOR[0], COLOR[1], COLOR[2]); doc.setLineWidth(0.4);
    doc.line(MARGEN, y + 1.8, doc.internal.pageSize.getWidth() - MARGEN, y + 1.8);
    doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    return y + 6;
  }

  function aviso(doc, texto, y) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(9.5); doc.setTextColor(100, 100, 100);
    var lineas = doc.splitTextToSize(texto, doc.internal.pageSize.getWidth() - 2 * MARGEN);
    doc.text(lineas, MARGEN, y + 4);
    doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    return y + 4 + lineas.length * 4.5 + 4;
  }

  function tablaClaveValor(doc, filas, y) {
    doc.autoTable({
      startY: y,
      body: filas,
      theme: 'grid',
      margin: { left: MARGEN, right: MARGEN },
      styles: { fontSize: 9.5, cellPadding: 1.8, overflow: 'linebreak' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 58, fillColor: [241, 245, 249] } }
    });
    return doc.lastAutoTable.finalY + 8;
  }

  function seccionPrincipales(doc, p, y) {
    y = titulo(doc, 'Datos principales', y);
    var actividad = !p.actividad || p.actividad.code === 'sin-info'
      ? 'Falta información (menos de 6 meses de informes)'
      : p.actividad.label;
    var filas = [
      ['Nombre', p.nombre || ''],
      ['Sexo', p.sexo || '—'],
      ['Estado', (p.estado && p.estado.length) ? p.estado.join(' / ') : '—'],
      ['Actividad en la predicación', actividad],
      ['Última situación informada', p.situacionInforme || '—']
    ];
    if (p.notas) filas.push(['Notas', p.notas]);
    return tablaClaveValor(doc, filas, y);
  }

  // ---- Historial con el formato del Registro de publicador ----
  var CELESTE = [238, 241, 251];

  function casilla(doc, x, y, marcada) {
    doc.setDrawColor(90, 90, 90); doc.setLineWidth(0.25);
    doc.rect(x, y, 3.4, 3.4);
    if (marcada) {
      doc.setDrawColor(40, 40, 40); doc.setLineWidth(0.45);
      doc.line(x + 0.7, y + 1.8, x + 1.4, y + 2.7);
      doc.line(x + 1.4, y + 2.7, x + 2.8, y + 0.7);
    }
  }

  function casillaConTexto(doc, x, y, marcada, texto) {
    casilla(doc, x, y - 3, marcada);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    doc.text(texto, x + 4.8, y);
    return x + 4.8 + doc.getTextWidth(texto) + 5;
  }

  function campoRelleno(doc, etiqueta, valor, x, y, ancho) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    doc.text(etiqueta, x, y);
    var xv = x + doc.getTextWidth(etiqueta) + 1.5;
    doc.setFillColor(CELESTE[0], CELESTE[1], CELESTE[2]);
    doc.rect(xv, y - 3.8, ancho - (xv - x), 5, 'F');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(70, 70, 70);
    doc.text(String(valor || ''), xv + 1.2, y);
    doc.setTextColor(0, 0, 0);
  }

  function tieneEstado(p, nombre) {
    return (p.estado || []).some(function (e) { return normalizar(e) === normalizar(nombre); });
  }

  // Meses del historial -> años de servicio (septiembre a agosto; el año de
  // servicio 2026 va de septiembre 2025 a agosto 2026), del más nuevo al más
  // viejo. Los meses fuera del historial (antes de su primer informe o
  // después del último mes con datos) quedan en blanco, sin casillas.
  function armarAniosServicio(meses) {
    var porPk = {};
    (meses || []).forEach(function (m) { porPk[m.periodKey] = m; });
    var anios = {};
    (meses || []).forEach(function (m) {
      var a = Math.floor(m.periodKey / 12) + (m.periodKey % 12 >= 8 ? 1 : 0);
      anios[a] = true;
    });
    return Object.keys(anios).map(Number).sort(function (a, b) { return b - a; }).map(function (anio) {
      var inicio = (anio - 1) * 12 + 8;
      var filas = [], total = 0;
      for (var pk = inicio; pk < inicio + 12; pk++) {
        var m = porPk[pk] || null;
        if (m && m.horas) total += m.horas;
        filas.push({ mes: MESES[pk % 12], dato: m });
      }
      return { anio: anio, filas: filas, total: total };
    });
  }

  function notasDelMes(m) {
    if (!m) return '';
    if (!m.informo) return 'No informó';
    var partes = [];
    var sit = normalizar(m.situacion);
    if (sit.indexOf('regular') !== -1) partes.push('Precursor regular');
    else if (sit.indexOf('especial') !== -1) partes.push('Precursor especial');
    if (m.credito != null) partes.push('Crédito: ' + m.credito + ' h' + (m.comentario ? ' (' + m.comentario + ')' : ''));
    return partes.join(' · ');
  }

  function esAuxiliar(m) {
    return !!m && m.informo && normalizar(m.situacion).indexOf('auxiliar') !== -1;
  }

  function tablaAnioServicio(doc, a, y) {
    var alto = doc.internal.pageSize.getHeight();
    if (y + 112 > alto - 14) { doc.addPage(); y = 20; }
    doc.autoTable({
      startY: y,
      head: [['Año de servicio\n' + a.anio, 'Participación\nen el\nministerio', 'Cursos\nbíblicos', 'Precursor\nauxiliar',
        'Horas\n(Si es precursor o\nmisionero que sirve\nen el campo)', 'Notas']],
      body: a.filas.map(function (f) {
        var m = f.dato;
        return [f.mes, '', m && m.cursos ? m.cursos : '', '', m && m.horas ? m.horas : '', notasDelMes(m)];
      }),
      foot: [[{ content: 'Total', colSpan: 4, styles: { halign: 'right' } }, a.total || '', '']],
      theme: 'grid',
      margin: { left: MARGEN, right: MARGEN },
      styles: { fontSize: 9.5, cellPadding: 1.6, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], valign: 'middle', minCellHeight: 6.8 },
      headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center', fontSize: 9 },
      footStyles: { fillColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 30 },
        1: { cellWidth: 25, halign: 'center' },
        2: { cellWidth: 24, halign: 'center', fillColor: CELESTE },
        3: { cellWidth: 24, halign: 'center' },
        4: { cellWidth: 33, halign: 'center', fillColor: CELESTE },
        5: { fillColor: CELESTE, fontSize: 8 }
      },
      didParseCell: function (d) {
        if (d.section === 'foot' && d.column.index >= 4) d.cell.styles.fillColor = CELESTE;
        if (d.section === 'body' && d.column.index === 5 && d.cell.raw === 'No informó') d.cell.styles.textColor = [185, 28, 28];
      },
      didDrawCell: function (d) {
        if (d.section !== 'body' || (d.column.index !== 1 && d.column.index !== 3)) return;
        var m = a.filas[d.row.index].dato;
        if (!m) return;
        var marcada = d.column.index === 1 ? m.participo : esAuxiliar(m);
        casilla(doc, d.cell.x + d.cell.width / 2 - 1.7, d.cell.y + d.cell.height / 2 - 1.7, marcada);
      }
    });
    return doc.lastAutoTable.finalY + 8;
  }

  function seccionHistorial(doc, p, hist, datos, error, y) {
    if (y + 60 > doc.internal.pageSize.getHeight() - 14) { doc.addPage(); y = 20; }
    var ancho = doc.internal.pageSize.getWidth();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text('REGISTRO DE PUBLICADOR DE LA CONGREGACIÓN', ancho / 2, y + 2, { align: 'center' });
    y += 10;

    datos = datos || {};
    var mujer = normalizar(p.sexo) === 'femenino';
    var hombre = normalizar(p.sexo) === 'masculino';
    campoRelleno(doc, 'Nombre:', p.nombre, MARGEN, y, ancho - 2 * MARGEN);
    y += 6.5;
    var anchoIzq = 112;
    campoRelleno(doc, 'Fecha de nacimiento:', datos.fechaNacimiento, MARGEN, y, anchoIzq);
    casillaConTexto(doc, MARGEN + anchoIzq + 6, y, hombre, 'Hombre');
    casillaConTexto(doc, MARGEN + anchoIzq + 38, y, mujer, 'Mujer');
    y += 6.5;
    campoRelleno(doc, 'Fecha de bautismo:', datos.fechaBautismo, MARGEN, y, anchoIzq);
    casillaConTexto(doc, MARGEN + anchoIzq + 6, y, false, 'Otras ovejas');
    casillaConTexto(doc, MARGEN + anchoIzq + 38, y, false, 'Ungido');
    y += 7;
    var x = MARGEN;
    x = casillaConTexto(doc, x, y, tieneEstado(p, 'Anciano'), 'Anciano');
    x = casillaConTexto(doc, x, y, tieneEstado(p, 'Siervo Ministerial'), 'Siervo ministerial');
    x = casillaConTexto(doc, x, y, tieneEstado(p, 'Precursor Regular'), 'Precursor regular');
    x = casillaConTexto(doc, x, y, tieneEstado(p, 'Precursor Especial'), 'Precursor especial');
    casillaConTexto(doc, x, y, false, 'Misionero');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    y += 6;

    if (error) return aviso(doc, 'No se pudo cargar el historial: ' + error, y);
    if (!hist.meses.length) return aviso(doc, 'No hay informes de predicación registrados con este nombre.', y);
    armarAniosServicio(hist.meses).forEach(function (a) { y = tablaAnioServicio(doc, a, y); });
    return y;
  }

  function seccionDatosPersonales(doc, datos, campos, error, y) {
    y = titulo(doc, 'Datos personales', y);
    if (error) return aviso(doc, 'No se pudieron cargar los datos personales: ' + error, y);
    if (!datos) return aviso(doc, 'Todavía no completó el formulario de datos personales.', y);
    var filas = campos.map(function (f) {
      var v = datos[f.campo];
      if (f.tipo === 'radio') v = v === 'Si' ? 'Sí' : (v || '');
      return [f.label, v ? String(v) : '—'];
    });
    return tablaClaveValor(doc, filas, y);
  }

  function pieDePagina(doc, nombre, paginasExtra) {
    var propias = doc.getNumberOfPages();
    var n = propias + (paginasExtra || 0);
    var ancho = doc.internal.pageSize.getWidth();
    var alto = doc.internal.pageSize.getHeight();
    for (var i = 1; i <= propias; i++) {
      doc.setPage(i);
      doc.setFontSize(8); doc.setTextColor(120, 120, 120);
      doc.text('Congregación Salinas · ' + nombre + ' · Documento con datos personales: uso confidencial', MARGEN, alto - 8);
      doc.text('Página ' + i + ' de ' + n, ancho - MARGEN, alto - 8, { align: 'right' });
    }
    doc.setTextColor(0, 0, 0);
  }

  // Página del Uso de Datos cuando el documento es una imagen.
  function paginaImagenUsoDatos(doc, img) {
    doc.addPage();
    var y = titulo(doc, 'Autorización de Uso de Datos', 20);
    var anchoMax = doc.internal.pageSize.getWidth() - 2 * MARGEN;
    var altoMax = doc.internal.pageSize.getHeight() - y - 16;
    var escala = Math.min(anchoMax / img.ancho, altoMax / img.alto);
    doc.addImage(img.dataUrl, 'JPEG', MARGEN, y + 2, img.ancho * escala, img.alto * escala);
  }

  async function descargar(bytes, nombre) {
    var blob = new Blob([bytes], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  // Arma la ficha de UNA persona y devuelve { bytes, avisos } sin descargar.
  // opciones: { campos (los de datos personales), token }
  async function generar(p, opciones) {
    opciones = opciones || {};
    var cfg = global.APP_CONFIG || {};
    if (!cfg.PUBLICADORES_API_URL) throw new Error('Falta configurar PUBLICADORES_API_URL en app-config.js');

    var conDocumento = !!(p.usoDatos && p.linkAutorizacion);
    var resultados = await Promise.allSettled([
      cargarScript(LIBS.jspdf).then(function () { return cargarScript(LIBS.autotable); }),
      traerHistorial(cfg, p.nombre),
      traerDatosPersonales(cfg, p.nombre, opciones.token),
      conDocumento ? traerDocumentoUsoDatos(cfg, p.nombre, opciones.token) : Promise.resolve(null)
    ]);
    if (resultados[0].status === 'rejected') throw resultados[0].reason;
    var err = function (r) { return r.status === 'rejected' ? String((r.reason && r.reason.message) || r.reason) : null; };
    var hist = resultados[1].value, errHist = err(resultados[1]);
    var datos = resultados[2].value, errDatos = err(resultados[2]);
    var docUso = resultados[3].value, errDoc = err(resultados[3]);
    var avisos = [];

    var doc = new global.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    doc.setProperties({ title: 'Ficha de ' + p.nombre, subject: 'Exportación de datos del publicador', creator: 'Portal Salinas' });

    doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
    doc.text(p.nombre || 'Publicador', MARGEN, 20);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90, 90, 90);
    var A = global.PublicadoresApp || {};
    doc.text('Ficha del publicador · Congregación Salinas · Exportado el ' + (A.formatFecha ? A.formatFecha(new Date()) : new Date().toLocaleDateString('es')), MARGEN, 26);
    doc.setTextColor(0, 0, 0);

    var y = seccionPrincipales(doc, p, 34);
    y = seccionHistorial(doc, p, hist, datos, errHist, y);
    y = seccionDatosPersonales(doc, datos, opciones.campos || [], errDatos, y);

    // Uso de Datos: la sección dice qué se adjunta; el documento va al final.
    var esPdf = false, imagen = null;
    y = titulo(doc, 'Autorización de Uso de Datos', y);
    if (!conDocumento) {
      y = aviso(doc, p.usoDatos ? 'Figura como autorizado, pero no hay documento subido.'
        : (p.usoDatosNo ? 'No autoriza el uso de datos.' : 'Pendiente: no hay documento subido.'), y);
    } else if (errDoc || !docUso || docUso.sinDocumento) {
      var motivo = errDoc || 'no se encontró el archivo';
      y = aviso(doc, 'No se pudo adjuntar el documento. Se puede ver en: ' + p.linkAutorizacion, y);
      avisos.push('No se adjuntó el Uso de Datos: ' + motivo);
    } else if (/pdf/i.test(docUso.mimeType)) {
      esPdf = true;
      y = aviso(doc, 'Se adjunta en las páginas siguientes (' + docUso.nombreArchivo + ').', y);
    } else if (/^image\//i.test(docUso.mimeType)) {
      try {
        imagen = await imagenAJpeg(docUso.base64, docUso.mimeType);
        y = aviso(doc, 'Se adjunta en la página siguiente (' + docUso.nombreArchivo + ').', y);
      } catch (e) {
        y = aviso(doc, 'No se pudo adjuntar la imagen (' + e.message + '). Link: ' + p.linkAutorizacion, y);
        avisos.push('No se adjuntó el Uso de Datos: ' + e.message);
      }
    } else {
      y = aviso(doc, 'El documento es de un tipo que no se puede adjuntar (' + docUso.mimeType + '). Link: ' + p.linkAutorizacion, y);
      avisos.push('No se adjuntó el Uso de Datos: tipo ' + docUso.mimeType);
    }
    if (imagen) paginaImagenUsoDatos(doc, imagen);

    // El PDF adjunto se abre antes del pie, para que "Página X de N" cuente
    // también sus páginas.
    var adjunto = null;
    if (esPdf) {
      try {
        await cargarScript(LIBS.pdflib);
        adjunto = await global.PDFLib.PDFDocument.load(base64ABytes(docUso.base64), { ignoreEncryption: true });
      } catch (e) {
        avisos.push('No se pudo abrir el PDF del Uso de Datos: ' + e.message);
      }
    }
    pieDePagina(doc, p.nombre, adjunto ? adjunto.getPageCount() : 0);

    var bytes = doc.output('arraybuffer');
    if (adjunto) {
      try {
        var salida = await global.PDFLib.PDFDocument.load(bytes);
        var paginas = await salida.copyPages(adjunto, adjunto.getPageIndices());
        paginas.forEach(function (pg) { salida.addPage(pg); });
        bytes = await salida.save();
      } catch (e) {
        avisos.push('No se pudo unir el PDF del Uso de Datos: ' + e.message);
      }
    }

    if (errHist) avisos.push('Historial: ' + errHist);
    if (errDatos) avisos.push('Datos personales: ' + errDatos);
    return { bytes: bytes, avisos: avisos };
  }

  // Solo estos usuarios generan PDF de publicadores, sin importar el rol (ni
  // siquiera otro admin). El backend lo exige para el documento de Uso de
  // Datos (USUARIOS_PDF en google-apps-script-publicadores.js).
  var USUARIOS_PDF = ['laviles', 'sinchausti'];
  function puedeExportar() {
    var a = global.AuthApp;
    if (!a || !a.isLogged || !a.isLogged() || !a.getUsername) return false;
    return USUARIOS_PDF.indexOf(String(a.getUsername() || '').trim().toLowerCase()) !== -1;
  }
  function exigirPermiso() {
    if (!puedeExportar()) throw new Error('Tu usuario no tiene permiso para generar el PDF');
  }

  async function exportar(p, opciones) {
    exigirPermiso();
    var r = await generar(p, opciones);
    await descargar(r.bytes, nombreArchivo(p.nombre));
    return { avisos: r.avisos };
  }

  // Todas las fichas de un grupo en un solo PDF, en el orden de la lista.
  // De a una persona por vez: cada ficha hace 2 o 3 pedidos al Apps Script
  // y muchos a la vez lo saturan. Si una ficha falla, sigue con las demás y
  // lo avisa.
  // opciones: { campos, token, grupo, alProgreso(hechas, total, nombre) }
  async function exportarGrupo(personas, opciones) {
    exigirPermiso();
    opciones = opciones || {};
    if (!personas || !personas.length) throw new Error('No hay personas en el grupo');
    await cargarScript(LIBS.pdflib);
    var salida = await global.PDFLib.PDFDocument.create();
    salida.setTitle('Fichas del grupo ' + (opciones.grupo || ''));
    var avisos = [], incluidas = 0;
    for (var i = 0; i < personas.length; i++) {
      var p = personas[i];
      if (opciones.alProgreso) opciones.alProgreso(i, personas.length, p.nombre);
      try {
        var r = await generar(p, opciones);
        var ficha = await global.PDFLib.PDFDocument.load(r.bytes);
        var paginas = await salida.copyPages(ficha, ficha.getPageIndices());
        paginas.forEach(function (pg) { salida.addPage(pg); });
        incluidas++;
        r.avisos.forEach(function (a) { avisos.push(p.nombre + ': ' + a); });
      } catch (e) {
        avisos.push(p.nombre + ': no se pudo armar la ficha (' + ((e && e.message) || e) + ')');
      }
    }
    if (opciones.alProgreso) opciones.alProgreso(personas.length, personas.length, '');
    if (!incluidas) throw new Error(avisos[0] || 'No se pudo armar ninguna ficha');
    await descargar(await salida.save(), nombreArchivo('grupo ' + (opciones.grupo || ''), 'Fichas'));
    return { avisos: avisos, incluidas: incluidas };
  }

  global.ExportarPublicador = { puedeExportar: puedeExportar, exportar: exportar, exportarGrupo: exportarGrupo, generar: generar, armarHistorial: armarHistorial, armarAniosServicio: armarAniosServicio, nombreArchivo: nombreArchivo };
})(typeof window !== 'undefined' ? window : globalThis);
