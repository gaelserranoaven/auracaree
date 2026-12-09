// AuraCare: service worker de EMERGENCIA (interruptor global). Lo publica `npm run sw:apagar` como src/sw.js.
// Guía: docs/OPERACION.md, "App instalable (PWA)". Se vuelve al normal con `npm run build`.
//
// Reemplaza a un service worker defectuoso en cada equipo la próxima vez que abra la app:
// 1. skipWaiting: no espera detrás del anterior.
// 2. Borra las cachés de AuraCare y se desregistra.
// 3. Recarga las ventanas SOLO si borró alguna caché. Así, si una página vieja lo vuelve a registrar,
//    la segunda vez no encuentra nada que borrar y no hay bucle de recargas.
// No tiene manejador de fetch: mientras vive, todo va directo a la red.
const PREFIJO = 'auracare-';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = (await caches.keys()).filter((k) => k.startsWith(PREFIJO));
    await Promise.all(claves.map((k) => caches.delete(k)));
    const ventanas = claves.length ? await self.clients.matchAll({ type: 'window' }) : [];
    await self.registration.unregister();
    for (const v of ventanas) {
      try { await v.navigate(v.url); } catch { /* la ventana ya no está o no se dejó recargar: lo hará la persona */ }
    }
  })());
});
