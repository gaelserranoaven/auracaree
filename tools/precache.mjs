// Lista exacta de archivos que guarda el service worker de la app (la "carcasa"). La usan build.mjs y las pruebas.
// Regla: los fijos + cada archivo de src/dist, y nada más. Rutas relativas a src/ (el sitio no vive en la raíz del dominio).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const PRECACHE_FIJOS = ['./index.html', './manifest.webmanifest', '../icons/favicon.svg', '../icons/favicon-32.png', '../icons/icon-192.png'];

// app.js y app.css llevan el mismo ?v= que pone build.mjs en src/index.html: la URL debe coincidir exactamente.
export function listaPrecache(version, dist = 'src/dist') {
  const archivos = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name).replaceAll('\\', '/').replace(/^src\//, './'))
    .map((r) => (r === './dist/app.js' || r === './dist/app.css' ? `${r}?v=${version}` : r))
    .sort();
  return [...PRECACHE_FIJOS, ...archivos];
}
