import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, sembrar, como, comoServicio, falla, ROLES } from './base.mjs';

/* Migración 10: bandeja de eventos para Aura Soporte. */
const db = await crearBase();
const { u } = await sembrar(db);
const registrar = (args) => db.query(`select private.registrar_evento(${args}) id`).then((x) => x.rows[0].id);

test('el servidor registra un evento con hora, estado y huella puestos por él', async () => {
  const id = await registrar(`'seguridad', 'critico', 'NOTA_EDICION_RECHAZADA', '  Intento de editar una nota  ', '{"tabla":"notas","operacion":"UPDATE"}', 's1'`);
  const { rows: [e] } = await db.query(`select * from public.eventos_soporte where id = $1`, [id]);
  assert.equal(e.ecosistema, 'auracare'); assert.equal(e.estado, 'abierto'); assert.equal(e.destinatario, 'equipo');
  assert.equal(e.mensaje, 'Intento de editar una nota'); assert.equal(e.huella, 'NOTA_EDICION_RECHAZADA:s1'); assert.ok(e.ocurrido_en);
  const otro = await registrar(`'datos', 'critico', 'RESPALDO_FALLIDO', 'El respaldo mensual no terminó'`);
  assert.equal((await db.query(`select huella from public.eventos_soporte where id = $1`, [otro])).rows[0].huella, 'RESPALDO_FALLIDO:global');
});

test('valores fuera del formato se rechazan', async () => {
  for (const args of [`'otro', 'critico', 'COD_X', 'mensaje'`, `'datos', 'grave', 'COD_X', 'mensaje'`, `'datos', 'error', 'codigo en minúscula', 'mensaje'`,
    `'datos', 'error', 'COD_X', ''`, `'datos', 'error', 'COD_X', 'mensaje', '[1,2]'`, `'datos', 'error', 'COD_X', 'mensaje', '{}', 'sede-que-no-existe'`,
    `'datos', 'error', 'COD_X', 'mensaje', '{}', null, 'todos'`]) assert.ok(await falla(registrar(args)), args);
});

test('el navegador no crea, cambia ni borra eventos, ni puede llamar a la función', async () => {
  for (const quien of [u.super, u.admin_sede_s1, u.auxiliar_s1, null]) {
    assert.match(await falla(como(db, quien, (q) => q(`insert into public.eventos_soporte (componente, severidad, codigo, mensaje) values ('web', 'informacion', 'COD_FALSO', 'evento falso')`))) || '', /permission denied/);
    assert.match(await falla(como(db, quien, (q) => q(`update public.eventos_soporte set estado = 'resuelto'`))) || '', /permission denied/);
    assert.match(await falla(como(db, quien, (q) => q(`delete from public.eventos_soporte`))) || '', /permission denied/);
    assert.match(await falla(como(db, quien, (q) => q(`select private.registrar_evento('web', 'informacion', 'COD_FALSO', 'evento falso')`))) || '', /permission denied/);
  }
});

test('solo el SuperAdmin lee los eventos', async () => {
  assert.equal(Number((await como(db, u.super, (q) => q(`select count(*) n from public.eventos_soporte`)))[0].n), 2);
  for (const rol of ROLES) assert.equal(Number((await como(db, u[`${rol}_s1`], (q) => q(`select count(*) n from public.eventos_soporte`)))[0].n), 0, rol);
  assert.match(await falla(como(db, null, (q) => q(`select 1 from public.eventos_soporte`))) || '', /permission denied/);
});

// Se usa la clave de servicio por ser el acceso más amplio que existe: si ni ella puede editar o borrar, nadie puede.
// El acceso propio de Aura Soporte está por decidir (ver la cabecera de la migración 10).
test('ni con la clave de servicio se edita o se borra un evento: solo avanza su estado', async () => {
  const [e] = await comoServicio(db, (q) => q(`insert into public.eventos_soporte (componente, severidad, codigo, mensaje, estado, ocurrido_en)
    values ('web', 'advertencia', 'SITIO_LENTO', 'El sitio responde lento', 'resuelto', '2020-01-01') returning *`));
  assert.equal(e.estado, 'abierto'); assert.ok(new Date(e.ocurrido_en).getFullYear() >= 2026);
  const cambiar = (sql) => falla(comoServicio(db, (q) => q(sql, [e.id])));
  assert.match(await cambiar(`update public.eventos_soporte set mensaje = 'otro' where id = $1`), /no se edita/);
  assert.match(await cambiar(`update public.eventos_soporte set severidad = 'informacion', estado = 'reconocido' where id = $1`), /no se edita/);
  assert.equal(await cambiar(`update public.eventos_soporte set estado = 'reconocido' where id = $1`), null);
  assert.match(await cambiar(`update public.eventos_soporte set estado = 'abierto' where id = $1`), /solo avanza/);
  assert.equal(await cambiar(`update public.eventos_soporte set estado = 'resuelto' where id = $1`), null);
  assert.match(await cambiar(`update public.eventos_soporte set estado = 'reconocido' where id = $1`), /solo avanza/);
  assert.ok((await db.query(`select estado_en from public.eventos_soporte where id = $1`, [e.id])).rows[0].estado_en);
  assert.match(await cambiar(`delete from public.eventos_soporte where id = $1`), /inmutable/);
  assert.match(await falla(comoServicio(db, (q) => q(`truncate public.eventos_soporte`))), /inmutable/);
  assert.match(await falla(db.query(`delete from public.eventos_soporte`)), /inmutable/);
});
