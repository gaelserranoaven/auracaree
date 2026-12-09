import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PRECACHE_FIJOS, listaPrecache } from '../tools/precache.mjs';
import { OPCIONALES } from '../tools/armar-sitio.mjs';
import { CLAVE_SIN_SW, ESTADO_SW, alCambiarControl, decidirArranque, origenPermitido, sinParametrosSw } from '../src/lib/pwa.js';

// Fase H: app instalable. El service worker solo guarda la carcasa (lista exacta) y nunca toca datos de salud.
// Las pruebas de comportamiento ejecutan el código real del service worker con un navegador simulado.
const leer = (ruta) => readFileSync(ruta, 'utf8');
const PLANTILLA = leer('tools/sw-plantilla.js');
const APAGADO = leer('tools/sw-apagado.js');
const CSP_ESPERADO = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'";

/* ---------- Navegador simulado para ejecutar un service worker ---------- */
const BASE = 'https://ejemplo.test/auracaree/src/';
// Lo que queda guardado en la caché simulada. El texto solo importa para index.html (comprobación de versión).
class Guardada {
  constructor(url, texto) { this.deCache = url; Object.defineProperty(this, 'texto', { value: texto }); }
  async text() { return this.texto; }
}
const HTML_77 = '<script type="module" src="./dist/app.js?v=77"></script>';

function navegador(codigo, { cachesIniciales = {}, sinRed = false, falla = [], ventanas = [], indexHtml = HTML_77 } = {}) {
  const oyentes = {};
  const almacen = new Map(Object.entries(cachesIniciales).map(([k, v]) => [k, new Map(Object.entries(v))]));
  const reg = { red: [], saltos: 0, reclamado: false, desregistrado: false, navegadas: [], busquedas: [] };
  const urlDe = (r) => (typeof r === 'string' ? new URL(r, BASE).href : r.url);
  class Request {
    constructor(url, init = {}) { this.url = new URL(url, BASE).href; this.method = init.method || 'GET'; this.mode = init.mode || 'cors'; this.cache = init.cache || 'default'; }
  }
  class Response { static error() { return { error: true }; } }
  const fetch = async (r) => {
    const url = urlDe(r);
    reg.red.push({ url, cache: r.cache });
    if (sinRed) throw new TypeError('Failed to fetch');
    return { ok: !falla.includes(url), deRed: url };
  };
  const caches = {
    async open(n) {
      if (!almacen.has(n)) almacen.set(n, new Map());
      const m = almacen.get(n);
      return {
        async addAll(rs) { for (const r of rs) { const res = await fetch(r); if (!res.ok) throw new Error('precarga fallida'); m.set(urlDe(r), new Guardada(urlDe(r), urlDe(r).endsWith('/index.html') ? indexHtml : '')); } },
        async match(r, opciones) { reg.busquedas.push(opciones); return m.get(urlDe(r)); },
      };
    },
    async keys() { return [...almacen.keys()]; },
    async delete(k) { return almacen.delete(k); },
  };
  const self = {
    location: new URL('sw.js', BASE),
    addEventListener: (t, f) => { (oyentes[t] ||= []).push(f); },
    skipWaiting: () => { reg.saltos += 1; },
    clients: { claim: async () => { reg.reclamado = true; }, matchAll: async () => ventanas.map((url) => ({ url, navigate: async (u) => { reg.navegadas.push(u); } })) },
    registration: { unregister: async () => { reg.desregistrado = true; return true; } },
  };
  vm.runInNewContext(codigo, { self, caches, fetch, URL, Request, Response });
  const disparar = async (tipo, extra = {}) => {
    const esperas = []; let respuesta;
    const ev = { ...extra, waitUntil: (p) => esperas.push(p), respondWith: (p) => { respuesta = p; } };
    for (const f of oyentes[tipo] || []) f(ev);
    await Promise.all(esperas);
    return { interceptada: respuesta !== undefined, respuesta: respuesta === undefined ? undefined : await respuesta };
  };
  const pedir = (url, init) => disparar('fetch', { request: new Request(url, init) });
  return { reg, almacen, oyentes, disparar, pedir };
}

const LISTA = ['./index.html', './manifest.webmanifest', '../icons/favicon.svg', './dist/app.css?v=77', './dist/app.js?v=77', './dist/chunks/chunk-ABC.js'];
const swDePrueba = () => PLANTILLA.replace("'__VERSION__'", '"77"').replace('__PRECACHE__', JSON.stringify(LISTA));
const abs = (r) => new URL(r, BASE).href;

