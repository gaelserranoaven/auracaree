import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, sembrar, como, comoServicio, falla } from './base.mjs';
import { estadoSigno, rangoDesdeFila, LIMITES_SIGNOS } from '../../src/lib/clinico.js';

/* Tabla alertas: las crea solo el servidor al guardar una nota con signos fuera de rango. */
const db = await crearBase();
const { u, r } = await sembrar(db);
const rangos = Object.fromEntries((await db.query(`select * from public.rangos_clinicos`)).rows.map((f) => [f.parametro, rangoDesdeFila(f)]));
const SEV = { c: 'critica', v: 'vigilancia' };

async function notaCon(signos, uid = u.auxiliar_s1, sede = 's1') {
  return como(db, uid, async (q) => {
    const [n] = await q(`insert into public.notas (sede_id, persona_id, tipo, descripcion, signos) values ($1, $2, 'evolucion', 'Toma de signos de prueba', $3) returning id`, [sede, r[sede], signos]);
    return q(`select parametro, valor::float8 valor, sev, estado, sede_id, persona_id from public.alertas where nota_id = $1`, [n.id]);
  });
}

test('cada parámetro: el valor en el borde y a cada lado da la misma alerta en el servidor que en la pantalla', async () => {
  let probados = 0;
  for (const [k, g] of Object.entries(rangos)) {
    const d = k === 'temp' ? 0.1 : 1;
    const bordes = [g.cMin, g.vMin, g.vMax, g.cMax].flatMap((x) => [x - d, x, x + d]).map((x) => Math.round(x * 10) / 10);
    for (const n of new Set(bordes)) {
      if (n < LIMITES_SIGNOS[k][0] || n > LIMITES_SIGNOS[k][1]) continue;   // el servidor rechaza valores imposibles
      const esperado = estadoSigno(rangos, k, n);
      const alertas = await notaCon({ [k]: n });
      if (esperado === 'ok') assert.deepEqual(alertas, [], `${k}=${n} no debía alertar`);
      else assert.deepEqual(alertas, [{ parametro: k, valor: n, sev: SEV[esperado], estado: 'activa', sede_id: 's1', persona_id: r.s1 }], `${k}=${n}`);
      probados++;
    }
  }
  assert.ok(probados >= 70, `solo se probaron ${probados} valores`);
});

test('casos fijos, escritos a mano (no dependen del código de la pantalla)', async () => {
  const caso = async (signos) => (await notaCon(signos)).map((a) => `${a.parametro}:${a.sev}`).sort();
  assert.deepEqual(await caso({ ta_s: 139, ta_d: 89, fc: 100, fr: 20, temp: 37.5, spo2: 100, glu: 140 }), []);
  assert.deepEqual(await caso({ ta_s: 140 }), ['ta_s:vigilancia']);
  assert.deepEqual(await caso({ ta_s: 159 }), ['ta_s:vigilancia']);
  assert.deepEqual(await caso({ ta_s: 160 }), ['ta_s:critica']);       // el límite crítico superior ya es crítico
  assert.deepEqual(await caso({ ta_s: 90 }), ['ta_s:vigilancia']);     // el inferior todavía no
  assert.deepEqual(await caso({ ta_s: 89 }), ['ta_s:critica']);
  assert.deepEqual(await caso({ spo2: 93 }), ['spo2:vigilancia']);
  assert.deepEqual(await caso({ spo2: 89 }), ['spo2:critica']);
  assert.deepEqual(await caso({ temp: 38.5 }), ['temp:critica']);
  assert.deepEqual(await caso({ glu: 59, fc: 125 }), ['fc:critica', 'glu:critica']);
  assert.deepEqual(await caso({ dolor: 10 }), [], 'el dolor no genera alerta');
});

test('valores imposibles se rechazan y no dejan nota ni alerta', async () => {
  const antes = (await db.query(`select count(*) n from public.notas`)).rows[0].n;
  for (const signos of [{ spo2: 101 }, { fc: 0 }, { temp: 50 }, { otro: 5 }, { fc: 'alto' }]) assert.ok(await falla(notaCon(signos)), JSON.stringify(signos));
  assert.equal((await db.query(`select count(*) n from public.notas`)).rows[0].n, antes);
});

