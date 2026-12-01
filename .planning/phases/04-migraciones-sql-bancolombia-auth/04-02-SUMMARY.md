---
phase: 04-migraciones-sql-bancolombia-auth
plan: 02
status: completed
requirements:
  - REQ-SEC-01
  - REQ-HYG-01
---

# SUMMARY 04-02: Endpoint `api/bancolombia-sync.js` y Migración Apps Script

## Cambios Realizados
1. Implementado `api/bancolombia-sync.js` con validación `POST`, CORS allowlist, fail-closed `500`, autenticación en tiempo constante vía `BANCOLOMBIA_SYNC_SECRET` (`timingSafeEqualSecret`), whitelist `['expenses', 'incomes', 'tc_expenses']` y deduplicación server-side antes de insertar vía `service_role`.
2. Creada suite offline `api/bancolombia-sync.test.mjs` (6 pruebas unitarias).
3. Migrado `automation/bancolombia-sync/bancolombia-sync.gs` y `automation/bancolombia-sync/README.md` para consumir `/api/bancolombia-sync` con `BANCOLOMBIA_SYNC_SECRET`, eliminando `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, URLs hardcoded y valores por defecto personales.
4. Actualizado `.env.example` documentando secretos serverless y `ScriptProperties`.

## Verificación
- `node --test api/*.test.mjs`: **20/20 pasando** (3 suites).
- `npx tsc --noEmit`: **0 errores**.
- `HOME=/tmp npm run lint`: **0 errores, 40 advertencias**.
- `HOME=/tmp npx ng test --watch=false`: **399/399 pasando** (64 archivos).
- `HOME=/tmp npm run build`: **0 errores** (`dist/expenses-home`, 1.41 MB).
