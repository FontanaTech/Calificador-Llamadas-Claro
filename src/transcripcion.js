// Revisa la calidad de la transcripción de Whisper.
// Whisper a veces "se salta" voz: devuelve un segmento largo con muy pocas palabras, repite una frase
// o inventa texto (alucinación). Esos tramos se marcan para avisar al supervisor y para reintentar.

const palabras = t => (t.match(/[\p{L}\p{N}]+/gu) || []).length;

function frasesRepetidas(texto) {
  const frases = texto.split(/[.!?¿¡]+/).map(f => f.trim().toLowerCase()).filter(f => palabras(f) >= 3);
  return new Set(frases).size < frases.length;
}

// s: segmento de Groq con start, end, text y, si vienen, avg_logprob, no_speech_prob, compression_ratio.
// unCanal: audio de un solo hablante (el otro canal queda en silencio), donde Whisper estira más los tramos.
function razonSospecha(s, unCanal = false) {
  const dur = (s.end ?? s.fin) - (s.start ?? s.inicio);
  const texto = (s.text ?? s.texto ?? '').trim();
  const n = palabras(texto);
  if (unCanal ? dur >= 15 && n / dur < 0.25 : dur >= 8 && n / dur < 0.5) return 'tramo largo con muy pocas palabras';
  if (frasesRepetidas(texto)) return 'frase repetida';
  if (typeof s.compression_ratio === 'number' && s.compression_ratio > 2.4) return 'texto repetitivo';
  if (typeof s.avg_logprob === 'number' && s.avg_logprob < -1) return 'baja confianza';
  return null;
}

function sospechosos(segmentosGroq, unCanal = false) {
  return (segmentosGroq || []).filter(s => razonSospecha(s, unCanal)).length;
}

// Con canales separados, ajusta inicio y fin de cada frase a la voz real de su canal
// (Whisper suele alargar los tramos hacia el silencio, lo que inflaba los tiempos de respuesta).
// Quita frases donde ese canal no tiene voz (Whisper las inventa sobre tonos o silencio)
// y recalcula si el tramo es dudoso usando los segundos en que de verdad hay voz.
function ajustarConVoz(segmentos, voz) {
  if (!Array.isArray(voz)) return segmentos;
  const r = x => Math.round(x * 10) / 10;
  const quitar = new Set();
  for (const s of segmentos) {
    const tramos = s.canal != null ? voz[s.canal] : null;
    if (!Array.isArray(tramos)) continue;
    const desde = s.inicio - 0.7, hasta = s.fin + 0.7;
    const dentro = tramos.filter(([a, b]) => b > desde && a < hasta);
    if (!dentro.length) { quitar.add(s); continue; }
    const contieneIni = dentro.find(([a, b]) => a <= s.inicio && b >= s.inicio);
    const contieneFin = dentro.find(([a, b]) => a <= s.fin && b >= s.fin);
    s.inicio = r(contieneIni ? s.inicio : Math.max(dentro[0][0], desde));
    s.fin = r(contieneFin ? s.fin : Math.min(dentro.at(-1)[1], hasta));
    if (s.fin <= s.inicio) s.fin = r(s.inicio + 0.3);
    const conVoz = dentro.reduce((t, [a, b]) => t + Math.max(0, Math.min(b, s.fin) - Math.max(a, s.inicio)), 0);
    const pocas = conVoz >= 6 && palabras(s.texto) / conVoz < 0.5;
    if (s.dudoso === 'tramo largo con muy pocas palabras' && !pocas) delete s.dudoso;
    else if (!s.dudoso && pocas) s.dudoso = 'tramo largo con muy pocas palabras';
  }
  // Whisper a veces repite la misma frase corta de un canal en dos tramos que, ajustados, quedan en la misma voz.
  let lista = segmentos.filter(s => !quitar.has(s)).sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  lista = lista.filter((s, i) => {
    const prev = lista.slice(0, i).reverse().find(p => p.canal === s.canal);
    return !(prev && prev.texto.toLowerCase() === s.texto.toLowerCase() && s.inicio < prev.fin);
  });
  segmentos.length = 0;
  segmentos.push(...lista);
  segmentos.forEach((s, i) => (s.n = i));
  return segmentos;
}

module.exports = { razonSospecha, sospechosos, palabras, ajustarConVoz };