test('rango propio de la persona: manda sobre el general, y solo lo cambia quien puede', async () => {
  assert.ok(await falla(como(db, u.auxiliar_s1, (q) => q(`update public.residentes set rangos = '{"fc":{"v_max":140,"c_max":150}}' where id = $1 returning id`, [r.s1])).then((f) => { if (!f.length) throw new Error('sin filas'); })));
  await como(db, u.medico_s1, (q) => q(`update public.residentes set rangos = '{"fc":{"v_max":140,"c_max":150}}' where id = $1`, [r.s1]));
  assert.deepEqual(await notaCon({ fc: 130 }), [], '130 es normal para esta persona');
  assert.equal((await notaCon({ fc: 145 }))[0].sev, 'vigilancia');
  assert.equal((await notaCon({ fc: 150 }))[0].sev, 'critica');
  assert.equal((await notaCon({ fc: 130 }, u.auxiliar_s2, 's2'))[0].sev, 'critica', 'la otra sede sigue con el rango general');
  await como(db, u.medico_s1, (q) => q(`update public.residentes set rangos = '{}' where id = $1`, [r.s1]));
});

test('nadie crea una alerta a mano desde la API', async () => {
  const sql = `insert into public.alertas (sede_id, persona_id, parametro, valor, sev) values ('s1', $1, 'fc', 200, 'critica')`;
  for (const quien of [u.auxiliar_s1, u.medico_s1, u.admin_sede_s1, u.super, null]) {
    assert.match(await falla(como(db, quien, (q) => q(sql, [r.s1]))) || '', /permission denied/);
  }
});

test('atender: solo de activa a atendida, con sello de quién, y solo los roles que pueden', async () => {
  const activa = async () => { await notaCon({ fc: 130 }); return (await db.query(`select id from public.alertas where sede_id = 's1' and estado = 'activa' order by created_at desc limit 1`)).rows[0].id; };
  for (const rol of ['auxiliar', 'medico', 'admin_sede', 'admin_turno']) {
    const id = await activa();
    const [a] = await como(db, u[`${rol}_s1`], (q) => q(`update public.alertas set estado = 'atendida' where id = $1 returning estado, atendida_por, atendida_en`, [id]));
    assert.equal(a.estado, 'atendida'); assert.equal(a.atendida_por, u[`${rol}_s1`]); assert.ok(a.atendida_en, rol);
  }
  const id = await activa();
  for (const rol of ['auditor', 'profesional']) {
    assert.equal((await como(db, u[`${rol}_s1`], (q) => q(`update public.alertas set estado = 'atendida' where id = $1 returning id`, [id]))).length, 0, `${rol} atendió`);
  }
  assert.equal((await como(db, u.auxiliar_s2, (q) => q(`update public.alertas set estado = 'atendida' where id = $1 returning id`, [id]))).length, 0, 'otra sede atendió');
  assert.match(await falla(como(db, u.auxiliar_s1, (q) => q(`update public.alertas set valor = 70 where id = $1`, [id]))) || '', /permission denied/, 'cambiar el valor');
  assert.match(await falla(como(db, u.auxiliar_s1, (q) => q(`update public.alertas set estado = 'descartada' where id = $1`, [id]))) || '', /atendida/);
  await como(db, u.auxiliar_s1, (q) => q(`update public.alertas set estado = 'atendida' where id = $1`, [id]));
  for (const estado of ['activa', 'atendida']) {
    assert.match(await falla(como(db, u.super, (q) => q(`update public.alertas set estado = $2 where id = $1`, [id, estado]))) || '', /ya fue atendida/, `volver a ${estado}`);
  }
});

test('sede suspendida: su personal deja de ver las alertas; el SuperAdmin las conserva', async () => {
  await como(db, u.super, (q) => q(`update public.sedes set activa = false, motivo_suspension = 'Prueba de suspensión' where id = 's2'`));
  assert.equal(Number((await como(db, u.auxiliar_s2, (q) => q(`select count(*) n from public.alertas`)))[0].n), 0);
  assert.ok(Number((await como(db, u.super, (q) => q(`select count(*) n from public.alertas where sede_id = 's2'`)))[0].n) > 0);
  await como(db, u.super, (q) => q(`update public.sedes set activa = true where id = 's2'`));
});

test('las alertas viajan por el canal de tiempo real', async () => {
  const { rows } = await db.query(`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alertas'`);
  assert.equal(rows.length, 1);
});

// Hueco conocido (requisito 4): hoy la clave de servicio puede borrar o vaciar alertas. Pasará cuando se cierre.
test('la clave de servicio no puede borrar ni vaciar alertas', async () => {
  const n = (await db.query(`select count(*) n from public.alertas`)).rows[0].n;
  assert.ok(n > 0);
  for (const sql of [`delete from public.alertas`, `truncate public.alertas`]) {
    await db.exec('begin');
    try { assert.match(await falla(comoServicio(db, (q) => q(sql))) || '', /inmutable/, sql); } finally { await db.exec('rollback; reset role;'); }
  }
  assert.equal((await db.query(`select count(*) n from public.alertas`)).rows[0].n, n);
});
