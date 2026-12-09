// Arma la calificación final a partir de la transcripción y la evaluación del modelo.
const { CRITERIOS } = require('./rubrica');

const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const corto = (t, n = 90) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// Mide los tiempos del asesor:
// - saludo: segundos entre el saludo del cliente ("Aló") y la primera frase del asesor.
//   Si en la grabación el asesor habla primero, no hay saludo del cliente que medir.
// - respuestas: después del saludo, cuánto tarda el asesor cada vez que el cliente comenta, pregunta o responde.
// vozAsesor (grabaciones estéreo): tramos reales de voz del canal del asesor; con ellos la espera se mide
// hasta que el asesor de verdad vuelve a sonar, no hasta el inicio aproximado de la siguiente frase de Whisper.
function tiemposRespuesta(segmentos, hablantes, vozAsesor = null) {
  if (!Array.isArray(hablantes) || !hablantes.length) return null;
  const n = Math.min(segmentos.length, hablantes.length);
  const a = hablantes.slice(0, n).indexOf('asesor');
  if (a < 0) return null;
  const r1 = x => Math.max(0, Math.round(x * 10) / 10);
  const espera = (cliente, asesor) => {
    if (Array.isArray(vozAsesor) && vozAsesor.length) {
      const t = vozAsesor.find(([, b]) => b > cliente.fin);
      if (t) return r1(t[0] - cliente.fin);
    }
    return r1(asesor.inicio - cliente.fin);
  };
  const clienteAntes = a > 0 ? segmentos[a - 1] : null;
  const saludo = clienteAntes ? { cliente: clienteAntes, asesor: segmentos[a], espera: espera(clienteAntes, segmentos[a]) } : null;
  const respuestas = [];
  for (let i = a + 1; i + 1 < n; i++) {
    if (hablantes[i] === 'cliente' && hablantes[i + 1] === 'asesor')
      respuestas.push({ cliente: segmentos[i], asesor: segmentos[i + 1], espera: espera(segmentos[i], segmentos[i + 1]) });
  }
  return { saludo, respuestas };
}

function criterioRapidez(c, t, segundosMax, pausaMax) {
  const base = { id: c.id, nombre: c.nombre };
  if (!t) return { ...base, cumple: false, evidencia: null, tiempo: null, observacion: 'No se pudo identificar cuándo habla el asesor.', faltas: [{ criterio: c.id, tipo: 'Respuesta al saludo', tiempo: null, detalle: 'No se pudo identificar cuándo habla el asesor para medir los tiempos de respuesta.' }] };
  const { saludo, respuestas } = t;
  const saludoOk = !saludo || saludo.espera <= segundosMax;
  const lentas = respuestas.filter(x => x.espera > pausaMax);
  const peor = lentas.reduce((m, x) => (!m || x.espera > m.espera ? x : m), null);
  const partes = [
    saludo
      ? `Respondió al saludo del cliente en ${saludo.espera} s (máximo ${segundosMax} s)`
      : 'El asesor inició la conversación; no hay saludo del cliente que medir',
    lentas.length
      ? `${lentas.length} pausa(s) de más de ${pausaMax} s durante la llamada (la más larga: ${peor.espera} s)`
      : `llamada fluida, sin pausas de más de ${pausaMax} s`
  ];
  let evidencia = null, tiempo = null;
  if (!saludoOk) {
    evidencia = `Cliente: “${saludo.cliente.texto}” → el asesor tardó ${saludo.espera} s`;
    tiempo = saludo.cliente.inicio;
  } else if (peor) {
    evidencia = `Cliente: “${peor.cliente.texto}” → el asesor tardó ${peor.espera} s`;
    tiempo = peor.cliente.fin;
  }
  const faltas = [];
  if (!saludoOk)
    faltas.push({
      criterio: c.id,
      tipo: 'Respuesta al saludo',
      tiempo: saludo.cliente.inicio,
      detalle: `En el minuto ${mmss(saludo.cliente.inicio)} el cliente saluda («${corto(saludo.cliente.texto)}») y el asesor no contesta en el tiempo estimado: tarda ${saludo.espera} s (máximo ${segundosMax} s).`
    });
  for (const x of lentas)
    faltas.push({
      criterio: c.id,
      tipo: 'Falta de fluidez',
      tiempo: x.cliente.fin,
      detalle: `Falta de fluidez: en el minuto ${mmss(x.cliente.fin)} el cliente dice «${corto(x.cliente.texto)}» y el asesor demora ${x.espera} s en contestar (máximo ${pausaMax} s).`
    });
  return { ...base, cumple: saludoOk && !lentas.length, evidencia, tiempo, observacion: partes.join('; ') + '.', faltas };
}

