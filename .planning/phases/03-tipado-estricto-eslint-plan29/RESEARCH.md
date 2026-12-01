# RESEARCH.md — Fase 3: Tipado Estricto Progresivo, ESLint y Cierre `PLAN.md` 2.9

> **Fase:** 03-tipado-estricto-eslint-plan29  
> **Fecha:** 2026-11-19  
> **Requerimientos asociados:** `REQ-LINT-01`, `REQ-VAL-01`, `REQ-TS-01`, `REQ-TS-02`  
> **Prioridad origen:** `P1.3` (de `.planning/codebase/CONCERNS.md` y `ROADMAP.md`)

---

## 1. Diagnóstico del Estado Actual

### 1.1. Higiene ESLint y Uso de `any` (`REQ-LINT-01`)
- **Archivos analizados:** `eslint.config.mjs`, `src/app/**/*.ts` (excluyendo `*.spec.ts`).
- **Diagnóstico:**
  1. `eslint.config.mjs` no define un bloque global `ignores` para artefactos generados (`android/**`, `dist/**`, `.planning/**`). Al ejecutar `npx eslint .`, ESLint escanea `android/app/build/intermediates/.../native-bridge.js` y falla con errores de definición de reglas.
  2. `@typescript-eslint/no-explicit-any` está configurado en `'warn'` (línea 34 de `eslint.config.mjs`) en lugar de `'error'`, contraviniendo `.antigravity/rules.md`.
  3. Actualmente existen **52 advertencias de `@typescript-eslint/no-explicit-any`** en código productivo de `src/app/` distribuidas en:
     - **Servicios core:** `daily-reminder.service.ts` (1), `push-notification.service.ts` (5), `supabase.service.ts` (4).
     - **Servicios de feature (mappers de Supabase y `catch`):** `debts.service.ts` (4), `expenses.service.ts` (5), `incomes.service.ts` (4), `projects.service.ts` (6), `tc.service.ts` (7).
     - **Gráficos Chart.js (`ChartConfiguration` / `TooltipItem` / callbacks):** `categoria-bar-chart.ts` (2), `categoria-donut-chart.ts` (1), `debt-payments-chart.ts` (1), `debt-projection-chart.ts` (2), `expense-category-chart.ts` (1), `expense-daily-chart.ts` (2), `chart-tooltip.ts` (2), `income-bar-chart.ts` (1), `income-trend-chart.ts` (1), `resumen-bar-chart.ts` (2), `resumen-line-chart.ts` (1).

### 1.2. Truncado de Descripciones y Tags en `ExpenseFormModal` — Zona Crítica (`REQ-VAL-01`)
- **Archivo analizado:** `src/app/features/gastos/components/expense-form-modal/expense-form-modal.ts` (líneas 610–756).
- **Diagnóstico:**
  1. En `onSubmit()` (línea 614), `const description = this.description().trim().slice(0, 100);` trunca el texto libre al máximo de 100 caracteres antes de evaluar si el destino es `deuda` o `proyecto`.
  2. Posteriormente, en las líneas 684 (`${finalDescription} [Deuda: ${debt.name}]`) y 711 (`${finalDescription} [Evento: ${project.name}]`), concatena el sufijo sin reservar su longitud previamente.
  3. **Impacto:** Una descripción de 95 caracteres + ` [Deuda: Crédito Vehículo]` produce 121 caracteres, violando restricciones `VARCHAR(100)` de `supabase/schema.sql` o rompiendo la etiqueta si se trunca a posteriori.
  4. **Solución:** Extraer un helper puro (por ejemplo `formatDescriptionWithTag(rawText: string, tagSuffix?: string, maxLength = 100): string`) que calcule `available = Math.max(0, maxLength - suffix.length)`, recorte el texto libre con `.slice(0, available).trimEnd()` y concatene el sufijo íntegro cuando corresponda. Cubrir con tests de caracterización y de borde en `expense-form-modal.spec.ts`.

### 1.3. Activación de TypeScript Estricto en 2 Etapas (`REQ-TS-01`, `REQ-TS-02`)
- **Archivo analizado:** `tsconfig.json` (líneas 1–31).
- **Diagnóstico:**
  1. Actualmente `tsconfig.json` no tiene `"strict": true` ni los flags granulares `noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`, `useUnknownInCatchVariables`, `strictNullChecks`, `strictPropertyInitialization`.
  2. **Sub-etapa 1 (`REQ-TS-01`):** Habilitar `noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`, `useUnknownInCatchVariables` y corregir cualquier error de compilación en app y specs.
  3. **Sub-etapa 2 (`REQ-TS-02`):** Activar `"strict": true` completo (incorporando `strictNullChecks`, `strictPropertyInitialization`, `alwaysStrict`), resolver todos los errores de nulabilidad en `src/` y `*.spec.ts`, ejecutar la batería completa de verificación y marcar la tarea `2.9` de `PLAN.md` como completada `[X]`.

---

## 2. Recomendación de Descomposición en Planes (3 Waves)

1. **Wave 1 — Plan 03-01 (`REQ-LINT-01`):** `ignores` en `eslint.config.mjs`, erradicación de los 52 `any` en `src/app/` (servicios core, servicios de features y componentes Chart.js) y promoción de `@typescript-eslint/no-explicit-any` a `'error'`.
2. **Wave 2 — Plan 03-02 (`REQ-VAL-01`, `REQ-TS-01`):** Pruebas de caracterización y fix de reserva de longitud de tags `[Deuda: ...]` / `[Evento: ...]` en `ExpenseFormModal` (Zona Crítica), más activación de TypeScript Sub-etapa 1 (`noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`, `useUnknownInCatchVariables`).
3. **Wave 3 — Plan 03-03 (`REQ-TS-02`):** Activación de `"strict": true` completo en `tsconfig.json`, corrección de nulabilidad/strict checks, verificación integral (`tsc`, `lint`, `ng test`, `test:api`, `build`) y cierre oficial de `PLAN.md` 2.9.
