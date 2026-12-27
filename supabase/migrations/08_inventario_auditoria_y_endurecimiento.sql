-- NO APLICADA TODAVÍA. Orden: primero publicar la app (funciona con y sin esta migración), después aplicar este archivo.
-- 08 · Inventario con existencias, auditoría legible, profesional a cargo y endurecimiento de permisos.
-- Efecto:
--   1. La clave temporal y el segundo factor (si la persona lo activó) los exige la base, no solo la pantalla.
--   2. El nombre que firma las notas solo lo cambia un SuperAdmin.
--   3. Auditoría: guarda quién, sobre qué y el valor de antes y de después. El navegador solo puede anotar lecturas e
--      impresiones de una lista cerrada; la fecha y el autor los pone el servidor.
--   4. Rangos clínicos validados en el servidor (forma, orden y quién puede cambiarlos).
--   5. Asistencia: 'asistio' / 'no_asistio' (se conservan 'firma' / 'no_firma' de los registros anteriores).
--   6. Actividades: profesional a cargo elegido del equipo de la sede; fecha y autor del servidor; edición solo el mismo día.
--   7. Inventario por sede: movimientos inmutables, existencias calculadas por el servidor y descuento automático al
--      entregar dotación. Un elemento se controla desde que se registra su primera existencia: antes de eso, las entregas
--      siguen como hasta hoy.
--   8. Índices para las claves foráneas y permisos sobrantes de recepciones_turno.
begin;

