---
phase: 02-sincronizacion-realtime-rollback-resumen
plan: 04
status: completed
requirements:
  - REQ-UX-02
---

# SUMMARY 02-04: Diálogo de Confirmación No Bloqueante `ConfirmDialog` y Feedback Asíncrono en `GastosFijosPage`

## Cambios Realizados

1. **`ConfirmDialogService` & `ConfirmDialogComponent`:**
   - Creados en `src/app/shared/ui/confirm-dialog/` (`confirm-dialog.service.ts|spec.ts`, `confirm-dialog.component.ts|html|css|spec.ts`).
   - API reactiva basada en Signals + `Promise<boolean>` con variantes `'danger'` y `'primary'`, soporte de tecla `Escape`, cierre por backdrop y atributos ARIA (`role="alertdialog"`, `aria-modal="true"`).
   - Montado globalmente en `src/app/app.html` junto a `<app-toast-container />`.

2. **Erradicación de los 9 `confirm()` / `window.confirm()` Nativos:**
   - Reemplazados por `await this.confirmDialog.confirm(...)` en:
     - `debt-table.ts`
     - `expense-table.ts`
     - `gastos-fijos.ts`
     - `income-table.ts`
     - `proyectos.ts` (2 sitios: eliminar proyecto y eliminar gasto)
     - `tc-cards-grid.ts`
     - `tc-table.ts`
     - `tc.ts`

3. **`GastosFijosPage` Asíncrono & Suites de Prueba:**
   - `onSave` y `onDelete` convertidos a `async` con `try/catch` y feedback vía `ToastService`.
   - Creada la suite `src/app/features/gastos-fijos/gastos-fijos.spec.ts` (5 tests).
   - Actualizados `expense-table.spec.ts` e `income-table.spec.ts` con mocks de `ConfirmDialogService`.

## Verificación
- `grep -rn 'confirm(' src/app/ | grep -v 'confirmDialog' | grep -v 'spec.ts'`: 0 llamadas nativas a `confirm()` / `window.confirm()`.
- `HOME=/tmp npx ng test --watch=false`: **387/387 tests pasando (63/63 archivos)**.
- `HOME=/tmp npm run lint`: **0 errores, 92 advertencias**.
- `HOME=/tmp npm run build`: **0 errores (Exit code 0)**.
