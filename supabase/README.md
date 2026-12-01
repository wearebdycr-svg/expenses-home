# Esquema y Migraciones Supabase (`supabase/`)

La **única fuente oficial de verdad** del esquema de base de datos es el directorio [`supabase/migrations/`](./migrations/):

1. `0001_initial_schema.sql` — Definición consolidada de tablas, tipos (`UUID` / `TEXT` compatibles con DEV y PROD), claves foráneas y constraints `CHECK` (`CONTEXT.md` §7.1).
2. `0002_rls_hardening.sql` — Row Level Security (`TO authenticated`, `REVOKE ALL FROM anon`) sobre todas las tablas.
3. `0003_views_and_realtime.sql` — Vista `v_monthly_summary` (`security_invoker = true`) y publicación `supabase_realtime`.

> [!WARNING]
> Los scripts archivados en [`supabase/legacy/`](./legacy/) son únicamente referencia histórica y **no deben ejecutarse** sobre bases nuevas o consolidadas mediante `supabase/migrations/`.
