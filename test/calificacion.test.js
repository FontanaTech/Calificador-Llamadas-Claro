const test = require('node:test');
const assert = require('node:assert');
const { calificar, tiemposRespuesta } = require('../src/calificacion');
const { CRITERIOS } = require('../src/rubrica');
const { htmlReporte } = require('../src/reportes');

const segmentos = [
  { n: 0, inicio: 0.5, fin: 1.2, texto: 'Aló, ¿sí?' },
  { n: 1, inicio: 3.0, fin: 8.0, texto: 'Buenas tardes, le habla Laura de la casa de cobro en nombre de Claro.' },
  { n: 2, inicio: 8.2, fin: 11, texto: 'Le informo que esta llamada es grabada por calidad.' },
  { n: 3, inicio: 11.5, fin: 13, texto: '¿Y cuánto debo?' },
  { n: 4, inicio: 14, fin: 18, texto: 'Son 189.900 pesos de su plan Hogar.' }
];
const HABLANTES = ['cliente', 'asesor', 'asesor', 'cliente', 'asesor'];
const llm = cumple => ({
  hablantes: HABLANTES,
  nombre_asesor: 'Laura',
  criterios: CRITERIOS.filter(c => !c.automatico).map((c, i) => ({ id: c.id, cumple: cumple(i), evidencia: cumple(i) ? 'x' : null, segmento: cumple(i) ? 1 : null, observacion: 'o' })),
  resumen: 'r',
  recomendaciones: []
});

test('la rúbrica tiene los 12 infaltables', () => assert.strictEqual(CRITERIOS.length, 12));
test('por defecto la llamada debe cumplir los 12', () => assert.strictEqual(require('../src/rubrica').UMBRAL_APTA_DEFECTO, 12));

test('mide cada respuesta del asesor después de que habla el cliente', () => {
  const r = tiemposRespuesta(segmentos, HABLANTES);
  assert.deepStrictEqual(r.map(x => x.espera), [1.8, 1]);
  assert.strictEqual(tiemposRespuesta(segmentos, []), null);
});

test('contestar rápido falla si alguna respuesta supera el máximo', () => {
  const base = { archivo: 'a.wav', duracion: 60, transcripcion: { segmentos }, umbral: 9, segundosMax: 1.5 };
  const r = calificar({ ...base, evaluacion: llm(() => true) });
  const c = r.criterios.find(x => x.id === 'contestar_rapido');
  assert.strictEqual(c.cumple, false);
  assert.strictEqual(r.respuestasLentas, 1);
  assert.strictEqual(r.tiempoRespuesta, 1.8);
});

test('apta con 9 de 12 y lista siempre lo que faltó', () => {
  const base = { archivo: 'a.wav', duracion: 60, transcripcion: { segmentos }, umbral: 9, segundosMax: 4 };
  const r9 = calificar({ ...base, evaluacion: llm(i => i < 8) }); // 8 del modelo + contestar rápido = 9
  assert.strictEqual(r9.cumplidos, 9);
  assert.strictEqual(r9.apta, true);
  assert.strictEqual(r9.faltantes.length, 3);
  const r8 = calificar({ ...base, evaluacion: llm(i => i < 7) });
  assert.strictEqual(r8.apta, false);
  const lento = calificar({ ...base, segundosMax: 1, evaluacion: llm(() => true) });
  assert.deepStrictEqual(lento.faltantes, ['Contestar rápidamente']);
  assert.strictEqual(lento.apta, true);
});

test('el reporte escapa el texto de la llamada', () => {
  const r = calificar({ archivo: '<b>.wav', duracion: 60, transcripcion: { segmentos: [{ n: 0, inicio: 0, fin: 1, texto: '<script>x</script>' }] }, umbral: 9, segundosMax: 4, evaluacion: llm(() => false) });
  const html = htmlReporte(r, 'Ana');
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('&lt;b&gt;.wav'));
});
