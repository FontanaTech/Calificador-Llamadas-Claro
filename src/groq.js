// Llamadas a la API de Groq: transcripción (Whisper) y calificación (modelo de lenguaje).
const { CRITERIOS } = require('./rubrica');

const BASE = 'https://api.groq.com/openai/v1';
const MODELO_TRANSCRIPCION = 'whisper-large-v3';
const MODELO_EVALUACION_DEFECTO = 'openai/gpt-oss-120b';
const VOCABULARIO =
  'Llamada de cobranza de Claro Colombia. Términos: Claro, casa de cobro, Hogar, Móvil, Equipos, referencia de pago, ' +
  'valor a pagar, fecha de pago, autogestión, Mi Claro, PSE, llamada grabada, calidad.';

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

// partes: [{ datos: ArrayBuffer|Buffer, nombre, tipo, inicio (segundos) }]
async function transcribir(clave, partes, alProgreso = () => {}) {
  const segmentos = [];
  const textos = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    alProgreso(i, partes.length);
    const form = new FormData();
    form.append('file', new Blob([p.datos], { type: p.tipo || 'audio/wav' }), p.nombre || `parte${i + 1}.wav`);
    form.append('model', MODELO_TRANSCRIPCION);
    form.append('language', 'es');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    form.append('temperature', '0');
    form.append('prompt', VOCABULARIO);
    const r = await peticion(`${BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}` },
      body: form
    });
    textos.push((r.text || '').trim());
    for (const s of r.segments || []) {
      const texto = (s.text || '').trim();
      if (!texto) continue;
      segmentos.push({ inicio: round(s.start + (p.inicio || 0)), fin: round(s.end + (p.inicio || 0)), texto });
    }
  }
  segmentos.forEach((s, i) => (s.n = i));
  return { texto: textos.join(' '), segmentos };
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
      hablantes: { type: 'array', items: { type: 'string', enum: ['asesor', 'cliente'] } },
      nombre_asesor: { type: ['string', 'null'] },
      criterios: { type: 'array', items: criterio },
      resumen: { type: 'string' },
      recomendaciones: { type: 'array', items: { type: 'string' } }
    },
    required: ['hablantes', 'nombre_asesor', 'criterios', 'resumen', 'recomendaciones'],
    additionalProperties: false
  };
}

function instrucciones(segmentos) {
  const lista = CRITERIOS.filter(c => !c.automatico)
    .map(c => `- ${c.id}: ${c.nombre}. ${c.descripcion}`)
    .join('\n');
  const transcripcion = segmentos.map(s => `[${s.n}] (${s.inicio}s-${s.fin}s) ${s.texto}`).join('\n');
  return `Eres un analista de calidad de un callcenter que hace cobranza para Claro Colombia.
Evalúa la siguiente llamada contra cada criterio de la rúbrica. La transcripción viene de un reconocimiento de voz sin separar hablantes: deduce quién habla (asesor o cliente) por el contenido. Puede tener errores de transcripción; sé razonable con palabras mal escritas, pero NO des por cumplido algo que no se dijo.

Criterios a evaluar (uno por uno, todos deben aparecer en "criterios" con su id):
${lista}

Reglas:
- "cumple" es true solo si el ASESOR lo hizo claramente en la llamada.
- "evidencia": cita textual corta de la transcripción que lo demuestra, o null si no cumple.
- "segmento": número [n] del segmento donde está la evidencia, o null.
- "momento_esperado": si NO cumple, número [n] del segmento donde el asesor debió hacerlo (por ejemplo, al presentarse, al informar la deuda o antes de despedirse); null si cumple.
- "observacion": en español. Si cumple, una frase breve. Si NO cumple, explica con detalle qué faltó exactamente (por ejemplo: dio el valor pero no la referencia de pago; dijo su nombre pero no la casa de cobro; ofreció pagar pero no mencionó canales de autogestión) y qué debió decir el asesor. No incluyas minutos, el programa los agrega.
- "hablantes": quién habla en cada segmento, en orden: un valor ("asesor" o "cliente") por cada segmento [0] a [${segmentos.length - 1}], exactamente ${segmentos.length} valores. Puede ser llamada entrante o saliente.
- "nombre_asesor": nombre con que se presenta el asesor, o null.
- "resumen": 2 o 3 frases sobre cómo fue la llamada.
- "recomendaciones": hasta 3 acciones concretas para que el asesor mejore (vacío si la llamada fue perfecta).

Transcripción:
${transcripcion}`;
}

async function evaluar(clave, segmentos, modelo = MODELO_EVALUACION_DEFECTO) {
  const cuerpo = {
    model: modelo,
    temperature: 0,
    messages: [{ role: 'user', content: instrucciones(segmentos) }],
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

module.exports = { transcribir, evaluar, probarClave, MODELO_EVALUACION_DEFECTO, MODELO_TRANSCRIPCION, instrucciones };
