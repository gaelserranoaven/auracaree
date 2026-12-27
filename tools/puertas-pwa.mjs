// Puertas de calidad de la app instalable (docs/fase-h-pwa-arquitectura.md, sección 12), en un navegador real.
//
// Uso:  node tools/puertas-pwa.mjs [--navegador chrome|edge] [--salida carpeta]
//
// - Sirve el sitio armado (tools/armar-sitio.mjs) en http://localhost:<puerto>/auracaree/ con el mismo
//   Cache-Control de GitHub Pages (max-age=600), y maneja el navegador por el protocolo de DevTools.
// - NO toca el backend del piloto: el navegador arranca sin poder resolver *.supabase.co y las llamadas
//   a la base se responden aquí con datos inventados. No hacen falta contraseñas.
// - Recompila la app varias veces (versión nueva, interruptor apagado) y al final la deja en estado normal.
// Sin dependencias: Node 22+ y Chrome o Edge instalados.
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const NAVEGADOR = arg('navegador', 'chrome');
const SALIDA = resolve(arg('salida', join(tmpdir(), 'auracare-puertas-' + NAVEGADOR)));
const RUTAS = {
  chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'],
  edge: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'],
};
const EXE = (RUTAS[NAVEGADOR] || []).find(existsSync);
if (!EXE) { console.error(`No encontré ${NAVEGADOR} instalado.`); process.exit(2); }

const PUERTO = NAVEGADOR === 'edge' ? 8124 : 8123;
const PUERTO_CDP = NAVEGADOR === 'edge' ? 9334 : 9333;
const ORIGEN = `http://localhost:${PUERTO}`;
const APP = `${ORIGEN}/auracaree/src/index.html`;
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Resultados ---------- */
const resultados = [];
const anotar = (id, criterio, pasa, evidencia) => {
  resultados.push({ id, criterio, pasa, evidencia });
  console.log(`${pasa === true ? 'PASA   ' : pasa === false ? 'NO PASA' : 'MANUAL '} ${id}  ${criterio}\n         ${evidencia}`);
};

/* ---------- Sitio: compilar, armar y servir ---------- */
const SITIO = mkdtempSync(join(tmpdir(), 'auracare-sitio-'));
const compilar = (...extra) => {
  execFileSync(process.execPath, ['build.mjs', ...extra], { cwd: RAIZ, stdio: 'pipe' });
  execFileSync(process.execPath, ['tools/armar-sitio.mjs', SITIO], { cwd: RAIZ, stdio: 'pipe' });
  return readFileSync(join(RAIZ, 'src/index.html'), 'utf8').match(/app\.js\?v=(\d+)/)[1];
};
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };
const servidor = { caido: false, demora: 0, pedidos: [] };
const http_ = http.createServer(async (req, res) => {
  if (servidor.caido) { req.socket.destroy(); return; }
  if (servidor.demora) await pausa(servidor.demora); // red lenta también para lo que pide el service worker
  const u = new URL(req.url, ORIGEN);
  servidor.pedidos.push(u.pathname + u.search);
  if (!u.pathname.startsWith('/auracaree/')) { res.writeHead(404).end(); return; }
  let ruta = join(SITIO, decodeURIComponent(u.pathname.slice('/auracaree/'.length)));
  if (existsSync(ruta) && statSync(ruta).isDirectory()) ruta = join(ruta, 'index.html');
  if (!ruta.startsWith(SITIO) || !existsSync(ruta)) { res.writeHead(404, { 'Content-Type': 'text/html' }).end('404'); return; }
  const s = statSync(ruta);
  const etag = `"${s.size}-${Math.round(s.mtimeMs)}"`;
  const cab = { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream', 'Cache-Control': 'max-age=600', ETag: etag };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, cab).end(); return; }
  res.writeHead(200, cab).end(readFileSync(ruta));
});

/* ---------- Protocolo de DevTools ---------- */
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pendientes = new Map(); this.oyentes = new Set();
    ws.addEventListener('message', (m) => {
      const d = JSON.parse(m.data);
      if (d.id) { const p = this.pendientes.get(d.id); if (!p) return; this.pendientes.delete(d.id); d.error ? p.no(new Error(`${p.metodo}: ${d.error.message}`)) : p.si(d.result); return; }
      for (const f of this.oyentes) f(d.method, d.params, d.sessionId);
    });
  }
  enviar(metodo, params = {}, sessionId, limite = 30000) {
    const id = ++this.id;
    return new Promise((si, no) => {
      const t = setTimeout(() => { this.pendientes.delete(id); no(new Error(`${metodo}: sin respuesta en ${limite} ms`)); }, limite);
      this.pendientes.set(id, { metodo, si: (v) => { clearTimeout(t); si(v); }, no: (e) => { clearTimeout(t); no(e); } });
      this.ws.send(JSON.stringify({ id, method: metodo, params, ...(sessionId && { sessionId }) }));
    });
  }
}

const estado = { backend: 'ok' }; // 'ok' | 'caido'
const UID = '11111111-2222-4333-8444-555555555555';
const REF = readFileSync(join(RAIZ, 'src/lib/supabase.js'), 'utf8').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)[1];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sesionFalsa = () => {
  const ahora = Math.floor(Date.now() / 1000);
  const usuario = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'prueba@ejemplo.test', app_metadata: {}, user_metadata: { nombre: 'Persona De Prueba' }, created_at: new Date().toISOString() };
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', email: usuario.email, iat: ahora, exp: ahora + 3600 })}.firma-de-prueba`,
    token_type: 'bearer', expires_in: 3600, expires_at: ahora + 3600, refresh_token: 'de-prueba', user: usuario,
  };
};
const TABLAS = {
  perfiles: [{ id: UID, email: 'prueba@ejemplo.test', nombre: 'Persona De Prueba', rol_id: 'superadmin', sede_id: 's1', jornada_permitida: 'ambos', estado: 'activo', debe_cambiar_clave: false, created_at: '2026-01-01T00:00:00Z' }],
  sedes: [{ id: 's1', nombre: 'Sede de prueba', cupos: 10, activa: true }],
  residentes: [{ id: 'p1', sede_id: 's1', nombres: 'Residente', apellidos: 'Inventado', doc: '0', edad: 80, dx: 'Prueba', estado: 'activo' }],
  config_sedes: [{ sede_id: 's1', glu: true, dolor: true }],
};

