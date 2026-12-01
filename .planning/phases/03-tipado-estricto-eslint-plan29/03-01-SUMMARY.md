---
phase: 03-tipado-estricto-eslint-plan29
plan: 01
status: completed
requirements:
  - REQ-LINT-01
---

# SUMMARY 03-01: Higiene ESLint y Erradicación de `any`

## Cambios Realizados
1. Configurado bloque global `ignores: ['android/**', 'dist/**', '.planning/**', 'node_modules/**']` en `eslint.config.mjs` y promovida la regla `@typescript-eslint/no-explicit-any` a `'error'`.
2. Erradicadas las 52 ocurrencias de `any` explícito en código productivo (`src/app/` excluyendo `*.spec.ts`) en servicios core (`daily-reminder.service.ts`, `push-notification.service.ts`, `supabase.service.ts`), servicios de features (`debts.service.ts`, `expenses.service.ts`, `incomes.service.ts`, `projects.service.ts`, `tc.service.ts`) y los 11 archivos Chart.js.

## Verificación
- `HOME=/tmp npm run lint`: **0 errores, 40 advertencias** (0 `no-explicit-any`).
- `HOME=/tmp npx eslint .`: **0 errores, 40 advertencias**.
- `npx tsc --noEmit`: **0 errores**.
