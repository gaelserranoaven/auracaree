import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, sembrar, como, falla, ROLES } from './base.mjs';

/* Requisito 1: una persona solo lee y escribe lo de su sede; el SuperAdmin es el único que ve todas.
   Todo se comprueba con sentencias SQL bajo el rol de la API (authenticated / anon), no desde la pantalla. */
const db = await crearBase();
const { u, r } = await sembrar(db);

// Tablas con datos de sede y la columna que dice de qué sede es cada fila.
const TABLAS = { residentes: 'sede_id', notas: 'sede_id', alertas: 'sede_id', asistencias: 'sede_id', actividades: 'sede_id',
  entregas: 'sede_id', pertenencias: 'sede_id', config_sedes: 'sede_id', entregas_turno: 'sede_id', recepciones_turno: 'sede_id',
  inventario: 'sede_id', inventario_movimientos: 'sede_id', auditoria: 'sede_id', perfiles: 'sede_id', sedes: 'id' };

async function filasAjenas(uid, sedeAjena) {
  const fugas = [];
  await como(db, uid, async (q) => {
    for (const [t, col] of Object.entries(TABLAS)) {
      const n = Number((await q(`select count(*) n from public.${t} where ${col} = $1`, [sedeAjena]))[0].n);
      if (n > 0) fugas.push(`${t}: ${n}`);
    }
  });
  return fugas;
}

test('los datos de prueba existen en las dos sedes (un cero solo vale si había algo que ocultar)', async () => {
  for (const s of ['s1', 's2']) for (const [t, col] of Object.entries(TABLAS)) {
    const { rows } = await db.query(`select count(*) n from public.${t} where ${col} = $1`, [s]);
    assert.ok(Number(rows[0].n) > 0, `${t} no tiene filas de ${s}`);
  }
});

test('cada rol recibe cero filas de la otra sede, en todas las tablas', async () => {
  for (const rol of ROLES) {
    assert.deepEqual(await filasAjenas(u[`${rol}_s1`], 's2'), [], `${rol} de s1 lee s2`);
    assert.deepEqual(await filasAjenas(u[`${rol}_s2`], 's1'), [], `${rol} de s2 lee s1`);
  }
});

test('cada rol ve las notas y las personas de su propia sede', async () => {
  for (const rol of ROLES) await como(db, u[`${rol}_s1`], async (q) => {
    assert.equal(Number((await q(`select count(*) n from public.notas`))[0].n), 1, `${rol}: notas`);
    assert.equal(Number((await q(`select count(*) n from public.residentes`))[0].n), 1, `${rol}: residentes`);
  });
});

test('el SuperAdmin ve las dos sedes; sin sesión no se ve nada', async () => {
  await como(db, u.super, async (q) => {
    for (const [t, col] of Object.entries(TABLAS)) for (const s of ['s1', 's2']) {
      // Las notas las lee por la función que deja constancia (tests/db/accesos.test.mjs), no directo de la tabla.
      const sql = t === 'notas' ? `select count(*) n from public.notas_super($1)` : `select count(*) n from public.${t} where ${col} = $1`;
      assert.ok(Number((await q(sql, [s]))[0].n) > 0, `${t} ${s}`);
    }
  });
  for (const t of Object.keys(TABLAS)) {
    assert.match(await falla(como(db, null, (q) => q(`select 1 from public.${t} limit 1`))) || '', /permission denied/, `anon lee ${t}`);
  }
});

