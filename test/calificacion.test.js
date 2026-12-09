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

test('mide la respuesta al Aló y las pausas del resto de la llamada', () => {
  const t = tiemposRespuesta(segmentos, HABLANTES);
  assert.strictEqual(t.saludo.espera, 1.8);
  assert.deepStrictEqual(t.respuestas.map(x => x.espera), [1]);
  assert.strictEqual(tiemposRespuesta(segmentos, []), null);
  const asesorPrimero = tiemposRespuesta(segmentos, ['asesor', 'asesor', 'asesor', 'cliente', 'asesor']);
  assert.strictEqual(asesorPrimero.saludo, null);
});

test('contestar rápido: 4 s tras el Aló y sin pausas largas después', () => {
  const base = { archivo: 'a.wav', duracion: 60, transcripcion: { segmentos }, umbral: 12, evaluacion: llm(() => true) };
  const crit = r => r.criterios.find(x => x.id === 'contestar_rapido');
  assert.strictEqual(crit(calificar({ ...base, segundosMax: 4, pausaMax: 10 })).cumple, true);
  const lentoSaludo = calificar({ ...base, segundosMax: 1.5, pausaMax: 10 });
  assert.strictEqual(crit(lentoSaludo).cumple, false);
  assert.strictEqual(lentoSaludo.tiempoRespuesta, 1.8);
  const pausa = calificar({ ...base, segundosMax: 4, pausaMax: 0.5 });
  assert.strictEqual(crit(pausa).cumple, false);
  assert.strictEqual(pausa.pausasLargas, 1);
});

test('apta con 9 de 12 y lista siempre lo que faltó', () => {
  const base = { archivo: 'a.wav', duracion: 60, transcripcion: { segmentos }, umbral: 9, segundosMax: 4 };
  const r9 = calificar({ ...base, evaluacion: llm(i => i < 8) }); // 8 del modelo + contestar rápido = 9
  assert.strictEqual(r9.cumplidos, 9);
  assert.strictEqual(r9.apta, true);
  assert.strictEqual(r9.faltantes.length, 3);
  const r8 = calificar({ ...base, evaluacion: llm(i => i < 7) });
  assert.strictEqual(r8.apta, false);
  const lento = calificar({ ...base, segundosMax: 1, pausaMax: 10, evaluacion: llm(() => true) });
  assert.deepStrictEqual(lento.faltantes, ['Contestar rápidamente']);
  assert.strictEqual(lento.apta, true);
});

test('el reporte escapa el texto de la llamada', () => {
  const r = calificar({ archivo: '<b>.wav', duracion: 60, transcripcion: { segmentos: [{ n: 0, inicio: 0, fin: 1, texto: '<script>x</script>' }] }, umbral: 9, segundosMax: 4, evaluacion: llm(() => false) });
  const html = htmlReporte(r, 'Ana');
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('&lt;b&gt;.wav'));
});

test('lista detallada de faltas con minuto', () => {
  const segs = [
    { n: 0, inicio: 0.5, fin: 1.2, texto: 'Aló' },
    { n: 1, inicio: 7, fin: 10, texto: 'Buenas tardes, habla Laura de la casa de cobro.' },
    { n: 2, inicio: 88, fin: 90, texto: '¿Y dónde pago?' },
    { n: 3, inicio: 97, fin: 100, texto: 'Puede pagar en Mi Claro.' }
  ];
  const ev = llm(i => i !== 4);
  ev.hablantes = ['cliente', 'asesor', 'cliente', 'asesor'];
  ev.criterios[4].momento_esperado = 1;
  ev.criterios[4].observacion = 'Dio el valor pero no la referencia.';
  const r = calificar({ archivo: 'a.wav', duracion: 100, transcripcion: { segmentos: segs }, evaluacion: ev, umbral: 12, segundosMax: 4, pausaMax: 5 });
  assert.strictEqual(r.faltas.length, 3);
  assert.match(r.faltas[0].detalle, /minuto 0:00 el cliente saluda .* tarda 5.8 s/);
  assert.match(r.faltas[1].detalle, /^Falta de fluidez: en el minuto 1:30 .* demora 7 s/);
  assert.match(r.faltas[2].detalle, /^No se brindó: Referencia de pago y valor a pagar \(debió hacerlo hacia el minuto 0:07\)\. Dio el valor/);
});

test('detecta tramos que Whisper no transcribió bien', () => {
  const { razonSospecha } = require('../src/transcripcion');
  assert.strictEqual(razonSospecha({ start: 0, end: 30, text: 'Términos de comunicación.' }), 'tramo largo con muy pocas palabras');
  assert.strictEqual(razonSospecha({ start: 54, end: 84, text: 'Términos de cobranza de Claro Colombia. Términos de cobranza de Claro Colombia.' }), 'tramo largo con muy pocas palabras');
  assert.strictEqual(razonSospecha({ start: 0, end: 4, text: 'Términos de cobranza de Claro. Términos de cobranza de Claro.' }), 'frase repetida');
  assert.strictEqual(razonSospecha({ start: 30, end: 40, text: 'Acá nos aparece la factura del plan móvil por 79.800 pesos con la referencia 1728940029.' }), null);
});

test('con canales separados el hablante sale del canal', () => {
  const segs = [
    { n: 0, inicio: 0.2, fin: 1, texto: 'Aló', canal: 1 },
    { n: 1, inicio: 2.5, fin: 6, texto: 'Buenos días, le habla Juan de Elite BPO.', canal: 0 }
  ];
  const ev = llm(() => true);
  ev.hablantes = [];
  ev.canal_asesor = 0;
  const r = calificar({ archivo: 'a.wav', duracion: 6, transcripcion: { segmentos: segs, estereo: true }, evaluacion: ev, umbral: 12, segundosMax: 4, pausaMax: 5 });
  assert.deepStrictEqual(r.transcripcion.map(s => s.hablante), ['cliente', 'asesor']);
  assert.strictEqual(r.tiempoRespuesta, 1.5);
});

test('estéreo: la espera se mide con la voz real del asesor, no con los tiempos de Whisper', () => {
  const { ajustarConVoz } = require('../src/transcripcion');
  const segs = [
    { n: 0, canal: 1, inicio: 0, fin: 2, texto: 'Sí, señor.' },
    { n: 1, canal: 0, inicio: 9, fin: 13, texto: 'Buenas tardes, me comunico con la señora Heidi.' },
    { n: 2, canal: 0, inicio: 20, fin: 27, texto: 'Le informo que la llamada está siendo grabada.' },
    { n: 3, canal: 1, inicio: 21.5, fin: 27.5, texto: 'Sí, señor.' },
    { n: 4, canal: 1, inicio: 20, fin: 22, texto: 'Sí, señor.' },
    { n: 5, canal: 0, inicio: 27, fin: 32, texto: 'Acá nos aparece la factura del plan móvil.' }
  ];
  const voz = [[[9.4, 12.3], [20.1, 22.0], [22.7, 28.0], [28.5, 34.7]], [[13.6, 14.3], [21.2, 22.6]]];
  ajustarConVoz(segs, voz);
  assert.ok(!segs.some(s => s.inicio === 0), 'quita la frase inventada sobre el tono inicial');
  assert.strictEqual(segs.filter(s => s.texto === 'Sí, señor.').length, 1, 'quita la frase repetida');
  const h = segs.map(s => (s.canal === 0 ? 'asesor' : 'cliente'));
  const t = tiemposRespuesta(segs, h, voz[0]);
  assert.strictEqual(t.saludo, null);
  assert.ok(t.respuestas[0].espera < 1, `espera ${t.respuestas[0].espera}`);
});
