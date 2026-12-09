const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  leerConfig: () => ipcRenderer.invoke('config:leer'),
  guardarConfig: cambios => ipcRenderer.invoke('config:guardar', cambios),
  elegirCarpeta: () => ipcRenderer.invoke('config:elegirCarpeta'),
  abrirCarpeta: () => ipcRenderer.invoke('config:abrirCarpeta'),
  probarClave: (clave, servicio) => ipcRenderer.invoke('config:probarClave', clave, servicio),
  analizar: datos => ipcRenderer.invoke('analizar', datos),
  guardarReporte: (resultados, formato) => ipcRenderer.invoke('reporte:guardar', { resultados, formato }),
  mostrarReporte: ruta => ipcRenderer.invoke('reporte:mostrar', ruta),
  abrirReporte: ruta => ipcRenderer.invoke('reporte:abrir', ruta),
  abrirAudio: archivo => ipcRenderer.invoke('audio:abrir', webUtils.getPathForFile(archivo)),
  tema: t => ipcRenderer.invoke('tema', t),
  instalarActualizacion: () => ipcRenderer.invoke('actualizacion:instalar'),
  buscarActualizacion: () => ipcRenderer.invoke('actualizacion:buscar'),
  abrirDescargas: () => ipcRenderer.invoke('actualizacion:descargas'),
  alProgreso: fn => ipcRenderer.on('progreso', (_e, d) => fn(d)),
  alActualizar: fn => ipcRenderer.on('actualizacion', (_e, d) => fn(d))
});
