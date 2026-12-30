-- PENDIENTE DE APLICAR. Escrita y probada el 30-dic-2026 solo en la base local de pruebas (tests/db).
-- No depende de la 09, la 10 ni la 11.
-- ORDEN: primero se publica la app (funciona con y sin esta migración) y después se aplica esta migración, sin
--   nadie dentro de la app; al terminar, todos recargan. Al revés, una app anterior o una sesión abierta mostraría
--   al SuperAdmin solo sus propias notas, sin ningún error.
-- VERIFICAR DESPUÉS DE APLICAR (no hay base de desarrollo: esto no se probó contra la API real):
--   como SuperAdmin, abrir panel, una ficha y el registro SDIS de un día y de un mes, y ver las filas en Auditoría;
--   como auxiliar, todo igual que antes; y que una llamada con `Prefer: tx=rollback` no entregue notas sin dejar fila.
-- 12 · Requisito 3: toda lectura de notas clínicas que haga el SuperAdmin queda registrada por el servidor.
-- Efecto:
--   1. El SuperAdmin ya no lee la tabla de notas directamente. Solo ve directo las notas que él mismo escribió
--      (hace falta para que guardar una nota le devuelva lo guardado).
--   2. Para leer las demás usa public.notas_super(sede, …), que entrega las notas y en la misma operación deja una
--      fila en auditoria: quién, cuándo, qué sede, qué filtro, cuántas notas y sus identificadores. Nunca el texto.
--      También deja la fila cuando la consulta no devuelve nada.
--   3. La acción 'leer_notas' no la puede escribir el navegador: solo la función.
--   4. verificar_cadena_notas deja de depender de leer la tabla: comprueba el permiso de sede y revisa la cadena
--      completa. No devuelve contenido (solo totales y el id de la primera nota rota).
-- La auditoría ya era inmutable para todos, también para el SuperAdmin y la clave de servicio (migración 03).
-- LÍMITES (por decidir con Gael):
--   a. Solo cubre `notas`. Alertas (traen el valor del signo), fichas, asistencia, entregas y pertenencias siguen
--      leyéndose directo; para la ficha existe el aviso 'ver_ficha', que escribe el navegador.
--   b. No cubre lecturas hechas fuera de la app: SQL Editor de Supabase o clave de servicio.
--   c. Tiempo real: al SuperAdmin ya no le llegan en vivo las notas de otras personas; las ve al recargar.
begin;

alter policy notas_select on public.notas
  using (private.puede_sede(sede_id)
         and (not (select private.tiene_rol('superadmin')) or autor_id = (select auth.uid())));

-- Notas de una sede, de la más nueva a la más vieja. p_antes_seq sirve para pedir la página siguiente.
create function public.notas_super(
  p_sede text, p_persona text default null, p_desde date default null, p_hasta date default null,
  p_antes_seq bigint default null, p_limite int default 1000
) returns setof public.notas
language plpgsql volatile security definer set search_path = '' as $$
declare
  lim int := least(greatest(coalesce(p_limite, 1000), 1), 1000);
  n public.notas; ids text[] := '{}'; total int := 0;
begin
  if not private.tiene_rol('superadmin') then
    raise exception 'Esta consulta es solo para el SuperAdmin' using errcode = '42501';
  end if;
  if p_sede is null or not exists (select 1 from public.sedes s where s.id = p_sede) then
    raise exception 'Sede no válida' using errcode = '23503';
  end if;
  if p_persona is not null and not private.persona_en_sede(p_persona, p_sede) then
    raise exception 'La persona mayor no pertenece a esta sede' using errcode = '23503';
  end if;

  for n in
    select x.* from public.notas x
    where x.sede_id = p_sede
      and (p_persona is null or x.persona_id = p_persona)
      and (p_desde is null or x.fecha >= p_desde)
      and (p_hasta is null or x.fecha <= p_hasta)
      and (p_antes_seq is null or x.seq < p_antes_seq)
    order by x.seq desc limit lim
  loop
    total := total + 1;
    if total <= 50 then ids := ids || n.id; end if;
    return next n;
  end loop;

  insert into public.auditoria (user_id, accion, tabla, registro_id, sede_id, detalle)
  values ((select auth.uid()), 'leer_notas', 'notas', case when total = 1 then ids[1] end, p_sede,
    jsonb_strip_nulls(jsonb_build_object('persona_id', p_persona, 'desde', p_desde, 'hasta', p_hasta,
      'antes_seq', p_antes_seq, 'cantidad', total, 'notas', case when total between 1 and 50 then to_jsonb(ids) end)));
  return;
end $$;
revoke execute on function public.notas_super(text, text, date, date, bigint, int) from public, anon;
grant execute on function public.notas_super(text, text, date, date, bigint, int) to authenticated;

create or replace function public.verificar_cadena_notas(p_sede text)
returns table (total int, validas int, primera_rota text)
language plpgsql stable security definer set search_path = '' as $$
declare r public.notas; prev text := 'GENESIS'; n int := 0; ok int := 0; rota text;
begin
  if not private.puede_sede(p_sede) then
    return query select 0, 0, null::text;
    return;
  end if;
  for r in select * from public.notas where sede_id = p_sede order by seq loop
    n := n + 1;
    if r.prev_hash is not distinct from prev and r.hash = private.hash_nota(r) then
      ok := ok + 1;
    elsif rota is null then
      rota := r.id;
    end if;
    prev := r.hash;
  end loop;
  return query select n, ok, rota;
end $$;
revoke execute on function public.verificar_cadena_notas(text) from public, anon;
grant execute on function public.verificar_cadena_notas(text) to authenticated;

commit;
