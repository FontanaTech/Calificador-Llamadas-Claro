const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const config = require('./config');
const groq = require('./groq');
const MOTORES = { groq, deepgram: require('./deepgram'), elevenlabs: require('./elevenlabs') };
const NOMBRE_MOTOR = { groq: 'Groq', deepgram: 'Deepgram', elevenlabs: 'ElevenLabs' };
const { calificar } = require('./calificacion');
const reportes = require('./reportes');
const { ajustarConVoz } = require('./transcripcion');

let ventana;

// Empresa de este instalador (Elite BPO, Contact Finanzas…): la deja scripts/preparar-marca.js.
const MARCA = (() => {
  try { return require('../renderer/marca/marca.json'); } catch { return { id: 'elite', nombre: 'Elite BPO' }; }
})();

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); }
});

function crearVentana() {
  ventana = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 820,
    minHeight: 560,
    title: `Calificador de llamadas · ${MARCA.nombre}`,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e0e0e' : '#ffffff',
    icon: path.join(__dirname, '..', 'renderer', 'marca', 'icono.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  ventana.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  ventana.webContents.on('will-navigate', e => e.preventDefault());
}

app.whenReady().then(() => {
  crearVentana();
  iniciarActualizaciones();
});
app.on('window-all-closed', () => app.quit());

// ---------- Tema (claro / oscuro / sistema) ----------
ipcMain.handle('tema', (_e, t) => {
  nativeTheme.themeSource = ['light', 'dark'].includes(t) ? t : 'system';
});

// ---------- Configuración ----------
ipcMain.handle('config:leer', () => ({ ...config.publica(), version: app.getVersion(), marca: MARCA }));
ipcMain.handle('config:guardar', (_e, cambios) => config.guardar(cambios || {}));
ipcMain.handle('config:elegirCarpeta', async () => {
  const r = await dialog.showOpenDialog(ventana, {
    title: 'Carpeta donde se guardan los reportes',
    defaultPath: config.leer().carpeta,
    properties: ['openDirectory', 'createDirectory']
  });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('config:abrirCarpeta', async () => {
  const carpeta = config.leer().carpeta;
  await fs.mkdir(carpeta, { recursive: true });
  return shell.openPath(carpeta);
});
ipcMain.handle('config:probarClave', async (_e, clave, servicio) => {
  try {
    const m = MOTORES[servicio] ? servicio : 'groq';
    await MOTORES[m].probarClave((clave || '').trim() || config.clave(config.CAMPO_CLAVE[m]));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------- Análisis ----------
ipcMain.handle('analizar', async (e, { id, archivo, duracion, partes, voz }) => {
  const clave = config.clave();
  if (!clave) throw new Error('Falta la clave de Groq. Agréguela en Configuración.');
  const cfg = config.leer();
  const avisar = (etapa, extra = {}) => e.sender.send('progreso', { id, etapa, ...extra });

  const motor = MOTORES[cfg.motor] ? cfg.motor : 'groq';
  const claveMotor = config.clave(config.CAMPO_CLAVE[motor]);
  if (!claveMotor) throw new Error(`Falta la clave de ${NOMBRE_MOTOR[motor]}. Agréguela en Configuración.`);
  avisar('transcribiendo', { parte: 0, partes: partes.length });
  const transcripcion = await MOTORES[motor].transcribir(
    claveMotor,
    partes.map(p => ({ ...p, datos: Buffer.from(p.datos) })),
    (i, n) => avisar('transcribiendo', { parte: i + 1, partes: n })
  );
  if (!transcripcion.segmentos.length) throw new Error('No se escuchó ninguna voz en la grabación.');
  ajustarConVoz(transcripcion.segmentos, voz);
  if (!transcripcion.segmentos.length) throw new Error('No se escuchó ninguna voz en la grabación.');
  transcripcion.voz = voz || null;

  avisar('calificando');
  const evaluacion = await groq.evaluar(clave, transcripcion.segmentos, cfg.modelo, transcripcion.estereo);
  return calificar({ archivo, duracion, transcripcion, evaluacion, umbral: cfg.umbral, segundosMax: cfg.segundosMax, pausaMax: cfg.pausaMax });
});

// ---------- Reportes ----------
ipcMain.handle('reporte:guardar', async (_e, { resultados, formato }) => {
  const cfg = config.leer();
  await fs.mkdir(cfg.carpeta, { recursive: true });
  if (formato === 'pdf') {
    const rutas = [];
    for (const r of resultados) rutas.push(await reportes.guardarPDF(BrowserWindow, r, cfg.carpeta, cfg.supervisor, MARCA));
    return rutas;
  }
  return [await reportes.guardarExcel(resultados, cfg.carpeta, cfg.supervisor)];
});
ipcMain.handle('reporte:mostrar', (_e, ruta) => shell.showItemInFolder(ruta));
ipcMain.handle('reporte:abrir', (_e, ruta) => shell.openPath(ruta));
ipcMain.handle('audio:abrir', (_e, ruta) => (ruta ? shell.openPath(ruta) : 'Sin ruta'));

// ---------- Actualizaciones automáticas desde GitHub ----------
const PAGINA_DESCARGAS = 'https://github.com/FontanaTech/Calificador-Llamadas-Claro/releases/latest';
let actualizador = null;

function iniciarActualizaciones() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  actualizador = autoUpdater;
  // Versiones 0.1–0.2 (solo Elite) se actualizan con latest.yml; desde 0.3 cada marca usa su archivo (elite.yml, contact.yml).
  autoUpdater.channel = MARCA.id;
  autoUpdater.allowDowngrade = false;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  const enviar = (estado, extra = {}) => ventana && !ventana.isDestroyed() && ventana.webContents.send('actualizacion', { estado, ...extra });
  autoUpdater.on('checking-for-update', () => enviar('buscando'));
  autoUpdater.on('update-not-available', () => enviar('aldia', { version: app.getVersion() }));
  autoUpdater.on('update-available', i => enviar('descargando', { version: i.version, porcentaje: 0 }));
  autoUpdater.on('download-progress', p => enviar('descargando', { porcentaje: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', i => enviar('lista', { version: i.version }));
  autoUpdater.on('error', e => enviar('error', { mensaje: String(e?.message || e).split('\n')[0].slice(0, 200) }));
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
}

ipcMain.handle('actualizacion:buscar', async () => {
  if (!actualizador) return { estado: 'dev' };
  try {
    await actualizador.checkForUpdates();
    return { estado: 'ok' };
  } catch (e) {
    return { estado: 'error', mensaje: String(e?.message || e).split('\n')[0].slice(0, 200) };
  }
});
ipcMain.handle('actualizacion:instalar', () => actualizador && actualizador.quitAndInstall());
ipcMain.handle('actualizacion:descargas', () => shell.openExternal(PAGINA_DESCARGAS));
