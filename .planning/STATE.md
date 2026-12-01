# STATE.md — Estado Vivo del Proyecto

> **Fecha de actualización:** 2026-11-30  
> **Milestone activo:** Estabilización Técnica, Confiabilidad y Seguridad Operativa  
> **Fase actual:** **Milestone Completado (Fases 1–4 verificadas al 100 %)**

---

## 1. Posición Actual

- **Git / Ambientes:** Rama `develop` con Fases 1, 2, 3 y 4 ejecutadas (listo para commit y push).
- **Base de Datos Supabase:** Esquema consolidado en `supabase/migrations/` (`0001`..`0003`) y scripts históricos archivados en `supabase/legacy/`.
- **Automatizaciones Externas:** `automation/bancolombia-sync/bancolombia-sync.gs` migrado a `/api/bancolombia-sync` con `BANCOLOMBIA_SYNC_SECRET` (sin `SUPABASE_SERVICE_ROLE_KEY`).
- **CI/CD Principal:** GitHub Actions (`.github/workflows/tests.yml` actualizado con `typecheck` y `test:api`).

### Progreso por Fase
- [x] **Fase 1:** Integridad de Presupuestos, Estado Cron y Cobertura `api/` (`REQ-CRON-01`, `REQ-BUD-01`, `REQ-TEST-01`, `REQ-CI-01`)
  - [x] `01-01-PLAN.md`: Aislamiento en `cron_executions`, tests serverless y gates CI
  - [x] `01-02-PLAN.md`: Filtrado de sentinelas y no-resurrección de presupuestos en `RemoteConfigService`
- [x] **Fase 2:** Sincronización Realtime, Rollback Optimista y Resumen Anual (`REQ-SYNC-01`, `REQ-SYNC-02`, `REQ-RT-01`, `REQ-UX-01`, `REQ-UX-02`)
  - [x] `02-01-PLAN.md`: Caracterización y corrección de bugs en TcService (Zona Crítica)
  - [x] `02-02-PLAN.md`: Resumen Anual reactivo, ciclo de vida Realtime con DestroyRef y script de migración SQL
  - [x] `02-03-PLAN.md`: Estandarización de snapshot y rollback optimista con ToastService en los 7 servicios CRUD
  - [x] `02-04-PLAN.md`: Diálogo de confirmación no bloqueante ConfirmDialog y feedback asíncrono en GastosFijosPage
- [x] **Fase 3:** Tipado Estricto Progresivo, ESLint y Cierre `PLAN.md` 2.9 (`REQ-LINT-01`, `REQ-VAL-01`, `REQ-TS-01`, `REQ-TS-02`)
  - [x] `03-01-PLAN.md`: Higiene ESLint (`ignores` + `no-explicit-any: 'error'`) y erradicación de los 52 `any`
  - [x] `03-02-PLAN.md`: Protección de tags `[Deuda: ...]` / `[Evento: ...]` en `ExpenseFormModal` y TypeScript Sub-etapa 1
  - [x] `03-03-PLAN.md`: Activación de `"strict": true`, verificación integral y cierre `PLAN.md` 2.9
- [x] **Fase 4:** Migraciones SQL Versionadas, Higiene de Scripts y Auth Bancolombia Sync (`REQ-DB-01`, `REQ-HYG-01`, `REQ-SEC-01`)
  - [x] `04-01-PLAN.md`: Migraciones secuenciales en `supabase/migrations/`, archivo a `supabase/legacy/` y saneo de datos privados
  - [x] `04-02-PLAN.md`: Endpoint `api/bancolombia-sync.js`, tests offline y migración de `bancolombia-sync.gs` sin `service_role`

---

## 2. Línea Base Técnica Verificada (Cierre Milestone, `2026-11-30`)

Resultados observados tras la ejecución de la Fase 4:

