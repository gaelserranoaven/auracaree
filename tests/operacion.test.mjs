import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Fase F: scripts de operación sin credenciales y SQL peligroso siempre comentado.
const leer = (ruta) => readFileSync(ruta, 'utf8');
const activas = (sql) => sql.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('--'));

test('respaldo.ps1 toma las credenciales del entorno y no trae ninguna escrita', () => {
  const ps = leer('scripts/respaldo.ps1');
  assert.match(ps, /\$env:AURACARE_DB_URL/);
  assert.match(ps, /\$env:AURACARE_RESPALDO_DIR/);
  assert.doesNotMatch(ps, /postgres(ql)?:\/\/[^\s'"]*:[^\s'"@]+@/i, 'cadena de conexión con contraseña');
  assert.doesNotMatch(ps, /sb_secret_|service_role/i);
  assert.match(ps, /dentro del repositorio/, 'debe negarse a guardar el respaldo en el repo');
});

test('limpiar_demo.sql: lo que borra o desactiva disparadores está comentado; lo activo es solo lectura', () => {
  const sql = leer('supabase/scripts/limpiar_demo.sql');
  for (const l of activas(sql)) {
    assert.doesNotMatch(l, /\b(delete|update|insert|alter|drop|truncate|begin|commit)\b/i, `sentencia activa peligrosa: ${l}`);
  }
  assert.match(sql, /NO BORRAR NOTAS/, 'debe diagnosticar la cadena antes de borrar notas');
  assert.match(sql, /--\s*alter table public\.notas enable trigger notas_no_update_delete;/, 'reactiva el disparador en el mismo bloque');
});

test('el monitor solo usa la clave pública y revisa landing, app y Supabase Auth', () => {
  const yml = leer('.github/workflows/monitor.yml');
  assert.match(yml, /cron:/);
  assert.match(yml, /auth\/v1\/health/);
  assert.match(yml, /sb_publishable_/);
  assert.doesNotMatch(yml, /secrets\.|sb_secret_|service_role/);
});
