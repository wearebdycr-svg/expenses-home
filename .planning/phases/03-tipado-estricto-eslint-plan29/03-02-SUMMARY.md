---
phase: 03-tipado-estricto-eslint-plan29
plan: 02
status: completed
requirements:
  - REQ-VAL-01
  - REQ-TS-01
---

# SUMMARY 03-02: Tags en `ExpenseFormModal` y TypeScript Sub-etapa 1

## Cambios Realizados
1. **`ExpenseFormModal` (`REQ-VAL-01`):**
   - Implementado `formatDescriptionWithTag()` en `src/app/features/gastos/components/expense-form-modal/expense-form-modal.ts` para reservar la longitud del sufijo `[Deuda: ...]` / `[Evento: ...]` antes de truncar el texto libre a 100 caracteres.
   - Añadidos 3 casos de prueba de borde en `expense-form-modal.spec.ts` (18/18 tests pasando).
2. **TypeScript Sub-etapa 1 (`REQ-TS-01`):**
   - Habilitados `noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply` y `useUnknownInCatchVariables` en `tsconfig.json`.
   - Reemplazado `typeof this.pushNotificationService` por `PushNotificationService[...]` en tipos de payload Realtime para compatibilidad con `isolatedModules` / Angular compiler.

## Verificación
- `HOME=/tmp npx ng test --include=src/app/features/gastos/components/expense-form-modal/expense-form-modal.spec.ts --watch=false`: **18/18 pasando**.
- `npx tsc --noEmit`: **0 errores**.