test('las funciones que la API expone tampoco entregan nada de la otra sede', async () => {
  const { rows } = await db.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace order by 1`);
  assert.deepEqual(rows.map((x) => x.proname), ['equipo_sede', 'notas_super', 'verificar_cadena_notas'], 'hay una función nueva en public: agrégale su prueba de sede');
  for (const rol of ROLES) await como(db, u[`${rol}_s1`], async (q) => {
    for (const s of ['s1', 's2']) assert.match(await falla(q(`select * from public.notas_super('${s}')`)) || '', /solo para el SuperAdmin/, `${rol}: notas_super ${s}`);
    assert.equal((await q(`select * from public.equipo_sede('s2')`)).length, 0, `${rol}: equipo de s2`);
    assert.equal((await q(`select * from public.verificar_cadena_notas('s2')`))[0].total, 0, `${rol}: cadena de s2`);
    assert.ok((await q(`select * from public.equipo_sede('s1')`)).length > 0, `${rol}: equipo propio`);
    assert.equal((await q(`select * from public.verificar_cadena_notas('s1')`))[0].total, 1, `${rol}: cadena propia`);
  });
  for (const f of [`public.equipo_sede('s1')`, `public.verificar_cadena_notas('s1')`, `public.notas_super('s1')`, `private.puede_sede('s1')`]) {
    assert.match(await falla(como(db, null, (q) => q(`select * from ${f}`))) || '', /permission denied/, `anon llama ${f}`);
  }
});

test('nadie crea registros en la otra sede', async () => {
  const intentos = [
    [`insert into public.residentes (sede_id, nombres, apellidos, doc) values ('s2', 'X', 'Y', 'DOC-X')`],
    [`insert into public.notas (sede_id, persona_id, tipo, descripcion) values ('s2', $1, 'evolucion', 'Nota en sede ajena')`, [r.s2]],
    [`insert into public.notas (sede_id, tipo, descripcion) values ('s2', 'general_jornada', 'Nota general en sede ajena')`],
    [`insert into public.asistencias (id, sede_id, persona_id, estado) values ('x', 's2', $1, 'asistio')`, [r.s2]],
    [`insert into public.actividades (sede_id, nombre) values ('s2', 'Actividad ajena')`],
    [`insert into public.entregas (sede_id, persona_id, elemento, cantidad) values ('s2', $1, 'MEDIAS', 1)`, [r.s2]],
    [`insert into public.pertenencias (sede_id, persona_id, prendas) values ('s2', $1, 'Algo')`, [r.s2]],
    [`insert into public.entregas_turno (sede_id, observaciones) values ('s2', 'Turno en sede ajena')`],
    [`insert into public.recepciones_turno (entrega_id, sede_id) select id, sede_id from public.entregas_turno where sede_id = 's2'`, [], 'vacio'],
    [`insert into public.inventario_movimientos (sede_id, elemento, tipo, cantidad) values ('s2', 'CEPILLO', 'entrada', 5)`],
    [`insert into public.auditoria (accion, tabla, registro_id, sede_id) values ('ver_ficha', 'residentes', 'x', 's2')`],
    [`insert into public.alertas (sede_id, parametro, valor, sev) values ('s2', 'fc', 130, 'critica')`],
  ];
  const antes = (await db.query(`select (select count(*) from public.notas) + (select count(*) from public.residentes) + (select count(*) from public.alertas)
    + (select count(*) from public.entregas) + (select count(*) from public.inventario_movimientos) + (select count(*) from public.recepciones_turno) n`)).rows[0].n;
  for (const rol of ROLES) for (const [sql, params, modo] of intentos) {
    const err = await falla(como(db, u[`${rol}_s1`], (q) => q(sql, params)));
    // 'vacio': la persona ni siquiera ve el acta ajena, así que no hay nada que insertar
    if (modo !== 'vacio') assert.ok(err, `${rol} de s1 pudo: ${sql}`);
  }
  const despues = (await db.query(`select (select count(*) from public.notas) + (select count(*) from public.residentes) + (select count(*) from public.alertas)
    + (select count(*) from public.entregas) + (select count(*) from public.inventario_movimientos) + (select count(*) from public.recepciones_turno) n`)).rows[0].n;
  assert.equal(despues, antes, 'quedó algún registro creado en la sede ajena');
});

test('nadie edita ni borra registros de la otra sede', async () => {
  const ediciones = [
    `update public.residentes set dx = 'cambiado' where sede_id = 's2' returning id`,
    `update public.alertas set estado = 'atendida' where sede_id = 's2' returning id`,
    `update public.asistencias set estado = 'no_asistio' where sede_id = 's2' returning id`,
    `update public.actividades set nombre = 'cambiada' where sede_id = 's2' returning id`,
    `update public.pertenencias set estado = 'devuelta' where sede_id = 's2' returning id`,
    `update public.config_sedes set glu = false where sede_id = 's2' returning sede_id`,
    `update public.inventario set minimo = 99 where sede_id = 's2' returning id`,
    `update public.sedes set nombre = 'cambiada' where id = 's2' returning id`,
  ];
  for (const rol of ROLES) {
    for (const sql of ediciones) {
      let filas = [];
      const err = await falla(como(db, u[`${rol}_s1`], async (q) => { filas = await q(sql); }));
      assert.ok(err || filas.length === 0, `${rol} de s1 pudo: ${sql}`);
    }
    for (const [t, col] of Object.entries(TABLAS)) {
      assert.match(await falla(como(db, u[`${rol}_s1`], (q) => q(`delete from public.${t} where ${col} = 's2'`))) || '', /permission denied/, `${rol} borra en ${t}`);
    }
  }
  const { rows } = await db.query(`select (select dx from public.residentes where sede_id = 's2') dx, (select nombre from public.sedes where id = 's2') sede,
    (select count(*) from public.alertas where sede_id = 's2' and estado = 'activa') activas`);
  assert.deepEqual(rows[0], { dx: 'Ficticio', sede: 'Sede Dos (ficticia)', activas: 1 });
});

test('nadie se cambia su propio rol ni su sede, ni toca el perfil de otra persona', async () => {
  for (const rol of ROLES) {
    const yo = u[`${rol}_s1`];
    for (const cambio of [`rol_id = 'superadmin'`, `sede_id = 's2'`, `estado = 'suspendido'`, `nombre = 'Otro nombre'`]) {
      assert.ok(await falla(como(db, yo, (q) => q(`update public.perfiles set ${cambio} where id = $1`, [yo]))), `${rol} cambió su ${cambio}`);
    }
    const otras = await como(db, yo, (q) => q(`update public.perfiles set jornada_permitida = 'dia' where id <> $1 returning id`, [yo]));
    assert.equal(otras.length, 0, `${rol} cambió perfiles ajenos`);
  }
  const { rows } = await db.query(`select count(*) n from public.perfiles where rol_id = 'superadmin'`);
  assert.equal(Number(rows[0].n), 1);
});

test('una cuenta suspendida o pendiente no lee nada', async () => {
  for (const estado of ['suspendido', 'pendiente']) {
    await db.query(`update public.perfiles set estado = $2 where id = $1`, [u.auxiliar_s2, estado]);
    await como(db, u.auxiliar_s2, async (q) => {
      for (const t of ['notas', 'residentes', 'alertas', 'sedes']) assert.equal(Number((await q(`select count(*) n from public.${t}`))[0].n), 0, `${estado} lee ${t}`);
    });
  }
  await db.query(`update public.perfiles set estado = 'activo' where id = $1`, [u.auxiliar_s2]);
});

/* "La prueba falla si alguien quita una regla": la lista de reglas es fija. Quitar, agregar o renombrar una regla
   obliga a cambiar esta lista a propósito, en el mismo cambio. */
const REGLAS = `actividades:actividades_insert:a actividades:actividades_select:r actividades:actividades_update:w
alertas:alertas_select:r alertas:alertas_update:w asistencias:asistencias_insert:a asistencias:asistencias_select:r
asistencias:asistencias_update:w auditoria:auditoria_insert:a auditoria:auditoria_select:r config_sedes:config_insert:a
config_sedes:config_select:r config_sedes:config_update:w elementos_dotacion:elementos_insert:a
elementos_dotacion:elementos_select:r elementos_dotacion:elementos_update:w entregas:entregas_insert:a
entregas:entregas_select:r entregas_turno:turno_insert:a entregas_turno:turno_select:r
eventos_soporte:eventos_soporte_select:r inventario:inventario_select:r inventario:inventario_update:w
inventario_movimientos:inventario_mov_insert:a inventario_movimientos:inventario_mov_select:r notas:notas_insert:a
notas:notas_select:r perfiles:perfiles_select:r perfiles:perfiles_update:w pertenencias:pert_insert:a
pertenencias:pert_select:r pertenencias:pert_update:w rangos_clinicos:rangos_select:r rangos_clinicos:rangos_update:w
recepciones_turno:recepcion_insert:a recepciones_turno:recepcion_select:r residentes:residentes_insert:a
residentes:residentes_select:r residentes:residentes_update:w sedes:sedes_insert:a sedes:sedes_select:r sedes:sedes_update:w`.split(/\s+/);

test('todas las tablas tienen RLS activa y la lista de reglas es exactamente la esperada', async () => {
  const sinRls = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
  assert.deepEqual(sinRls.rows, [], 'tablas sin RLS');
  const { rows } = await db.query(`select c.relname || ':' || p.polname || ':' || p.polcmd::text regla, p.polroles::regrole[]::text roles
    from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace order by 1`);
  assert.deepEqual(rows.map((x) => x.regla), [...REGLAS].sort());
  for (const x of rows) assert.equal(x.roles, '{authenticated}', `${x.regla} no es solo para sesiones iniciadas`);
});

test('el navegador no tiene permiso de borrar ni vaciar ninguna tabla, y sin sesión no hay ningún permiso', async () => {
  const { rows } = await db.query(`select grantee, table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and ((grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE')) or grantee = 'anon')`);
  assert.deepEqual(rows, []);
});

test('estas pruebas detectan una regla apagada', async () => {
  await db.exec(`alter table public.notas disable row level security`);
  try { assert.deepEqual(await filasAjenas(u.auxiliar_s1, 's2'), ['notas: 1']); }
  finally { await db.exec(`alter table public.notas enable row level security`); }
  assert.deepEqual(await filasAjenas(u.auxiliar_s1, 's2'), []);
});
