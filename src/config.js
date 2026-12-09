// Configuración de cada equipo: se guarda en la carpeta de datos del usuario de Windows.
// La clave de Groq se guarda cifrada con el sistema de Windows (safeStorage).
const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { UMBRAL_APTA_DEFECTO, SEGUNDOS_RESPUESTA_DEFECTO, PAUSA_MAXIMA_DEFECTO } = require('./rubrica');
const { MODELO_EVALUACION_DEFECTO } = require('./groq');

const archivo = () => path.join(app.getPath('userData'), 'configuracion.json');

const DEFECTO = () => ({
  supervisor: '',
  carpeta: path.join(app.getPath('documents'), 'Calificaciones Claro'),
  umbral: UMBRAL_APTA_DEFECTO,
  segundosMax: SEGUNDOS_RESPUESTA_DEFECTO,
  pausaMax: PAUSA_MAXIMA_DEFECTO,
  modelo: MODELO_EVALUACION_DEFECTO,
  motor: 'groq',
  claveCifrada: '',
  claveDeepgramCifrada: '',
  claveElevenCifrada: ''
});

// Cambios de la rúbrica que se aplican una sola vez a los equipos ya configurados:
// v2 (2026-12-07): calidad pide los 12 infaltables para que la llamada sea apta.
// v3 (2026-12-07): pausa máxima de 5 s para contestar al cliente durante la llamada.
const VERSION_RUBRICA = 3;

function leer() {
  let datos;
  try {
    datos = { ...DEFECTO(), ...JSON.parse(fs.readFileSync(archivo(), 'utf8')) };
  } catch {
    return { ...DEFECTO(), versionRubrica: VERSION_RUBRICA };
  }
  const v = datos.versionRubrica || 1;
  if (v < VERSION_RUBRICA) {
    if (v < 2) datos.umbral = UMBRAL_APTA_DEFECTO;
    if (v < 3) datos.pausaMax = PAUSA_MAXIMA_DEFECTO;
    datos.versionRubrica = VERSION_RUBRICA;
    try { escribir(datos); } catch {}
  }
  return datos;
}

function escribir(datos) {
  fs.mkdirSync(path.dirname(archivo()), { recursive: true });
  fs.writeFileSync(archivo(), JSON.stringify(datos, null, 2));
}

const MOTORES = ['groq', 'deepgram', 'elevenlabs'];
const CAMPO_CLAVE = { groq: 'claveCifrada', deepgram: 'claveDeepgramCifrada', elevenlabs: 'claveElevenCifrada' };

function clave(campo = 'claveCifrada') {
  const c = leer()[campo];
  if (!c) return '';
  try {
    return safeStorage.decryptString(Buffer.from(c, 'base64'));
  } catch {
    return '';
  }
}

// Lo que ve la pantalla: nunca incluye la clave, solo si existe.
function publica() {
  const { claveCifrada, claveDeepgramCifrada, claveElevenCifrada, ...resto } = leer();
  return {
    ...resto,
    tieneClave: !!clave(),
    clavesMotor: { deepgram: !!clave('claveDeepgramCifrada'), elevenlabs: !!clave('claveElevenCifrada') }
  };
}

function guardar(cambios) {
  const actual = leer();
  const nuevo = { ...actual };
  for (const k of ['supervisor', 'carpeta', 'modelo']) if (typeof cambios[k] === 'string') nuevo[k] = cambios[k].trim();
  if (Number.isInteger(cambios.umbral) && cambios.umbral >= 1 && cambios.umbral <= 12) nuevo.umbral = cambios.umbral;
  if (typeof cambios.pausaMax === 'number' && cambios.pausaMax > 0 && cambios.pausaMax <= 60) nuevo.pausaMax = cambios.pausaMax;
  if (typeof cambios.segundosMax === 'number' && cambios.segundosMax > 0 && cambios.segundosMax <= 30) nuevo.segundosMax = cambios.segundosMax;
  if (MOTORES.includes(cambios.motor)) nuevo.motor = cambios.motor;
  const claves = { groq: cambios.clave, ...(cambios.clavesMotor || {}) };
  for (const [motor, valor] of Object.entries(claves)) {
    const campo = CAMPO_CLAVE[motor];
    if (campo && typeof valor === 'string' && valor.trim()) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows no permite cifrar la clave en este equipo.');
      nuevo[campo] = safeStorage.encryptString(valor.trim()).toString('base64');
    }
  }
  if (!nuevo[CAMPO_CLAVE[nuevo.motor]]) nuevo.motor = 'groq';
  if (!nuevo.modelo) nuevo.modelo = MODELO_EVALUACION_DEFECTO;
  escribir(nuevo);
  return publica();
}

module.exports = { leer, clave, publica, guardar, CAMPO_CLAVE };
