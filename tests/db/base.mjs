/* Base de pruebas en memoria (PGlite): se arma con supabase/migrations, en orden, y con datos FICTICIOS.
   Nunca se conecta al proyecto de Supabase. Lo que Supabase trae de fábrica (roles, esquema auth, publicación de
   tiempo real) se imita en ENTORNO con lo mínimo que usan las migraciones. */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'supabase', 'migrations');

const ENTORNO = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create extension pgcrypto with schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text default 'x',
  raw_user_meta_data jsonb not null default '{}');
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), status text);
create function auth.jwt() returns jsonb language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant select on auth.users, auth.mfa_factors to service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
-- Supabase da todos los permisos a estos roles sobre cada tabla nueva de public: las migraciones los recortan.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create publication supabase_realtime;
`;

export const ROLES = ['auxiliar', 'admin_sede', 'admin_turno', 'auditor', 'medico', 'profesional'];
export const SEDES = ['s1', 's2'];

/** Crea la base con todas las migraciones. `hasta` deja fuera las posteriores a ese prefijo (p. ej. '08'). */
export async function crearBase({ hasta } = {}) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(ENTORNO);
  const archivos = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const f of archivos) {
    if (hasta && f.slice(0, 2) > hasta) continue;
    try { await db.exec(readFileSync(join(DIR, f), 'utf8')); } catch (e) { throw new Error(`${f}: ${e.message}`); }
  }
  // Para ensayar una migración que todavía no está en el repositorio: AURACARE_SQL_EXTRA=ruta\al\archivo.sql npm test
  const extra = process.env.AURACARE_SQL_EXTRA;
  if (extra) { try { await db.exec(readFileSync(extra, 'utf8')); } catch (e) { throw new Error(`${extra}: ${e.message}`); } }
  return db;
}

/** Ejecuta `fn` como lo haría la API de Supabase con la sesión de esa persona. uid null = sin sesión (anon). */
export async function como(db, uid, fn, { rol = uid ? 'authenticated' : 'anon', aal = 'aal1' } = {}) {
  const claims = JSON.stringify(uid ? { sub: uid, role: rol, aal } : { role: rol });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${rol};`);
  const limpiar = `reset role; select set_config('request.jwt.claims', '', false);`;
  try { return await fn((sql, params) => db.query(sql, params).then((r) => r.rows)); } finally {
    // Si el error ocurrió dentro de una transacción abierta por la prueba, hay que deshacerla antes de limpiar.
    await db.exec(limpiar).catch(async () => { await db.exec('rollback'); await db.exec(limpiar); });
  }
}
/** Con la clave de servicio: se salta RLS, pero no los disparadores. */
export const comoServicio = (db, fn) => como(db, null, fn, { rol: 'service_role' });

/** Devuelve el mensaje del error, o null si la sentencia pasó. Deja la sesión limpia. */
export async function falla(promesa) {
  try { await promesa; return null; } catch (e) { return e.message || String(e); }
}

/** Dos sedes ficticias, una persona por rol en cada una, un SuperAdmin, y un registro de cada tipo por sede. */
export async function sembrar(db) {
  const u = {};
  await db.exec(`insert into public.sedes (id, nombre, cupos) values ('s1', 'Sede Uno (ficticia)', 30), ('s2', 'Sede Dos (ficticia)', 30);
                 insert into public.config_sedes (sede_id) values ('s1'), ('s2');`);
  const alta = async (clave, rol, sede) => {
    const { rows } = await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
      [`${clave}@prueba.invalid`, { nombre: `Prueba ${clave}` }]);
    u[clave] = rows[0].id;
    await db.query(`update public.perfiles set rol_id = $2, sede_id = $3, estado = 'activo' where id = $1`, [u[clave], rol, sede]);
  };
  await alta('super', 'superadmin', null);
  for (const s of SEDES) for (const r of ROLES) await alta(`${r}_${s}`, r, s);

  const r = {};
  for (const s of SEDES) {
    r[s] = (await como(db, u[`admin_sede_${s}`], (q) => q(
      `insert into public.residentes (sede_id, nombres, apellidos, doc, edad, dx) values ($1, 'Persona', $2, $3, 80, 'Ficticio') returning id`,
      [s, `Ficticia ${s}`, `DOC-${s}`])))[0].id;
    await como(db, u[`auxiliar_${s}`], async (q) => {
      await q(`insert into public.notas (sede_id, persona_id, tipo, descripcion, signos) values ($1, $2, 'evolucion', 'Nota ficticia de prueba', '{"fc": 130}')`, [s, r[s]]);
      await q(`insert into public.asistencias (id, sede_id, persona_id, estado) values ($1, $2, $3, 'asistio')`, [`a-${s}`, s, r[s]]);
      await q(`insert into public.actividades (sede_id, nombre, linea) values ($1, 'Actividad ficticia', 'salud')`, [s]);
      await q(`insert into public.entregas (sede_id, persona_id, elemento, cantidad) values ($1, $2, 'MEDIAS', 1)`, [s, r[s]]);
      await q(`insert into public.pertenencias (sede_id, persona_id, prendas) values ($1, $2, 'Saco ficticio')`, [s, r[s]]);
      await q(`insert into public.entregas_turno (sede_id, observaciones) values ($1, 'Turno ficticio sin novedad')`, [s]);
    });
    await como(db, u[`medico_${s}`], (q) => q(
      `insert into public.recepciones_turno (entrega_id, sede_id) select id, sede_id from public.entregas_turno where sede_id = $1`, [s]));
    await como(db, u[`admin_sede_${s}`], (q) => q(
      `insert into public.inventario_movimientos (sede_id, elemento, tipo, cantidad) values ($1, 'CEPILLO', 'entrada', 10)`, [s]));
  }
  return { u, r };
}
