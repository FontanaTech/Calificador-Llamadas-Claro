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

module.exports = { razonSospecha, sospechosos, palabras };
