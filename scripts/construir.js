// Construye el instalador de Windows de una marca.
// Uso: node scripts/construir.js elite|contact
const path = require('path');
const { build } = require('electron-builder');
const { preparar } = require('./preparar-marca');
const pkg = require('../package.json');

const id = process.argv[2] || 'elite';
const marca = preparar(id);

const config = {
  ...pkg.build,
  appId: marca.appId,
  productName: marca.productName,
  directories: { output: path.join('dist', id) },
  win: { ...pkg.build.win, icon: `marcas/${id}/icono.png`, artifactName: marca.artifactName },
  nsis: { ...pkg.build.nsis, shortcutName: marca.shortcutName },
  // Cada marca tiene su propio archivo de actualización (elite.yml, contact.yml) en la última versión de GitHub.
  publish: [{ provider: 'generic', url: 'https://github.com/FontanaTech/Calificador-Llamadas-Claro/releases/latest/download', channel: id }]
};

build({ win: ['nsis'], publish: 'never', config })
  .then(() => console.log(`Instalador de ${marca.nombre} listo en dist/${id}`))
  .catch(e => { console.error(e); process.exit(1); });
