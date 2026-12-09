// App instalable (PWA): registro del service worker, aviso de versión nueva, instalación y escapes de soporte.
// Arquitectura y reglas: docs/fase-h-pwa-arquitectura.md. El service worker solo guarda la carcasa de la app
// (código, estilos, fuentes, íconos): ningún dato de personas pasa por aquí.

export const CLAVE_SIN_SW = 'auracare_sin_sw';
const PREFIJO_CACHE = 'auracare-';
const REVISAR_CADA_MS = 60 * 60 * 1000;
const ESPERA_ACTIVACION_MS = 4000;

// build.mjs define __SW_ACTIVO__ (false con `npm run sw:apagar`). Sin compilar (pruebas) no existe: cuenta como apagado.
// La marca queda legible en el bundle y en <html data-sw>: las pruebas comprueban que app y sw.js van en el mismo estado.
// (Las dos constantes salen directo de la definición para que el empaquetador deje UNA sola marca en el bundle.)
export const SW_ACTIVO = typeof __SW_ACTIVO__ !== 'undefined' && __SW_ACTIVO__;
export const ESTADO_SW = (typeof __SW_ACTIVO__ !== 'undefined' && __SW_ACTIVO__) ? 'sw:activo' : 'sw:apagado';

export const origenPermitido = (loc) => loc.protocol === 'https:' || loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';

// Qué hacer al arrancar. Función pura, para probarla sin navegador.
// - ?sin-sw: escape de soporte para UN equipo. Deja la marca, desinstala y recarga sin el parámetro.
// - Marca guardada: no se registra hasta abrir con ?con-sw.
// - App compilada sin service worker (interruptor global): se desinstala el que haya, sin recargar
//   (de recargar las ventanas se encarga el service worker de emergencia, una sola vez).
export function decidirArranque({ swActivo, soportado, origenOk, busqueda = '', sinSwGuardado = false }) {
  if (!soportado) return { accion: 'nada' };
  const q = new URLSearchParams(busqueda);
  if (q.has('sin-sw')) return { accion: 'limpiar', guardarMarca: true, recargar: true };
  const borrarMarca = q.has('con-sw');
  if (sinSwGuardado && !borrarMarca) return { accion: 'limpiar' };
  if (!swActivo) return { accion: 'limpiar', borrarMarca };
  if (!origenOk) return { accion: 'nada', borrarMarca };
  return { accion: 'registrar', borrarMarca };
}

// La URL actual sin los parámetros de soporte
export const sinParametrosSw = (href) => {
  const u = new URL(href);
  u.searchParams.delete('sin-sw'); u.searchParams.delete('con-sw');
  return u.href;
};

const leerMarca = () => { try { return localStorage.getItem(CLAVE_SIN_SW) === '1'; } catch { return false; } };
const guardarMarca = () => { try { localStorage.setItem(CLAVE_SIN_SW, '1'); } catch { /* sin almacenamiento: vale solo para esta carga */ } };
const borrarMarca = () => { try { localStorage.removeItem(CLAVE_SIN_SW); } catch { /* sin almacenamiento */ } };

// Desinstala el service worker de ESTA app y borra sus cachés. El origen se comparte con otros sitios
// del mismo dominio, así que solo se toca el registro de este alcance y las cachés con prefijo propio.
export async function limpiar() {
  try {
    const alcance = new URL('./', location.href).href;
    const registros = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registros.filter((r) => r.scope === alcance).map((r) => r.unregister()));
  } catch { /* sin permiso o sin soporte */ }
  try {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith(PREFIJO_CACHE)).map((k) => caches.delete(k)));
  } catch { /* sin Cache Storage */ }
}

/* ---------- Estado que ve la interfaz ---------- */
const estado = { hayVersion: false, puedeInstalar: false, ios: false, instalada: false };
const oyentes = new Set();
const publicar = (cambios) => { Object.assign(estado, cambios); const copia = { ...estado }; oyentes.forEach((f) => f(copia)); };
export const leerEstado = () => ({ ...estado });
export const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };

/* ---------- Versión nueva ---------- */
let registro = null;
let pidioActualizar = false;
let recargando = false;
const recargarUnaVez = () => { if (!recargando) { recargando = true; location.reload(); } };

