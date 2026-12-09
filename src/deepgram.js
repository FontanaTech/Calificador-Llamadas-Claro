// Transcripción con Deepgram Nova-3: modelo pensado para audio telefónico.
// Cada parte llega ya separada por canal (asesor o cliente) y en WAV de 16 kHz, igual que para Groq.
const BASE = 'https://api.deepgram.com/v1';
const MODELO = 'nova-3';

class ErrorDeepgram extends Error {}
const espera = ms => new Promise(r => setTimeout(r, ms));
const round = x => Math.round(x * 10) / 10;

async function peticion(url, opciones, intentos = 3) {
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(url, opciones);
    } catch {
      if (i < intentos - 1) { await espera(2000 * (i + 1)); continue; }
      throw new ErrorDeepgram('No hay conexión con Deepgram. Revise el internet del equipo.');
    }
    if (res.ok) return res.json();
    const cuerpo = await res.text().catch(() => '');
    if ((res.status === 429 || res.status >= 500) && i < intentos - 1) { await espera(3000 * (i + 1)); continue; }
    throw new ErrorDeepgram(traducirError(res.status, cuerpo));
  }
}

function traducirError(estado, cuerpo) {
  if (estado === 401 || estado === 403) return 'La clave de Deepgram no es válida. Revísela en Configuración.';
  if (estado === 402) return 'La cuenta de Deepgram se quedó sin saldo. Revise console.deepgram.com.';
  if (estado === 429) return 'Deepgram está recibiendo demasiadas solicitudes. Espere un momento e intente de nuevo.';
  let detalle = '';
  try { const j = JSON.parse(cuerpo); detalle = j.err_msg || j.message || cuerpo; } catch { detalle = cuerpo; }
  return `Deepgram respondió con error ${estado}: ${String(detalle).slice(0, 300)}`;
}

// partes: [{ datos: Buffer, tipo, inicio (s), canal? }] → mismo formato que groq.transcribir
async function transcribir(clave, partes, alProgreso = () => {}) {
  const segmentos = [];
  const textos = [];
  const q = new URLSearchParams({
    model: MODELO, language: 'es', smart_format: 'true', punctuate: 'true',
    utterances: 'true', utt_split: '0.8'
  });
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    alProgreso(i, partes.length);
    const r = await peticion(`${BASE}/listen?${q}`, {
      method: 'POST',
      headers: { Authorization: `Token ${clave}`, 'Content-Type': p.tipo || 'audio/wav' },
      body: p.datos
    });
    const frases = r.results?.utterances || [];
    textos.push(frases.map(u => u.transcript).join(' '));
    for (const u of frases) {
      const texto = (u.transcript || '').trim();
      if (!texto) continue;
      segmentos.push({
        inicio: round(u.start + (p.inicio || 0)),
        fin: round(u.end + (p.inicio || 0)),
        texto,
        ...(p.canal != null ? { canal: p.canal } : {}),
        ...(typeof u.confidence === 'number' && u.confidence < 0.45 ? { dudoso: 'baja confianza' } : {})
      });
    }
  }
  segmentos.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  segmentos.forEach((s, i) => (s.n = i));
  return { texto: textos.join(' '), segmentos, estereo: partes.some(p => p.canal != null), motor: `Deepgram ${MODELO}` };
}

// Las claves con rol "Default" no pueden leer el proyecto: se prueba transcribiendo medio segundo de silencio.
function silencioWav() {
  const tasa = 16000, n = tasa / 2, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(tasa, 24); b.writeUInt32LE(tasa * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

async function probarClave(clave) {
  await peticion(`${BASE}/listen?model=${MODELO}&language=es`, {
    method: 'POST',
    headers: { Authorization: `Token ${clave}`, 'Content-Type': 'audio/wav' },
    body: silencioWav()
  }, 1);
  return true;
}

module.exports = { transcribir, probarClave, MODELO };
