-- PROPUESTA, NO EJECUTADA. Revisar solicitudes de acceso "pendiente" antiguas (Fase E del pre-lanzamiento).
--
-- Quién la ejecuta: Gael, en el SQL Editor de Supabase, y solo después de:
--   1. definir el criterio (cuántos días sin aprobar hacen "antigua" una solicitud: parámetro `dias` abajo);
--   2. tener un respaldo reciente (docs/OPERACION.md);
--   3. revisar a mano la lista del PASO 2. Una solicitud antigua puede ser de alguien real que nadie aprobó.
--
-- Qué NO hace: no toca cuentas activas ni suspendidas, ni a nadie que haya dejado rastro en la plataforma
-- (notas, alertas, entregas, turnos, auditoría...). Borrar a alguien con rastro rompería la autoría de registros
-- que, por diseño, no se borran.
--
-- El borrado va sobre auth.users: la fila de public.perfiles cae en cascada (on delete cascade).
-- Borrar solo public.perfiles dejaría una cuenta de Auth huérfana que todavía puede iniciar sesión.

-- PASO 1. Comprobar que la lista de columnas que apuntan a auth.users es la que este script conoce.
-- Si aparece una columna que no está en el PASO 2, agrégala allí antes de seguir.
select c.conrelid::regclass as tabla, a.attname as columna
from pg_constraint c
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
order by 1, 2;
-- Esperado (migraciones 01–07): perfiles.id, notas.autor_id, alertas.atendida_por, entregas.quien_id,
-- pertenencias.registrado_por, pertenencias.devuelta_por, asistencias.registrado_por, actividades.registrado_por,
-- entregas_turno.firmado_por, recepciones_turno.recibido_por, sedes.suspendida_por.

-- PASO 2. Listar candidatas (solo lectura). Cambia 90 por el criterio que se decida.
with parametros as (select 90 as dias),
candidatas as (
  select p.id, p.nombre, p.email, p.created_at, u.email_confirmed_at, u.last_sign_in_at
  from public.perfiles p
  join auth.users u on u.id = p.id
  cross join parametros
  where p.estado = 'pendiente'
    and p.created_at < now() - make_interval(days => parametros.dias)
    and not exists (select 1 from public.notas x where x.autor_id = p.id)
    and not exists (select 1 from public.alertas x where x.atendida_por = p.id)
    and not exists (select 1 from public.entregas x where x.quien_id = p.id)
    and not exists (select 1 from public.pertenencias x where x.registrado_por = p.id or x.devuelta_por = p.id)
    and not exists (select 1 from public.asistencias x where x.registrado_por = p.id)
    and not exists (select 1 from public.actividades x where x.registrado_por = p.id)
    and not exists (select 1 from public.entregas_turno x where x.firmado_por = p.id)
    and not exists (select 1 from public.recepciones_turno x where x.recibido_por = p.id)
    and not exists (select 1 from public.sedes x where x.suspendida_por = p.id)
    -- auditoria no tiene llave foránea: se revisa aparte (como autor o como registro auditado)
    and not exists (select 1 from public.auditoria x where x.user_id = p.id
                    or (x.tabla = 'perfiles' and x.registro_id = p.id::text))
)
select * from candidatas order by created_at;

-- PASO 3. Borrar las candidatas revisadas. COMENTADO A PROPÓSITO.
-- Para ejecutarlo: copia los id aprobados del PASO 2 en la lista, quita los "--" de las líneas del bloque
-- y córrelo completo. La condición se repite para que un id copiado por error que ya no cumpla no se borre.
--
-- begin;
-- delete from auth.users u
-- using public.perfiles p
-- where p.id = u.id
--   and p.estado = 'pendiente'
--   and u.id in (
--     '00000000-0000-0000-0000-000000000000'  -- reemplazar por los id revisados
--   );
-- -- Revisa el número de filas borradas. Si coincide con la lista: commit; si no: rollback;
-- commit;