-- ============ 1. Acceso: clave temporal y segundo factor ============
create or replace function private.acceso_completo() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles p where p.id = (select auth.uid()) and p.estado = 'activo' and not p.debe_cambiar_clave)
     and (coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
          or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified'))
$$;

create or replace function private.rol() returns text
language sql stable security definer set search_path = '' as $$
  select p.rol_id from public.perfiles p
  where p.id = (select auth.uid()) and p.estado = 'activo' and private.acceso_completo()
$$;

create or replace function private.puede_sede(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles p
    where p.id = (select auth.uid()) and p.estado = 'activo' and private.acceso_completo()
      and (p.rol_id = 'superadmin'
           or (p.sede_id = s and exists (select 1 from public.sedes x where x.id = s and x.activa)))
  )
$$;

-- ============ 2. El nombre es la firma: solo lo cambia un SuperAdmin ============
create or replace function private.guardar_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare es_admin boolean := coalesce(private.rol() = 'superadmin', false);
begin
  if (select auth.uid()) is not null and not es_admin and (
       new.id <> old.id or new.email <> old.email or new.rol_id <> old.rol_id
       or new.sede_id is distinct from old.sede_id
       or new.jornada_permitida <> old.jornada_permitida or new.estado <> old.estado) then
    raise exception 'Solo un SuperAdmin puede modificar rol, sede, jornada o estado' using errcode = '42501';
  end if;
  if (select auth.uid()) is not null and not es_admin and new.nombre is distinct from old.nombre then
    raise exception 'Tu nombre firma las notas: solo un SuperAdmin puede cambiarlo' using errcode = '42501';
  end if;
  if (select auth.uid()) is not null and not es_admin and new.debe_cambiar_clave and not old.debe_cambiar_clave then
    raise exception 'Solo un SuperAdmin puede exigir cambio de clave' using errcode = '42501';
  end if;
  if old.rol_id = 'superadmin' and old.estado = 'activo'
     and (new.rol_id <> 'superadmin' or new.estado <> 'activo')
     and not exists (select 1 from public.perfiles where rol_id = 'superadmin' and estado = 'activo' and id <> old.id) then
    raise exception 'Debe existir al menos un SuperAdmin activo' using errcode = '23514';
  end if;
  return new;
end $$;

-- ============ 3. Auditoría legible ============
alter table public.auditoria add column actor text, add column objeto text;

-- SECURITY INVOKER a propósito: current_user distingue lo que escribe el navegador ('authenticated') de lo que
-- escriben los disparadores del servidor (dueño de la función).
create or replace function private.auditoria_antes_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.accion not in ('ver_ficha', 'imprimir_sdis', 'imprimir_sdis_mes', 'imprimir_asistencia',
                          'imprimir_dotacion', 'imprimir_pertenencias', 'imprimir_inventario') then
      raise exception 'Acción de auditoría no permitida' using errcode = '42501';
    end if;
    new.detalle := '{}'::jsonb;
    new.objeto := null;
    new.registro_id := left(new.registro_id, 64);
    new.tabla := case when new.accion = 'ver_ficha' then 'residentes' end;
  end if;
  new.user_id := (select auth.uid());
  new.actor := private.nombre_de((select auth.uid()));
  new.created_at := now();
  return new;
end $$;

create or replace function private.nombre_de(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.nombre from public.perfiles p where p.id = uid and p.id = (select auth.uid())
$$;
create trigger auditoria_before_insert before insert on public.auditoria
  for each row execute function private.auditoria_antes_insert();

alter policy auditoria_insert on public.auditoria
  with check (user_id = (select auth.uid()) and private.rol() is not null and private.puede_sede(sede_id));

-- detalle: {cambios:{campo:[antes, después]}, campos:[…], datos:{…}, persona_id}. Los valores solo se guardan para los
-- campos de esta lista. De lo clínico y lo personal (diagnóstico, documento, rangos, motivos, contenidos) queda el
-- nombre del campo, nunca el valor.
create or replace function private.auditar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  j_new jsonb := to_jsonb(new); j_old jsonb; det jsonb; rid text; sid text; obj text; con_valor text[];
  ruido text[] := array['signos','hist','participacion','actualizado_en','registrado_por','suspendida_en','suspendida_por','devuelta_por','created_at'];
begin
  con_valor := case tg_table_name
    when 'perfiles' then array['nombre','email','rol_id','sede_id','jornada_permitida','estado','debe_cambiar_clave']
    when 'sedes' then array['nombre','cupos','activa','motivo_suspension']
    when 'config_sedes' then array['glu','dolor']
    when 'rangos_clinicos' then array['v_min','v_max','c_min','c_max']
    when 'elementos_dotacion' then array['nombre','regla','lim_persona_mes','lim_unidad_mes','en_dotacion']
    when 'residentes' then array['estado','sede_id']
    when 'asistencias' then array['estado']
    when 'actividades' then array['nombre','linea','profesional']
    when 'pertenencias' then array['estado']
    when 'entregas' then array['elemento','cantidad']
    when 'inventario' then array['elemento','minimo']
    when 'inventario_movimientos' then array['elemento','tipo','cantidad','saldo']
    else array[]::text[] end;
  rid := coalesce(j_new ->> 'id', j_new ->> 'sede_id', j_new ->> 'parametro', j_new ->> 'key');
  sid := coalesce(j_new ->> 'sede_id', case when tg_table_name = 'sedes' then j_new ->> 'id' end);
  obj := case tg_table_name
    when 'perfiles' then j_new ->> 'nombre' when 'sedes' then j_new ->> 'nombre' when 'actividades' then j_new ->> 'nombre'
    when 'elementos_dotacion' then j_new ->> 'nombre' when 'rangos_clinicos' then j_new ->> 'lbl' end;
  if tg_table_name in ('entregas','inventario','inventario_movimientos') then
    select e.nombre into obj from public.elementos_dotacion e where e.key = j_new ->> 'elemento';
  end if;

  if tg_op = 'UPDATE' then
    j_old := to_jsonb(old);
    select jsonb_strip_nulls(jsonb_build_object(
        'cambios', jsonb_object_agg(key, jsonb_build_array(j_old -> key, value)) filter (where key = any(con_valor)),
        'campos', jsonb_agg(key) filter (where not key = any(con_valor)))) into det
      from jsonb_each(j_new) where j_old -> key is distinct from value and not key = any(ruido);
    -- strip_nulls no toca los null dentro de arreglos: [null, "x"] se conserva
    if det is null or det = '{}'::jsonb then return null; end if;
  else
    select jsonb_build_object('datos', coalesce(jsonb_object_agg(key, value) filter (where value <> 'null'::jsonb), '{}'::jsonb)) into det
      from jsonb_each(j_new) where key = any(con_valor);
  end if;
  if j_new ->> 'persona_id' is not null then det := det || jsonb_build_object('persona_id', j_new -> 'persona_id'); end if;

  insert into public.auditoria (user_id, accion, tabla, registro_id, sede_id, objeto, detalle)
  values ((select auth.uid()), lower(tg_op), tg_table_name, rid, sid, obj, det);
  return null;
end $$;

create trigger audit_asistencias after update on public.asistencias for each row execute function private.auditar();
create trigger audit_actividades after insert or update on public.actividades for each row execute function private.auditar();
create trigger audit_entregas after insert on public.entregas for each row execute function private.auditar();
create trigger audit_pertenencias after insert or update on public.pertenencias for each row execute function private.auditar();

-- ============ 4. Rangos clínicos y notas ============
alter table public.rangos_clinicos add constraint rangos_orden_ck check (c_min <= v_min and v_min <= v_max and v_max <= c_max) not valid;
alter table public.notas add constraint notas_desc_max check (char_length(descripcion) <= 4000) not valid;

create or replace function private.residentes_rangos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; o jsonb; c text; v jsonb; r public.rangos_clinicos; a numeric; b numeric; d numeric; e numeric;
begin
  if tg_op = 'UPDATE' and new.rangos is not distinct from old.rangos then return new; end if;
  if coalesce(new.rangos, '{}'::jsonb) = '{}'::jsonb and tg_op = 'INSERT' then new.rangos := '{}'::jsonb; return new; end if;
  if (select auth.uid()) is not null and not private.tiene_rol('superadmin','admin_sede','medico') then
    raise exception 'Los rangos clínicos los cambia el médico o un administrador de sede' using errcode = '42501';
  end if;
  if new.rangos is null or jsonb_typeof(new.rangos) <> 'object' then
    raise exception 'Rangos clínicos no válidos' using errcode = '22023';
  end if;
  for k, o in select key, value from jsonb_each(new.rangos) loop
    select * into r from public.rangos_clinicos where parametro = k;
    if not found or jsonb_typeof(o) <> 'object' then raise exception 'Rango no válido: %', k using errcode = '22023'; end if;
    for c, v in select key, value from jsonb_each(o) loop
      if c not in ('v_min','v_max','c_min','c_max') or jsonb_typeof(v) <> 'number' then
        raise exception 'Rango no válido en %', r.lbl using errcode = '22023';
      end if;
    end loop;
    a := coalesce((o ->> 'c_min')::numeric, r.c_min); b := coalesce((o ->> 'v_min')::numeric, r.v_min);
    d := coalesce((o ->> 'v_max')::numeric, r.v_max); e := coalesce((o ->> 'c_max')::numeric, r.c_max);
    if not (a <= b and b <= d and d <= e) then
      raise exception 'Los rangos de % deben ir de menor a mayor', r.lbl using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
create trigger residentes_rangos before insert or update on public.residentes
  for each row execute function private.residentes_rangos();

-- ============ 5. Asistencia ============
alter table public.asistencias add constraint asistencias_estado_ck
  check (estado in ('asistio','no_asistio','firma','no_firma')) not valid;
alter table public.asistencias add constraint asistencias_motivo_ck check (char_length(motivo) <= 200) not valid;

-- ============ 6. Actividades y profesional a cargo ============
alter table public.actividades add column profesional_id uuid references auth.users(id);
revoke update on public.actividades from authenticated;
grant update (nombre, linea, participacion) on public.actividades to authenticated;

create or replace function private.equipo_de(p_sede text) returns table (id uuid, nombre text, rol_id text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nombre, p.rol_id from public.perfiles p
  where private.puede_sede(p_sede) and p.sede_id = p_sede and p.estado = 'activo'
    and p.rol_id in ('profesional','medico','auxiliar','admin_turno','admin_sede')
  order by p.nombre
$$;
-- Nombre y rol de quienes trabajan en la sede. Sin correo: perfiles sigue cerrada para los demás roles.
create or replace function public.equipo_sede(p_sede text) returns table (id uuid, nombre text, rol_id text)
language sql stable security invoker set search_path = '' as $$ select * from private.equipo_de(p_sede) $$;
revoke execute on function public.equipo_sede(text) from public, anon;
grant execute on function public.equipo_sede(text) to authenticated;

create or replace function private.actividades_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare hoy date := (now() at time zone 'America/Bogota')::date;
begin
  if tg_op = 'INSERT' then
    new.id := gen_random_uuid()::text;
    new.fecha := hoy;
    new.registrado_por := (select auth.uid());
    new.created_at := now();
    if new.profesional_id is not null then
      select e.nombre into new.profesional from private.equipo_de(new.sede_id) e where e.id = new.profesional_id;
      if not found then raise exception 'El profesional elegido no está activo en esta sede' using errcode = '23503'; end if;
    end if;
  elsif old.fecha <> hoy then
    raise exception 'No se puede modificar una actividad de días anteriores' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger actividades_before before insert or update on public.actividades
  for each row execute function private.actividades_antes();

-- ============ 7. Inventario ============
-- en_dotacion = false: insumos de la sede (guantes, pañales…) que se controlan pero no aparecen en la Sección 1.
alter table public.elementos_dotacion add column en_dotacion boolean not null default true;
alter table public.elementos_dotacion add constraint elementos_datos_ck
  check (key ~ '^[A-Z0-9_]{2,40}$' and char_length(trim(nombre)) between 3 and 120 and char_length(regla) <= 300) not valid;
grant insert on public.elementos_dotacion to authenticated;
create policy elementos_insert on public.elementos_dotacion for insert to authenticated
  with check (private.tiene_rol('superadmin','admin_sede'));
create trigger audit_elementos_insert after insert on public.elementos_dotacion for each row execute function private.auditar();

create table public.inventario (
  id text primary key,                                  -- sede|elemento
  sede_id text not null references public.sedes(id),
  elemento text not null references public.elementos_dotacion(key),
  existencias int not null default 0 check (existencias >= 0),
  minimo int not null default 5 check (minimo between 0 and 100000),
  actualizado_en timestamptz not null default now(),
  unique (sede_id, elemento)
);
create table public.inventario_movimientos (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references public.sedes(id),
  elemento text not null references public.elementos_dotacion(key),
  tipo text not null check (tipo in ('entrada','salida','baja','conteo','entrega')),
  cantidad int not null check (cantidad between 0 and 100000),  -- en 'conteo' es lo que hay físicamente
  saldo int not null check (saldo >= 0),
  motivo text check (motivo is null or char_length(motivo) <= 300),
  entrega_id text references public.entregas(id),
  quien_id uuid not null references auth.users(id),
  quien text not null,
  fecha date not null,
  created_at timestamptz not null default now()
);
create index inventario_mov_sede_idx on public.inventario_movimientos (sede_id, created_at desc);

create or replace function private.inventario_mov_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.perfiles; actual int; nom text;
begin
  select * into p from public.perfiles where id = (select auth.uid()) and estado = 'activo';
  if p.id is null then raise exception 'Sesión no válida o cuenta inactiva' using errcode = '42501'; end if;
  select nombre into nom from public.elementos_dotacion where key = new.elemento;
  if nom is null then raise exception 'Elemento desconocido' using errcode = '22023'; end if;
  if new.cantidad is null or new.cantidad < 0 or (new.tipo <> 'conteo' and new.cantidad = 0) then
    raise exception 'La cantidad debe ser mayor que cero' using errcode = '22003';
  end if;
  new.motivo := nullif(trim(coalesce(new.motivo, '')), '');

  perform pg_advisory_xact_lock(hashtext('inventario:' || new.sede_id));
  select existencias into actual from public.inventario where sede_id = new.sede_id and elemento = new.elemento;
  if new.tipo in ('salida','baja') and coalesce(char_length(new.motivo), 0) < 3 then
    raise exception 'Escribe el motivo' using errcode = '23514';
  end if;
  if new.tipo = 'conteo' and actual is not null and actual <> new.cantidad and coalesce(char_length(new.motivo), 0) < 3 then
    raise exception 'El conteo no coincide con lo registrado (%): explica la diferencia', actual using errcode = '23514';
  end if;
  new.saldo := case new.tipo when 'entrada' then coalesce(actual, 0) + new.cantidad
                             when 'conteo' then new.cantidad
                             else coalesce(actual, 0) - new.cantidad end;
  if new.saldo < 0 then
    raise exception 'No hay existencias suficientes de "%": quedan %', nom, coalesce(actual, 0) using errcode = '23514';
  end if;

  insert into public.inventario (id, sede_id, elemento, existencias)
  values (new.sede_id || '|' || new.elemento, new.sede_id, new.elemento, new.saldo)
  on conflict (sede_id, elemento) do update set existencias = excluded.existencias, actualizado_en = now();
  new.id := gen_random_uuid()::text;
  new.quien_id := p.id; new.quien := p.nombre;
  new.fecha := (now() at time zone 'America/Bogota')::date;
  new.created_at := clock_timestamp();
  return new;
end $$;
create trigger inventario_mov_before_insert before insert on public.inventario_movimientos
  for each row execute function private.inventario_mov_antes();
create trigger inventario_mov_no_update_delete before update or delete on public.inventario_movimientos
  for each row execute function private.inmutable();
create trigger inventario_mov_no_truncate before truncate on public.inventario_movimientos
  for each statement execute function private.inmutable();
create trigger audit_inventario_mov after insert on public.inventario_movimientos
  for each row when (new.tipo <> 'entrega') execute function private.auditar();  -- la entrega ya queda auditada
create trigger audit_inventario_minimo after update on public.inventario
  for each row when (old.minimo is distinct from new.minimo) execute function private.auditar();

-- Cada entrega de dotación descuenta existencias en la misma transacción: si no alcanza, la entrega no se guarda.
create or replace function private.entregas_descontar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.inventario where sede_id = new.sede_id and elemento = new.elemento) then
    insert into public.inventario_movimientos (sede_id, elemento, tipo, cantidad, entrega_id)
    values (new.sede_id, new.elemento, 'entrega', new.cantidad, new.id);
  end if;
  return null;
end $$;
create trigger entregas_descontar after insert on public.entregas
  for each row execute function private.entregas_descontar();

alter table public.inventario enable row level security;
alter table public.inventario_movimientos enable row level security;
revoke all on public.inventario, public.inventario_movimientos from anon, authenticated;
grant select on public.inventario, public.inventario_movimientos to authenticated;
grant insert (sede_id, elemento, tipo, cantidad, motivo) on public.inventario_movimientos to authenticated;
grant update (minimo) on public.inventario to authenticated;
create policy inventario_select on public.inventario for select to authenticated
  using (private.puede_sede(sede_id) and private.tiene_rol('superadmin','admin_sede'));
create policy inventario_update on public.inventario for update to authenticated
  using (private.puede_sede(sede_id) and private.tiene_rol('superadmin','admin_sede'))
  with check (private.puede_sede(sede_id) and private.tiene_rol('superadmin','admin_sede'));
create policy inventario_mov_select on public.inventario_movimientos for select to authenticated
  using (private.puede_sede(sede_id) and private.tiene_rol('superadmin','admin_sede'));
create policy inventario_mov_insert on public.inventario_movimientos for insert to authenticated
  with check (private.puede_sede(sede_id) and private.tiene_rol('superadmin','admin_sede') and tipo <> 'entrega');
alter publication supabase_realtime add table public.inventario, public.inventario_movimientos;

-- ============ 8. Permisos sobrantes e índices ============
revoke all on public.recepciones_turno from anon, authenticated;
grant select, insert on public.recepciones_turno to authenticated;

-- Un índice por cada clave foránea que no lo tenga
do $$
declare f record;
begin
  for f in
    select c.conrelid::regclass as tabla, t.relname, a.attname
    from pg_constraint c join pg_class t on t.oid = c.conrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index if not exists %I on %s (%I)', f.relname || '_' || f.attname || '_fk_idx', f.tabla, f.attname);
  end loop;
end $$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
commit;
