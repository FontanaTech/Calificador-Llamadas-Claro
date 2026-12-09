// Llamadas a la API de Groq: transcripción (Whisper) y calificación (modelo de lenguaje).
const { CRITERIOS } = require('./rubrica');

const BASE = 'https://api.groq.com/openai/v1';
const MODELO_TRANSCRIPCION = 'whisper-large-v3';
const MODELO_EVALUACION_DEFECTO = 'openai/gpt-oss-120b';
const { razonSospecha, sospechosos, palabras } = require('./transcripcion');

class ErrorGroq extends Error {
  constructor(mensaje, estado) {
    super(mensaje);
    this.estado = estado;
  }
}

async function peticion(url, opciones, intentos = 3) {
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(url, opciones);
    } catch (e) {
      if (i < intentos - 1) { await espera(2000 * (i + 1)); continue; }
      throw new ErrorGroq('No hay conexión con Groq. Revise el internet del equipo.', 0);
    }
    if (res.ok) return res.json();
    const cuerpo = await res.text().catch(() => '');
    if ((res.status === 429 || res.status >= 500) && i < intentos - 1) {
      const ra = Number(res.headers.get('retry-after'));
      await espera(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : 3000 * (i + 1));
      continue;
    }
    throw new ErrorGroq(traducirError(res.status, cuerpo), res.status);
  }
}

function traducirError(estado, cuerpo) {
  if (estado === 401) return 'La clave de Groq no es válida. Revísela en Configuración.';
  if (estado === 413) return 'El audio es demasiado grande para Groq (máximo 25 MB por parte).';
  if (estado === 429) return 'Se alcanzó el límite de uso de Groq. Espere unos minutos o hasta mañana e intente de nuevo.';
  let detalle = '';
  try { detalle = JSON.parse(cuerpo).error.message; } catch { detalle = cuerpo.slice(0, 300); }
  const bloqueado = /model `([^`]+)` is blocked/i.exec(detalle);
  if (bloqueado)
    return `El modelo ${bloqueado[1]} está desactivado en su cuenta de Groq. Actívelo en https://console.groq.com/settings/limits (también openai/gpt-oss-120b) y pulse Reintentar.`;
  return `Groq respondió con error ${estado}: ${detalle}`;
}

const espera = ms => new Promise(r => setTimeout(r, ms));

// Sin "prompt": darle vocabulario a Whisper le hacía repetir ese texto en vez de transcribir partes de la llamada.
async function pedirTranscripcion(clave, p, nombre, temperatura) {
  const form = new FormData();
  form.append('file', new Blob([p.datos], { type: p.tipo || 'audio/wav' }), p.nombre || nombre);
  form.append('model', MODELO_TRANSCRIPCION);
  form.append('language', 'es');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  form.append('temperature', String(temperatura));
  return peticion(`${BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clave}` },
    body: form
  });
}

// Recorta un WAV PCM de 16 bits (el que arma renderer/audio.js) entre dos tiempos.
function recortarWav(buf, desde, hasta) {
  const b = Buffer.from(buf);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(34) !== 16) return null;
  const tasa = b.readUInt32LE(24);
  const ini = 44 + Math.max(0, Math.floor(desde * tasa)) * 2;
  const fin = Math.min(b.length, 44 + Math.floor(hasta * tasa) * 2);
  if (fin - ini < tasa * 2) return null; // menos de 1 s
  const datos = b.subarray(ini, fin);
  const cab = Buffer.from(b.subarray(0, 44));
  cab.writeUInt32LE(36 + datos.length, 4);
  cab.writeUInt32LE(datos.length, 40);
  return Buffer.concat([cab, datos]);
}

