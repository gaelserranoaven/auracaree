-- APLICADA el 27-sep-2026 en el proyecto `auracare` (ohzptabssphpclcadvrj).
-- Recuperada el 27-dic-2026 del historial de migraciones de Supabase: faltaba en el repositorio.
alter table public.rangos_clinicos enable row level security;
alter table public.elementos_dotacion enable row level security;
alter table public.entregas_turno enable row level security;
alter table public.auditoria enable row level security;
