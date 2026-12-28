-- APLICADA el 17-sep-2026 en el proyecto `auracare` (ohzptabssphpclcadvrj).
-- Recuperada el 27-dic-2026 del historial de migraciones de Supabase (`esquema_inicial` y `rls_y_rpc_login`), para
-- que la base se pueda reconstruir solo con este repositorio (base de desarrollo y pruebas de tests/db).
-- NO volver a ejecutarla en el proyecto: las tablas ya existen.
-- No se copian aquí los datos de demostración (`seed_datos_demo`) ni las cuatro funciones del ingreso anterior
-- (login_usuario, listar_usuarios, crear_usuario, actualizar_usuario), que la migración 05 eliminó.
create extension if not exists pgcrypto;

create table sedes (
  id text primary key,
  nombre text not null,
  cupos int not null default 0,
  created_at timestamptz not null default now()
);

-- Ingreso anterior, con claves propias. La migración 05 elimina esta tabla.
create table usuarios (
  id text primary key default gen_random_uuid()::text,
  nombre text not null,
  email text not null unique,
  clave_hash text not null,
  rol_id text not null,
  sede_id text references sedes(id),
  jornada_permitida text not null default 'ambos',
  estado text not null default 'activo',
  created_at timestamptz not null default now()
);

create table residentes (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  nombres text not null,
  apellidos text not null,
  doc text,
  edad int,
  dx text,
  signos jsonb not null default '{}',
  hist jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table notas (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  persona_id text references residentes(id),
  tipo text not null,
  jornada text,
  fecha date not null default current_date,
  hora text,
  descripcion text,
  descripcion_cifrada jsonb,
  signos jsonb not null default '{}',
  autor text,
  cargo text,
  vigente boolean not null default true,
  e2ee boolean not null default false,
  hash text,
  prev_hash text,
  created_at timestamptz not null default now()
);

create table alertas (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  persona_id text references residentes(id),
  parametro text not null,
  valor numeric,
  sev text not null,
  estado text not null default 'activa',
  hora text,
  created_at timestamptz not null default now()
);

create table asistencias (
  id text primary key,
  sede_id text not null references sedes(id),
  persona_id text not null references residentes(id),
  fecha date not null default current_date,
  estado text not null,
  motivo text,
  created_at timestamptz not null default now(),
  unique (sede_id, persona_id, fecha)
);

create table actividades (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  fecha date not null default current_date,
  nombre text not null,
  linea text,
  profesional text,
  participacion jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table entregas (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  persona_id text references residentes(id),
  elemento text not null,
  cantidad int not null default 1,
  fecha date not null default current_date,
  quien text,
  obs text,
  created_at timestamptz not null default now()
);

create table pertenencias (
  id text primary key default gen_random_uuid()::text,
  sede_id text not null references sedes(id),
  persona_id text references residentes(id),
  ayudas text,
  prendas text,
  lenceria text,
  otros text,
  obs text,
  fecha_recibo date not null default current_date,
  estado text not null default 'en_custodia',
  fecha_dev date,
  created_at timestamptz not null default now()
);

create table config_sedes (
  sede_id text primary key references sedes(id),
  glu boolean not null default true,
  dolor boolean not null default true
);

alter table sedes enable row level security;
alter table residentes enable row level security;
alter table notas enable row level security;
alter table alertas enable row level security;
alter table asistencias enable row level security;
alter table actividades enable row level security;
alter table entregas enable row level security;
alter table pertenencias enable row level security;
alter table config_sedes enable row level security;
alter table usuarios enable row level security;

-- Acceso abierto de la demostración. La migración 04 elimina estas reglas.
create policy "acceso_demo_sedes" on sedes for all using (true) with check (true);
create policy "acceso_demo_residentes" on residentes for all using (true) with check (true);
create policy "acceso_demo_notas" on notas for all using (true) with check (true);
create policy "acceso_demo_alertas" on alertas for all using (true) with check (true);
create policy "acceso_demo_asistencias" on asistencias for all using (true) with check (true);
create policy "acceso_demo_actividades" on actividades for all using (true) with check (true);
create policy "acceso_demo_entregas" on entregas for all using (true) with check (true);
create policy "acceso_demo_pertenencias" on pertenencias for all using (true) with check (true);
create policy "acceso_demo_config_sedes" on config_sedes for all using (true) with check (true);