/* ---------- Manifest y HTML ---------- */
test('manifest: JSON válido, rutas relativas e íconos que existen', () => {
  const m = JSON.parse(leer('src/manifest.webmanifest'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.lang, 'es-CO');
  for (const campo of ['id', 'start_url', 'scope']) assert.match(m[campo], /^\.\//, `${campo} debe ser relativo (el sitio no vive en la raíz del dominio)`);
  assert.doesNotMatch(JSON.stringify(m), /auracaree|https?:\/\//, 'sin rutas absolutas ni el nombre del repositorio');
  assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512') && m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existsSync(join('src', i.src)), `falta el ícono ${i.src}`);
});

test('src/index.html enlaza el manifest y conserva noindex y el CSP sin cambios', () => {
  const html = leer('src/index.html');
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  assert.match(html, /<meta name="theme-color" content="#1F4BE8">/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
  assert.equal(html.match(/Content-Security-Policy" content="([^"]+)"/)[1], CSP_ESPERADO, 'la Fase H no cambia el CSP');
});

/* ---------- Estado publicado: normal o apagado, nunca una mezcla ---------- */
test('src/sw.js y la app están en el mismo estado (normal con lista exacta, o apagado)', () => {
  const sw = leer('src/sw.js');
  const html = leer('src/index.html');
  const bundle = ['app.js', ...readdirSync('src/dist/chunks').map((f) => join('chunks', f))].map((f) => leer(join('src/dist', f))).join('\n');
  const activo = bundle.includes('sw:activo'); const apagado = bundle.includes('sw:apagado');
  assert.notEqual(activo, apagado, 'el bundle debe traer exactamente una marca: sw:activo o sw:apagado');
  if (sw === APAGADO) {
    assert.ok(apagado, 'sw.js es el de emergencia pero la app se compiló registrando el service worker: corre `npm run sw:apagar` completo');
    return;
  }
  assert.ok(activo, 'sw.js es el normal pero la app se compiló sin registro: corre `npm run build`');
  const version = sw.match(/const VERSION = "(\d+)";/)?.[1];
  assert.ok(version, 'src/sw.js no es ni el normal ni el de emergencia');
  assert.equal(html.match(/dist\/app\.js\?v=(\d+)/)[1], version, 'la versión del service worker debe ser el ?v= del HTML');
  assert.equal(html.match(/dist\/app\.css\?v=(\d+)/)[1], version);
  const lista = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);
  assert.deepEqual(lista, listaPrecache(version), 'la lista de precarga debe ser exactamente los fijos + src/dist');
  for (const r of lista) assert.ok(existsSync(join('src', r.replace(/\?v=\d+$/, ''))), `la lista nombra un archivo que no existe: ${r}`);
  // El resto del archivo es la plantilla, sin tocar
  assert.equal(sw.replace(`"${version}"`, "'__VERSION__'").replace(/const PRECACHE = \[[\s\S]*?\];/, 'const PRECACHE = __PRECACHE__;'), PLANTILLA);
});

test('los archivos fijos de la carcasa existen y armar-sitio publica el manifest y el service worker', () => {
  for (const r of PRECACHE_FIJOS) assert.ok(existsSync(join('src', r)), `falta ${r}`);
  assert.ok(OPCIONALES.includes('src/manifest.webmanifest') && OPCIONALES.includes('src/sw.js') && OPCIONALES.includes('icons'));
});

/* ---------- Guardias estáticas ---------- */
test('el service worker no nombra el backend, no importa código ajeno y solo escribe en la caché al instalar', () => {
  for (const [nombre, js] of [['plantilla', PLANTILLA], ['apagado', APAGADO], ['src/sw.js', leer('src/sw.js')]]) {
    assert.doesNotMatch(js, /supabase/i, `${nombre} nombra el backend`);
    assert.doesNotMatch(js, /importScripts|sb_publishable|https?:\/\//, `${nombre} trae código o direcciones externas`);
    assert.doesNotMatch(js, /\.put\(|\.add\(/, `${nombre} escribe en la caché fuera de la precarga`);
  }
  assert.equal(PLANTILLA.match(/addAll\(/g).length, 1, 'una sola escritura en caché: la precarga del install');
  assert.equal(PLANTILLA.match(/skipWaiting\(/g).length, 1, 'skipWaiting solo al recibir SKIP_WAITING');
  assert.match(PLANTILLA, /e\.data\.type === 'SKIP_WAITING'\) self\.skipWaiting\(\)/);
});

test('pwa.js: una sola vía de recarga y el registro sin caché HTTP', () => {
  const js = leer('src/lib/pwa.js');
  assert.equal(js.match(/location\.reload\(\)/g).length, 1, 'location.reload solo dentro de recargarUnaVez');
  assert.match(js, /register\('\.\/sw\.js', \{ scope: '\.\/', updateViaCache: 'none' \}\)/);
  assert.equal(CLAVE_SIN_SW, 'auracare_sin_sw');
  assert.equal(ESTADO_SW, 'sw:apagado', 'sin compilar (pruebas) no se registra nada');
});

/* ---------- Comportamiento del service worker normal ---------- */
test('install: precarga la lista completa saltando la caché HTTP, sin activarse sola', async () => {
  const n = navegador(swDePrueba());
  await n.disparar('install');
  assert.deepEqual(n.reg.red.map((p) => p.url), LISTA.map(abs));
  assert.ok(n.reg.red.every((p) => p.cache === 'reload'), "cada archivo se pide con cache: 'reload'");
  assert.deepEqual([...n.almacen.keys()], ['auracare-carcasa-77']);
  assert.deepEqual([...n.almacen.get('auracare-carcasa-77').keys()], LISTA.map(abs));
  assert.equal(n.reg.saltos, 0, 'no hay skipWaiting automático');
});

test('install: si un archivo falla, la instalación falla entera', async () => {
  const n = navegador(swDePrueba(), { falla: [abs('./dist/app.js?v=77')] });
  await assert.rejects(n.disparar('install'));
});

test('install: si la página descargada es de otra versión, descarta todo y falla (nunca quedan mezcladas)', async () => {
  const n = navegador(swDePrueba(), { indexHtml: HTML_77.replace('v=77', 'v=78') });
  await assert.rejects(n.disparar('install'), /versión 77/);
  assert.deepEqual([...n.almacen.keys()], [], 'no deja una caché a medias');
});

test('activate: borra las cachés de versiones anteriores, respeta las ajenas y toma el control', async () => {
  const n = navegador(swDePrueba(), { cachesIniciales: { 'auracare-carcasa-76': {}, 'auracare-carcasa-77': {}, 'otra-app-v1': {}, 'auracare-otra-cosa': {} } });
  await n.disparar('activate');
  assert.deepEqual([...n.almacen.keys()].sort(), ['auracare-carcasa-77', 'auracare-otra-cosa', 'otra-app-v1']);
  assert.ok(n.reg.reclamado);
});

test('fetch: nunca intercepta escrituras, otro origen ni archivos fuera de la lista', async () => {
  const n = navegador(swDePrueba());
  await n.disparar('install'); n.reg.red.length = 0;
  for (const [url, init, que] of [
    ['./dist/app.js?v=77', { method: 'POST' }, 'un POST, aunque sea a un archivo de la lista'],
    ['https://abc.supabase.co/rest/v1/notas?select=*', {}, 'una lectura al backend'],
    ['https://abc.supabase.co/auth/v1/token', { method: 'POST' }, 'el inicio de sesión'],
    ['./dist/app.js?v=76', {}, 'el app.js de otra versión'],
    ['./dist/app.js', {}, 'app.js sin su ?v='],
    ['../index.html', {}, 'la landing'],
    ['../privacidad.html', { mode: 'navigate' }, 'navegar a la política'],
    ['./dist/app.js?v=77', { mode: 'navigate' }, 'abrir un archivo suelto en una pestaña'],
  ]) {
    const r = await n.pedir(url, init);
    assert.equal(r.interceptada, false, `intercepta ${que}`);
  }
  assert.equal(n.reg.red.length, 0, 'lo que no intercepta tampoco lo pide por su cuenta');
});

test('fetch: los archivos de la lista salen de la caché sin ir a la red', async () => {
  const n = navegador(swDePrueba());
  await n.disparar('install'); n.reg.red.length = 0;
  for (const r of ['./dist/app.js?v=77', './dist/chunks/chunk-ABC.js', '../icons/favicon.svg']) {
    const res = await n.pedir(r);
    assert.equal(res.respuesta.deCache, abs(r));
  }
  assert.equal(n.reg.red.length, 0);
  assert.ok(n.reg.busquedas.length >= 3 && n.reg.busquedas.every((o) => o && o.ignoreVary === true), 'la lista se compara por URL exacta, sin depender del encabezado Vary');
});

test('fetch: navegación con red va a la red; sin red, abre el index.html guardado', async () => {
  const conRed = navegador(swDePrueba());
  await conRed.disparar('install');
  for (const destino of ['./', './index.html', './index.html?sin-sw']) {
    const r = await conRed.pedir(destino, { mode: 'navigate' });
    assert.deepEqual(r.respuesta, { ok: true, deRed: abs(destino) }, `${destino} debe salir de la red`);
  }
  const instalado = navegador(swDePrueba());
  await instalado.disparar('install');
  const sinRed = navegador(swDePrueba(), { sinRed: true, cachesIniciales: { 'auracare-carcasa-77': Object.fromEntries(instalado.almacen.get('auracare-carcasa-77')) } });
  for (const destino of ['./', './index.html', './index.html?sin-sw']) {
    const r = await sinRed.pedir(destino, { mode: 'navigate' });
    assert.equal(r.respuesta.deCache, abs('./index.html'), `${destino} sin red debe abrir la carcasa`);
  }
});

test('mensajes: solo SKIP_WAITING activa la versión nueva', async () => {
  const n = navegador(swDePrueba());
  await n.disparar('message', { data: { type: 'OTRA_COSA' } });
  await n.disparar('message', { data: null });
  assert.equal(n.reg.saltos, 0);
  await n.disparar('message', { data: { type: 'SKIP_WAITING' } });
  assert.equal(n.reg.saltos, 1);
});

/* ---------- Service worker de emergencia ---------- */
test('emergencia: no espera, borra solo cachés de AuraCare, se desregistra y recarga una vez lo que controlaba', async () => {
  const n = navegador(APAGADO, { cachesIniciales: { 'auracare-carcasa-76': {}, 'auracare-carcasa-77': {}, 'otra-app-v1': {} }, ventanas: [abs('./index.html')] });
  assert.equal(n.oyentes.fetch, undefined, 'sin manejador de fetch: todo va directo a la red');
  await n.disparar('install');
  assert.equal(n.reg.saltos, 1, 'skipWaiting al instalarse: no queda detrás del defectuoso');
  await n.disparar('activate');
  assert.deepEqual([...n.almacen.keys()], ['otra-app-v1']);
  assert.ok(n.reg.desregistrado);
  assert.deepEqual(n.reg.navegadas, [abs('./index.html')]);
  assert.equal(n.reg.red.length, 0);
});

test('emergencia: si no había cachés que borrar no recarga nada (sin bucles)', async () => {
  const n = navegador(APAGADO, { cachesIniciales: { 'otra-app-v1': {} }, ventanas: [abs('./index.html')] });
  await n.disparar('install'); await n.disparar('activate');
  assert.ok(n.reg.desregistrado);
  assert.deepEqual(n.reg.navegadas, []);
  assert.deepEqual([...n.almacen.keys()], ['otra-app-v1']);
});

/* ---------- Decisiones de la app ---------- */
test('decidirArranque: registra solo con todo en regla; los escapes de soporte mandan', () => {
  const base = { swActivo: true, soportado: true, origenOk: true, busqueda: '', sinSwGuardado: false };
  assert.deepEqual(decidirArranque(base), { accion: 'registrar', borrarMarca: false });
  assert.deepEqual(decidirArranque({ ...base, soportado: false }), { accion: 'nada' });
  assert.equal(decidirArranque({ ...base, origenOk: false }).accion, 'nada', 'http sin localhost no registra');
  // ?sin-sw: deja la marca, desinstala y recarga sin el parámetro
  assert.deepEqual(decidirArranque({ ...base, busqueda: '?sin-sw' }), { accion: 'limpiar', guardarMarca: true, recargar: true });
  // con la marca guardada no vuelve a registrar, y no recarga en bucle
  assert.deepEqual(decidirArranque({ ...base, sinSwGuardado: true }), { accion: 'limpiar' });
  // ?con-sw la revierte
  assert.deepEqual(decidirArranque({ ...base, sinSwGuardado: true, busqueda: '?con-sw' }), { accion: 'registrar', borrarMarca: true });
  // interruptor global: app compilada sin service worker
  assert.equal(decidirArranque({ ...base, swActivo: false }).accion, 'limpiar');
  assert.equal(decidirArranque({ ...base, swActivo: false }).recargar, undefined, 'la app no recarga: lo hace el service worker de emergencia, una vez');
  assert.equal(decidirArranque({ ...base, swActivo: false, busqueda: '?con-sw' }).accion, 'limpiar', '?con-sw no revive un service worker apagado para todos');
});

test('alCambiarControl: recarga solo si la persona pulsó Actualizar', () => {
  assert.equal(alCambiarControl({ pidio: true, teniaControl: true }), 'recargar');
  assert.equal(alCambiarControl({ pidio: false, teniaControl: false }), 'nada', 'primera instalación: recargar interrumpiría una nota a medias');
  assert.equal(alCambiarControl({ pidio: false, teniaControl: true }), 'avisar', 'otra pestaña actualizó: se avisa, no se recarga sola');
});

test('utilidades: origen permitido y URL sin parámetros de soporte', () => {
  assert.ok(origenPermitido(new URL('https://gaelserranoaven.github.io/auracaree/src/')));
  assert.ok(origenPermitido(new URL('http://localhost:8000/src/')));
  assert.ok(!origenPermitido(new URL('http://192.168.1.20:8000/src/')));
  assert.equal(sinParametrosSw('https://x.test/src/index.html?sin-sw&a=1#solicitar'), 'https://x.test/src/index.html?a=1#solicitar');
  assert.equal(sinParametrosSw('https://x.test/src/?con-sw'), 'https://x.test/src/');
});
