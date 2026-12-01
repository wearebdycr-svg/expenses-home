# Fase 4 — Contexto y Decisiones de Implementación (`04-CONTEXT.md`)

> **Fase:** `04-migraciones-sql-bancolombia-auth`  
> **Fecha:** 2026-11-30  
> **Requerimientos:** `REQ-DB-01`, `REQ-HYG-01`, `REQ-SEC-01`  
> **Estado:** Decisiones confirmadas vía `/gsd-discuss-phase 4`

---

## 1. Decisiones Previas Heredadas (`STATE.md` & `REQUIREMENTS.md`)

1. **Estrategia `Bancolombia Sync` (Opción A):** Crear endpoint serverless `api/bancolombia-sync.js` autenticado con secreto compartido (`BANCOLOMBIA_SYNC_SECRET`) en tiempo constante (`timingSafeEqualSecret` de `api/_security.js`), eliminando `SUPABASE_SERVICE_ROLE_KEY` de Google Apps Script (`automation/bancolombia-sync/bancolombia-sync.gs`).
2. **Exclusiones Explícitas (*Out of Scope*):** Refactorización de alertas (`NOTIFICATION_PROVIDER`), parches incrementales Realtime, *lazy routes* y todo el bloque `P3` de `CONCERNS.md`.

---

## 2. Decisiones Confirmadas para Fase 4

### A. Migraciones SQL Versionadas (`REQ-DB-01`)
1. **Reconciliación de tipos (`TEXT` vs `UUID`):**
   - Preservar compatibilidad con los datos existentes en DEV y PROD: mantener `TEXT` en `tc_cards` y tablas/IDs legacy donde ya existan claves textuales (como `'tc-compartida'`, `'fe-...'`), y `UUID DEFAULT gen_random_uuid()` en las tablas de negocio estándar (`expenses`, `incomes`, `debts`, `tc_expenses`, `category_budgets`, `fcm_tokens`, etc.) junto con los constraints `CHECK` y tipos `smallint` definidos en `CONTEXT.md` §7.1 (`dia_limite_mes`, `dias_anticipacion_alerta`).
   - Las migraciones en `supabase/migrations/` deben ser idempotentes (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE VIEW`, políticas RLS `TO authenticated` y revocación a `anon`).
2. **Organización de scripts históricos:**
   - Mover los ~30 scripts SQL históricos dispersos a `supabase/legacy/` y crear un `supabase/README.md` (o `supabase/legacy/README.md`) indicando explícitamente que `supabase/migrations/` es la única fuente oficial de verdad.

### B. Higiene de Scripts (`REQ-HYG-01`)
3. **Limpieza de datos personales e IDs reales:**
   - Eliminar por completo los `INSERT` con balances privados, deudas reales e IDs/URLs de producción en `fix_all_tables_rls_and_schemas.sql`, `populate_prod_from_dev.sql` y `bancolombia-sync.gs`, dejando únicamente placeholders genéricos o datos ficticios mínimos de ejemplo.

### C. Endpoint `api/bancolombia-sync.js` y Apps Script (`REQ-SEC-01`)
4. **Deduplicación server-side y respuesta:**
   - `api/bancolombia-sync.js` validará método HTTP (`POST`), `Authorization: Bearer <BANCOLOMBIA_SYNC_SECRET>` en tiempo constante (fail-closed si no está configurado), whitelist de tablas permitidas (`expenses`, `incomes`, `tc_expenses`), y ejecutará **deduplicación server-side** (verificando coincidencia en la misma tabla por `date`, `amount`, `description` y `person` antes de insertar).
   - Retornará `{ ok: true, duplicate: true|false, record }` para que `bancolombia-sync.gs` pueda decidir si despacha notificación push vía `/api/notify` (evitando duplicados).
   - Documentar en `.env.example` y guía operativa las variables requeridas en Vercel (`BANCOLOMBIA_SYNC_SECRET`) y `ScriptProperties` en Apps Script (`BANCOLOMBIA_SYNC_SECRET`, `APP_BASE_URL`, `PERSON`, `SHARED_TC_DIGITS`, `NOTIFY_SECRET`).

---

## 3. Siguiente Paso
Ejecutar `/gsd-plan-phase 4` para generar `RESEARCH.md` y los planes ejecutables `04-01-PLAN.md`..`04-XX-PLAN.md`.
