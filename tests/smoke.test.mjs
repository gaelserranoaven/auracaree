import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Empaqueta la entrada de humo para Node y renderiza todas las pantallas: detecta variables/props mal escritas.
const dir = mkdtempSync(join(tmpdir(), 'auracare-smoke-'));
const salida = join(dir, 'smoke.mjs');
await build({
  entryPoints: ['tests/smoke-entry.jsx'], bundle: true, platform: 'node', format: 'esm', outfile: salida,
  jsx: 'automatic', logLevel: 'silent', loader: { '.css': 'empty' },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
});
const { renderizar } = await import(pathToFileURL(salida).href);
const html = renderizar();
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('todas las pantallas renderizan sin lanzar errores', () => {
  assert.ok(Object.keys(html).length >= 18);
  for (const [nombre, h] of Object.entries(html)) assert.ok(h.length > 40, `${nombre} renderizó vacío`);
});

test('el login ya no precarga credenciales ni menciona E2EE', () => {
  assert.doesNotMatch(html.login, /claudia\.rios/i);
  assert.doesNotMatch(html.login, /E2EE/);
  assert.match(html.login, /Iniciar sesión/);
});

test('ninguna pantalla afirma cifrado E2EE ni muestra el hash falso 8f2a991b', () => {
  for (const [nombre, h] of Object.entries(html)) {
    assert.doesNotMatch(h, /E2EE/, `${nombre} menciona E2EE`);
    assert.doesNotMatch(h, /8f2a991b/, `${nombre} muestra hash falso`);
  }
});

test('el panel muestra alertas, sello real y no el residente egresado en KPIs', () => {
  assert.match(html.dashboard, /Vigilar a Ana/);           // última entrega de turno
  assert.match(html.dashboard, new RegExp('a'.repeat(12))); // sello con hash del servidor
  assert.match(html.dashboard, /Atender/);
});

test('la ficha usa rangos personalizados y muestra dolor', () => {
  assert.match(html.ficha, /personalizado/);
  assert.match(html.nuevaNota, /Dolor \(0-10\)/);
  assert.match(html.fichaEgresado, /Egresado/);
  assert.match(html.fichaEgresado, /Reingresar/);
});

test('la administración de usuarios no expone contraseñas ni formulario de clave', () => {
  assert.doesNotMatch(html.admin, /Contraseña temporal/i);
  assert.match(html.admin, /Solicitudes de acceso/);
  assert.match(html.admin, /Aprobar acceso/);
  assert.match(html.admin, /<label[^>]*>Rol<\/label>/);       // los selects tienen etiqueta visible
});

test('recibir turno: acta pendiente con quién la recibió; el turno propio no se ofrece', () => {
  assert.match(html.entregaPorRecibir, /Leí el acta y recibo el turno/);
  assert.match(html.entregaPorRecibir, /Discusión en el comedor/);
  assert.match(html.entregaPorRecibir, /Marta/);
  assert.match(html.entrega, /No tienes actas pendientes/);    // acta antigua: no queda pendiente
  assert.match(html.entrega, /Centro Noche/);                  // selector de jornada del acta
});

test('el profesional psicosocial no ve signos vitales y tiene la nota de convivencia', () => {
  assert.doesNotMatch(html.nuevaNotaPsicosocial, /TA sistólica/);
  assert.match(html.nuevaNotaPsicosocial, /Convivencia/);
  assert.match(html.nuevaNota, /TA sistólica/);
});

test('alta directa: formulario sin clave visible; primer ingreso obliga a crear contraseña', () => {
  assert.match(html.admin, /Agregar usuario/);
  assert.match(html.admin, /Crear cuenta/);
  assert.doesNotMatch(html.admin, /type="password"/);
  assert.match(html.cambioClave, /Crea tu contraseña/);
  assert.match(html.cambioClave, /clave temporal/);
});

