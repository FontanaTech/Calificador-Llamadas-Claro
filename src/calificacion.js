// Arma la calificación final a partir de la transcripción y la evaluación del modelo.
const { CRITERIOS } = require('./rubrica');

function tiempoRespuesta(segmentos, evaluacion) {
  const porN = new Map(segmentos.map(s => [s.n, s]));
  const asesor = porN.get(evaluacion.primer_turno_asesor);
  if (!asesor) return null;
  const cliente = porN.get(evaluacion.contestacion_cliente);
  const desde = cliente && cliente.n < asesor.n ? cliente.fin : 0;
  return Math.max(0, Math.round((asesor.inicio - desde) * 10) / 10);
}

function calificar({ archivo, duracion, transcripcion, evaluacion, umbral, segundosMax }) {
  const { segmentos } = transcripcion;
  const porId = new Map((evaluacion.criterios || []).map(c => [c.id, c]));
  const segundos = tiempoRespuesta(segmentos, evaluacion);
  const seg = n => segmentos.find(s => s.n === n);

  const criterios = CRITERIOS.map(c => {
    if (c.automatico) {
      const cumple = segundos != null && segundos <= segundosMax;
      const s = seg(evaluacion.primer_turno_asesor);
      return {
        id: c.id,
        nombre: c.nombre,
        cumple,
        evidencia: s ? s.texto : null,
        tiempo: s ? s.inicio : null,
        observacion:
          segundos == null
            ? 'No se pudo identificar cuándo habla el asesor por primera vez.'
            : `El asesor tomó la palabra en ${segundos} s (máximo ${segundosMax} s).`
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
    tiempoRespuesta: segundos,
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

module.exports = { calificar, tiempoRespuesta };