function calificar({ archivo, duracion, transcripcion, evaluacion, umbral, segundosMax, pausaMax = 5 }) {
  const { segmentos } = transcripcion;
  const porId = new Map((evaluacion.criterios || []).map(c => [c.id, c]));
  // Con canales separados, el hablante sale del canal; si no, de lo que dedujo el modelo.
  const hablantes =
    transcripcion.estereo && (evaluacion.canal_asesor === 0 || evaluacion.canal_asesor === 1)
      ? segmentos.map(s => (s.canal === evaluacion.canal_asesor ? 'asesor' : 'cliente'))
      : evaluacion.hablantes;
  const vozAsesor =
    transcripcion.estereo && Array.isArray(transcripcion.voz) && (evaluacion.canal_asesor === 0 || evaluacion.canal_asesor === 1)
      ? transcripcion.voz[evaluacion.canal_asesor]
      : null;
  const tiempos = tiemposRespuesta(segmentos, hablantes, vozAsesor);
  const seg = n => segmentos.find(s => s.n === n);

  const criterios = CRITERIOS.map(c => {
    if (c.automatico) return criterioRapidez(c, tiempos, segundosMax, pausaMax);
    const e = porId.get(c.id);
    if (!e) return { id: c.id, nombre: c.nombre, cumple: false, evidencia: null, tiempo: null, observacion: 'No fue evaluado.', faltas: [{ criterio: c.id, tipo: 'Rúbrica', tiempo: null, detalle: `No se brindó: ${c.nombre}. No fue evaluado.` }] };
    const s = e.segmento != null ? seg(e.segmento) : null;
    const esperado = !e.cumple && e.momento_esperado != null ? seg(e.momento_esperado) : null;
    const obs = (e.observacion || '').trim();
    return {
      id: c.id,
      nombre: c.nombre,
      cumple: !!e.cumple,
      evidencia: e.cumple ? e.evidencia : null,
      tiempo: e.cumple && s ? s.inicio : esperado ? esperado.inicio : null,
      observacion: obs,
      faltas: e.cumple
        ? []
        : [{
            criterio: c.id,
            tipo: 'Rúbrica',
            tiempo: esperado ? esperado.inicio : null,
            detalle: `No se brindó: ${c.nombre}${esperado ? ` (debió hacerlo hacia el minuto ${mmss(esperado.inicio)})` : ''}.${obs ? ' ' + obs : ''}`
          }]
    };
  });

  const cumplidos = criterios.filter(c => c.cumple).length;
  return {
    archivo,
    fecha: new Date().toISOString(),
    duracion,
    asesor: evaluacion.nombre_asesor || null,
    tiempoRespuesta: tiempos?.saludo ? tiempos.saludo.espera : null,
    pausasLargas: tiempos ? tiempos.respuestas.filter(x => x.espera > pausaMax).length : null,
    cumplidos,
    total: criterios.length,
    porcentaje: Math.round((cumplidos / criterios.length) * 100),
    umbral,
    apta: cumplidos >= umbral,
    criterios,
    faltantes: criterios.filter(c => !c.cumple).map(c => c.nombre),
    // Lista detallada: primero las faltas de tiempo en orden de la llamada, después la información de la rúbrica que no se brindó.
    faltas: [
      ...criterios.filter(c => c.id === 'contestar_rapido').flatMap(c => c.faltas || []).sort((a, b) => a.tiempo - b.tiempo),
      ...criterios.filter(c => c.id !== 'contestar_rapido').flatMap(c => c.faltas || []).sort((a, b) => (a.tiempo ?? 1e9) - (b.tiempo ?? 1e9))
    ],
    resumen: evaluacion.resumen || '',
    recomendaciones: evaluacion.recomendaciones || [],
    transcripcion: segmentos.map((s, i) => ({ ...s, hablante: hablantes?.[i] || null })),
    // Tramos donde Whisper no transcribió con claridad: el supervisor debe escucharlos antes de confiar en el resultado.
    dudosos: segmentos.filter(s => s.dudoso).map(s => ({ inicio: s.inicio, fin: s.fin, razon: s.dudoso }))
  };
}

module.exports = { calificar, tiemposRespuesta };