test('rangos clínicos: cada campo lleva su propia etiqueta y un nombre accesible con el parámetro', () => {
  // En celular la rejilla pasa a dos columnas: sin etiqueta por campo no se sabía qué umbral era cada número
  const campos = html.config.match(/<label class="rango-campo">/g) || [];
  assert.equal(campos.length, 7 * 4, 'siete parámetros con cuatro umbrales cada uno');
  for (const etiqueta of ['Vig. mín', 'Vig. máx', 'Crít. &lt;', 'Crít. ≥']) {
    assert.match(html.config, new RegExp(`<span class="rango-lbl"[^>]*>${etiqueta.replace(/[.]/g, '\\.')}</span>`), etiqueta);
  }
  assert.doesNotMatch(html.config, /aria-label="[^"]*\b(vMin|vMax|cMin|cMax)"/); // antes el lector de pantalla decía "TA sistólica vMin"
  const conNombre = html.config.match(/<input type="number"[^>]*aria-labelledby="[^"]+ [^"]+"/g) || [];
  assert.equal(conNombre.length, 7 * 4);
});

test('aviso de almacenamiento y modal legal: resumen fiel con enlaces a las páginas públicas', () => {
  assert.match(html.cookie, /href="\.\.\/privacidad\.html#navegador"/);
  assert.match(html.cookie, /20 minutos/);
  assert.equal((html.cookie.match(/<button/g) || []).length, 1, 'un solo botón: no hay nada opcional que rechazar');
  assert.match(html.legal, /href="\.\.\/privacidad\.html"/);
  assert.match(html.legal, /href="\.\.\/terminos\.html"/);
  assert.match(html.legal, /revisión jurídica/);
  assert.match(html.login, /Privacidad y términos de uso/);
});

test('sedes: no se eliminan, se suspenden y se pueden reactivar', () => {
  assert.match(html.configSuspendida, /Suspendida/);
  assert.match(html.configSuspendida, /Fin del contrato/);
  assert.match(html.configSuspendida, /Reactivar/);
  assert.match(html.configSuspendida, /Suspender/);
  assert.doesNotMatch(html.configSuspendida, /Eliminar/);
});

test('solicitar acceso: campo trampa fuera del teclado y del lector, sin CAPTCHA mientras esté apagado', () => {
  assert.match(html.solicitud, /<div class="campo-trampa" aria-hidden="true">/);
  const trampa = html.solicitud.match(/<input id="reg-referencia"[^>]*>/)?.[0] || '';
  assert.match(trampa, /tabindex="-1"/i);
  assert.match(trampa, /autocomplete="off"/i);
  assert.doesNotMatch(html.solicitud, /class="field captcha"/);
  assert.doesNotMatch(html.login, /class="field captcha"/);
  assert.match(html.solicitud, /Enviar solicitud/);
});

