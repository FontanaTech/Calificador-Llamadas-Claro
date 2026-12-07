// Arma la calificación final a partir de la transcripción y la evaluación del modelo.
const { CRITERIOS } = require('./rubrica');

// Cada vez que el cliente comenta, pregunta o responde, mide cuánto tarda el asesor en tomar la palabra.
function tiemposRespuesta(segmentos, hablantes) {
  if (!Array.isArray(hablantes) || !hablantes.length) return null;
  const r = [];
  for (let i = 0; i + 1 < segmentos.length && i + 1 < hablantes.length; i++) {
    if (hablantes[i] === 'cliente' && hablantes[i + 1] === 'asesor') {
      const espera = Math.max(0, Math.round((segmentos[i + 1].inicio - segmentos[i].fin) * 10) / 10);
      r.push({ cliente: segmentos[i], asesor: segmentos[i + 1], espera });
    }
  }
  return r;
}

function calificar({ archivo, duracion, transcripcion, evaluacion, umbral, segundosMax }) {
  const { segmentos } = transcripcion;
  const porId = new Map((evaluacion.criterios || []).map(c => [c.id, c]));
  const respuestas = tiemposRespuesta(segmentos, evaluacion.hablantes);
  const lentas = (respuestas || []).filter(x => x.espera > segundosMax);
  const peor = (respuestas || []).reduce((m, x) => (!m || x.espera > m.espera ? x : m), null);
  const seg = n => segmentos.find(s => s.n === n);

  const criterios = CRITERIOS.map(c => {
    if (c.automatico) {
      if (respuestas == null)
        return { id: c.id, nombre: c.nombre, cumple: false, evidencia: null, tiempo: null, observacion: 'No se pudo identificar quién habla en la llamada.' };
      if (!respuestas.length)
        return { id: c.id, nombre: c.nombre, cumple: true, evidencia: null, tiempo: null, observacion: 'No hubo intervenciones del cliente seguidas de respuesta del asesor para medir.' };
      const ej = lentas.length ? lentas.reduce((m, x) => (x.espera > m.espera ? x : m)) : peor;
      return {
        id: c.id,
        nombre: c.nombre,
        cumple: lentas.length === 0,
        evidencia: lentas.length ? `Cliente: “${ej.cliente.texto}” → el asesor tardó ${ej.espera} s` : null,
        tiempo: lentas.length ? ej.cliente.inicio : null,
        observacion: lentas.length
          ? `${lentas.length} de ${respuestas.length} respuestas del asesor tardaron más de ${segundosMax} s (la más lenta: ${ej.espera} s).`
          : `Respondió las ${respuestas.length} intervenciones del cliente en ${segundosMax} s o menos (la más lenta: ${peor.espera} s).`
      };
    }
    const e = porId.get(c.id);
    if (!e) return { id: c.id, nombre: c.nombre, cumple: false, evidencia: null, tiempo: null, observacion: 'No fue evaluado.' };
    const s = e.segmento != null ? seg(e.segmento) : null;
    return {
      id: c.id,
      nombre: c.nombre,
      cumple: !!e.cumple,
      evidencia: e.cumple ? e.evidencia : null,
      tiempo: e.cumple && s ? s.inicio : null,
      observacion: e.observacion || ''
    };
  });

  const cumplidos = criterios.filter(c => c.cumple).length;
  return {
    archivo,
    fecha: new Date().toISOString(),
    duracion,
    asesor: evaluacion.nombre_asesor || null,
    tiempoRespuesta: peor ? peor.espera : null,
    respuestasLentas: lentas.length,
    cumplidos,
    total: criterios.length,
    porcentaje: Math.round((cumplidos / criterios.length) * 100),
    umbral,
    apta: cumplidos >= umbral,
    criterios,
    faltantes: criterios.filter(c => !c.cumple).map(c => c.nombre),
    resumen: evaluacion.resumen || '',
    recomendaciones: evaluacion.recomendaciones || [],
    transcripcion: segmentos
  };
}

module.exports = { calificar, tiemposRespuesta };
