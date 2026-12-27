import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RANGOS_DEFAULT, asistio, noAsistio } from '../src/lib/clinico.js';
import { fueraDeRango, rangosDe, resumenMes } from '../src/lib/sdis.js';

const r = (id, apellidos, rangos = {}, estado = 'activo') => ({ id, nombres: 'N', apellidos, estado, rangos });
const n = (personaId, fecha, signos, tipo = 'evolucion') => ({ personaId, fecha, signos, tipo });

test('mensual: consolida por persona con sus propios rangos', () => {
  const gente = [r('a', 'Zea', { spo2: { v_min: 88, c_min: 85 } }), r('b', 'Arias'), r('c', 'Egresó con notas', {}, 'egresado'), r('d', 'Egresó sin notas', {}, 'egresado')];
  const { filas, generales } = resumenMes([n('a', '2026-12-01', { spo2: 90 }), n('a', '2026-12-01', { spo2: 86 }), n('b', '2026-12-02', { spo2: 89, ta_s: 120 }), n('c', '2026-12-02', {}, 'novedad_salud'), n(null, '2026-12-02', {}, 'general_jornada')], gente, RANGOS_DEFAULT);
  assert.deepEqual(filas.map((f) => f.residente.id), ['b', 'c', 'a']);
  assert.equal(generales, 1);
  assert.deepEqual(filas[2].signos.spo2, { n: 2, min: 86, max: 90, ultimo: 86, vigilancia: 1, critico: 0 });
  assert.equal(filas[2].dias, 1); assert.equal(filas[2].notas, 2);
  assert.equal(filas[0].signos.spo2.critico, 1, '89 es crítico con el rango general');
  assert.equal(filas[1].novedades, 1);
  assert.equal(fueraDeRango(n('a', '', { spo2: 90 }), gente[0], RANGOS_DEFAULT), false);
  assert.equal(fueraDeRango(n('b', '', { spo2: 90 }), gente[1], RANGOS_DEFAULT), true);
  assert.equal(rangosDe(gente[0], RANGOS_DEFAULT).find((x) => x.k === 'spo2').propio, true);
});

test('asistencia: los estados anteriores cuentan como presente', () => {
  assert.deepEqual(['asistio', 'firma', 'no_firma', 'no_asistio', undefined].map(asistio), [true, true, true, false, false]);
  assert.equal(noAsistio('no_firma'), false);
});

test('los consolidados del mes se piden por páginas, no con un tope que corte en silencio', () => {
  const api = readFileSync('src/lib/api.js', 'utf8');
  assert.match(api, /\.range\(desde, desde \+ PAGINA - 1\)/);
  for (const f of ['cargarNotasMes', 'cargarEntregasMes']) assert.match(api, new RegExp(`function ${f}[^}]*porPaginas`));
});

test('la lista de lecturas que anota la app es la que acepta la migración 08', () => {
  const sql = readFileSync('supabase/migrations/08_inventario_auditoria_y_endurecimiento.sql', 'utf8');
  const permitidas = [...sql.match(/new\.accion not in \(([^)]*)\)/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
  const lib = readFileSync('src/lib/auditoria.js', 'utf8');
  const conFrase = [...lib.match(/const LECTURAS = \{([\s\S]*?)\};/)[1].matchAll(/(\w+): '/g)].map((m) => m[1]).sort();
  assert.deepEqual(conFrase, permitidas);
  for (const f of ['App', 'components/Dotacion', 'components/RegistroSdis']) for (const [, a] of readFileSync(`src/${f}.jsx`, 'utf8').matchAll(/'(imprimir_\w+|ver_ficha)'/g)) assert.ok(permitidas.includes(a), a);
});

test('la clave de un elemento nuevo cumple la regla de la base', () => {
  const sql = readFileSync('supabase/migrations/08_inventario_auditoria_y_endurecimiento.sql', 'utf8');
  const regla = new RegExp(sql.match(/key ~ '([^']+)'/)[1]);
  const cuerpo = readFileSync('src/lib/api.js', 'utf8').match(/export async function crearElemento[\s\S]*?\n}/)[0];
  const clave = cuerpo.match(/const key = (.+);/)[1];
  for (const nombre of ['Pañal adulto talla L', '  Guantes (nitrilo) 100 und. ', 'Ñame & co', 'x'.repeat(119)]) {
    const k = new Function('nombre', 'limpiar', `return ${clave}`)(nombre, (t, n) => String(t || '').trim().slice(0, n));
    assert.match(k, regla, nombre);
  }
});