// Whisper a veces se "salta" voz dentro de un tramo largo (escribe 2 o 3 palabras donde se habló 15 segundos).
// Transcribir ese tramo solo, recortado, suele recuperar lo que se dijo.
async function rescatarTramos(clave, p, segs, unCanal) {
  const salida = [];
  let intentos = 0;
  for (const s of segs) {
    if (!razonSospecha(s, unCanal) || intentos >= 8) { salida.push(s); continue; }
    intentos++;
    const desde = Math.max(0, s.start - 0.5);
    const recorte = recortarWav(p.datos, desde, s.end + 0.5);
    if (!recorte) { salida.push(s); continue; }
    try {
      const r = await pedirTranscripcion(clave, { ...p, datos: recorte, nombre: 'tramo.wav' }, 'tramo.wav', 0);
      const nuevos = (r.segments || [])
        .filter(x => (x.text || '').trim())
        .map(x => ({ ...x, start: x.start + desde, end: x.end + desde }));
      const antes = palabras(s.text || '');
      const despues = nuevos.reduce((t, x) => t + palabras(x.text), 0);
      if (despues > antes * 1.5 && despues >= antes + 3) salida.push(...nuevos);
      else salida.push(s);
    } catch {
      salida.push(s);
    }
  }
  return salida;
}

// partes: [{ datos: ArrayBuffer|Buffer, nombre, tipo, inicio (segundos) }]
async function transcribir(clave, partes, alProgreso = () => {}) {
  const segmentos = [];
  const textos = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    alProgreso(i, partes.length);
    let r = await pedirTranscripcion(clave, p, `parte${i + 1}.wav`, 0);
    // Si quedaron tramos dudosos, se repite una vez con otra temperatura y se queda la mejor versión.
    const unCanal = p.canal != null;
    if (sospechosos(r.segments, unCanal)) {
      try {
        const r2 = await pedirTranscripcion(clave, p, `parte${i + 1}.wav`, 0.2);
        if (sospechosos(r2.segments, unCanal) < sospechosos(r.segments, unCanal)) r = r2;
      } catch {}
    }
    const segs = sospechosos(r.segments, unCanal) ? await rescatarTramos(clave, p, r.segments || [], unCanal) : r.segments || [];
    textos.push(segs.map(x => (x.text || '').trim()).join(' '));
    for (const s of segs) {
      const texto = (s.text || '').trim();
      if (!texto) continue;
      // Regla habitual de Whisper para silencios: texto inventado donde no hay voz.
      if (s.no_speech_prob > 0.6 && s.avg_logprob < -1) continue;
      const razon = razonSospecha(s, unCanal);
      segmentos.push({
        inicio: round(s.start + (p.inicio || 0)),
        fin: round(s.end + (p.inicio || 0)),
        texto,
        ...(p.canal != null ? { canal: p.canal } : {}),
        ...(razon ? { dudoso: razon } : {})
      });
    }
  }
  // Con canales separados, se intercalan las frases de los dos lados en orden de tiempo.
  segmentos.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  segmentos.forEach((s, i) => (s.n = i));
  return { texto: textos.join(' '), segmentos, estereo: partes.some(p => p.canal != null) };
}

const round = x => Math.round(x * 10) / 10;

function esquema() {
  const criterio = {
    type: 'object',
    properties: {
      id: { type: 'string', enum: CRITERIOS.filter(c => !c.automatico).map(c => c.id) },
      cumple: { type: 'boolean' },
      evidencia: { type: ['string', 'null'] },
      segmento: { type: ['integer', 'null'] },
      momento_esperado: { type: ['integer', 'null'] },
      observacion: { type: 'string' }
    },
    required: ['id', 'cumple', 'evidencia', 'segmento', 'momento_esperado', 'observacion'],
    additionalProperties: false
  };
  return {
    type: 'object',
    properties: {
      canal_asesor: { type: ['integer', 'null'] },
      hablantes: { type: 'array', items: { type: 'string', enum: ['asesor', 'cliente'] } },
      nombre_asesor: { type: ['string', 'null'] },
      criterios: { type: 'array', items: criterio },
      resumen: { type: 'string' },
      recomendaciones: { type: 'array', items: { type: 'string' } }
    },
    required: ['canal_asesor', 'hablantes', 'nombre_asesor', 'criterios', 'resumen', 'recomendaciones'],
    additionalProperties: false
  };
}

