// Copia la marca elegida (logo, ícono, colores) a renderer/marca/, que es la que usa el programa.
// Uso: node scripts/preparar-marca.js elite|contact
const fs = require('fs');
const path = require('path');

function preparar(id) {
  const raiz = path.join(__dirname, '..');
  const origen = path.join(raiz, 'marcas', id);
  if (!fs.existsSync(path.join(origen, 'marca.json'))) throw new Error(`No existe la marca "${id}" en marcas/`);
  const marca = JSON.parse(fs.readFileSync(path.join(origen, 'marca.json'), 'utf8'));
  const destino = path.join(raiz, 'renderer', 'marca');
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(destino, { recursive: true });
  for (const f of ['logo-barra.png', 'icono.png']) fs.copyFileSync(path.join(origen, f), path.join(destino, f));
  fs.writeFileSync(path.join(destino, 'marca.json'), JSON.stringify({ id: marca.id, nombre: marca.nombre, acento: marca.colores.acento }, null, 2));
  const vars = Object.entries(marca.colores).map(([k, v]) => `--${k}:${v}`).join(';');
  fs.writeFileSync(path.join(destino, 'marca.css'), `/* Generado desde marcas/${id}/marca.json */\n:root{${vars}}\n`);
  return marca;
}

if (require.main === module) {
  const m = preparar(process.argv[2] || 'elite');
  console.log(`Marca preparada: ${m.nombre}`);
}
module.exports = { preparar };
