---
phase: 02-sincronizacion-realtime-rollback-resumen
plan: 03
status: completed
requirements:
  - REQ-UX-01
---

# SUMMARY 02-03: Estandarización de Snapshot y Rollback Optimista en los 7 Servicios CRUD

## Cambios Realizados

1. **`ExpensesService` & `IncomesService`:**
   - Captura de snapshot inmutable previo (`const previous = this.expenses()` / `this.incomes()`) en `add`, `update` y `delete`.
   - Reemplazo de mutación in-place (`found.id = String(data.id)`) por actualización inmutable vía `.update((list) => list.map(...))`.
   - Reversión automática del signal y notificación vía `ToastService.error` ante error de Supabase o excepción de red.
   - Pruebas unitarias en `expenses.service.spec.ts` e `incomes.service.spec.ts`.

2. **`TcService` & `DebtsService`:**
   - Captura de snapshot y rollback en signals + `localStorage` para `addTcExpense`, `updateTcExpense`, `deleteTcExpense`, `addCard`, `updateCard`, `deleteCard`, `addDebt`, `updateDebt`, `deleteDebt` y `applyPrepayment`.
   - Pruebas unitarias en `tc.service.spec.ts` y `debts.service.spec.ts`.

3. **`ProjectsService`, `FixedExpensesService`, `RemoteConfigService` & `CategoriaService`:**
   - Snapshot y rollback en `ProjectsService` (`addProject`, `updateProject`, `deleteProject`, `addProjectExpense`, `updateProjectExpense`, `deleteProjectExpense`) eliminando mutaciones in-place de IDs y asegurando restauración de `selectedProject`.
   - Snapshot y rollback en `FixedExpensesService` (`addFixedExpense`, `updateFixedExpense`, `deleteFixedExpense`), reemplazando los mensajes confusos `"Guardado localmente"` / `"Eliminado localmente"` por `ToastService.error`.
   - Snapshot y rollback en `RemoteConfigService.setCategoryBudget` / `syncBudgetToDb` y propagación de `forceInTest` en `CategoriaService.setCategoryBudget`.
   - Pruebas unitarias de rollback en `projects.service.spec.ts`, `fixed-expenses.service.spec.ts` y `categoria.service.spec.ts`.

## Verificación
- `HOME=/tmp npx ng test --include="src/app/features/**/data/*.service.spec.ts" --watch=false`: **98/98 tests pasando (9/9 suites)**.
- `npx tsc --noEmit`: **0 errores**.
- `grep -rn "found.id =" src/app/`: **0 coincidencias**.
