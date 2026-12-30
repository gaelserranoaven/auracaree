import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RANGOS_DEFAULT, asistio, noAsistio } from '../src/lib/clinico.js';
import { rangosDe } from '../src/lib/sdis.js';


test('rangos: se marca el que es propio de la persona', () => {
  const x = rangosDe({ rangos: { spo2: { v_min: 88, c_min: 85 } } }, RANGOS_DEFAULT);
  assert.equal(x.find((r) => r.k === 'spo2').propio, true);
  assert.match(x.find((r) => r.k === 'spo2').normal, /^88–/);
  assert.equal(x.find((r) => r.k === 'fc').propio, false);
});

test('el registro mensual usa el mismo formato que el diario y lista todas las notas', () => {
  const v = readFileSync('src/components/RegistroSdis.jsx', 'utf8');
  assert.equal(v.match(/<table className="sdis-tabla">/g).length, 1, 'una sola tabla para los dos');
  assert.match(v, /MENSUAL/);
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

// Si un nombre deja de coincidir, la API responde "función no encontrada" y la app leería directo: el SuperAdmin
// vería solo sus propias notas, sin ningún error.
test('la app llama a notas_super con los mismos parámetros que define la migración 12', () => {
  const sql = readFileSync('supabase/migrations/12_lecturas_superadmin.sql', 'utf8');
  const enBase = [...sql.match(/create function public\.notas_super\(([\s\S]*?)\) returns/)[1].matchAll(/\b(p_\w+)\b/g)].map((m) => m[1]).sort();
  const api = readFileSync('src/lib/api.js', 'utf8');
  const enApp = [...api.match(/db\.rpc\('notas_super', \{([^}]*)\}/)[1].matchAll(/\b(p_\w+):/g)].map((m) => m[1]).sort();
  assert.equal(enBase.length, 6);
  assert.deepEqual(enApp, enBase);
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