// Decide qué hacer cuando cambia el service worker que controla la página. Pura, para probarla.
// - La persona pulsó "Actualizar": recargar.
// - La página no tenía service worker (primera instalación): nada. Recargar aquí interrumpiría una nota a medias.
// - Otra pestaña activó la versión nueva: avisar, sin recargar sola.
export const alCambiarControl = ({ pidio, teniaControl }) => (pidio ? 'recargar' : teniaControl ? 'avisar' : 'nada');

async function registrar() {
  const sw = navigator.serviceWorker;
  let teniaControl = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    const que = alCambiarControl({ pidio: pidioActualizar, teniaControl });
    teniaControl = true;
    if (que === 'recargar') recargarUnaVez();
    else if (que === 'avisar') publicar({ hayVersion: true });
  });

  // updateViaCache 'none': al buscar una versión nueva de sw.js no se usa la caché HTTP (Pages sirve con max-age=600)
  registro = await sw.register('./sw.js', { scope: './', updateViaCache: 'none' });
  // Hay versión nueva solo si ya había una controlando: en la primera instalación no hay nada que actualizar
  const revisarEspera = () => { if (registro.waiting && sw.controller) publicar({ hayVersion: true }); };
  revisarEspera();
  registro.addEventListener('updatefound', () => {
    const nuevo = registro.installing;
    if (nuevo) nuevo.addEventListener('statechange', () => { if (nuevo.state === 'installed') revisarEspera(); });
  });

  let ultima = Date.now();
  const buscar = () => {
    if (document.visibilityState !== 'visible' || Date.now() - ultima < REVISAR_CADA_MS) return;
    ultima = Date.now();
    registro.update().catch(() => { /* sin red: se intenta en la próxima */ });
  };
  setInterval(buscar, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', buscar);
}

// "Actualizar": activa la versión que espera y recarga una sola vez. El borrador de la nota vive en sessionStorage y se conserva.
export function actualizar() {
  if (registro && registro.waiting) {
    pidioActualizar = true;
    registro.waiting.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(recargarUnaVez, ESPERA_ACTIVACION_MS); // por si el cambio de control no llega
    return;
  }
  recargarUnaVez(); // otra pestaña ya la activó: basta recargar
}

/* ---------- Instalar ---------- */
let eventoInstalar = null;
export const enVentanaPropia = () => {
  try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch { return false; }
};
export const esIOS = (nav = navigator) =>
  /iPad|iPhone|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

export async function instalar() {
  const e = eventoInstalar;
  if (!e) return false;
  e.prompt();
  const { outcome } = await e.userChoice;
  eventoInstalar = null; // el evento sirve una sola vez
  publicar({ puedeInstalar: false });
  return outcome === 'accepted';
}

/* ---------- Arranque (lo llama main.jsx antes de pintar) ---------- */
export function iniciarPwa() {
  if (typeof window === 'undefined') return;
  document.documentElement.dataset.sw = ESTADO_SW;
  publicar({ ios: esIOS() && !enVentanaPropia(), instalada: enVentanaPropia() });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // la instalación se ofrece desde Mi perfil, no con el aviso del navegador
    eventoInstalar = e;
    publicar({ puedeInstalar: !enVentanaPropia() });
  });
  window.addEventListener('appinstalled', () => { eventoInstalar = null; publicar({ puedeInstalar: false, instalada: true }); });

  const d = decidirArranque({
    swActivo: SW_ACTIVO, soportado: 'serviceWorker' in navigator, origenOk: origenPermitido(location),
    busqueda: location.search, sinSwGuardado: leerMarca(),
  });
  if (d.guardarMarca) guardarMarca();
  if (d.borrarMarca) { borrarMarca(); try { history.replaceState(null, '', sinParametrosSw(location.href)); } catch { /* */ } }
  if (d.accion === 'limpiar') {
    limpiar().then(() => { if (d.recargar) location.replace(sinParametrosSw(location.href)); });
  } else if (d.accion === 'registrar') {
    // Después de cargar: la descarga de la carcasa no compite con el primer pintado
    const ir = () => registrar().catch(() => { /* sin service worker la app funciona igual */ });
    if (document.readyState === 'complete') ir(); else window.addEventListener('load', ir, { once: true });
  }
}