function instrucciones(segmentos, estereo) {
  const lista = CRITERIOS.filter(c => !c.automatico)
    .map(c => `- ${c.id}: ${c.nombre}. ${c.descripcion}`)
    .join('\n');
  const transcripcion = segmentos
    .map(s => `[${s.n}] (${s.inicio}s-${s.fin}s)${s.canal != null ? ` canal ${s.canal}:` : ''}${s.dudoso ? ' [AUDIO NO TRANSCRITO CON CLARIDAD]' : ''} ${s.texto}`)
    .join('\n');
  const quien = estereo
    ? `La grabación tiene dos canales: el asesor habla en uno y el cliente en el otro (canal 0 y canal 1). Decide cuál es el del asesor y ponlo en "canal_asesor" (0 o 1). Deja "hablantes" como lista vacía.`
    : `La transcripción viene sin separar hablantes: deduce quién habla por el contenido. "canal_asesor" debe ser null. "hablantes": quién habla en cada segmento, en orden: un valor ("asesor" o "cliente") por cada segmento [0] a [${segmentos.length - 1}], exactamente ${segmentos.length} valores.`;
  return `Eres un analista de calidad de un callcenter que hace cobranza para Claro Colombia.
Evalúa la siguiente llamada contra cada criterio de la rúbrica. La transcripción viene de un reconocimiento de voz y puede tener errores; sé razonable con palabras mal escritas o nombres de empresas mal transcritos, pero NO des por cumplido algo que no se dijo.
${quien}

Criterios a evaluar (uno por uno, todos deben aparecer en "criterios" con su id):
${lista}

Reglas:
- "cumple" es true solo si el ASESOR lo hizo claramente en la llamada. Busca en TODA la transcripción: cada punto puede aparecer en cualquier momento, no en un minuto fijo.
- Nombres de empresas y palabras pueden venir mal escritos por el reconocimiento de voz (por ejemplo "ITBPO" o "Elite BPO", "Oneki" por "Nequi", "admin clara" por "app Mi Claro"): interprétalos por el sentido.
- Los segmentos marcados [AUDIO NO TRANSCRITO CON CLARIDAD] pueden ocultar lo que se dijo. Si un criterio no aparece en el texto pero pudo decirse en uno de esos tramos, márcalo como no cumplido y en "observacion" escribe que no se pudo verificar porque esa parte del audio no se transcribió con claridad.
- "evidencia": cita textual corta de la transcripción que lo demuestra, o null si no cumple.
- "segmento": número [n] del segmento donde está la evidencia, o null.
- "momento_esperado": si NO cumple, número [n] del segmento donde el asesor debió hacerlo (por ejemplo, al presentarse, al informar la deuda o antes de despedirse); null si cumple.
- "observacion": en español. Si cumple, una frase breve. Si NO cumple, explica con detalle qué faltó exactamente (por ejemplo: dio el valor pero no la referencia de pago; dijo su nombre pero no la casa de cobro; ofreció pagar pero no mencionó canales de autogestión) y qué debió decir el asesor. No incluyas minutos, el programa los agrega.
- La llamada puede ser entrante o saliente.
- "nombre_asesor": nombre con que se presenta el asesor, o null.
- "resumen": 2 o 3 frases sobre cómo fue la llamada.
- "recomendaciones": hasta 3 acciones concretas para que el asesor mejore (vacío si la llamada fue perfecta).

Transcripción:
${transcripcion}`;
}

async function evaluar(clave, segmentos, modelo = MODELO_EVALUACION_DEFECTO, estereo = false) {
  const cuerpo = {
    model: modelo,
    temperature: 0,
    messages: [{ role: 'user', content: instrucciones(segmentos, estereo) }],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'calificacion_llamada', strict: true, schema: esquema() }
    }
  };
  if (modelo.startsWith('openai/gpt-oss')) cuerpo.reasoning_effort = 'medium';
  const r = await peticion(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo)
  });
  const texto = r.choices?.[0]?.message?.content || '';
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErrorGroq('La respuesta de la calificación no se pudo leer. Intente de nuevo.', 0);
  }
}

async function probarClave(clave) {
  await peticion(`${BASE}/models`, { headers: { Authorization: `Bearer ${clave}` } }, 1);
  return true;
}

module.exports = { recortarWav, transcribir, evaluar, probarClave, MODELO_EVALUACION_DEFECTO, MODELO_TRANSCRIPCION, instrucciones };
