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
    $('#nombreMarca').textContent = cfg.marca?.nombre || '';
    document.title = `Calificador de llamadas · ${cfg.marca?.nombre || 'Claro'}`;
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
    $('#cfgMotor').value = cfg.motor || 'groq';
    clavesNuevas = {};
    mostrarMotor();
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
  const MOTOR = {
    deepgram: { nombre: 'Deepgram', ayuda: 'Cree una cuenta en console.deepgram.com (trae crédito gratis) y cree una API key.' },
    elevenlabs: { nombre: 'ElevenLabs', ayuda: 'En elevenlabs.io: perfil → API Keys → crear clave con permiso "Speech to Text".' }
  };
  let clavesNuevas = {};
  let motorVisible = null;
  function mostrarMotor() {
    if (motorVisible && $('#cfgClaveMotor').value.trim()) clavesNuevas[motorVisible] = $('#cfgClaveMotor').value.trim();
    const m = $('#cfgMotor').value;
    motorVisible = MOTOR[m] ? m : null;
    $('#filaMotor').hidden = !motorVisible;
    if (!motorVisible) return;
    const tiene = cfg.clavesMotor?.[m];
    $('#lblClaveMotor').textContent = `Clave de ${MOTOR[m].nombre}`;
    $('#cfgClaveMotor').value = clavesNuevas[m] || '';
    $('#cfgClaveMotor').placeholder = tiene ? 'Guardada. Escriba una nueva solo para cambiarla' : `Clave de ${MOTOR[m].nombre}`;
    $('#estadoClaveMotor').textContent = tiene ? '' : MOTOR[m].ayuda;
  }
  $('#cfgMotor').addEventListener('change', mostrarMotor);
  $('#btnProbarMotor').addEventListener('click', async () => {
    $('#estadoClaveMotor').textContent = 'Probando…';
    const r = await window.api.probarClave($('#cfgClaveMotor').value, $('#cfgMotor').value);
    $('#estadoClaveMotor').textContent = r.ok ? 'La clave funciona.' : r.error;
  });
  $('#formConfig').addEventListener('submit', async e => {
    e.preventDefault();
    const clave = $('#cfgClave').value.trim();
    const motor = $('#cfgMotor').value;
    if (motorVisible && $('#cfgClaveMotor').value.trim()) clavesNuevas[motorVisible] = $('#cfgClaveMotor').value.trim();
    if (MOTOR[motor] && !clavesNuevas[motor] && !cfg.clavesMotor?.[motor]) return mostrarErrorConfig(`Falta la clave de ${MOTOR[motor].nombre}.`);
    if (!clave && !cfg.tieneClave) return mostrarErrorConfig('Falta la clave de Groq.');
    if (!$('#cfgSupervisor').value.trim()) return mostrarErrorConfig('Escriba el nombre del supervisor.');
    $('#btnGuardar').disabled = true;
    try {
      if (clave) {
        const r = await window.api.probarClave(clave);
        if (!r.ok) return mostrarErrorConfig(r.error);
      }
      for (const [m, c] of Object.entries(clavesNuevas)) {
        const r = await window.api.probarClave(c, m);
        if (!r.ok) return mostrarErrorConfig(`${MOTOR[m].nombre}: ${r.error}`);
      }
      await window.api.guardarConfig({
        supervisor: $('#cfgSupervisor').value,
        clave,
        clavesMotor: clavesNuevas,
        motor,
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
          const { duracion, partes, voz } = await window.prepararAudio(ll.archivo);
          ll.resultado = await window.api.analizar({ id: ll.id, archivo: ll.nombre, duracion, partes, voz });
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
    if (seleccionada !== ll.id) return;
    // Mientras se procesa, solo cambia el texto de estado para no cortar el audio que se esté escuchando.
    if (ll.estado === 'trabajando' && $('#txtEspera')) $('#txtEspera').textContent = `${ll.etapa}…`;
    else pintarDetalle();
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
  let ultimoPintado = null;
  function pintarDetalle() {
    const ll = llamadas.find(x => x.id === seleccionada);
    const previo = $('#reproductor');
    const volverA = previo && ultimoPintado === seleccionada ? previo.currentTime : 0;
    ultimoPintado = seleccionada;
    setTimeout(() => { const a = $('#reproductor'); if (a && volverA) a.currentTime = volverA; }, 0);
    const d = $('#detalle');
    if (!ll) return;
    const marcas = ll.estado === 'lista' ? ll.resultado.faltas.filter(f => f.tiempo != null) : [];
    const audio = reproductorHTML(ll, marcas);
    if (ll.estado !== 'lista') {
      d.innerHTML = `<div class="cabDet"><h2>${esc(ll.nombre)}</h2></div>${audio}
        ${ll.estado === 'error'
          ? `<div class="caja error-caja"><b>No se pudo calificar.</b><p>${esc(ll.error)}</p><button id="btnReintentar">Reintentar</button></div>`
          : `<div class="caja espera"><i class="giro"></i> <span id="txtEspera">${esc(ll.estado === 'cola' ? 'En cola, esperando su turno' : ll.etapa)}…</span></div>`}`;
      iniciarReproductor(ll, marcas);
      $('#btnReintentar')?.addEventListener('click', () => { ll.estado = 'cola'; ll.error = null; actualizar(ll); procesar(); });
      return;
    }
    const r = ll.resultado;
    const filas = r.criterios
      .map((c, i) => `<tr class="${c.cumple ? 'si' : 'no'}">
        <td class="num">${i + 1}</td>
        <td><b>${esc(c.nombre)}</b><div class="obs">${esc(c.observacion)}</div></td>
        <td class="est">${c.cumple ? '✓ Cumple' : '✕ Falta'}${c.manual ? '<div class="manual">corregido</div>' : ''}
          <button class="linkBtn corregir" data-c="${c.id}">${c.manual ? 'Deshacer corrección' : 'Corregir'}</button></td>
        <td>${c.evidencia ? `<q>${esc(c.evidencia)}</q>` : ''}${c.tiempo != null ? ` <button class="t" data-t="${c.tiempo}">${mmss(c.tiempo)}</button>` : ''}</td></tr>`)
      .join('');
    const trans = r.transcripcion
      .map(s => `<p data-i="${s.inicio}" data-f="${s.fin}" class="${s.dudoso ? 'dudoso' : ''}"><button class="t" data-t="${s.inicio}">${mmss(s.inicio)}</button> ${s.hablante ? `<b class="quien ${s.hablante}">${s.hablante === 'asesor' ? 'Asesor' : 'Cliente'}:</b> ` : ''}${esc(s.texto)}</p>`)
      .join('');
    const dudosos = r.dudosos || [];
    const aviso = dudosos.length
      ? `<div class="avisoDudoso"><b>Revise escuchando:</b> en ${dudosos.length === 1 ? 'un tramo' : `${dudosos.length} tramos`} el audio no se transcribió con claridad (${dudosos.map(d => `<button class="t" data-t="${d.inicio}">${mmss(d.inicio)}–${mmss(d.fin)}</button>`).join(' ')}). Las faltas cercanas a esos minutos pueden no ser reales.</div>`
      : '';
    d.innerHTML = `
      <div class="cabDet">
        <h2>${esc(r.archivo)}</h2>
        <button id="btnDescargar">Descargar</button>
      </div>
      ${audio}
      <div class="veredicto ${r.apta ? 'ok' : 'mal'}">
        <div class="grande">${r.apta ? 'APTA' : 'NO APTA'}</div>
        <div><div class="cuenta">${r.cumplidos} de ${r.total} infaltables</div>
        <div class="medidor"><span style="width:${r.porcentaje}%"></span><i style="left:${(r.umbral / r.total) * 100}%"></i></div>
        <div class="pq">Mínimo para apta: ${r.umbral} · ${r.asesor ? `Asesor: ${esc(r.asesor)} · ` : ''}Duración ${mmss(r.duracion ?? r.transcripcion.at(-1)?.fin)}</div>
        ${r.correcciones ? `<div class="pq manual">Con ${r.correcciones} corrección${r.correcciones === 1 ? '' : 'es'} manual${r.correcciones === 1 ? '' : 'es'} del supervisor</div>` : ''}</div>
      </div>
      ${aviso}
      <div class="faltan">
        <b>Faltas encontradas (${r.faltas.length})</b>
        ${r.faltas.length
          ? `<ol>${r.faltas.map(f => `<li>${f.tiempo != null ? `<button class="t" data-t="${f.tiempo}">${mmss(f.tiempo)}</button> ` : ''}${esc(f.detalle)}</li>`).join('')}</ol>`
          : '<p>Ninguna. La llamada cumple todos los infaltables.</p>'}
      </div>
      <table class="tabla"><thead><tr><th>#</th><th>Infaltable</th><th>Estado</th><th>Evidencia en la llamada</th></tr></thead><tbody>${filas}</tbody></table>
      <h3>Resumen</h3><p>${esc(r.resumen)}</p>
      ${r.recomendaciones.length ? `<h3>Recomendaciones para el asesor</h3><ul>${r.recomendaciones.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <details class="trans"><summary>Ver transcripción completa</summary>${trans}</details>`;
    $('#btnDescargar').addEventListener('click', () => descargar([r], `Reporte de ${r.archivo}`));
    iniciarReproductor(ll, marcas);
  }

  // ---------- Corrección manual ----------
  // El supervisor puede cambiar un infaltable de Falta a Cumple (o al revés) cuando la calificación automática se equivoca.
  // Queda marcado como corrección manual en la pantalla, el PDF y el Excel.
  function recalcular(r) {
    if (!r.faltasOriginales) r.faltasOriginales = r.faltas;
    const porId = new Map(r.criterios.map(c => [c.id, c]));
    r.cumplidos = r.criterios.filter(c => c.cumple).length;
    r.porcentaje = Math.round((r.cumplidos / r.total) * 100);
    r.apta = r.cumplidos >= r.umbral;
    r.faltantes = r.criterios.filter(c => !c.cumple).map(c => c.nombre);
    r.correcciones = r.criterios.filter(c => c.manual).length;
    const faltas = r.faltasOriginales.filter(f => !f.criterio || !porId.get(f.criterio)?.cumple);
    for (const c of r.criterios)
      if (c.manual && !c.cumple && !faltas.some(f => f.criterio === c.id))
        faltas.push({ criterio: c.id, tipo: 'Corrección del supervisor', tiempo: null, detalle: `No se brindó: ${c.nombre}. Marcado por el supervisor${c.manual.nota ? `: ${c.manual.nota}` : ''}.` });
    r.faltas = faltas;
  }

  let corrigiendo = null;
  $('#detalle').addEventListener('click', e => {
    const b = e.target.closest('button.corregir');
    if (!b) return;
    const ll = llamadas.find(x => x.id === seleccionada);
    const c = ll?.resultado?.criterios.find(x => x.id === b.dataset.c);
    if (!c) return;
    if (c.manual) {
      c.cumple = c.manual.original;
      c.observacion = c.manual.observacion;
      delete c.manual;
      recalcular(ll.resultado);
      pintarDetalle();
      pintarLista();
      return;
    }
    corrigiendo = { ll, c };
    $('#txtCorregir').textContent = `«${c.nombre}» pasará de ${c.cumple ? 'Cumple a Falta' : 'Falta a Cumple'}.`;
    $('#notaCorregir').value = '';
    $('#dlgCorregir').showModal();
  });
  $('#formCorregir').addEventListener('submit', e => {
    e.preventDefault();
    if (!corrigiendo) return;
    const { ll, c } = corrigiendo;
    const nota = $('#notaCorregir').value.trim();
    c.manual = { original: c.cumple, observacion: c.observacion, nota, por: cfg.supervisor || '', fecha: new Date().toISOString() };
    c.cumple = !c.cumple;
    c.observacion = `Corrección manual${cfg.supervisor ? ` de ${cfg.supervisor}` : ''}: ${c.cumple ? 'sí lo hizo' : 'no lo hizo'}${nota ? `. ${nota}` : ''}. (Antes: ${c.manual.original ? 'Cumple' : 'Falta'}. ${c.manual.observacion})`;
    recalcular(ll.resultado);
    corrigiendo = null;
    $('#dlgCorregir').close();
    pintarDetalle();
    pintarLista();
    aviso('Corrección guardada. Descargue el reporte de nuevo para que la incluya.');
  });
  $('#btnCancelarCorregir').addEventListener('click', () => { corrigiendo = null; $('#dlgCorregir').close(); });

  // ---------- Reproductor ----------
  // Fijo arriba del resultado: permite escuchar toda la llamada y saltar a cada falta (marcas rojas en la línea de tiempo).
  let velocidad = 1;
  function reproductorHTML(ll, marcas) {
    return `<div class="repro" id="repro">
      <audio id="reproductor" preload="metadata" src="${ll.url}"></audio>
      <button id="rpPlay" class="rpBtn" title="Reproducir o pausar (barra espaciadora)" aria-label="Reproducir">▶</button>
      <button id="rpAtras" class="rpBtn sec" title="Atrás 5 segundos">−5 s</button>
      <button id="rpAdelante" class="rpBtn sec" title="Adelante 5 segundos">+5 s</button>
      <span class="rpTiempo"><span id="rpActual">0:00</span> / <span id="rpTotal">--:--</span></span>
      <div id="rpBarra" class="rpBarra" role="slider" tabindex="0" aria-label="Posición de la llamada">
        <span id="rpLleno" class="rpLleno"></span>
        ${marcas.map((f, i) => `<button class="rpMarca" data-t="${f.tiempo}" data-pct="1" title="${esc(`${i + 1}. ${f.detalle}`)}"></button>`).join('')}
      </div>
      <button id="rpVel" class="rpBtn sec" title="Velocidad">${velocidad}x</button>
      <span id="rpError" class="rpError" hidden></span>
    </div>`;
  }

  function iniciarReproductor(ll, marcas) {
    const a = $('#reproductor');
    if (!a) return;
    a.playbackRate = velocidad;
    const total = () => (Number.isFinite(a.duration) ? a.duration : ll.resultado?.duracion || ll.resultado?.transcripcion.at(-1)?.fin || 0);
    const pintarMarcas = () => {
      const t = total();
      document.querySelectorAll('.rpMarca').forEach(m => {
        m.style.left = t ? `${Math.min(100, (Number(m.dataset.t) / t) * 100)}%` : '0%';
      });
      $('#rpTotal').textContent = t ? mmss(t) : '--:--';
    };
    const pintar = () => {
      const t = total();
      $('#rpActual').textContent = mmss(a.currentTime);
      $('#rpLleno').style.width = t ? `${(a.currentTime / t) * 100}%` : '0%';
      $('#rpPlay').textContent = a.paused ? '▶' : '❚❚';
      $('#rpPlay').setAttribute('aria-label', a.paused ? 'Reproducir' : 'Pausar');
      document.querySelectorAll('.trans p').forEach(p => p.classList.toggle('sonando', !a.paused && a.currentTime >= Number(p.dataset.i) && a.currentTime < Number(p.dataset.f)));
    };
    a.addEventListener('loadedmetadata', () => { pintarMarcas(); pintar(); });
    a.addEventListener('timeupdate', pintar);
    a.addEventListener('play', pintar);
    a.addEventListener('pause', pintar);
    a.addEventListener('error', () => {
      const e = $('#rpError');
      e.hidden = false;
      e.innerHTML = 'Este formato no se puede reproducir aquí. <button class="sec peq" id="rpExterno">Abrir con el reproductor de Windows</button>';
      $('#rpExterno').addEventListener('click', () => window.api.abrirAudio(ll.archivo));
    });
    pintarMarcas();
    $('#rpPlay').addEventListener('click', () => (a.paused ? a.play().catch(() => {}) : a.pause()));
    $('#rpAtras').addEventListener('click', () => { a.currentTime = Math.max(0, a.currentTime - 5); });
    $('#rpAdelante').addEventListener('click', () => { a.currentTime = Math.min(total(), a.currentTime + 5); });
    $('#rpVel').addEventListener('click', () => {
      const v = [1, 1.25, 1.5, 2];
      velocidad = v[(v.indexOf(velocidad) + 1) % v.length];
      a.playbackRate = velocidad;
      $('#rpVel').textContent = `${velocidad}x`;
    });
    const barra = $('#rpBarra');
    barra.addEventListener('click', e => {
      if (e.target.closest('.rpMarca')) return;
      const r = barra.getBoundingClientRect();
      a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total();
    });
    barra.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 5);
      if (e.key === 'ArrowRight') a.currentTime = Math.min(total(), a.currentTime + 5);
    });
  }

  function irA(t) {
    const a = $('#reproductor');
    if (!a) return;
    a.currentTime = Math.max(0, Number(t) - 1);
    a.play().catch(() => {});
  }

  $('#detalle').addEventListener('click', e => {
    const b = e.target.closest('button.t, .rpMarca');
    if (b) irA(b.dataset.t);
  });

  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.target.closest('input, select, textarea, button, dialog')) return;
    const a = $('#reproductor');
    if (!a) return;
    e.preventDefault();
    a.paused ? a.play().catch(() => {}) : a.pause();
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

  // ---------- Actualizaciones ----------
  let tAct;
  function avisoAct(html, ocultarEn) {
    const a = $('#avisoAct');
    a.innerHTML = html;
    a.hidden = false;
    clearTimeout(tAct);
    if (ocultarEn) tAct = setTimeout(() => (a.hidden = true), ocultarEn);
  }
  let pedidoManual = false;
  window.api.alActualizar(({ estado, version, porcentaje, mensaje }) => {
    if (estado === 'buscando' && pedidoManual) avisoAct('<span>Buscando actualizaciones…</span>');
    if (estado === 'aldia') {
      if (pedidoManual) avisoAct(`<span>Ya tiene la última versión (${esc(version)}).</span>`, 5000);
      pedidoManual = false;
    }
    if (estado === 'descargando')
      avisoAct(`<span>Descargando la nueva versión${version ? ` ${esc(version)}` : ''}… ${porcentaje ? `${porcentaje} %` : ''}</span>`);
    if (estado === 'lista') {
      pedidoManual = false;
      avisoAct(`<span>La versión ${esc(version)} está lista. Se instalará al cerrar el programa.</span> <button id="btnActualizar" class="peq">Reiniciar e instalar ahora</button>`);
      $('#btnActualizar').addEventListener('click', () => {
        if (ocupado && !window.confirm('Hay llamadas en proceso. ¿Reiniciar de todos modos?')) return;
        window.api.instalarActualizacion();
      });
    }
    if (estado === 'error' && pedidoManual) {
      pedidoManual = false;
      avisoAct(`<span>No se pudo buscar la actualización: ${esc(mensaje)}</span> <button id="btnDescargasErr" class="peq">Descargar manualmente</button>`);
      $('#btnDescargasErr').addEventListener('click', () => window.api.abrirDescargas());
    }
  });
  $('#btnBuscarAct').addEventListener('click', async () => {
    $('#dlgConfig').close();
    pedidoManual = true;
    avisoAct('<span>Buscando actualizaciones…</span>');
    const r = await window.api.buscarActualizacion();
    if (r.estado === 'dev') { pedidoManual = false; avisoAct('<span>Las actualizaciones solo funcionan en el programa instalado.</span>', 5000); }
    if (r.estado === 'error') {
      pedidoManual = false;
      avisoAct(`<span>No se pudo buscar la actualización: ${esc(r.mensaje)}</span> <button id="btnDescargasErr" class="peq">Descargar manualmente</button>`);
      $('#btnDescargasErr').addEventListener('click', () => window.api.abrirDescargas());
    }
  });

  cargarConfig();
}
