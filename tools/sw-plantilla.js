// AuraCare: service worker de la carcasa de la app (docs/fase-h-pwa-arquitectura.md).
// src/sw.js lo GENERA build.mjs desde tools/sw-plantilla.js: no lo edites a mano.
//
// Regla única: la caché contiene exactamente la lista PRECACHE y nada más.
// - Nunca toca peticiones que no sean GET ni de otro origen (la base de datos): los datos de salud no pasan por aquí.
// - Navegación: red primero; sin red, el index.html precargado.
// - Archivos de la lista (nombres con hash o ?v=): caché primero.
// - Una versión nueva espera hasta que la persona pulse "Actualizar" (mensaje SKIP_WAITING).
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;

const PREFIJO = 'auracare-carcasa-';
const CACHE = PREFIJO + VERSION;
const absoluta = (ruta) => new URL(ruta, self.location.href).href;
const LISTA = new Set(PRECACHE.map(absoluta));
const INICIO = absoluta('./');
const INDEX = absoluta('./index.html');

// La lista se compara por URL exacta. El encabezado Vary del servidor (Pages envía Accept-Encoding) no cuenta.
const EXACTA = { ignoreVary: true };

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // cache: 'reload' salta la caché HTTP del navegador (Pages sirve con max-age=600): sin esto podría guardarse
    // el index.html anterior, que apunta a un app.js que no está en esta lista. Si un archivo falla, falla todo.
    const c = await caches.open(CACHE);
    await c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })));
    // La página guardada debe ser la de ESTA versión. Si se publicó otra a mitad de la descarga, se descarta todo
    // y la instalación falla: el navegador reintenta después con el service worker nuevo. Así la página guardada
    // nunca apunta a un app.js de otra versión (solo se comprueba la página; el resto son nombres con hash o ?v=).
    const pagina = await c.match(INDEX, EXACTA);
    const html = pagina ? await pagina.text() : '';
    if (!html.includes('dist/app.js?v=' + VERSION)) {
      await caches.delete(CACHE);
      throw new Error('La página descargada no es de la versión ' + VERSION);
    }
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith(PREFIJO) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    const destino = url.origin + url.pathname;
    if (destino !== INICIO && destino !== INDEX) return;
    e.respondWith(
      fetch(req).catch(() => caches.open(CACHE).then((c) => c.match(INDEX, EXACTA)).then((r) => r || Response.error())),
    );
    return;
  }

  if (LISTA.has(url.href)) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req, EXACTA)).then((r) => r || fetch(req)));
  }
});
