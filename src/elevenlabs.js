// Transcripción con ElevenLabs Scribe. Cada parte llega ya separada por canal (asesor o cliente).
// Scribe entrega palabras con tiempo; aquí se agrupan en frases cortando en las pausas.
const BASE = 'https://api.elevenlabs.io/v1';
const MODELOS = ['scribe_v3', 'scribe_v2'];

class ErrorEleven extends Error {
  constructor(m, estado, cuerpo = '') { super(m); this.estado = estado; this.cuerpo = cuerpo; }
}
const espera = ms => new Promise(r => setTimeout(r, ms));
const round = x => Math.round(x * 10) / 10;

async function peticion(url, crearOpciones, intentos = 3) {
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(url, crearOpciones());
    } catch {
      if (i < intentos - 1) { await espera(2000 * (i + 1)); continue; }
      throw new ErrorEleven('No hay conexión con ElevenLabs. Revise el internet del equipo.', 0);
    }
    if (res.ok) return res.json();
    const cuerpo = await res.text().catch(() => '');
    if ((res.status === 429 || res.status >= 500) && i < intentos - 1) { await espera(3000 * (i + 1)); continue; }
    throw new ErrorEleven(traducirError(res.status, cuerpo), res.status, cuerpo);
  }
}

function traducirError(estado, cuerpo) {
  if (/quota|credits|insufficient/i.test(cuerpo)) return 'La cuenta de ElevenLabs no tiene horas de transcripción disponibles en este momento.';
  if (/missing_permissions/i.test(cuerpo)) return 'La clave de ElevenLabs no tiene permiso de "Speech to Text". Actívelo al crear la clave en elevenlabs.io.';
  if (estado === 401) return 'La clave de ElevenLabs no es válida. Revísela en Configuración.';
  if (estado === 429) return 'ElevenLabs está recibiendo demasiadas solicitudes. Espere un momento e intente de nuevo.';
  let detalle = cuerpo;
  try {
    const d = JSON.parse(cuerpo).detail;
    detalle = typeof d === 'string' ? d : Array.isArray(d) ? d.map(x => x.msg).join('; ') : d?.message || cuerpo;
  } catch {}
  return `ElevenLabs respondió con error ${estado}: ${String(detalle).slice(0, 300)}`;
}

// Palabras → frases: corta cuando hay una pausa de 0,8 s o más, o al final de una oración con pausa.
function agruparPalabras(words) {
  const frases = [];
  let actual = null;
  for (const w of words || []) {
    if (w.type === 'audio_event') continue;
    if (w.type === 'spacing') { if (actual) actual.texto += w.text; continue; }
    if (w.start == null || w.end == null) { if (actual) actual.texto += w.text; continue; }
    const pausa = actual ? w.start - actual.fin : 0;
    const finOracion = actual && /[.?!]\s*$/.test(actual.texto);
    if (!actual || pausa >= 0.8 || (finOracion && pausa >= 0.3)) {
      if (actual) frases.push(actual);
      actual = { inicio: w.start, fin: w.end, texto: w.text, logprobs: [] };
    } else {
      actual.texto += w.text;
      actual.fin = w.end;
    }
    if (typeof w.logprob === 'number') actual.logprobs.push(w.logprob);
  }
  if (actual) frases.push(actual);
  return frases;
}

let modeloUsado = null;

async function pedir(clave, p) {
  const modelos = modeloUsado ? [modeloUsado] : MODELOS;
  for (let i = 0; i < modelos.length; i++) {
    try {
      const r = await peticion(`${BASE}/speech-to-text`, () => {
        const form = new FormData();
        form.append('file', new Blob([p.datos], { type: p.tipo || 'audio/wav' }), p.nombre || 'parte.wav');
        form.append('model_id', modelos[i]);
        form.append('language_code', 'es');
        form.append('timestamps_granularity', 'word');
        form.append('tag_audio_events', 'false');
        return { method: 'POST', headers: { 'xi-api-key': clave }, body: form };
      });
      modeloUsado = modelos[i];
      return r;
    } catch (e) {
      // Si el modelo más nuevo no está disponible en la cuenta, se usa el anterior.
      const delModelo = (e.estado === 400 || e.estado === 422) && /model/i.test(e.cuerpo || '');
      if (!delModelo || i === modelos.length - 1) throw e;
    }
  }
}

// partes: [{ datos: Buffer, tipo, inicio (s), canal? }] → mismo formato que groq.transcribir
async function transcribir(clave, partes, alProgreso = () => {}) {
  const segmentos = [];
  const textos = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    alProgreso(i, partes.length);
    const r = await pedir(clave, p);
    textos.push(r.text || '');
    for (const f of agruparPalabras(r.words)) {
      const texto = f.texto.trim();
      if (!texto) continue;
      const media = f.logprobs.length ? f.logprobs.reduce((a, b) => a + b, 0) / f.logprobs.length : 0;
      segmentos.push({
        inicio: round(f.inicio + (p.inicio || 0)),
        fin: round(f.fin + (p.inicio || 0)),
        texto,
        ...(p.canal != null ? { canal: p.canal } : {}),
        ...(media < -1.2 ? { dudoso: 'baja confianza' } : {})
      });
    }
  }
  segmentos.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  segmentos.forEach((s, i) => (s.n = i));
  return { texto: textos.join(' '), segmentos, estereo: partes.some(p => p.canal != null), motor: `ElevenLabs ${modeloUsado}` };
}

async function probarClave(clave) {
  try {
    await peticion(`${BASE}/user`, () => ({ headers: { 'xi-api-key': clave } }), 1);
  } catch (e) {
    // Una clave con permisos limitados puede no leer el usuario pero sí transcribir.
    if (/missing_permissions/i.test(e.cuerpo || '')) return true;
    throw e;
  }
  return true;
}

module.exports = { transcribir, probarClave, agruparPalabras };
