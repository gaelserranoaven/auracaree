import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, sembrar, como, comoServicio, falla, ROLES } from './base.mjs';

/* Requisito 4: los registros clínicos se leen y se agregan; no se editan, no se borran y no se vacían.
   Vale para todos los roles, para el SuperAdmin y para la clave de servicio (que se salta RLS, no los disparadores). */
const db = await crearBase();
const { u, r } = await sembrar(db);
const todos = ['super', ...ROLES.map((x) => `${x}_s1`)];

// Dentro de una transacción que siempre se deshace: si algún día una sentencia pasa, no daña la base de la prueba.
async function intento(fn) {
  await db.exec('begin');
  try { return await falla(fn()); } finally { await db.exec(`rollback; reset role; select set_config('request.jwt.claims', '', false);`); }
}

const SELLADAS = ['notas', 'entregas', 'entregas_turno', 'recepciones_turno', 'inventario_movimientos', 'auditoria'];

test('nadie edita ni borra un registro sellado desde la API, tampoco el SuperAdmin', async () => {
  for (const quien of todos) for (const t of SELLADAS) {
    assert.ok(await intento(() => como(db, u[quien], (q) => q(`update public.${t} set created_at = now()`))), `${quien} editó ${t}`);
    assert.ok(await intento(() => como(db, u[quien], (q) => q(`delete from public.${t}`))), `${quien} borró ${t}`);
    assert.ok(await intento(() => como(db, u[quien], (q) => q(`truncate public.${t} cascade`))), `${quien} vació ${t}`);
  }
});

test('la clave de servicio tampoco edita ni borra registros sellados', async () => {
  for (const t of SELLADAS) {
    assert.match(await intento(() => comoServicio(db, (q) => q(`update public.${t} set created_at = now()`))) || '', /inmutable/, `editó ${t}`);
    assert.match(await intento(() => comoServicio(db, (q) => q(`delete from public.${t}`))) || '', /inmutable/, `borró ${t}`);
  }
  for (const t of ['notas', 'auditoria', 'inventario_movimientos']) {
    assert.match(await intento(() => comoServicio(db, (q) => q(`truncate public.${t} cascade`))) || '', /inmutable/, `vació ${t}`);
  }
});

test('borrar a una persona mayor, a un usuario o una sede no se lleva sus notas', async () => {
  const notas = (await db.query(`select count(*) n from public.notas`)).rows[0].n;
  assert.ok(await intento(() => comoServicio(db, (q) => q(`delete from public.residentes where id = $1`, [r.s1]))), 'residente con notas');
  assert.ok(await intento(() => db.query(`delete from auth.users where id = $1`, [u.auxiliar_s1])), 'usuario autor de notas');
  assert.ok(await intento(() => comoServicio(db, (q) => q(`delete from public.sedes where id = 's1'`))), 'sede');
  assert.ok(await intento(() => comoServicio(db, (q) => q(`truncate public.residentes cascade`))), 'vaciar residentes en cascada');
  assert.ok(await intento(() => comoServicio(db, (q) => q(`truncate public.sedes cascade`))), 'vaciar sedes en cascada');
  assert.equal((await db.query(`select count(*) n from public.notas`)).rows[0].n, notas);
});

test('la fecha, el autor y el sello de una nota los pone el servidor, no quien la escribe', async () => {
  const [n] = await como(db, u.auxiliar_s1, (q) => q(`insert into public.notas (id, sede_id, persona_id, tipo, descripcion, autor, autor_id, fecha, hora, seq, hash, prev_hash, created_at)
    values ('falsa', 's1', $1, 'evolucion', 'Nota con datos falsificados', 'Otra persona', $2, '2020-01-01', '00:00', 999, 'x', 'y', '2020-01-01') returning *`, [r.s1, u.medico_s1]));
  assert.notEqual(n.id, 'falsa'); assert.equal(n.autor_id, u.auxiliar_s1); assert.match(n.autor, /^Prueba auxiliar_s1/);
  assert.notEqual(n.seq, '999'); assert.match(n.hash, /^[0-9a-f]{64}$/); assert.ok(new Date(n.created_at).getFullYear() >= 2026);
});

test('la cadena de sellos de cada sede está íntegra', async () => {
  for (const s of ['s1', 's2']) {
    const [v] = await como(db, u.super, (q) => q(`select * from public.verificar_cadena_notas($1)`, [s]));
    assert.ok(v.total > 0); assert.equal(v.validas, v.total); assert.equal(v.primera_rota, null);
  }
});

test('la auditoría no guarda contenido clínico: del diagnóstico queda el nombre del campo, no el valor', async () => {
  await como(db, u.medico_s1, (q) => q(`update public.residentes set dx = 'Diagnóstico secreto de prueba' where id = $1`, [r.s1]));
  const { rows } = await db.query(`select detalle::text d from public.auditoria where tabla = 'residentes' and accion = 'update' and registro_id = $1`, [r.s1]);
  assert.ok(rows.length > 0); assert.match(rows.at(-1).d, /"dx"/);
  const todo = (await db.query(`select string_agg(detalle::text || coalesce(objeto, ''), ' ') t from public.auditoria`)).rows[0].t;
  assert.doesNotMatch(todo, /secreto|Nota ficticia|Toma de signos/);
});

// Huecos conocidos del requisito 4. Hoy fallan; pasarán con la migración que los cierre.
const pendiente = { todo: 'pendiente: migración del requisito 4' };
test('la clave de servicio no puede vaciar entregas, actas de turno ni recibos', pendiente, async () => {
  for (const t of ['entregas', 'entregas_turno', 'recepciones_turno']) {
    assert.ok(await intento(() => comoServicio(db, (q) => q(`truncate public.${t} cascade`))), `vació ${t}`);
  }
});
test('un intento rechazado de editar una nota queda registrado', pendiente, async () => {
  const antes = (await db.query(`select count(*) n from public.auditoria`)).rows[0].n;
  await falla(comoServicio(db, (q) => q(`update public.notas set descripcion = 'alterada'`)));
  assert.ok((await db.query(`select count(*) n from public.auditoria`)).rows[0].n > antes);
});
test('existe la nota aclaratoria que apunta a la original', pendiente, async () => {
  const { rows } = await db.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notas' and column_name = 'aclara_a'`);
  assert.equal(rows.length, 1);
});
