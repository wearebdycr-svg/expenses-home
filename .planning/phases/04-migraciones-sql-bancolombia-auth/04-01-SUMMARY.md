---
phase: 04-migraciones-sql-bancolombia-auth
plan: 01
status: completed
requirements:
  - REQ-DB-01
  - REQ-HYG-01
---

# SUMMARY 04-01: Migraciones SQL Versionadas e Higiene de Scripts

## Cambios Realizados
1. Creadas migraciones secuenciales bajo `supabase/migrations/`:
   - `0001_initial_schema.sql`: tablas consolidadas con tipos compatibles DEV/PROD y restricciones de `CONTEXT.md` §7.1.
   - `0002_rls_hardening.sql`: RLS estricto `TO authenticated` y revocación de `anon`.
   - `0003_views_and_realtime.sql`: vista `v_monthly_summary` (`security_invoker = true`) y publicación `supabase_realtime`.
2. Archivados los 32 scripts históricos en `supabase/legacy/` con `supabase/README.md` y `supabase/legacy/README.md`.
3. Purgados los `INSERT` con balances privados e IDs reales de producción en `fix_all_tables_rls_and_schemas.sql` y `populate_prod_from_dev.sql`.

## Verificación
- `grep -rn 'fbwljvmqzpmcfokogbpw\|147425976\|112500000' supabase/`: **0 coincidencias**.
