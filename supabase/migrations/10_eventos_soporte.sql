-- PENDIENTE DE APLICAR. Escrita y probada el 27-dic-2026 solo en la base local de pruebas (tests/db).
-- (La 09 existe, está pendiente y se guarda fuera del repositorio hasta aplicarla. Esta no depende de ella.)
-- 10 · Eventos para Aura Soporte: la bandeja donde AuraCare deja lo que el equipo de soporte debe saber.
-- Efecto:
--   1. Tabla eventos_soporte con el formato de evento común de Aura (ecosistema, componente, severidad, código,
--      mensaje, detalle técnico, destinatario, huella para agrupar repetidos, estado).
--   2. Los eventos los escribe el servidor (private.registrar_evento). El navegador no puede crear, cambiar ni
--      borrar eventos.
--   3. Un evento no se edita ni se borra. Solo cambia su estado: abierto -> reconocido -> resuelto.
--   4. En la app solo los lee el SuperAdmin.
-- POR DECIDIR antes de aplicarla (Gael):
--   a. Cómo se conecta Aura Soporte. NO debe usar la clave de servicio (service_role), que abre todas las tablas
--      clínicas: lo propuesto es un rol propio o una Edge Function con permiso solo sobre esta tabla (leer y avanzar
--      el estado). Esta migración todavía no crea ese acceso.
--      Queda para después: primero hay que verificar cómo se conecta Aura Soporte (27-dic-2026).
--   b. `severidad`: cuatro niveles; falta decidir si se usa 'error'.
-- DECIDIDO (27-dic-2026): `componente` usa los tres definidos para Aura (automatización, web, seguridad) más
--   'aplicacion' y 'datos' (nota que no se guarda, respaldo fallido).
-- Los datos de una automatización (flujo, nodo, ejecución, reintento, error original) van dentro de `detalle`.
-- LÍMITE: un disparador que rechaza un cambio deshace también lo que él escriba, así que registrar_evento no sirve
--   tal cual para "intento de editar una nota". Esa vía se define con el requisito 4.
-- REGLA: nunca datos clínicos ni personales en mensaje o detalle (nombres, documentos, diagnósticos, texto de notas).
--        Se guardan identificadores (sede, id del registro, id del usuario) y datos técnicos.
-- Esta migración solo crea la bandeja. Quién escribe cada evento (intento de editar una nota, sede suspendida,
-- respaldo fallido…) llega con las migraciones de cada requisito.
begin;

create table public.eventos_soporte (
  id bigint generated always as identity primary key,
  ecosistema text not null default 'auracare' check (ecosistema = 'auracare'),
  componente text not null check (componente in ('aplicacion', 'datos', 'seguridad', 'web', 'automatizacion')),
  severidad text not null check (severidad in ('informacion', 'advertencia', 'error', 'critico')),
  codigo text not null check (codigo ~ '^[A-Z][A-Z0-9_]{2,59}$'),
  mensaje text not null check (char_length(trim(mensaje)) between 3 and 200),
  detalle jsonb not null default '{}'::jsonb check (jsonb_typeof(detalle) = 'object' and char_length(detalle::text) <= 8000),
  destinatario text not null default 'equipo' check (destinatario in ('equipo', 'cliente')),
  huella text not null check (char_length(huella) between 3 and 120),   -- mismo problema = misma huella
  estado text not null default 'abierto' check (estado in ('abierto', 'reconocido', 'resuelto')),
  estado_en timestamptz,
  sede_id text references public.sedes(id),
  user_id uuid,                                                        -- quién lo provocó, si hubo sesión
  correlacion text check (correlacion is null or char_length(correlacion) <= 120),
  que_hacer text check (que_hacer is null or char_length(que_hacer) <= 300),
  ocurrido_en timestamptz not null default now()
);
create index eventos_soporte_pendientes_idx on public.eventos_soporte (estado, severidad, ocurrido_en desc);
create index eventos_soporte_huella_idx on public.eventos_soporte (huella, ocurrido_en desc);
create index eventos_soporte_sede_idx on public.eventos_soporte (sede_id);

-- La hora, el estado inicial y la huella los pone el servidor, también cuando escribe Aura Soporte.
create or replace function private.eventos_antes_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.ocurrido_en := clock_timestamp();
  new.estado := 'abierto';
  new.estado_en := null;
  new.mensaje := trim(new.mensaje);
  new.huella := coalesce(nullif(trim(new.huella), ''), new.codigo || ':' || coalesce(new.sede_id, 'global'));
  return new;
end $$;
create trigger eventos_soporte_before_insert before insert on public.eventos_soporte
  for each row execute function private.eventos_antes_insert();

create or replace function private.eventos_antes_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'estado' - 'estado_en') is distinct from (to_jsonb(old) - 'estado' - 'estado_en') then
    raise exception 'Un evento no se edita: solo cambia su estado' using errcode = '42501';
  end if;
  if new.estado is distinct from old.estado then
    if old.estado = 'resuelto' or (old.estado = 'reconocido' and new.estado = 'abierto') then
      raise exception 'El estado de un evento solo avanza: abierto, reconocido, resuelto' using errcode = '23514';
    end if;
    new.estado_en := now();
  else
    new.estado_en := old.estado_en;
  end if;
  return new;
end $$;
create trigger eventos_soporte_before_update before update on public.eventos_soporte
  for each row execute function private.eventos_antes_update();
create trigger eventos_soporte_no_delete before delete on public.eventos_soporte
  for each row execute function private.inmutable();
create trigger eventos_soporte_no_truncate before truncate on public.eventos_soporte
  for each statement execute function private.inmutable();

-- Única vía del servidor para dejar un evento. Devuelve su id.
create or replace function private.registrar_evento(
  p_componente text, p_severidad text, p_codigo text, p_mensaje text,
  p_detalle jsonb default '{}'::jsonb, p_sede text default null, p_destinatario text default 'equipo',
  p_huella text default null, p_correlacion text default null, p_que_hacer text default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into public.eventos_soporte (componente, severidad, codigo, mensaje, detalle, sede_id, destinatario, huella, correlacion, que_hacer, user_id)
  values (p_componente, p_severidad, p_codigo, p_mensaje, coalesce(p_detalle, '{}'::jsonb), p_sede, p_destinatario, p_huella, p_correlacion, p_que_hacer, (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

alter table public.eventos_soporte enable row level security;
revoke all on public.eventos_soporte from anon, authenticated;
grant select on public.eventos_soporte to authenticated;
create policy eventos_soporte_select on public.eventos_soporte for select to authenticated
  using (private.tiene_rol('superadmin'));

-- Ojo en migraciones futuras: no repetir el "grant execute on all functions in schema private to authenticated"
-- sin volver a quitarle esta función al navegador.
revoke execute on all functions in schema private from public, anon;
revoke execute on function private.registrar_evento(text, text, text, text, jsonb, text, text, text, text, text) from authenticated;
commit;
