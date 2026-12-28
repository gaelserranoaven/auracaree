-- PENDIENTE DE APLICAR. Escrita y probada el 27-dic-2026 solo en la base local de pruebas (tests/db).
-- No depende de la 09 ni de la 10: puede aplicarse antes o después de ellas.
-- 11 · Requisito 4: los registros clínicos no se vacían ni se borran, y un error se corrige con una nota aclaratoria.
-- Efecto:
--   1. Entregas, actas de turno y recibos de turno ya no se pueden vaciar (TRUNCATE), tampoco con la clave de
--      servicio. Editar y borrar ya estaba bloqueado.
--   2. Las alertas clínicas no se borran ni se vacían. Siguen pudiendo pasar de activa a atendida.
--   3. Nota aclaratoria: una nota nueva puede apuntar a la que corrige (columna aclara_a). La original no se toca.
--      La aclaratoria debe ser de la misma sede y de la misma persona mayor, y el puntero queda dentro del sello.
-- SELLOS: el sello de las notas que ya existen NO cambia. El puntero se agrega al final del texto que se sella y
--   concat_ws omite los valores nulos, así que una nota sin aclara_a da exactamente el mismo sello que antes.
--   No cambiar `n.aclara_a` por `coalesce(n.aclara_a, '')`: eso sí cambiaría todos los sellos.
-- NO INCLUYE (queda por decidir): dejar registro de cada intento rechazado de editar o borrar. Un disparador que
--   rechaza el cambio deshace también lo que él escriba, así que hace falta una vía externa a la transacción.
-- Limpieza de la demo: supabase/scripts/limpiar_demo.sql ya desactiva y reactiva el disparador nuevo de alertas.
begin;

-- ============ 1. Vaciado bloqueado en lo que ya era inmutable ============
create trigger entregas_no_truncate before truncate on public.entregas
  for each statement execute function private.inmutable();
create trigger entregas_turno_no_truncate before truncate on public.entregas_turno
  for each statement execute function private.inmutable();
create trigger recepciones_turno_no_truncate before truncate on public.recepciones_turno
  for each statement execute function private.inmutable();

-- ============ 2. Las alertas no se borran ============
create trigger alertas_no_delete before delete on public.alertas
  for each row execute function private.inmutable();
create trigger alertas_no_truncate before truncate on public.alertas
  for each statement execute function private.inmutable();

-- ============ 3. Nota aclaratoria ============
alter table public.notas add column aclara_a text references public.notas(id);
create index notas_aclara_a_idx on public.notas (aclara_a) where aclara_a is not null;

create or replace function private.hash_nota(n public.notas) returns text
language sql stable set search_path = '' as $$
  select encode(extensions.digest(convert_to(concat_ws('|',
    n.prev_hash, n.id, n.sede_id, n.seq::text, coalesce(n.persona_id,''), n.tipo,
    to_char(n.fecha,'YYYY-MM-DD'), coalesce(n.hora,''), coalesce(n.descripcion,''),
    n.signos::text, coalesce(n.autor_id::text,''),
    to_char(n.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),
    n.aclara_a
  ), 'UTF8'), 'sha256'), 'hex')
$$;

-- Igual que la versión de la migración 06, más la validación de aclara_a.
create or replace function private.notas_antes_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.perfiles; prev text; loc timestamp := (now() at time zone 'America/Bogota');
begin
  select * into p from public.perfiles where id = (select auth.uid()) and estado = 'activo';
  if p.id is null then raise exception 'Sesión no válida o cuenta inactiva' using errcode = '42501'; end if;

  perform private.validar_signos(coalesce(new.signos, '{}'::jsonb));
  if new.persona_id is not null and not private.persona_en_sede(new.persona_id, new.sede_id) then
    raise exception 'La persona mayor no pertenece a esta sede' using errcode = '23503';
  end if;
  if new.persona_id is not null and exists (select 1 from public.residentes where id = new.persona_id and estado <> 'activo') then
    raise exception 'La persona mayor está egresada' using errcode = '23514';
  end if;
  new.aclara_a := nullif(trim(new.aclara_a), '');
  if new.aclara_a is not null and not exists (
    select 1 from public.notas o
    where o.id = new.aclara_a and o.sede_id = new.sede_id and o.persona_id is not distinct from new.persona_id
  ) then
    raise exception 'La nota que se aclara no existe o es de otra sede o de otra persona' using errcode = '23503';
  end if;

  perform pg_advisory_xact_lock(hashtext('notas:' || new.sede_id));
  select coalesce(max(seq), 0) + 1 into new.seq from public.notas where sede_id = new.sede_id;
  select n.hash into prev from public.notas n where n.sede_id = new.sede_id and n.seq = new.seq - 1;

  new.id := gen_random_uuid()::text;
  new.autor_id := p.id;
  new.autor := p.nombre || ' (' || private.rol_label(p.rol_id) || ')';
  new.cargo := private.rol_label(p.rol_id);
  new.created_at := clock_timestamp();
  new.fecha := loc::date;
  new.hora := to_char(loc, 'HH24:MI');
  new.jornada := private.jornada_o_reloj(new.jornada);
  new.vigente := true;
  new.e2ee := false;
  new.descripcion_cifrada := null;
  new.signos := coalesce(new.signos, '{}'::jsonb);
  new.prev_hash := coalesce(prev, 'GENESIS');
  new.hash := private.hash_nota(new);
  return new;
end $$;

commit;
