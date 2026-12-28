-- PROPUESTA, NO EJECUTADA. ALTO RIESGO. Limpieza de los datos de demostración (OPERACION.md, paso 6).
--
-- Contexto: el piloto está en marcha desde 2026-09-28, así que puede haber datos reales mezclados con los
-- de demostración. Quién lo ejecuta: Gael, en el SQL Editor de Supabase, y SOLO después de:
--   1. confirmarlo con la Fundación;
--   2. tener un respaldo descargado y comprobado (docs/OPERACION.md, "Respaldos");
--   3. correr los PASOS 1 y 2 (solo lectura) y revisar el resultado con alguien del centro.
--
-- Identificación estricta: solo los residentes cuyo id está en la lista `demo` (r1…r4 según OPERACION.md)
-- y lo que cuelga de ellos por persona_id. Las notas generales (sin persona) y las actas de turno de la demo
-- NO se pueden distinguir de las reales con certeza: este script no las toca.
-- La tabla auditoria no se toca: el rastro de que existieron los datos de demostración se conserva.

-- ============================================================================================
-- PASO 1 (solo lectura). ¿Son de verdad datos de demostración? Revisa nombres y fechas.
-- ============================================================================================
with demo(id) as (values ('r1'), ('r2'), ('r3'), ('r4'))
select r.id, r.sede_id, r.nombres, r.apellidos, r.estado, r.created_at
from public.residentes r join demo using (id)
order by r.id;

with demo(id) as (values ('r1'), ('r2'), ('r3'), ('r4'))
select 'notas' as tabla, count(*) from public.notas where persona_id in (select id from demo)
union all select 'alertas', count(*) from public.alertas where persona_id in (select id from demo)
union all select 'asistencias', count(*) from public.asistencias where persona_id in (select id from demo)
union all select 'entregas', count(*) from public.entregas where persona_id in (select id from demo)
union all select 'pertenencias', count(*) from public.pertenencias where persona_id in (select id from demo)
union all select 'actividades con participación demo', count(*) from public.actividades
  where participacion ?| array['r1', 'r2', 'r3', 'r4'];

-- ============================================================================================
-- PASO 2 (solo lectura). ¿Borrar las notas demo rompería la cadena de integridad?
-- ============================================================================================
-- Cada nota guarda el hash de la anterior de su sede (prev_hash). verificar_cadena_notas(sede) recorre la
-- sede desde 'GENESIS'. Si se borra una nota demo y DESPUÉS de ella hay notas reales en la misma sede, la
-- primera nota real que quede apuntará a un hash que ya no existe y la verificación la marcará como ROTA
-- para siempre. Borrar notas solo es seguro si en esa sede no hay ninguna nota posterior que no sea demo.
-- Regla: borrar las notas demo de una sede es seguro si, después de la primera nota demo, no hay ninguna
-- nota que no sea demo. Entonces lo que queda es un tramo inicial intacto de la cadena.
with demo(id) as (values ('r1'), ('r2'), ('r3'), ('r4')),
n as (
  select sede_id, seq, coalesce(persona_id in (select id from demo), false) as es_demo
  from public.notas
),
d as (select sede_id, count(*) as notas_demo, min(seq) as primera_demo from n where es_demo group by sede_id)
select d.sede_id, d.notas_demo, d.primera_demo, x.no_demo_despues,
       case when x.no_demo_despues = 0 then 'SEGURO: no hay notas reales después de las demo'
            else 'NO BORRAR NOTAS: hay notas reales después de las demo' end as veredicto
from d
cross join lateral (
  select count(*) as no_demo_despues from n where n.sede_id = d.sede_id and not n.es_demo and n.seq > d.primera_demo
) x
order by d.sede_id;
-- Una sede que no aparece aquí no tiene notas demo.
-- Si alguna sede dice "NO BORRAR NOTAS": no corras el PASO 3 tal cual. Opción propuesta (decide la Fundación):
-- dejar las notas demo en la cadena y marcar a los residentes demo como egresados con el motivo
-- "Datos de demostración" (desde la app, Ficha -> Egreso), así no aparecen en listas ni informes de activos.

-- Antes del PASO 3, mira la verificación actual de cada sede (debe ser total = validas):
-- select s.id, v.* from public.sedes s, lateral public.verificar_cadena_notas(s.id) v;
-- (verificar_cadena_notas respeta RLS: en el SQL Editor corre como postgres y ve todas las notas.)

-- ============================================================================================
-- PASO 3. Borrado. COMENTADO A PROPÓSITO. Solo si el PASO 2 dice SEGURO en todas las sedes con notas demo.
-- ============================================================================================
-- Para ejecutarlo: quita los "--" del bloque completo y córrelo de una vez. Es un solo bloque `do`, que
-- decide solo: si una sede no es segura, si una cadena que estaba íntegra queda rota, o si algo falla,
-- se detiene con un error y NO queda nada borrado ni ningún disparador desactivado.
--
-- do $$
-- declare
--   demo text[] := array['r1', 'r2', 'r3', 'r4'];
--   s record; v record; antes jsonb := '{}'::jsonb;
-- begin
--   -- 1. Repetir el diagnóstico del PASO 2 dentro del bloque
--   if exists (
--     select 1 from public.notas d
--     where d.persona_id = any (demo)
--       and exists (select 1 from public.notas r where r.sede_id = d.sede_id and r.seq > d.seq
--                   and (r.persona_id is null or not r.persona_id = any (demo)))
--   ) then raise exception 'Hay notas reales después de notas demo: borrar rompería la cadena. No se borró nada.';
--   end if;
--   -- 2. Guardar qué sedes estaban íntegras antes
--   for s in select id from public.sedes loop
--     select * into v from public.verificar_cadena_notas(s.id);
--     antes := antes || jsonb_build_object(s.id, v.total = v.validas);
--   end loop;
--   -- 3. Borrar
--   alter table public.notas disable trigger notas_no_update_delete;
--   alter table public.entregas disable trigger entregas_no_update_delete;
--   alter table public.alertas disable trigger alertas_no_delete;   -- existe desde la migración 11; sin ella, quita esta línea y su pareja
--   delete from public.alertas where persona_id = any (demo);
--   delete from public.asistencias where persona_id = any (demo);
--   delete from public.entregas where persona_id = any (demo);
--   delete from public.pertenencias where persona_id = any (demo);
--   update public.actividades set participacion = participacion - demo where participacion ?| demo;
--   delete from public.notas where persona_id = any (demo);
--   delete from public.residentes where id = any (demo);
--   alter table public.notas enable trigger notas_no_update_delete;
--   alter table public.entregas enable trigger entregas_no_update_delete;
--   alter table public.alertas enable trigger alertas_no_delete;
--   -- 4. Ninguna sede que estaba íntegra puede quedar rota
--   for s in select id from public.sedes loop
--     select * into v from public.verificar_cadena_notas(s.id);
--     if (antes ->> s.id)::boolean and v.total <> v.validas then
--       raise exception 'La cadena de la sede % quedó rota (%/%). No se borró nada.', s.id, v.validas, v.total;
--     end if;
--   end loop;
--   raise notice 'Datos de demostración borrados; cadenas verificadas.';
-- end $$;
