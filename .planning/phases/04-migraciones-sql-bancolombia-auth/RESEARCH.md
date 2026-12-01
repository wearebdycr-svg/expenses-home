# RESEARCH.md — Fase 4: Migraciones SQL Versionadas, Higiene de Scripts y Auth Bancolombia Sync

> **Fase:** `04-migraciones-sql-bancolombia-auth`  
> **Fecha:** 2026-11-30  
> **Requerimientos asociados:** `REQ-DB-01`, `REQ-HYG-01`, `REQ-SEC-01`  
> **Decisiones base:** `04-CONTEXT.md` (confirmadas vía `/gsd-discuss-phase 4`)

---

## 1. Diagnóstico del Estado Actual

### 1.1. Esquema SQL Disperso y Discrepancias (`REQ-DB-01`)
- `supabase/` contiene 32 scripts `.sql` sueltos sin orden secuencial ni `supabase/migrations/`.
- Discrepancias conocidas entre scripts históricos:
  - Tipos de `id`: `TEXT` en `tc_cards`, `projects`, `project_expenses`, `fixed_expenses`, `persons` vs `UUID` en `expenses`, `incomes`, `debts`, `tc_expenses`, `category_budgets`, `fcm_tokens`, `app_users`.
  - `fixed_expenses`: `CONTEXT.md` §7.1 exige `smallint` para `dia_limite_mes` (CHECK `1..31`) y `dias_anticipacion_alerta` (CHECK `>= 0`), mientras scripts antiguos usaron `INTEGER`.
  - Políticas RLS: `fix_all_tables_rls_and_schemas.sql` dejó políticas `TO anon, authenticated`, mientras `security_hardening_rls.sql` y `cron_executions_schema.sql` restringen `TO authenticated` y revocan `anon`.
  - `v_monthly_summary`: definida en `supabase/v_monthly_summary.sql` con `security_invoker = true`, `REVOKE ALL FROM anon` y `GRANT SELECT TO authenticated`.

### 1.2. Datos Personales e IDs de Producción en Scripts (`REQ-HYG-01`)
- `supabase/fix_all_tables_rls_and_schemas.sql` (líneas 387–441): contiene `INSERT INTO public.debts` con deudas y balances reales de producción.
- `supabase/populate_prod_from_dev.sql`: expone el ID de proyecto de producción (`fbwljvmqzpmcfokogbpw`) y 40+ registros reales/seed de gastos, ingresos, deudas y consumos TC.
- `automation/bancolombia-sync/bancolombia-sync.gs`: expone URL por defecto de Vercel y lee `SUPABASE_SERVICE_ROLE_KEY` directamente desde Apps Script para llamar a Supabase REST API.

### 1.3. Autenticación de Bancolombia Sync (`REQ-SEC-01`)
- `bancolombia-sync.gs` (`saveRecordToSupabase`, líneas 486–555) realiza actualmente dos llamadas REST directas a Supabase usando `SUPABASE_SERVICE_ROLE_KEY`:
  1. `GET /rest/v1/${targetTable}?date=eq...&person=eq...&amount=eq...` para deduplicar.
  2. `POST /rest/v1/${targetTable}` para insertar el registro.
- **Arquitectura objetivo (`04-CONTEXT.md`):**
  - Crear `api/bancolombia-sync.js` en Vercel que autentique con `BANCOLOMBIA_SYNC_SECRET` en tiempo constante (`timingSafeEqualSecret` de `api/_security.js`, fail-closed si no está configurado), valide método `POST`, valide whitelist de tabla (`expenses`, `incomes`, `tc_expenses`), ejecute deduplicación server-side (misma tabla, `date`, `amount`, `description`, `person`), inserte con `SUPABASE_SERVICE_ROLE_KEY` solo en servidor y retorne `{ ok: true, duplicate, record }`.
  - Actualizar `bancolombia-sync.gs` para consumir `${APP_BASE_URL}/api/bancolombia-sync` con `Authorization: Bearer <BANCOLOMBIA_SYNC_SECRET>`, eliminando toda referencia a `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_URL` en Apps Script.

---

## 2. Descomposición en Planes (2 Waves)

1. **Wave 1 — Plan 04-01 (`REQ-DB-01`, `REQ-HYG-01`):**
   - Consolidar migraciones secuenciales bajo `supabase/migrations/` (`0001_initial_schema.sql`, `0002_rls_hardening.sql`, `0003_views_and_realtime.sql`) preservando tipos compatibles con DEV/PROD y restricciones de `CONTEXT.md` §7.1.
   - Mover los scripts históricos de `supabase/*.sql` a `supabase/legacy/` con `supabase/README.md` y `supabase/legacy/README.md`.
   - Purgar los `INSERT` con datos personales reales e IDs de producción de `fix_all_tables_rls_and_schemas.sql` y `populate_prod_from_dev.sql`.
2. **Wave 2 — Plan 04-02 (`REQ-SEC-01`, `REQ-HYG-01`):**
   - Implementar `api/bancolombia-sync.js` usando `api/_security.js`.
   - Crear suite `api/bancolombia-sync.test.mjs` (100 % offline con mocks) cubriendo fail-closed (`500`/`401`), origen/método, rechazo de tabla no permitida (`400`), deduplicación (`duplicate: true`) e inserción válida (`201`/`200`).
   - Migrar `automation/bancolombia-sync/bancolombia-sync.gs` a `/api/bancolombia-sync` sin `SUPABASE_SERVICE_ROLE_KEY` ni literales personales.
   - Actualizar `.env.example` y documentación operativa con `BANCOLOMBIA_SYNC_SECRET` en Vercel y `ScriptProperties` requeridas.
