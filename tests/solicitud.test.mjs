import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENVIO_MINIMO_MS, revisarEnvio, mensajeError } from '../src/lib/util.js';
import { CAPTCHA, PROVEEDORES, captchaActivo } from '../src/lib/captcha.js';

// Fase E: "Solicitar acceso" con antispam en el cliente, CAPTCHA preparado y apagado.
const leer = (ruta) => readFileSync(ruta, 'utf8');

test('revisarEnvio: el campo trampa lleno se detecta aunque el envío sea lento', () => {
  assert.equal(revisarEnvio({ trampa: 'https://spam.example', abiertoEn: 0, ahora: 60_000 }), 'trampa');
  assert.equal(revisarEnvio({ trampa: '   ', abiertoEn: 0, ahora: 60_000 }), null, 'solo espacios no cuenta');
});

test('revisarEnvio: un envío más rápido que el mínimo se rechaza, sin fingir éxito', () => {
  assert.equal(revisarEnvio({ trampa: '', abiertoEn: 1000, ahora: 1000 + ENVIO_MINIMO_MS - 1 }), 'rapido');
  assert.equal(revisarEnvio({ trampa: '', abiertoEn: 1000, ahora: 1000 + ENVIO_MINIMO_MS }), null);
  assert.equal(revisarEnvio({ trampa: '', abiertoEn: null, ahora: 5000 }), 'rapido', 'sin hora de apertura no se confía');
});

test('Login: "rapido" pide reintentar y solo "trampa" finge éxito sin llamar a Supabase', () => {
  const src = leer('src/components/Login.jsx');
  assert.match(src, /motivo === 'rapido'\)\s*\{\s*setAvisoEnvio\([^)]*\);\s*return;/);
  assert.match(src, /motivo === 'trampa'\)\s*\{\s*terminar\(/);
  // Lo de la trampa se resuelve antes de llamar a onSolicitarCuenta
  assert.ok(src.indexOf("motivo === 'trampa'") < src.indexOf('await onSolicitarCuenta'));
});

test('CAPTCHA apagado: el CSP de la app no abre ningún origen de proveedor', () => {
  const csp = leer('src/index.html').match(/Content-Security-Policy" content="([^"]+)"/)[1];
  if (captchaActivo()) return;
  for (const p of Object.values(PROVEEDORES)) {
    for (const origenes of Object.values(p.csp)) for (const o of origenes) assert.ok(!csp.includes(o), `CSP abre ${o} con el CAPTCHA apagado`);
  }
  assert.match(csp, /default-src 'self'/);
});

test('CAPTCHA activo: el CSP permite al proveedor y la política de privacidad lo nombra', () => {
  if (!captchaActivo()) return;
  const csp = leer('src/index.html').match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const p = PROVEEDORES[CAPTCHA.proveedor];
  for (const [directiva, origenes] of Object.entries(p.csp)) {
    const valor = (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${directiva} `)) || '');
    for (const o of origenes) assert.ok(valor.includes(o), `${directiva} debe incluir ${o}`);
  }
  assert.match(leer('privacidad.html'), new RegExp(p.nombre));
});

test('captchaActivo exige proveedor conocido y clave', () => {
  assert.equal(captchaActivo({ proveedor: null, sitekey: '' }), false);
  assert.equal(captchaActivo({ proveedor: 'turnstile', sitekey: '' }), false);
  assert.equal(captchaActivo({ proveedor: 'otro', sitekey: 'x' }), false);
  assert.equal(captchaActivo({ proveedor: 'hcaptcha', sitekey: 'x' }), true);
});

test('api.js pasa el token del CAPTCHA al ingresar y al solicitar acceso', () => {
  const api = leer('src/lib/api.js');
  assert.match(api, /signInWithPassword\(\{[^}]*options: conCaptcha\(captchaToken\)/);
  assert.match(api, /signUp\(\{[\s\S]*?options: conCaptcha\(captchaToken,/);
});

test('un error de CAPTCHA de Supabase se explica en español', () => {
  assert.match(mensajeError({ message: 'captcha verification process failed' }), /verificación/);
});

test('hay SQL para revisar solicitudes pendientes antiguas, con el borrado comentado', () => {
  const sql = leer('supabase/scripts/pendientes_antiguos.sql');
  assert.match(sql, /estado = 'pendiente'/);
  // Ninguna sentencia de borrado activa: todo DELETE está en una línea comentada
  for (const linea of sql.split('\n')) if (/\bdelete\b/i.test(linea)) assert.match(linea.trim(), /^--/, `DELETE sin comentar: ${linea}`);
  assert.match(sql, /auth\.users/, 'el borrado va sobre auth.users para no dejar cuentas huérfanas');
  // Toda solicitud nace con una fila 'insert' en auditoria (audit_perfiles): excluirla dejaría la lista siempre vacía
  assert.match(sql, /x\.registro_id = p\.id::text and x\.accion = 'update'/);
  assert.doesNotMatch(sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n'), /\bcommit\b/i, 'sin commit manual: el borrado es un bloque do que decide solo');
});
