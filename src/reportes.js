// Genera los reportes de una calificación en PDF o Excel.
const path = require('path');
const fs = require('fs/promises');
const ExcelJS = require('exceljs');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = t => (t == null ? '' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
const fechaLocal = iso => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

function nombreBase(r) {
  const base = path.parse(r.archivo).name.replace(/[^\w\-. áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 80);
  const d = new Date(r.fecha);
  const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${f} ${base} ${r.apta ? 'APTA' : 'NO APTA'}`;
}

async function rutaLibre(carpeta, base, ext) {
  let ruta = path.join(carpeta, `${base}.${ext}`);
  for (let i = 2; ; i++) {
    try { await fs.access(ruta); } catch { return ruta; }
    ruta = path.join(carpeta, `${base} (${i}).${ext}`);
  }
}

function htmlReporte(r, supervisor, marca = { nombre: '' }) {
  const acento = /^#[0-9a-f]{6}$/i.test(marca.acento || '') ? marca.acento : '#fcc200';
  const filas = r.criterios
    .map(
      (c, i) => `<tr class="${c.cumple ? 'si' : 'no'}">
      <td>${i + 1}</td><td><b>${esc(c.nombre)}</b><div class="obs">${esc(c.observacion)}</div></td>
      <td class="est">${c.cumple ? 'Cumple' : 'Falta'}${c.manual ? '<br><small>(corregido)</small>' : ''}</td>
      <td>${c.evidencia ? `“${esc(c.evidencia)}”` : ''}${c.tiempo != null ? ` <span class="t">${mmss(c.tiempo)}</span>` : ''}</td></tr>`
    )
    .join('');
  const trans = r.transcripcion
    .map(s => `<p><span class="t">${mmss(s.inicio)}</span> ${s.hablante ? `<b>${s.hablante === 'asesor' ? 'Asesor' : 'Cliente'}:</b> ` : ''}${esc(s.texto)}${s.dudoso ? ' <i class="t">(audio poco claro)</i>' : ''}</p>`)
    .join('');
  const dud = r.dudosos || [];
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Calificación</title><style>
  body{font:11px/1.45 "Segoe UI",Arial,sans-serif;color:#1a1a1a;margin:28px}
  h1{font-size:20px;margin:0 0 4px}.sub{color:#555;margin-bottom:14px}
  .veredicto{display:flex;gap:18px;align-items:center;border:2px solid ${r.apta ? '#1c7c3a' : '#c8102e'};border-radius:8px;padding:12px 16px;margin-bottom:14px}
  .v{font-size:24px;font-weight:700;color:${r.apta ? '#1c7c3a' : '#c8102e'}}.n{font-size:15px}
  table{width:100%;border-collapse:collapse;margin-bottom:14px}td,th{border-bottom:1px solid #ddd;padding:6px;vertical-align:top;text-align:left}
  th{background:#f2f2f2}.est{font-weight:700;white-space:nowrap}.si .est{color:#1c7c3a}.no .est{color:#c8102e}
  .obs{color:#555}.t{color:#777;font-variant-numeric:tabular-nums}h2{font-size:14px;margin:16px 0 6px}
  .falt{background:#fff1f2;border-radius:6px;padding:8px 12px}.falt ol{margin:6px 0 0;padding-left:20px}.falt li{margin:4px 0}.falt p{margin:4px 0 0}.trans p{margin:2px 0}
  </style></head><body>
  <h1>Calificación de llamada · Campaña Claro</h1><div style="height:3px;width:64px;background:${acento};margin:6px 0 8px"></div>
  <div class="sub">${marca.nombre ? `${esc(marca.nombre)} · ` : ''}Archivo: ${esc(r.archivo)} · Duración: ${mmss(r.duracion)} · Calificado: ${esc(fechaLocal(r.fecha))}${supervisor ? ` · Supervisor: ${esc(supervisor)}` : ''}${r.asesor ? ` · Asesor: ${esc(r.asesor)}` : ''}</div>
  <div class="veredicto"><div class="v">${r.apta ? 'APTA' : 'NO APTA'}</div><div class="n">${r.cumplidos} de ${r.total} infaltables (${r.porcentaje} %) · mínimo para apta: ${r.umbral}${r.correcciones ? `<br><small>Incluye ${r.correcciones} corrección(es) manual(es) del supervisor</small>` : ''}</div></div>
  ${dud.length ? `<p style="background:#fff7d6;padding:8px 12px;border-radius:6px"><b>Revisar escuchando:</b> el audio no se transcribió con claridad en ${dud.map(d => `${mmss(d.inicio)}–${mmss(d.fin)}`).join(', ')}. Las faltas cercanas pueden no ser reales.</p>` : ''}
  <div class="falt"><b>Faltas encontradas (${r.faltas.length})</b>
  ${r.faltas.length ? `<ol>${r.faltas.map(f => `<li>${esc(f.detalle)}</li>`).join('')}</ol>` : '<p>Ninguna. La llamada cumple todos los infaltables.</p>'}</div>
  <h2>Detalle por infaltable</h2>
  <table><thead><tr><th>#</th><th>Infaltable</th><th>Estado</th><th>Evidencia en la llamada</th></tr></thead><tbody>${filas}</tbody></table>
  <h2>Resumen</h2><p>${esc(r.resumen)}</p>
  ${r.recomendaciones.length ? `<h2>Recomendaciones</h2><ul>${r.recomendaciones.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  <h2>Transcripción</h2><div class="trans">${trans}</div>
  </body></html>`;
}

async function guardarPDF(BrowserWindow, r, carpeta, supervisor, marca) {
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlReporte(r, supervisor, marca)));
    const pdf = await win.webContents.printToPDF({ pageSize: 'Letter', printBackground: true });
    const ruta = await rutaLibre(carpeta, nombreBase(r), 'pdf');
    await fs.writeFile(ruta, pdf);
    return ruta;
  } finally {
    win.destroy();
  }
}

async function guardarExcel(resultados, carpeta, supervisor) {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Calificador de Llamadas Claro';
  const res = libro.addWorksheet('Resumen');
  res.columns = [
    { header: 'Archivo', key: 'archivo', width: 36 },
    { header: 'Fecha', key: 'fecha', width: 20 },
    { header: 'Supervisor', key: 'supervisor', width: 20 },
    { header: 'Asesor', key: 'asesor', width: 18 },
    { header: 'Resultado', key: 'resultado', width: 11 },
    { header: 'Cumplidos', key: 'cumplidos', width: 10 },
    { header: '%', key: 'porcentaje', width: 7 },
    { header: 'Correcciones manuales', key: 'correcciones', width: 12 },
    { header: 'Respuesta al saludo (s)', key: 'resp', width: 14 },
    { header: 'Pausas largas', key: 'lentas', width: 12 },
    { header: 'Puntos que faltaron', key: 'faltantes', width: 50 },
    { header: 'Faltas (detalle)', key: 'faltas', width: 90 },
    ...resultados[0].criterios.map(c => ({ header: c.nombre, key: c.id, width: 14 }))
  ];
  for (const r of resultados) {
    const fila = {
      archivo: r.archivo,
      fecha: fechaLocal(r.fecha),
      supervisor: supervisor || '',
      asesor: r.asesor || '',
      resultado: r.apta ? 'APTA' : 'NO APTA',
      cumplidos: `${r.cumplidos}/${r.total}`,
      porcentaje: r.porcentaje,
      correcciones: r.correcciones || 0,
      resp: r.tiempoRespuesta,
      lentas: r.pausasLargas,
      faltantes: r.faltantes.join(', ') || 'Ninguno',
      faltas: r.faltas.map((f, i) => `${i + 1}. ${f.detalle}`).join('\n') || 'Ninguna'
    };
    for (const c of r.criterios) fila[c.id] = (c.cumple ? 'Cumple' : 'Falta') + (c.manual ? ' (corregido)' : '');
    const row = res.addRow(fila);
    row.getCell('faltas').alignment = { wrapText: true, vertical: 'top' };
    row.getCell('resultado').font = { bold: true, color: { argb: r.apta ? 'FF1C7C3A' : 'FFC8102E' } };
  }
  res.getRow(1).font = { bold: true };
  res.views = [{ state: 'frozen', ySplit: 1 }];

  const faltas = libro.addWorksheet('Faltas');
  faltas.columns = [
    { header: 'Archivo', key: 'archivo', width: 36 },
    { header: '#', key: 'n', width: 5 },
    { header: 'Minuto', key: 'minuto', width: 8 },
    { header: 'Tipo', key: 'tipo', width: 20 },
    { header: 'Detalle', key: 'detalle', width: 110 }
  ];
  for (const r of resultados)
    r.faltas.forEach((f, i) => faltas.addRow({ archivo: r.archivo, n: i + 1, minuto: mmss(f.tiempo), tipo: f.tipo, detalle: f.detalle }));
  faltas.getRow(1).font = { bold: true };
  faltas.getColumn('detalle').alignment = { wrapText: true, vertical: 'top' };

  const det = libro.addWorksheet('Detalle');
  det.columns = [
    { header: 'Archivo', key: 'archivo', width: 36 },
    { header: 'Infaltable', key: 'nombre', width: 40 },
    { header: 'Estado', key: 'estado', width: 10 },
    { header: 'Evidencia', key: 'evidencia', width: 60 },
    { header: 'Minuto', key: 'minuto', width: 8 },
    { header: 'Observación', key: 'obs', width: 60 }
  ];
  for (const r of resultados)
    for (const c of r.criterios)
      det.addRow({ archivo: r.archivo, nombre: c.nombre, estado: (c.cumple ? 'Cumple' : 'Falta') + (c.manual ? ' (corregido)' : ''), evidencia: c.evidencia || '', minuto: mmss(c.tiempo), obs: c.observacion });
  det.getRow(1).font = { bold: true };

  if (resultados.length === 1) {
    const tr = libro.addWorksheet('Transcripción');
    tr.columns = [{ header: 'Minuto', key: 'm', width: 8 }, { header: 'Quién', key: 'q', width: 10 }, { header: 'Texto', key: 't', width: 110 }, { header: 'Nota', key: 'n', width: 28 }];
    for (const s of resultados[0].transcripcion)
      tr.addRow({ m: mmss(s.inicio), q: s.hablante === 'asesor' ? 'Asesor' : s.hablante === 'cliente' ? 'Cliente' : '', t: s.texto, n: s.dudoso ? 'Audio poco claro: escuchar' : '' });
    tr.getRow(1).font = { bold: true };
  }

  const base = resultados.length === 1 ? nombreBase(resultados[0]) : `Calificaciones ${nombreBase(resultados[0]).slice(0, 10)} (${resultados.length} llamadas)`;
  const ruta = await rutaLibre(carpeta, base, 'xlsx');
  await libro.xlsx.writeFile(ruta);
  return ruta;
}

module.exports = { guardarPDF, guardarExcel, htmlReporte, nombreBase };