| Verificación | Comando | Resultado Actual | Notas |
| :--- | :--- | :--- | :--- |
| **Compilación TS** | `npm run typecheck` (`npx tsc --noEmit`) | **0 errores** | `"strict": true` activo en `tsconfig.json`. |
| **Tests Serverless** | `npm run test:api` (`node --test api/*.test.mjs`) | **20/20 pasando** (3 suites) | `bancolombia-sync.test.mjs` (6) + `cron-reminder.test.mjs` (6) + `security.test.mjs` (8). |
| **Tests Frontend** | `HOME=/tmp npx ng test --watch=false` | **399/399 pasando** (64 archivos) | Incluye suites de biometría, caracterización `TcService`, rollback y `ConfirmDialog`. |
| **Linter / SAST** | `HOME=/tmp npm run lint` | **0 errores, 40 advertencias** | 0 advertencias `no-explicit-any`; regla en `'error'`. |
| **Build Producción**| `HOME=/tmp npm run build` | **0 errores (Exit code 0)** | Bundle generado exitosamente en `dist/expenses-home` (1.41 MB). |

---

## 3. Decisiones Confirmadas Durante el Onboarding

1. **Enfoque del Milestone:** 100 % estabilización y confiabilidad (`P1.1`–`P1.4`, estabilidad Realtime, rollback optimista, tests de cron y auth de Bancolombia Sync); cero features nuevas.
2. **Convivencia SDD (Opción A):** `CONTEXT.md` y `.antigravity/rules.md` permanecen como reglas permanentes de negocio/arquitectura y Zonas Delicadas; `.planning/` gobierna el milestone actual; `PLAN.md` y `SUMMARY.md` quedan como referencia histórica salvo el cierre de la tarea `2.9` en Fase 3.
3. **Estrategia `Bancolombia Sync`:** Opción A — nuevo endpoint serverless `api/bancolombia-sync.js` autenticado con secreto compartido (`BANCOLOMBIA_SYNC_SECRET`) para eliminar `SUPABASE_SERVICE_ROLE_KEY` de Google Apps Script en **Fase 4**.
4. **TypeScript `strict: true`:** Activación en **2 sub-etapas** dentro de **Fase 3** (Sub-etapa 1: eliminar `any`, pasar `no-explicit-any` a `'error'`, excluir `android/**`/`dist/**`/`.planning/**`, flags sin nullability; Sub-etapa 2: `strictNullChecks` + `"strict": true` y cierre `PLAN.md` 2.9).
5. **Gates en CI (`tests.yml`):** Incorporar `node --test api/*.test.mjs` y `npx tsc --noEmit` al workflow de pruebas de GitHub Actions en **Fase 1**.
6. **Manejo de Errores y Confirmaciones:** Rollback optimista estandarizado con notificación vía `ToastService` y retiro de `confirm()`/`window.confirm()` nativos en **Fase 2**.
7. **Exclusiones Explícitas:** Refactorización arquitectónica de notificaciones/alertas (`NOTIFICATION_PROVIDER`, FKs en lugar de `[CARD:...]`/`"Gas"`, webhook DB), parches incrementales Realtime, *lazy routes* y todo el bloque `P3` quedan *Out of Scope*.

---

## 4. Riesgos y Puntos de Atención al Arrancar Fase 1

- **Despliegue coordinado de `cron_executions`:** Al migrar `api/cron-reminder.js` fuera de `category_budgets`, las instancias DEV y PROD en Supabase deben ejecutar el DDL de `public.cron_executions` (y migrar o limpiar `__cron_fixed_expenses__` / `__cron_reminder_7pm__` existentes) antes o junto con el despliegue de Vercel para no provocar doble disparo en la transición.
- **Compatibilidad ESM en `api/*.js`:** Al ejecutar `node --test api/security.test.mjs`, Node emite aviso `MODULE_TYPELESS_PACKAGE_JSON` porque `package.json` no declara `"type": "module"`; tenerlo presente al diseñar `api/cron-reminder.test.mjs` para que no afecte imports ni herramientas Angular.
- **Zonas Delicadas en Fases 2 y 3:** `tc.service.ts` (Fase 2) y `expense-form-modal.ts` (Fase 3) requieren pruebas de caracterización antes/durante su modificación conforme a `CONTEXT.md`.

---

## 5. Siguiente Paso Inmediato

Iniciar planificación y ejecución de la **Fase 2 (`REQ-SYNC-01`, `REQ-SYNC-02`, `REQ-RT-01`, `REQ-UX-01`, `REQ-UX-02`)**:
1. Planificar la Fase 2 con `/gsd-plan-phase 2`.
2. Preparar pruebas de caracterización en `tc.service.spec.ts` antes de modificar `TcService` (Zona Crítica).
3. Diseñar componente/servicio reutilizable para reemplazo de `confirm()` nativo y estandarizar rollback optimista con `ToastService`.