test('solicitud recibida: explica qué sigue, quién aprueba y no promete plazos', () => {
  for (const h of [html.solicitudRecibida, html.solicitudRecibidaSinCorreo]) {
    assert.match(h, /role="status"/);
    assert.match(h, /<h1[^>]*tabindex="-1"[^>]*>Solicitud recibida<\/h1>/i);
    assert.match(h, /Todavía no tienes acceso/);
    assert.match(h, /administrador de tu centro/);
    assert.match(h, /Volver a iniciar sesión/);
    assert.doesNotMatch(h, /\b\d+\s*(horas?|días?|minutos?)\b|hábiles|en breve|pronto/i, 'sin plazos inventados');
  }
  assert.match(html.solicitudRecibida, /Confirma tu correo/);
  assert.doesNotMatch(html.solicitudRecibidaSinCorreo, /Confirma tu correo/);
});
test('app instalable: aviso de versión con botón, instalar en Mi perfil y pasos para iPhone', () => {
  assert.match(html.avisoVersion, /role="status"/);
  assert.match(html.avisoVersion, /Hay una versión nueva de AuraCare\./);
  assert.match(html.avisoVersion, /<button type="button"[^>]*>Actualizar<\/button>/);
  assert.doesNotMatch(html.perfil, /Instalar AuraCare/, 'sin posibilidad de instalar no se ofrece');
  assert.match(html.perfilInstalable, /<h3>Instalar AuraCare<\/h3>/);
  assert.match(html.perfilInstalable, /Sigue necesitando internet/);
  assert.match(html.instalarIOS, /Agregar a inicio/);
  assert.match(html.instalarIOS, /inicia sesión otra vez/);
  assert.doesNotMatch(html.instalarIOS, /<button/, 'en iPhone no hay botón: se instala desde Safari');
});
test('asistencia: asistió o no asistió; nadie firma en pantalla y lo antiguo no se vuelve ausencia', () => {
  for (const h of [html.asistencia, html.asistenciaNueva]) {
    assert.match(h, />Asistió<\/button>/); assert.match(h, />No asistió<\/button>/);
    assert.doesNotMatch(h, /Firma Electrónica|>No firma</);
  }
  assert.match(html.asistencia, /<td>SÍ<\/td><td class="sdis-firma"><\/td><td>No firmó: Se niega a firmar<\/td>/); // registro 'no_firma' anterior
  assert.match(html.asistenciaNueva, /<td>NO<\/td><td class="sdis-firma"><\/td><td>Cita médica<\/td>/);
  assert.match(html.dashboardFalta, /<div class="val">0</, 'quien no asistió no cuenta como asistencia');
  assert.match(html.dashboardFalta, /1 no asisti/);
});

test('las listas desplegables son propias: no queda ninguna lista nativa en estas pantallas', () => {
  for (const k of ['admin', 'asistenciaNueva', 'dotacion', 'inventario']) {
    assert.doesNotMatch(html[k], /<select/, k);
    assert.match(html[k], /aria-haspopup="listbox"/, k);
  }
});

test('dotación se exporta en el formato de la Sección 1, con el encabezado vigente', () => {
  assert.match(html.dotacion, /Exportar Sección/);
  assert.match(html.dotacion, /SECCIÓN 1\. REGISTRO ENTREGA DE ELEMENTOS ASEO Y PRENDAS/);
  assert.match(html.dotacion, /Memo I2026008837 - 20\/03\/2026/);
});

test('inventario: avisa lo que se agota y no se cae si falta la migración', () => {
  assert.match(html.inventario, /Por agotarse<\/span>/);
  assert.match(html.inventario, /Sin control<\/span>/);
  assert.match(html.inventario, /Quedan pocas:<\/b> .*\(2\)/);
  assert.match(html.inventario, /Agregar un elemento nuevo/);
  assert.match(html.inventarioSinMigrar, /migración 08/);
});

test('crear usuario: el botón nunca queda deshabilitado sin explicación', () => {
  assert.match(html.admin, /<button class="btn btn-primary">Crear cuenta<\/button>/);
});

test('"Descargar la app" de la página de inicio lleva a instalar desde el navegador', () => {
  const inicio = fs.readFileSync('index.html', 'utf8');
  assert.equal(inicio.match(/href="src\/index\.html#instalar"[^>]*>Descargar la app</g).length, 2);
  assert.match(html.avisoInstalar, /<button[^>]*>Instalar AuraCare<\/button>/);
  assert.match(html.avisoInstalarSinBoton, /menú del navegador/);
  assert.doesNotMatch(html.login, /login-instalar/, 'sin #instalar el ingreso queda como siempre');
});

test('inventario del auditor: ve existencias y movimientos, sin registrar ni agregar', () => {
  assert.match(html.inventarioAuditor, /Existencias/);
  assert.match(html.inventarioAuditor, /Últimos movimientos/);
  assert.doesNotMatch(html.inventarioAuditor, /Registrar movimiento|Agregar un elemento nuevo|inv-minimo/);
});
