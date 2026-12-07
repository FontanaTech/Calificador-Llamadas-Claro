{
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mmss = t => (t == null ? '' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
  const limpiarError = e => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  let cfg = {};
  const llamadas = []; // { id, archivo(File), nombre, url, estado, etapa, resultado, error }
  let seleccionada = null;
  let ocupado = false;
  let sec = 0;

  // ---------- Configuración ----------
  async function cargarConfig() {
    cfg = await window.api.leerConfig();
    $('#quien').textContent = cfg.supervisor || 'sin supervisor';
    $('#version').textContent = `Versión ${cfg.version}`;
    if (!cfg.tieneClave) abrirConfig();
  }

  function abrirConfig() {
    $('#cfgSupervisor').value = cfg.supervisor || '';
    $('#cfgClave').value = '';
    $('#cfgClave').placeholder = cfg.tieneClave ? 'Guardada. Escriba una nueva solo para cambiarla' : 'gsk_…';
    $('#estadoClave').textContent = cfg.tieneClave ? '' : 'Créela gratis en console.groq.com/keys y péguela aquí.';
    $('#cfgCarpeta').value = cfg.carpeta;
    $('#cfgUmbral').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1} de 12</option>`).join('');
    $('#cfgUmbral').value = String(cfg.umbral);
    $('#cfgSegundos').value = cfg.segundosMax;
    $('#cfgPausa').value = cfg.pausaMax;
    $('#cfgModelo').value = cfg.modelo;
    $('#errConfig').hidden = true;
    $('#btnCancelar').hidden = !cfg.tieneClave;
    $('#dlgConfig').showModal();
  }

  $('#btnConfig').addEventListener('click', abrirConfig);
  $('#btnCancelar').addEventListener('click', () => $('#dlgConfig').close());
  $('#dlgConfig').addEventListener('cancel', e => { if (!cfg.tieneClave) e.preventDefault(); });
  $('#btnElegir').addEventListener('click', async () => {
    const c = await window.api.elegirCarpeta();
    if (c) $('#cfgCarpeta').value = c;
  });
  $('#btnProbar').addEventListener('click', async () => {
    $('#estadoClave').textContent = 'Probando…';
    const r = await window.api.probarClave($('#cfgClave').value);
    $('#estadoClave').textContent = r.ok ? 'La clave funciona.' : r.error;
  });
  $('#formConfig').addEventListener('submit', async e => {
    e.preventDefault();
    const clave = $('#cfgClave').value.trim();
    if (!clave && !cfg.tieneClave) return mostrarErrorConfig('Falta la clave de Groq.');
    if (!$('#cfgSupervisor').value.trim()) return mostrarErrorConfig('Escriba el nombre del supervisor.');
    $('#btnGuardar').disabled = true;
    try {
      if (clave) {
        const r = await window.api.probarClave(clave);
        if (!r.ok) return mostrarErrorConfig(r.error);
      }
      await window.api.guardarConfig({
        supervisor: $('#cfgSupervisor').value,
        clave,
        carpeta: $('#cfgCarpeta').value,
        umbral: Number($('#cfgUmbral').value),
        segundosMax: Number($('#cfgSegundos').value),
        pausaMax: Number($('#cfgPausa').value),
        modelo: $('#cfgModelo').value
      });
      await cargarConfig();
      $('#dlgConfig').close();
      aviso('Configuración guardada.');
    } catch (err) {
      mostrarErrorConfig(limpiarError(err));
    } finally {
      $('#btnGuardar').disabled = false;
    }
  });
  function mostrarErrorConfig(m) {
    $('#errConfig').textContent = m;
    $('#errConfig').hidden = false;
  }
  $('#btnCarpeta').addEventListener('click', () => window.api.abrirCarpeta());

  // ---------- Archivos ----------
  const zona = $('#zona');
  $('#entrada').addEventListener('change', e => { agregar(e.target.files); e.target.value = ''; });
  zona.addEventListener('dragover', e => { e.preventDefault(); zona.classList.add('sobre'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
  zona.addEventListener('drop', e => { e.preventDefault(); zona.classList.remove('sobre'); agregar(e.dataTransfer.files); });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); if (e.target !== zona && !zona.contains(e.target)) agregar(e.dataTransfer.files); });

  function agregar(archivos) {
    const audios = [...archivos].filter(f => /^(audio|video)\//.test(f.type) || /\.(wav|mp3|ogg|m4a|flac|webm|mp4|gsm)$/i.test(f.name));
    if (!audios.length) return aviso('Esos archivos no parecen grabaciones de audio.');
    for (const f of audios) llamadas.push({ id: ++sec, archivo: f, nombre: f.name, url: URL.createObjectURL(f), estado: 'cola' });
    pintarLista();
    if (!seleccionada) seleccionar(llamadas[llamadas.length - audios.length].id);
    procesar();
  }

  async function procesar() {
    if (ocupado) return;
    ocupado = true;
    try {
      let ll;
      while ((ll = llamadas.find(x => x.estado === 'cola'))) {
        if (!cfg.tieneClave) { abrirConfig(); break; }
        ll.estado = 'trabajando';
        ll.etapa = 'Preparando audio';
        actualizar(ll);
        try {
          const { duracion, partes } = await window.prepararAudio(ll.archivo);
          ll.resultado = await window.api.analizar({ id: ll.id, archivo: ll.nombre, duracion, partes });
          ll.estado = 'lista';
        } catch (err) {
          ll.estado = 'error';
          ll.error = limpiarError(err);
        }
        actualizar(ll);
      }
    } finally {
      ocupado = false;
    }
  }

  window.api.alProgreso(({ id, etapa, parte, partes }) => {
    const ll = llamadas.find(x => x.id === id);
    if (!ll) return;
    ll.etapa = etapa === 'calificando' ? 'Calificando' : partes > 1 ? `Transcribiendo ${parte} de ${partes}` : 'Transcribiendo';
    actualizar(ll);
  });

  function actualizar(ll) {
    pintarLista();
    if (seleccionada === ll.id) pintarDetalle();
  }

  // ---------- Lista ----------
  function estadoTxt(ll) {
    if (ll.estado === 'cola') return '<span class="chip gris">En cola</span>';
    if (ll.estado === 'trabajando') return `<span class="chip azul"><i class="giro"></i>${esc(ll.etapa)}</span>`;
    if (ll.estado === 'error') return '<span class="chip rojo-s">Error</span>';
    const r = ll.resultado;
    return `<span class="chip ${r.apta ? 'verde' : 'rojo'}">${r.apta ? 'Apta' : 'No apta'} · ${r.cumplidos}/${r.total}</span>`;
  }

  function pintarLista() {
    $('#vacia').hidden = llamadas.length > 0;
    $('#lista').innerHTML = llamadas
      .map(ll => `<li><button class="item ${seleccionada === ll.id ? 'activo' : ''}" data-id="${ll.id}">
        <span class="nom">${esc(ll.nombre)}</span>${estadoTxt(ll)}</button></li>`)
      .join('');
    $('#btnExcelTodas').hidden = llamadas.filter(x => x.estado === 'lista').length < 2;
  }
  $('#lista').addEventListener('click', e => {
    const b = e.target.closest('.item');
    if (b) seleccionar(Number(b.dataset.id));
  });

  function seleccionar(id) {
    seleccionada = id;
    pintarLista();
    pintarDetalle();
  }

  // ---------- Detalle ----------
  function pintarDetalle() {
    const ll = llamadas.find(x => x.id === seleccionada);
    const d = $('#detalle');
    if (!ll) return;
    const audio = `<audio id="reproductor" controls preload="metadata" src="${ll.url}"></audio>`;
    if (ll.estado !== 'lista') {
      d.innerHTML = `<div class="cabDet"><h2>${esc(ll.nombre)}</h2></div>${audio}
        ${ll.estado === 'error'
          ? `<div class="caja error-caja"><b>No se pudo calificar.</b><p>${esc(ll.error)}</p><button id="btnReintentar">Reintentar</button></div>`
          : `<div class="caja espera"><i class="giro"></i> ${esc(ll.estado === 'cola' ? 'En cola, esperando su turno' : ll.etapa)}…</div>`}`;
      $('#btnReintentar')?.addEventListener('click', () => { ll.estado = 'cola'; ll.error = null; actualizar(ll); procesar(); });
      return;
    }
    const r = ll.resultado;
    const filas = r.criterios
      .map((c, i) => `<tr class="${c.cumple ? 'si' : 'no'}">
        <td class="num">${i + 1}</td>
        <td><b>${esc(c.nombre)}</b><div class="obs">${esc(c.observacion)}</div></td>
        <td class="est">${c.cumple ? '✓ Cumple' : '✕ Falta'}</td>
        <td>${c.evidencia ? `<q>${esc(c.evidencia)}</q>` : ''}${c.tiempo != null ? ` <button class="t" data-t="${c.tiempo}">${mmss(c.tiempo)}</button>` : ''}</td></tr>`)
      .join('');
    const trans = r.transcripcion.map(s => `<p><button class="t" data-t="${s.inicio}">${mmss(s.inicio)}</button> ${esc(s.texto)}</p>`).join('');
    d.innerHTML = `
      <div class="cabDet">
        <h2>${esc(r.archivo)}</h2>
        <button id="btnDescargar">Descargar</button>
      </div>
      <div class="veredicto ${r.apta ? 'ok' : 'mal'}">
        <div class="grande">${r.apta ? 'APTA' : 'NO APTA'}</div>
        <div><div class="cuenta">${r.cumplidos} de ${r.total} infaltables</div>
        <div class="medidor"><span style="width:${r.porcentaje}%"></span><i style="left:${(r.umbral / r.total) * 100}%"></i></div>
        <div class="pq">Mínimo para apta: ${r.umbral} · ${r.asesor ? `Asesor: ${esc(r.asesor)} · ` : ''}Duración ${mmss(r.duracion ?? r.transcripcion.at(-1)?.fin)}</div></div>
      </div>
      <div class="faltan">
        <b>Faltas encontradas (${r.faltas.length})</b>
        ${r.faltas.length
          ? `<ol>${r.faltas.map(f => `<li>${f.tiempo != null ? `<button class="t" data-t="${f.tiempo}">${mmss(f.tiempo)}</button> ` : ''}${esc(f.detalle)}</li>`).join('')}</ol>`
          : '<p>Ninguna. La llamada cumple todos los infaltables.</p>'}
      </div>
      ${audio}
      <table class="tabla"><thead><tr><th>#</th><th>Infaltable</th><th>Estado</th><th>Evidencia en la llamada</th></tr></thead><tbody>${filas}</tbody></table>
      <h3>Resumen</h3><p>${esc(r.resumen)}</p>
      ${r.recomendaciones.length ? `<h3>Recomendaciones para el asesor</h3><ul>${r.recomendaciones.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <details class="trans"><summary>Ver transcripción completa</summary>${trans}</details>`;
    $('#btnDescargar').addEventListener('click', () => descargar([r], `Reporte de ${r.archivo}`));
  }

  $('#detalle').addEventListener('click', e => {
    const b = e.target.closest('button.t');
    if (!b) return;
    const a = $('#reproductor');
    if (!a) return;
    a.currentTime = Math.max(0, Number(b.dataset.t) - 0.5);
    a.play().catch(() => {});
  });

  // ---------- Descargas ----------
  $('#btnExcelTodas').addEventListener('click', () => {
    const rs = llamadas.filter(x => x.estado === 'lista').map(x => x.resultado);
    guardar(rs, 'xlsx');
  });

  function descargar(resultados, titulo) {
    $('#txtDescargar').textContent = `${titulo}. ¿En qué formato lo guardamos?`;
    const dlg = $('#dlgDescargar');
    dlg.returnValue = '';
    dlg.showModal();
    dlg.addEventListener('close', () => { if (dlg.returnValue) guardar(resultados, dlg.returnValue); }, { once: true });
  }

  async function guardar(resultados, formato) {
    try {
      const rutas = await window.api.guardarReporte(resultados, formato);
      aviso(`Guardado en ${rutas[0]}`, rutas[0]);
    } catch (err) {
      aviso(`No se pudo guardar: ${limpiarError(err)}`);
    }
  }

  // ---------- Avisos ----------
  let tAviso;
  function aviso(texto, ruta) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(texto)}</span>${ruta ? '<button class="sec peq" data-a="abrir">Abrir</button><button class="sec peq" data-a="carpeta">Ver en carpeta</button>' : ''}`;
    t.hidden = false;
    t.onclick = e => {
      const a = e.target.dataset?.a;
      if (a === 'abrir') window.api.abrirReporte(ruta);
      if (a === 'carpeta') window.api.mostrarReporte(ruta);
    };
    clearTimeout(tAviso);
    tAviso = setTimeout(() => (t.hidden = true), ruta ? 9000 : 4000);
  }

  window.api.alActualizar(({ estado, version }) => {
    const a = $('#avisoAct');
    if (estado === 'descargando') { a.textContent = `Descargando la versión ${version}…`; a.hidden = false; }
    if (estado === 'lista') {
      a.innerHTML = `<span>La versión ${esc(version)} está lista. Se instalará al cerrar el programa.</span> <button id="btnActualizar" class="peq">Reiniciar ahora</button>`;
      a.hidden = false;
      $('#btnActualizar').addEventListener('click', () => {
        if (ocupado && !window.confirm('Hay llamadas en proceso. ¿Reiniciar de todos modos?')) return;
        window.api.instalarActualizacion();
      });
    }
  });

  cargarConfig();
}