class Pestana {
  static async abrir(cdp) {
    const { targetId } = await cdp.enviar('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.enviar('Target.attachToTarget', { targetId, flatten: true });
    const p = new Pestana(cdp, targetId, sessionId);
    for (const d of ['Page', 'Runtime', 'Network', 'Log']) await p.enviar(d + '.enable');
    await p.enviar('Fetch.enable', { patterns: [{ urlPattern: '*://*.supabase.co/*' }] });
    return p;
  }
  constructor(cdp, targetId, sessionId) {
    Object.assign(this, { cdp, targetId, sessionId, cargas: 0, errores: [], csp: [], red: [], backend: [], escrituras: [], ruido: false, pedidas: new Set(), deSW: new Set() });
    cdp.oyentes.add((m, p, s) => { if (s === sessionId) this.alEvento(m, p); });
  }
  enviar(m, p, limite) { return this.cdp.enviar(m, p, this.sessionId, limite); }
  alEvento(m, p) {
    if (m === 'Page.loadEventFired') this.cargas += 1;
    else if (m === 'Network.requestWillBeSent') { this.red.push({ id: p.requestId, url: p.request.url, metodo: p.request.method }); this.pedidas.add(p.request.url.replace(/\?v=\d+$/, '')); }
    else if (m === 'Network.responseReceived') { const r = this.red.find((x) => x.id === p.requestId); if (r) Object.assign(r, { estado: p.response.status, deSW: !!p.response.fromServiceWorker, deDisco: !!p.response.fromDiskCache }); if (p.response.fromServiceWorker) this.deSW.add(p.response.url.replace(/\?v=\d+$/, '')); }
    else if (m === 'Fetch.requestPaused') this.responderBackend(p);
    else if (m === 'Runtime.exceptionThrown') this.errores.push('excepción: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    else if (m === 'Runtime.consoleAPICalled' && p.type === 'error') this.errores.push('console.error: ' + p.args.map((a) => a.value ?? a.description ?? '').join(' '));
    else if (m === 'Log.entryAdded') {
      const t = p.entry.text || '';
      if (/Content Security Policy/i.test(t)) this.csp.push(t);
      else if (p.entry.level === 'error' && !this.ruido && !/WebSocket|supabase\.co/i.test(t + (p.entry.url || ''))) this.errores.push('registro: ' + t + ' ' + (p.entry.url || ''));
    }
  }
  responderBackend(p) {
    const u = new URL(p.request.url);
    this.backend.push(`${p.request.method} ${u.pathname}`);
    if (estado.backend === 'caido') return this.enviar('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionFailed' }).catch(() => {});
    const cab = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }, { name: 'Content-Type', value: 'application/json' }];
    let codigo = 200; let cuerpo = '[]';
    if (p.request.method === 'OPTIONS' || u.pathname.startsWith('/auth/v1/logout')) { codigo = 204; cuerpo = ''; }
    else if (u.pathname.startsWith('/auth/v1/user')) cuerpo = JSON.stringify(sesionFalsa().user);
    else if (u.pathname === '/rest/v1/rpc/equipo_sede') cuerpo = '[]'; // es una lectura, aunque viaje como POST
    else if (p.request.method !== 'GET') { codigo = 403; cuerpo = JSON.stringify({ message: 'El banco de pruebas no permite escrituras' }); this.escrituras.push(`${p.request.method} ${u.pathname}`); }
    else { const t = u.pathname.replace('/rest/v1/', ''); cuerpo = JSON.stringify(TABLAS[t] || []); }
    return this.enviar('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: codigo, responseHeaders: cab, body: Buffer.from(cuerpo).toString('base64') }).catch(() => {});
  }
  async ev(expr) {
    const r = await this.enviar('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('En la página: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async esperar(expr, ms = 15000, cada = 150) {
    const fin = Date.now() + ms; let ultimo;
    while (Date.now() < fin) {
      try { ultimo = await this.ev(`return (${expr});`); if (ultimo) return ultimo; } catch { /* la página está cambiando */ }
      await pausa(cada);
    }
    return null;
  }
  // Pantalla lista: ingreso, aplicación o error (no el "Cargando…")
  lista(ms = 20000) { return this.esperar(`(() => { const e = document.querySelector('.login-card, .shell, .pantalla-error:not([role=status])'); return e ? e.className.split(' ')[0] : ''; })()`, ms); }
  async ir(url, ms = 20000) { await this.enviar('Page.navigate', { url }); return this.lista(ms); }
  async recargar(ms = 20000) { const antes = this.cargas; await this.enviar('Page.reload'); await this.esperarCargas(antes + 1); return this.lista(ms); }
  async esperarCargas(n, ms = 15000) { const fin = Date.now() + ms; while (this.cargas < n && Date.now() < fin) await pausa(100); return this.cargas >= n; }
  sw() {
    return this.ev(`
      const alcance = new URL('./', location.href).href;
      const regs = 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).filter((r) => r.scope === alcance) : [];
      const cachesInfo = {};
      for (const k of await caches.keys()) cachesInfo[k] = (await (await caches.open(k)).keys()).map((r) => r.url);
      return {
        regs: regs.map((r) => ({ activo: r.active ? r.active.state : null, esperando: !!r.waiting, instalando: !!r.installing })),
        controlada: !!(navigator.serviceWorker && navigator.serviceWorker.controller), caches: cachesInfo,
        marca: localStorage.getItem('auracare_sin_sw'), dataSw: document.documentElement.dataset.sw || null,
        v: ((document.querySelector('script[src*="dist/app.js"]') || {}).src || '').split('?v=')[1] || null,
        url: location.href, titulo: document.title,
      };`);
  }
  swActivo(ms = 20000) { return this.esperar(`navigator.serviceWorker.getRegistration().then((r) => !!(r && r.active && r.active.state === 'activated' && !r.installing && navigator.serviceWorker.controller))`, ms); }
  buscarActualizacion() { return this.ev(`const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update().catch(() => {});`); }
  async sinRed(si) {
    servidor.caido = si; estado.backend = si ? 'caido' : 'ok'; this.ruido = si;
    await this.enviar('Network.emulateNetworkConditions', { offline: si, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  async sembrarSesion({ haceMin = 0 } = {}) {
    await this.ev(`localStorage.setItem('sb-${REF}-auth-token', ${JSON.stringify(JSON.stringify(sesionFalsa()))});
      localStorage.setItem('auracare_ultima_actividad', String(Date.now() - ${haceMin} * 60000));
      localStorage.setItem('auracare_cookie_consent', 'necessary');`);
  }
  tieneSesion() { return this.ev(`return !!localStorage.getItem('sb-${REF}-auth-token');`); }
  clic(selector, texto) {
    return this.ev(`const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => ${texto ? `x.textContent.trim().includes(${JSON.stringify(texto)})` : 'true'});
      if (!e) return false; e.click(); return true;`);
  }
  async captura(nombre) {
    await this.enviar('Page.bringToFront'); // una pestaña en segundo plano no se deja capturar
    const { data } = await this.enviar('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SALIDA, nombre + '.png'), Buffer.from(data, 'base64'));
  }
  cerrar() { return this.cdp.enviar('Target.closeTarget', { targetId: this.targetId }).catch(() => {}); }
}

const soloCarcasa = (sw, version) => {
  const claves = Object.keys(sw.caches);
  return claves.length === 1 && claves[0] === 'auracare-carcasa-' + version;
};
const listaEsperada = () => {
  const sw = readFileSync(join(RAIZ, 'src/sw.js'), 'utf8');
  return JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]).map((r) => new URL(r, APP).href).sort();
};

/* ---------- Contraste (WCAG) ---------- */
const CONTRASTE = `
  const rgba = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] === undefined ? 1 : m[3] }; };
  const resolver = (valor) => { const d = document.createElement('div'); d.style.color = valor; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return rgba(c); };
  const sobre = (arriba, abajo) => ({ r: arriba.r * arriba.a + abajo.r * (1 - arriba.a), g: arriba.g * arriba.a + abajo.g * (1 - arriba.a), b: arriba.b * arriba.a + abajo.b * (1 - arriba.a), a: 1 });
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const razon = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
  const v = (n) => resolver(getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  const fondoFranja = sobre(v('--acento-suave'), v('--fondo'));
  return { textoFranja: razon(v('--acento-t'), fondoFranja), boton: razon({ r: 255, g: 255, b: 255, a: 1 }, v('--acento')) };`;

// Abre cada módulo del menú lateral y Mi perfil; devuelve los títulos vistos (con "(ERROR)" si salió la pantalla de error)
async function recorrerModulos(t) {
  const vistos = [];
  const n = await t.ev(`return document.querySelectorAll('.sidebar .nav button').length;`);
  for (let i = 0; i < n; i++) {
    await t.ev(`document.querySelectorAll('.sidebar .nav button')[${i}].click();`); await pausa(350);
    vistos.push(await t.ev(`return document.querySelector('.topbar .titulo h2').textContent + (document.querySelector('.pantalla-error') ? ' (ERROR)' : '');`));
  }
  await t.clic('.btn-nav-top', 'Persona De Prueba'); await pausa(300);
  vistos.push(await t.ev(`return document.querySelector('.topbar .titulo h2').textContent;`));
  return vistos;
}

/* ---------- Ejecución ---------- */
let navegador; let perfilDir; let version;
async function principal() {
  mkdirSync(SALIDA, { recursive: true });
  version = compilar();
  await new Promise((r) => http_.listen(PUERTO, '127.0.0.1', r));
  perfilDir = mkdtempSync(join(tmpdir(), 'auracare-perfil-'));
  navegador = spawn(EXE, ['--headless=new', `--remote-debugging-port=${PUERTO_CDP}`, `--user-data-dir=${perfilDir}`, '--host-resolver-rules=MAP *.supabase.co ~NOTFOUND',
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) { await pausa(250); try { wsUrl = (await (await fetch(`http://127.0.0.1:${PUERTO_CDP}/json/version`)).json()).webSocketDebuggerUrl; } catch { /* arrancando */ } }
  if (!wsUrl) throw new Error('El navegador no abrió el puerto de depuración.');
  const ws = new WebSocket(wsUrl);
  await new Promise((si, no) => { ws.addEventListener('open', si); ws.addEventListener('error', no); });
  const cdp = new CDP(ws);
  const info = await cdp.enviar('Browser.getVersion');
  console.log(`Navegador: ${info.product}\nSitio: ${APP}\nCapturas y resultados: ${SALIDA}\n`);
  const t = await Pestana.abrir(cdp);

  /* ===== A. Primera visita, instalación del service worker ===== */
  await t.ir(APP); await pausa(400);
  const fria = await t.ev(`const n = performance.getEntriesByType('navigation')[0]; const p = performance.getEntriesByName('first-contentful-paint')[0];
    return { pintado: p ? Math.round(p.startTime) : null, carga: Math.round(n.loadEventEnd), bytes: Math.round(performance.getEntriesByType('resource').reduce((s, r) => s + (r.transferSize || 0), n.transferSize || 0) / 1024) };`);
  const activo = await t.swActivo();
  await pausa(2500);
  anotar('6.1', 'La primera instalación no recarga la página', !!activo && t.cargas === 1, `service worker activo: ${!!activo}; cargas de la página: ${t.cargas}`);

  let sw = await t.sw();
  const esperada = listaEsperada();
  const guardada = (sw.caches['auracare-carcasa-' + version] || []).slice().sort();
  anotar('4.1a', 'La caché es una sola y contiene exactamente la lista de precarga', soloCarcasa(sw, version) && JSON.stringify(guardada) === JSON.stringify(esperada),
    `cachés: ${Object.keys(sw.caches).join(', ')}; archivos guardados: ${guardada.length} de ${esperada.length} esperados`);

  const inst = await t.enviar('Page.getInstallabilityErrors');
  const man = await t.enviar('Page.getAppManifest');
  anotar('2.3', 'El manifest no tiene errores de instalabilidad', inst.installabilityErrors.length === 0 && man.errors.length === 0,
    `errores de instalabilidad: ${JSON.stringify(inst.installabilityErrors.map((e) => e.errorId))}; errores del manifest: ${man.errors.length}`);

  const fuera = [];
  for (const p of ['', 'privacidad.html', 'terminos.html', 'no-existe']) {
    await t.enviar('Page.navigate', { url: `${ORIGEN}/auracaree/${p}` }); await pausa(900);
    fuera.push(`${p || 'landing'}: ${(await t.ev(`return !!(navigator.serviceWorker && navigator.serviceWorker.controller);`)) ? 'CONTROLADA' : 'libre'}`);
  }
  anotar('2.5', 'La landing, las páginas legales y la 404 no las controla el service worker', fuera.every((x) => x.endsWith('libre')), fuera.join('; '));

  t.red.length = 0;
  await t.ir(APP);
  const tibia = await t.ev(`const n = performance.getEntriesByType('navigation')[0]; const p = performance.getEntriesByName('first-contentful-paint')[0];
    return { pintado: p ? Math.round(p.startTime) : null, carga: Math.round(n.loadEventEnd), bytes: Math.round(performance.getEntriesByType('resource').reduce((s, r) => s + (r.transferSize || 0), n.transferSize || 0) / 1024) };`);
  const appJs = t.red.find((r) => r.url.includes('dist/app.js'));
  anotar('5.2', 'La segunda visita no es más lenta que la primera y saca la app del equipo', !!appJs?.deSW && tibia.bytes < fria.bytes,
    `primera: pintado ${fria.pintado} ms, carga ${fria.carga} ms, ${fria.bytes} KB por red · segunda: pintado ${tibia.pintado} ms, carga ${tibia.carga} ms, ${tibia.bytes} KB por red; app.js desde el service worker: ${!!appJs?.deSW}`);

  /* ===== B. Sesión (backend inventado) ===== */
  await t.sembrarSesion();
  t.errores.length = 0; t.red.length = 0;
  let pantalla = await t.recargar();
  const modulos = pantalla === 'shell' ? await recorrerModulos(t) : [];
  anotar('2.2', 'La app abre con sesión y navega por todos los módulos sin errores, con el service worker activo',
    pantalla === 'shell' && modulos.length >= 8 && !modulos.some((m) => m.includes('ERROR')) && t.errores.length === 0,
    `pantalla: ${pantalla}; módulos: ${modulos.join(' · ')}; errores en consola: ${t.errores.length ? t.errores.join(' | ') : 'ninguno'}`);

  // Instalar: el navegador sin ventana no ofrece la instalación, así que se simula su aviso para probar el cableado de la app
  await t.ev(`window.__pidio = 0; const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__pidio += 1; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e);`);
  await pausa(300);
  const hayBoton = await t.ev(`return [...document.querySelectorAll('.panel h3')].some((h) => h.textContent === 'Instalar AuraCare');`);
  await t.clic('.panel .btn', 'Instalar AuraCare'); await pausa(300);
  const trasInstalar = await t.ev(`return { pidio: window.__pidio, sigue: [...document.querySelectorAll('.panel h3')].some((h) => h.textContent === 'Instalar AuraCare') };`);
  await t.captura('mi-perfil-instalar');
  anotar('2.4a', 'Mi perfil ofrece "Instalar AuraCare", abre la instalación del navegador y el botón desaparece después',
    hayBoton && trasInstalar.pidio === 1 && !trasInstalar.sigue, `panel visible: ${hayBoton}; llamó a la instalación: ${trasInstalar.pidio} vez; sigue visible después: ${trasInstalar.sigue} (aviso del navegador simulado)`);

  // 3.2 perder la red con la sesión abierta
  await t.enviar('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const avisoOff = await t.esperar(`(document.querySelector('.aviso-global.offline') || {}).textContent`, 4000);
  await t.enviar('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const seFue = await t.esperar(`!document.querySelector('.aviso-global.offline')`, 4000);
  anotar('3.2', 'Al perder la red con la sesión abierta aparece el aviso, y se quita al volver', !!avisoOff && !!seFue && !!(await t.ev(`return !!document.querySelector('.shell');`)), `aviso: "${avisoOff}"; se quitó al volver: ${!!seFue}`);

  // 3.4 internet sí, base de datos no
  estado.backend = 'caido'; t.ruido = true;
  pantalla = await t.recargar();
  const txt34 = await t.ev(`return (document.querySelector('.pantalla-error h2') || {}).textContent || '';`);
  estado.backend = 'ok'; t.ruido = false;
  anotar('3.4', 'Con internet pero sin base de datos hay un mensaje claro, no una pantalla en blanco', pantalla === 'pantalla-error' && txt34 === 'No se pudo cargar AuraCare', `pantalla: ${pantalla}; título: "${txt34}"`);

  // 3.1 abrir sin red, con sesión vigente
  await t.sinRed(true);
  pantalla = await t.ir(APP);
  const txt31 = await t.ev(`const p = document.querySelector('.pantalla-error'); return p ? { h: p.querySelector('h2').textContent, b: !!p.querySelector('button') } : null;`);
  await t.captura('sin-conexion');
  await t.sinRed(false);
  anotar('3.1', 'Sin red la app abre y dice "Sin conexión a internet", con el botón de reintentar', pantalla === 'pantalla-error' && txt31?.h === 'Sin conexión a internet' && txt31.b, `pantalla: ${pantalla}; ${JSON.stringify(txt31)}`);

  // Borrador de nota (se escribe, no se guarda)
  pantalla = await t.recargar();
  await t.clic('.sidebar .nav button', 'Nueva nota'); await pausa(400);
  const BORRADOR = 'Borrador de prueba de la Fase H';
  await t.ev(`const a = document.querySelector('#desc-nota'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(a, ${JSON.stringify(BORRADOR)}); a.dispatchEvent(new Event('input', { bubbles: true }));`);
  await pausa(400);
  const guardado = await t.ev(`return sessionStorage.getItem('auracare_borrador_nota_${UID}') || '';`);

  /* ===== C. Versión nueva ===== */
  const t2 = await Pestana.abrir(cdp);
  await t2.ir(APP);
  const [c1, c2] = [t.cargas, t2.cargas];
  const vieja = version; version = compilar();
  await t.buscarActualizacion();
  const aviso1 = await t.esperar(`(document.querySelector('.aviso-global.version') || {}).textContent`, 15000);
  const aviso2 = await t2.esperar(`(document.querySelector('.aviso-global.version') || {}).textContent`, 15000);
  await pausa(3000);
  await t.captura('aviso-version-nueva');
  anotar('6.2', 'Con una versión nueva aparece el aviso y la página no se recarga sola', !!aviso1 && t.cargas === c1 && t2.cargas === c2, `aviso: "${aviso1}"; recargas sin pulsar: ${t.cargas - c1} y ${t2.cargas - c2} (dos pestañas)`);

  /* ===== E (aquí, con el aviso a la vista). Accesibilidad y celular ===== */
  const a11y = await t.ev(`
    const f = document.querySelector('.aviso-global.version'); const b = f.querySelector('button');
    b.focus(); const st = getComputedStyle(b);
    return { rol: f.getAttribute('role'), etiqueta: b.textContent, esBoton: b.tagName === 'BUTTON' && b.tabIndex === 0, alto: Math.round(b.getBoundingClientRect().height) };`);
  await t.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await t.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await t.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
  await t.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
  const foco = await t.ev(`const b = document.querySelector('.aviso-global.version button'); const st = getComputedStyle(b);
    return { enfocado: document.activeElement === b, visible: b.matches(':focus-visible'), contorno: st.outlineStyle + ' ' + st.outlineWidth, sombra: st.boxShadow !== 'none' };`);
  anotar('8.1', 'El aviso de versión se usa con teclado, tiene foco visible y se anuncia (role="status")',
    a11y.rol === 'status' && a11y.esBoton && foco.enfocado && foco.visible && (foco.contorno.startsWith('solid') || foco.sombra),
    `role: ${a11y.rol}; botón nativo: ${a11y.esBoton}; foco con teclado: ${foco.enfocado}, visible: ${foco.visible} (${foco.contorno}). No se probó con un lector de pantalla real`);
  const cDia = await t.ev(`document.documentElement.dataset.centro = 'dia'; ${CONTRASTE}`);
  const cNoche = await t.ev(`document.documentElement.dataset.centro = 'noche'; ${CONTRASTE}`);
  await t.captura('aviso-version-noche');
  await t.ev(`document.documentElement.dataset.centro = 'dia';`);
  anotar('8.2', 'Contraste mínimo 4,5:1 en el aviso y su botón, de día y de noche', [cDia.textoFranja, cDia.boton, cNoche.textoFranja, cNoche.boton].every((x) => x >= 4.5),
    `día: texto ${cDia.textoFranja}:1, botón ${cDia.boton}:1 · noche: texto ${cNoche.textoFranja}:1, botón ${cNoche.boton}:1`);

  await t.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await pausa(500);
  const movil = await t.ev(`const b = document.querySelector('.aviso-global.version button');
    return { alto: Math.round(b.getBoundingClientRect().height), desborda: document.documentElement.scrollWidth > window.innerWidth };`);
  await t.captura('celular-aviso-version');
  await t.ev(`window.__pidio = 0; const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__pidio += 1; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e);`);
  await t.clic('.tabbar button', 'Más'); await pausa(500);
  const mas = await t.ev(`const b = [...document.querySelectorAll('.hoja-mas .hoja button')].find((x) => x.textContent.includes('Instalar AuraCare'));
    return b ? { alto: Math.round(b.getBoundingClientRect().height), desborda: document.documentElement.scrollWidth > window.innerWidth, icono: !!b.querySelector('svg') } : null;`);
  await t.captura('celular-menu-mas');
  await t.ev(`document.querySelector('.hoja-mas').click();`);
  await t.clic('.tabbar button', 'Más'); await pausa(300);
  await t.clic('.hoja-mas .hoja button', 'Mi perfil'); await pausa(400);
  await t.ev(`const p = [...document.querySelectorAll('.panel h3')].find((h) => h.textContent === 'Instalar AuraCare'); if (p) p.scrollIntoView();`);
  await t.captura('celular-mi-perfil-instalar');
  const perfilMovil = await t.ev(`const b = [...document.querySelectorAll('.panel .btn')].find((x) => x.textContent.includes('Instalar AuraCare'));
    return b ? { alto: Math.round(b.getBoundingClientRect().height), desborda: document.documentElement.scrollWidth > window.innerWidth } : null;`);
  await t.enviar('Emulation.clearDeviceMetricsOverride'); await pausa(400);
  anotar('8.3', 'Botones nuevos de al menos 44 px de alto en celular', movil.alto >= 44 && mas?.alto >= 44 && perfilMovil?.alto >= 44,
    `Actualizar: ${movil.alto} px · Instalar (menú Más): ${mas?.alto} px · Instalar (Mi perfil): ${perfilMovil?.alto} px`);
  anotar('9.3', 'A 390 px de ancho nada se recorta ni desborda', !movil.desborda && mas && !mas.desborda && perfilMovil && !perfilMovil.desborda,
    `desborde horizontal: aviso ${movil.desborda}, menú Más ${mas?.desborda}, Mi perfil ${perfilMovil?.desborda}. Capturas: celular-*.png`);

  /* ===== C (sigue). Actualizar ===== */
  const antes1 = t.cargas;
  await t.clic('.aviso-global.version button', 'Actualizar');
  await t.esperarCargas(antes1 + 1); await t.lista(); await t.swActivo(); await pausa(2500);
  sw = await t.sw();
  await t.clic('.sidebar .nav button', 'Nueva nota'); await pausa(500);
  const restaurado = await t.ev(`return (document.querySelector('#desc-nota') || {}).value || '';`);
  anotar('6.3', 'Al pulsar "Actualizar" recarga una sola vez, queda en la versión nueva y conserva el borrador de la nota',
    t.cargas === antes1 + 1 && sw.v === version && soloCarcasa(sw, version) && guardado.includes(BORRADOR) && restaurado === BORRADOR,
    `recargas: ${t.cargas - antes1}; versión ${vieja} -> ${sw.v}; cachés: ${Object.keys(sw.caches).join(', ')}; borrador tras actualizar: "${restaurado}"`);

  await pausa(800);
  const aviso2b = await t2.ev(`return !!document.querySelector('.aviso-global.version');`);
  const sinRecarga2 = t2.cargas === c2;
  const antes2 = t2.cargas;
  await t2.clic('.aviso-global.version button', 'Actualizar');
  await t2.esperarCargas(antes2 + 1); await t2.lista();
  const sw2 = await t2.sw();
  anotar('6.4', 'Con dos pestañas, la otra no se recarga sola, conserva el aviso y al actualizar queda en la versión nueva',
    sinRecarga2 && aviso2b && t2.cargas === antes2 + 1 && sw2.v === version && soloCarcasa(sw2, version),
    `segunda pestaña: recargas solas ${c2 === antes2 ? 0 : antes2 - c2}, aviso visible ${aviso2b}, tras Actualizar versión ${sw2.v}, cachés ${Object.keys(sw2.caches).join(', ')}`);
  await t2.cerrar();

  /* ===== Red: nada de la base pasa por el service worker ===== */
  const aBase = t.red.filter((r) => /supabase\.co/.test(r.url));
  const terceros = [...new Set(t.red.map((r) => { try { return new URL(r.url).host; } catch { return ''; } }).filter((h) => h && h !== `localhost:${PUERTO}` && !h.endsWith('.supabase.co')))];
  anotar('3.5', 'Ninguna petición a la base de datos pasa por el service worker', aBase.length > 0 && aBase.every((r) => !r.deSW), `${aBase.length} peticiones a la base observadas; servidas por el service worker: ${aBase.filter((r) => r.deSW).length}`);
  anotar('4.5', 'No hay peticiones a terceros nuevos', terceros.length === 0, `otros dominios contactados: ${terceros.length ? terceros.join(', ') : 'ninguno'} (solo el sitio y la base de datos)`);
  anotar('P.1', 'Las pruebas no intentaron escribir nada en la base', t.escrituras.length === 0, `escrituras intentadas: ${t.escrituras.length ? t.escrituras.join(', ') : 'ninguna'} (además, el navegador no puede llegar al backend real)`);

  /* ===== D. Sesión ===== */
  await t.clic('.btn-nav-top', 'Cerrar sesión'); await pausa(400);
  await t.clic('.modal-foot .btn', 'Descartar y salir');
  pantalla = await t.esperar(`document.querySelector('.login-card') ? 'login-card' : ''`, 8000);
  const sesionTras = await t.tieneSesion();
  const reabre = await t.recargar();
  sw = await t.sw();
  anotar('7.3', 'Cerrar sesión vuelve al ingreso y al reabrir sigue pidiendo ingresar', pantalla === 'login-card' && !sesionTras && reabre === 'login-card', `tras cerrar: ${pantalla}; sesión guardada: ${sesionTras}; al reabrir: ${reabre}`);
  anotar('4.4', 'Después de cerrar sesión no queda el token y la caché solo tiene la carcasa', !sesionTras && soloCarcasa(sw, version) && JSON.stringify((sw.caches['auracare-carcasa-' + version] || []).slice().sort()) === JSON.stringify(listaEsperada()),
    `token en el navegador: ${sesionTras}; cachés: ${Object.keys(sw.caches).join(', ')} con ${(sw.caches['auracare-carcasa-' + version] || []).length} archivos (la lista exacta)`);

  await t.sembrarSesion({ haceMin: 21 });
  pantalla = await t.recargar();
  anotar('7.1', 'El cierre por inactividad (más de 20 minutos) sigue funcionando al abrir', pantalla === 'login-card' && !(await t.tieneSesion()), `con última actividad hace 21 min: pantalla ${pantalla}; sesión guardada: ${await t.tieneSesion()}`);

  // Aviso de versión en la pantalla de ingreso (franja fija), a 390 px
  version = compilar();
  await t.buscarActualizacion();
  await t.esperar(`!!document.querySelector('.aviso-global.version.fijo')`, 15000);
  await t.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await pausa(500);
  const ing = await t.ev(`window.scrollTo(0, 0); const f = document.querySelector('.aviso-global.fijo'); const k = document.querySelector('.login-card');
    return f && k ? { franja: Math.round(f.getBoundingClientRect().bottom), tarjeta: Math.round(k.getBoundingClientRect().top), desborda: document.documentElement.scrollWidth > window.innerWidth } : null;`);
  await t.captura('celular-ingreso-aviso');
  await t.enviar('Emulation.clearDeviceMetricsOverride'); await pausa(300);
  anotar('9.3b', 'En el ingreso a 390 px, el aviso de versión no tapa el formulario ni desborda', !!ing && ing.tarjeta >= ing.franja && !ing.desborda,
    ing ? `la franja termina en ${ing.franja} px y la tarjeta empieza en ${ing.tarjeta} px; desborde horizontal: ${ing.desborda}` : 'el aviso no apareció en el ingreso');
  { const k = t.cargas; await t.clic('.aviso-global.version button', 'Actualizar'); await t.esperarCargas(k + 1); await t.lista(); await t.swActivo(); }

  await t.sembrarSesion({ haceMin: 21 });
  await t.sinRed(true);
  pantalla = await t.ir(APP);
  const off72 = await t.ev(`return { aviso: (document.querySelector('.aviso-global.offline') || {}).textContent || '', datos: document.body.textContent.includes('Inventado') };`);
  await t.captura('sin-conexion-ingreso');
  await t.sinRed(false);
  anotar('7.2', 'Sin red y con la sesión vencida no muestra datos de nadie y avisa que no hay conexión', pantalla === 'login-card' && !off72.datos && off72.aviso.startsWith('Sin conexión') && !(await t.tieneSesion()),
    `pantalla: ${pantalla}; aviso: "${off72.aviso}"; datos de residentes en pantalla: ${off72.datos}; sesión guardada: ${await t.tieneSesion()}`);

  // 3.3 red lenta (≈ 4G lento de DevTools)
  await t.sembrarSesion();
  // La demora va en el servidor para que también afecte a lo que pide el service worker (la navegación va por red primero)
  await t.enviar('Network.emulateNetworkConditions', { offline: false, latency: 560, downloadThroughput: 200000, uploadThroughput: 93750 });
  servidor.demora = 560;
  t.red.length = 0; const ini = Date.now();
  pantalla = await t.recargar(40000);
  const lento = Date.now() - ini;
  await pausa(1500);
  const colgadas = t.red.filter((r) => r.estado === undefined && !/supabase\.co|^data:|^blob:/.test(r.url));
  servidor.demora = 0;
  await t.enviar('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  anotar('3.3', 'Con red lenta la app carga completa y nada se queda colgado', pantalla === 'shell' && colgadas.length === 0 && lento < 10000,
    `lista en ${lento} ms con 560 ms de demora por petición y 1,6 Mbps (espera la página por red; el resto sale del equipo); peticiones sin respuesta: ${colgadas.length}`);

  /* ===== Precarga: ¿cada archivo fijo de la lista sale de verdad del service worker cuando la app lo pide? ===== */
  // Se usa lo que el navegador reportó en toda la sesión: qué pidió la página y qué le entregó el service worker.
  const sinV = (u) => u.replace(/\?v=\d+$/, '');
  const precarga = listaEsperada();
  const nombre = (u) => sinV(u).replace(ORIGEN + '/auracaree/', '');
  const estadoDe = (u) => (t.deSW.has(sinV(u)) ? 'del service worker' : t.pedidas.has(sinV(u)) ? 'pedido, pero no pasó por el service worker' : 'la página nunca lo pidió');
  const fijos = precarga.filter((u) => !u.includes('/src/dist/') && !u.endsWith('/src/index.html'));
  const distSinUsar = precarga.filter((u) => u.includes('/src/dist/') && !t.deSW.has(sinV(u)));
  const peso = (u) => Math.round(statSync(join(SITIO, new URL(u).pathname.replace('/auracaree/', ''))).size / 102.4) / 10;
  const kb = Math.round(precarga.reduce((s, u) => s + peso(u), 0) * 10) / 10;
  // "Lo usa la app" se decide por lo declarado: la página o el manifest nombran el archivo. Lo observado va como evidencia,
  // porque el favicon y los íconos los pide el navegador por su cuenta (y uno sin ventana puede no pedirlos nunca).
  const declarado = readFileSync(join(SITIO, 'src/index.html'), 'utf8') + readFileSync(join(SITIO, 'src/manifest.webmanifest'), 'utf8');
  const loNombra = (u) => declarado.includes(nombre(u).replace(/^src\//, './')) || declarado.includes('../' + nombre(u));
  writeFileSync(join(SALIDA, 'precarga.json'), JSON.stringify(precarga.map((u) => ({ archivo: nombre(u), kb: peso(u), observado: u.endsWith('/src/index.html') ? 'la página misma (red primero)' : estadoDe(u) })), null, 2));
  anotar('5.3', 'Precarga reportada archivo por archivo; todo archivo fijo lo nombra la página o el manifest', fijos.length > 0 && fijos.every(loNombra),
    `precarga: ${precarga.length} archivos, ${kb} KB (detalle en precarga.json) · fijos: ${fijos.map((u) => `${nombre(u)} ${peso(u)} KB (${loNombra(u) ? 'declarado' : 'NADIE LO NOMBRA'}; ${estadoDe(u)})`).join('; ')} · de dist que no se usaron en esta sesión (se cargan bajo demanda): ${distSinUsar.map(nombre).join(', ') || 'ninguno'}`);

  /* ===== F. Desinstalación y recuperación ===== */
  // 1.3 escape por equipo
  await t.ir(APP + '?sin-sw'); await pausa(2500); await t.lista();
  let s = await t.sw(); const urlTras = s.url;
  await t.recargar(); await pausa(1500); await t.recargar(); await pausa(1500);
  const s2 = await t.sw();
  await t.ir(APP + '?con-sw'); const vuelve = await t.swActivo(); await pausa(500);
  const s3 = await t.sw();
  anotar('1.3', '?sin-sw desinstala en ese equipo y no vuelve a instalarse al recargar; ?con-sw lo revierte',
    s.regs.length === 0 && Object.keys(s.caches).length === 0 && s.marca === '1' && !urlTras.includes('sin-sw') && s2.regs.length === 0 && Object.keys(s2.caches).length === 0 && !!vuelve && s3.marca === null && !s3.url.includes('con-sw'),
    `tras ?sin-sw: ${s.regs.length} service workers, ${Object.keys(s.caches).length} cachés, URL ${urlTras.replace(ORIGEN, '')}; tras 2 recargas: ${s2.regs.length} y ${Object.keys(s2.caches).length}; tras ?con-sw: activo ${!!vuelve}, marca ${s3.marca}`);

  // 1.4a interruptor global con la pestaña abierta (la búsqueda de versión de cada hora)
  await t.sembrarSesion(); await t.recargar(); await t.swActivo();
  compilar('--sw-apagado');
  let c = t.cargas;
  await t.buscarActualizacion();
  await t.esperar(`navigator.serviceWorker.getRegistrations().then((r) => r.length === 0)`, 20000);
  await pausa(4000); await t.lista();
  s = await t.sw();
  const recargasA = t.cargas - c;
  c = t.cargas; await t.recargar(); await pausa(2500);
  const sA2 = await t.sw();
  anotar('1.4', 'El interruptor global desinstala el service worker, borra las cachés y recarga como máximo una vez',
    s.regs.length === 0 && Object.keys(s.caches).length === 0 && recargasA <= 1 && s.dataSw === 'sw:apagado' && sA2.regs.length === 0 && t.cargas - c === 1 && !!(await t.ev(`return !!document.querySelector('.shell, .login-card');`)),
    `pestaña abierta: ${s.regs.length} service workers, ${Object.keys(s.caches).length} cachés, recargas automáticas: ${recargasA}, app en modo ${s.dataSw}; segunda visita: ${sA2.regs.length} service workers, recargas ${t.cargas - c}`);

  // 2.2 (segunda mitad): la app funciona igual sin service worker
  t.errores.length = 0;
  const pantallaSinSw = await t.lista();
  const sinSw = pantallaSinSw === 'shell' ? await recorrerModulos(t) : [];
  const controlada = await t.ev(`return !!(navigator.serviceWorker && navigator.serviceWorker.controller);`);
  anotar('2.2b', 'Sin service worker (interruptor publicado) la app abre con sesión y navega por todos los módulos sin errores',
    pantallaSinSw === 'shell' && sinSw.length >= 8 && !sinSw.some((m) => m.includes('ERROR')) && t.errores.length === 0 && !controlada,
    `pantalla: ${pantallaSinSw}; página controlada por un service worker: ${controlada}; módulos: ${sinSw.join(' · ')}; errores en consola: ${t.errores.length ? t.errores.join(' | ') : 'ninguno'}`);

  // 1.6 volver al estado normal
  version = compilar();
  await t.recargar(); const normal = await t.swActivo(); await pausa(500);
  s = await t.sw();
  anotar('1.6', 'Con `npm run build` el service worker normal vuelve a instalarse', !!normal && soloCarcasa(s, version) && s.dataSw === 'sw:activo', `activo: ${!!normal}; cachés: ${Object.keys(s.caches).join(', ')}; app en modo ${s.dataSw}`);

  // 1.4b interruptor global al volver a abrir la app
  compilar('--sw-apagado');
  c = t.cargas;
  await t.enviar('Page.navigate', { url: APP });
  await t.esperar(`navigator.serviceWorker.getRegistrations().then((r) => r.length === 0)`, 20000);
  await pausa(4000); await t.lista();
  s = await t.sw();
  anotar('1.4b', 'Al volver a abrir la app con el interruptor publicado, el equipo queda limpio y sin bucle de recargas',
    s.regs.length === 0 && Object.keys(s.caches).length === 0 && t.cargas - c <= 2 && s.dataSw === 'sw:apagado',
    `${s.regs.length} service workers, ${Object.keys(s.caches).length} cachés; cargas: ${t.cargas - c} (abrir + ${t.cargas - c - 1} recarga automática); app en modo ${s.dataSw}`);

  // 1.5 peor caso: un service worker dañado que responde en blanco, y después el interruptor
  version = compilar(); await t.recargar(); await t.swActivo();
  version = compilar();
  const bueno = readFileSync(join(SITIO, 'src/sw.js'), 'utf8');
  writeFileSync(join(SITIO, 'src/sw.js'), `self.addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(new Response('<!doctype html><title>roto</title>', { headers: { 'Content-Type': 'text/html' } })); });\n` + bueno);
  await t.buscarActualizacion();
  await t.esperar(`!!document.querySelector('.aviso-global.version')`, 15000);
  c = t.cargas; await t.clic('.aviso-global.version button', 'Actualizar'); await t.esperarCargas(c + 1); await pausa(1500);
  const roto = (await t.ev(`return document.title;`)) === 'roto';
  compilar('--sw-apagado');
  c = t.cargas;
  await t.enviar('Page.navigate', { url: APP });
  let recuperado = await t.esperar(`!!document.querySelector('.shell, .login-card') && navigator.serviceWorker.getRegistrations().then((r) => r.length === 0)`, 30000);
  let manual = false;
  if (!recuperado) { manual = true; await t.enviar('Page.reload'); recuperado = await t.esperar(`!!document.querySelector('.shell, .login-card')`, 15000); }
  s = await t.sw();
  anotar('1.5', 'Peor caso: con un service worker dañado instalado, el interruptor recupera el equipo solo al volver a abrir la app',
    roto && !!recuperado && !manual && s.regs.length === 0 && Object.keys(s.caches).length === 0,
    `el dañado dejó la app en blanco: ${roto}; tras publicar el interruptor y abrir: app visible ${!!recuperado}, recarga manual necesaria: ${manual}, cargas ${t.cargas - c}, ${s.regs.length} service workers, ${Object.keys(s.caches).length} cachés`);

  // 1.2 / 1.1 / 1.7 desinstalar la app instalada y borrar los datos del sitio
  version = compilar(); await t.recargar(); await t.swActivo(); await t.sembrarSesion();
  const idApp = APP;
  let instalo = null;
  try { await cdp.enviar('PWA.install', { manifestId: idApp }, t.sessionId, 20000); instalo = true; }
  catch (e1) { try { await cdp.enviar('PWA.install', { manifestId: idApp, installUrlOrBundleUrl: APP }, undefined, 20000); instalo = true; } catch (e2) { instalo = `${e1.message} / ${e2.message}`; } }
  if (instalo === true) {
    let desinstalo = true;
    try { await cdp.enviar('PWA.uninstall', { manifestId: idApp }, undefined, 20000); } catch (e) { desinstalo = e.message; }
    await pausa(1500);
    s = await t.sw();
    anotar('1.2', 'Desinstalar sin borrar los datos: se documenta lo que queda en el equipo', desinstalo === true && s.regs.length === 1,
      `desinstalada: ${desinstalo}; quedan ${s.regs.length} service worker, ${Object.keys(s.caches).length} caché y la sesión guardada: ${await t.tieneSesion()}. Por eso la guía pide cerrar sesión antes de desinstalar en equipos compartidos`);
  } else {
    s = await t.sw();
    anotar('1.2', 'Desinstalar sin borrar los datos: se documenta lo que queda en el equipo', null, `Este navegador no permitió instalar por DevTools (${instalo}). Lo que queda sin borrar datos es todo lo del sitio: ${s.regs.length} service worker, ${Object.keys(s.caches).length} caché y la sesión. Falta comprobarlo instalando a mano`);
  }
  await t.enviar('Storage.clearDataForOrigin', { origin: ORIGEN, storageTypes: 'all' });
  await pausa(800);
  await t.enviar('Page.navigate', { url: `${ORIGEN}/auracaree/` }); await pausa(1200);
  const limpio = await t.ev(`return { regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).length, local: localStorage.length };`);
  anotar('1.1', 'Desinstalar borrando los datos (o "Borrar datos del sitio") no deja nada en el equipo', limpio.regs === 0 && limpio.caches === 0 && limpio.local === 0,
    `tras borrar los datos del sitio: ${limpio.regs} service workers, ${limpio.caches} cachés, ${limpio.local} claves guardadas (incluida la sesión)`);
  pantalla = await t.ir(APP);
  anotar('1.7', 'Después de borrar los datos del sitio la app vuelve a abrir normalmente por la web', pantalla === 'login-card', `pantalla al abrir de nuevo: ${pantalla}`);

  /* ===== Seguridad: CSP ===== */
  anotar('4.2b', 'Cero violaciones de la política de seguridad de contenido (CSP) en toda la corrida', t.csp.length === 0, t.csp.length ? t.csp.join(' | ') : 'ninguna violación registrada por el navegador');
}

// Si la corrida se corta (Ctrl+C o cierre), la app no puede quedar compilada con el interruptor apagado:
// ese estado pasa las pruebas y, publicado, desinstalaría el service worker en todos los equipos.
for (const senal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(senal, () => {
    try { navegador?.kill(); } catch { /* ya cerrado */ }
    try { execFileSync(process.execPath, ['build.mjs'], { cwd: RAIZ, stdio: 'pipe' }); console.error(`\nCorrida cortada (${senal}): la app quedó compilada en estado normal.`); }
    catch (e) { console.error(`\nCorrida cortada (${senal}) y NO se pudo recompilar: corre \`npm run build\` antes de publicar. ${e.message}`); }
    process.exit(130);
  });
}

let fallo = null;
try { await principal(); } catch (e) { fallo = e; console.error('\nLA CORRIDA SE INTERRUMPIÓ:', e.message); }
finally {
  try { navegador?.kill(); } catch { /* ya cerrado */ }
  http_.close();
  try { execFileSync(process.execPath, ['build.mjs'], { cwd: RAIZ, stdio: 'pipe' }); } catch (e) { console.error('No se pudo dejar la app en estado normal:', e.message); }
  await pausa(800);
  for (const d of [SITIO, perfilDir]) { try { if (d) rmSync(d, { recursive: true, force: true }); } catch { /* el navegador aún suelta archivos */ } }
  writeFileSync(join(SALIDA, 'resultados.json'), JSON.stringify({ navegador: NAVEGADOR, fecha: new Date().toISOString(), interrumpida: fallo ? fallo.message : null, resultados }, null, 2));
  const pasan = resultados.filter((r) => r.pasa === true).length;
  console.log(`\n${pasan} pasan · ${resultados.filter((r) => r.pasa === false).length} no pasan · ${resultados.filter((r) => r.pasa === null).length} manuales · resultados en ${join(SALIDA, 'resultados.json')}`);
  process.exit(fallo || resultados.some((r) => r.pasa === false) ? 1 : 0);
}
