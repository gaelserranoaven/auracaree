import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, sembrar, como, comoServicio, falla, ROLES } from './base.mjs';

/* Requisito 3: abrir una nota como SuperAdmin deja un registro, aunque no se modifique nada.
   El SuperAdmin no lee la tabla de notas directo: usa public.notas_super, que entrega y anota en la misma operación. */
const db = await crearBase();
const { u, r } = await sembrar(db);

const lecturas = async () => (await db.query(`select * from public.auditoria where accion = 'leer_notas' order by id`)).rows;
const leer = (args, params = []) => como(db, u.super, (q) => q(`select * from public.notas_super(${args})`, params));

test('el SuperAdmin no lee directo de la tabla las notas de otras personas', async () => {
  await como(db, u.super, async (q) => {
    assert.equal(Number((await q(`select count(*) n from public.notas`))[0].n), 0);
    assert.equal((await q(`select * from public.notas where sede_id = 's1'`)).length, 0);
  });
});

test('leer por la función entrega las notas y deja exactamente un registro con quién, sede, filtro y cantidad', async () => {
  const antes = (await lecturas()).length;
  const notas = await leer(`'s1'`);
  assert.equal(notas.length, 1); assert.equal(notas[0].sede_id, 's1'); assert.match(notas[0].descripcion, /Nota ficticia/);
  const regs = await lecturas();
  assert.equal(regs.length, antes + 1);
  const reg = regs.at(-1);
  assert.equal(reg.user_id, u.super); assert.equal(reg.sede_id, 's1'); assert.equal(reg.tabla, 'notas');
  assert.equal(reg.registro_id, notas[0].id); assert.equal(reg.actor, 'Prueba super');
  assert.deepEqual(reg.detalle, { cantidad: 1, notas: [notas[0].id] });
  assert.ok(Date.now() - new Date(reg.created_at).getTime() < 60000);
});

test('también queda registro cuando la consulta no devuelve nada, y el filtro queda anotado', async () => {
  const antes = (await lecturas()).length;
  assert.equal((await leer(`'s1', $1, '2020-01-01', '2020-01-31'`, [r.s1])).length, 0);
  const regs = await lecturas();
  assert.equal(regs.length, antes + 1);
  assert.deepEqual(regs.at(-1).detalle, { persona_id: r.s1, desde: '2020-01-01', hasta: '2020-01-31', cantidad: 0 });
});

test('el registro no copia contenido clínico', async () => {
  await leer(`'s1'`); await leer(`'s2'`);
  const texto = (await lecturas()).map((x) => JSON.stringify(x)).join(' ');
  assert.doesNotMatch(texto, /Nota ficticia|descripcion|signos|"fc"/);
});

test('los filtros y las páginas funcionan: persona, fechas y antes_seq', async () => {
  for (let i = 0; i < 3; i++) await como(db, u.auxiliar_s1, (q) => q(`insert into public.notas (sede_id, tipo, descripcion) values ('s1', 'general_jornada', 'Nota general ficticia número ${i}')`));
  const todas = await leer(`'s1'`);
  assert.equal(todas.length, 4);
  assert.deepEqual(todas.map((n) => Number(n.seq)), [4, 3, 2, 1]);
  assert.deepEqual((await leer(`'s1', null, null, null, 3, 2`)).map((n) => Number(n.seq)), [2, 1]);
  assert.deepEqual((await leer(`'s1', $1`, [r.s1])).map((n) => Number(n.seq)), [1]);
  assert.equal((await leer(`'s1', null, current_date - 1, current_date + 1`)).length, 4);
  assert.equal((await lecturas()).at(-1).detalle.cantidad, 4);
});

test('sede inexistente o persona de otra sede se rechazan', async () => {
  assert.match(await falla(leer(`'no-existe'`)) || '', /Sede no válida/);
  assert.match(await falla(leer(`null`)) || '', /Sede no válida/);
  assert.match(await falla(leer(`'s1', $1`, [r.s2])) || '', /no pertenece/);
});

test('ningún otro rol puede usar la función, ni sin sesión, ni una cuenta de SuperAdmin suspendida', async () => {
  for (const rol of ROLES) assert.match(await falla(como(db, u[`${rol}_s1`], (q) => q(`select * from public.notas_super('s1')`))) || '', /solo para el SuperAdmin/, rol);
  assert.match(await falla(como(db, null, (q) => q(`select * from public.notas_super('s1')`))) || '', /permission denied/);
  await db.exec('begin');
  try {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000aaaa', 'otro@prueba.invalid', '{"nombre": "Prueba otro super"}')`);
    await db.query(`update public.perfiles set rol_id = 'superadmin', estado = 'suspendido' where id = '00000000-0000-0000-0000-00000000aaaa'`);
    assert.match(await falla(como(db, '00000000-0000-0000-0000-00000000aaaa', (q) => q(`select * from public.notas_super('s1')`))) || '', /solo para el SuperAdmin/);
  } finally { await db.exec(`rollback; reset role; select set_config('request.jwt.claims', '', false);`); }
});

test('nadie puede escribir a mano un registro de lectura de notas', async () => {
  for (const quien of ['super', 'admin_sede_s1', 'auditor_s1']) {
    assert.match(await falla(como(db, u[quien], (q) => q(`insert into public.auditoria (accion, tabla, sede_id) values ('leer_notas', 'notas', 's1')`))) || '', /no permitida|row-level security/, quien);
  }
});

test('el SuperAdmin no puede editar ni borrar el registro de sus lecturas; la clave de servicio tampoco', async () => {
  const n = (await lecturas()).length;
  assert.ok(n > 0);
  for (const sql of [`update public.auditoria set detalle = '{}' where accion = 'leer_notas'`, `delete from public.auditoria where accion = 'leer_notas'`]) {
    assert.ok(await falla(como(db, u.super, (q) => q(sql))), sql);
    assert.match(await falla(comoServicio(db, (q) => q(sql))) || '', /inmutable/, sql);
  }
  assert.equal((await lecturas()).length, n);
});

test('el SuperAdmin sigue pudiendo escribir una nota y recibirla de vuelta; esa sí la ve directo', async () => {
  const [n] = await como(db, u.super, (q) => q(`insert into public.notas (sede_id, persona_id, tipo, descripcion) values ('s2', $1, 'evolucion', 'Nota ficticia escrita por el SuperAdmin') returning *`, [r.s2]));
  assert.equal(n.autor_id, u.super);
  assert.deepEqual(await como(db, u.super, (q) => q(`select id from public.notas`)), [{ id: n.id }]);
});

test('la cadena de sellos se verifica completa aunque el SuperAdmin no lea la tabla; el auditor de otra sede recibe ceros', async () => {
  const [v] = await como(db, u.super, (q) => q(`select * from public.verificar_cadena_notas('s1')`));
  assert.equal(v.total, 4); assert.equal(v.validas, 4); assert.equal(v.primera_rota, null);
  assert.deepEqual(await como(db, u.auditor_s2, (q) => q(`select * from public.verificar_cadena_notas('s1')`)), [{ total: 0, validas: 0, primera_rota: null }]);
});

test('el personal de la sede sigue leyendo sus notas directo, sin dejar registros de lectura', async () => {
  const antes = (await lecturas()).length;
  for (const rol of ROLES) assert.equal(Number((await como(db, u[`${rol}_s1`], (q) => q(`select count(*) n from public.notas`)))[0].n), 4, rol);
  assert.equal((await lecturas()).length, antes);
});
