# 04-UAT.md — User Acceptance Testing (Pruebas de Aceptación) Fase 4

> **Fase:** 04 — Migraciones SQL Versionadas, Higiene de Scripts y Auth Bancolombia Sync  
> **Fecha:** 2026-11-30  
> **Estado:** **ACCEPTED (Aprobado)**

---

## Escenarios de Aceptación Evaluados

### Escenario 1: Reproducibilidad de Esquema en `supabase/migrations/`
- **Premisa:** El esquema completo debe poder aplicarse en orden mediante 3 migraciones secuenciales sin políticas `anon` permisivas ni scripts sueltos ambiguos.
- **Resultado:** APROBADO (`0001_initial_schema.sql`, `0002_rls_hardening.sql`, `0003_views_and_realtime.sql` y scripts antiguos movidos a `supabase/legacy/`).

### Escenario 2: Ausencia de Datos Personales y `service_role` en Apps Script
- **Premisa:** Ningún script SQL ni Google Apps Script debe exponer `SUPABASE_SERVICE_ROLE_KEY`, balances reales o IDs privados de producción.
- **Resultado:** APROBADO (`fix_all_tables_rls_and_schemas.sql`, `populate_prod_from_dev.sql` y `bancolombia-sync.gs` sanitizados).

### Escenario 3: Sincronización Segura Bancolombia Sync vía Vercel
- **Premisa:** `/api/bancolombia-sync` debe fallar cerrado sin secreto, rechazar tablas no permitidas, deduplicar en servidor e insertar únicamente con `BANCOLOMBIA_SYNC_SECRET` válido.
- **Resultado:** APROBADO (`api/bancolombia-sync.test.mjs` valida los 6 escenarios offline).
