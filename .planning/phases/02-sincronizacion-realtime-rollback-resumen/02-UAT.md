# 02-UAT.md — User Acceptance Testing (Pruebas de Aceptación) Fase 2

> **Fase:** 02 — Sincronización Realtime, Rollback Optimista y Resumen Anual  
> **Fecha:** 2026-11-19  
> **Estado:** **ACCEPTED (Aprobado)**

---

## Escenarios de Aceptación Evaluados

### Escenario 1: Actualización Inmediata del Resumen Anual
- **Premisa:** Al registrar, editar o eliminar un gasto o ingreso en la sesión activa, el módulo de Resumen debe reflejar inmediatamente el nuevo balance sin requerir recarga manual.
- **Resultado:** APROBADO (`resumen.service.spec.ts` valida invalidación de `dbRows` vía `effect()` y recálculo en 0 ms con `untracked()`).

### Escenario 2: Integridad de `TcService` (Ecos, USD en Deshacer y Tarjetas Eliminadas)
- **Premisa:** Editar o borrar consumos de TC no debe generar recargas eco ni notificaciones duplicadas; deshacer un consumo en USD debe conservar su moneda, monto USD y TRM; borrar una tarjeta no debe resucitar desde otro dispositivo.
- **Resultado:** APROBADO (`tc.service.spec.ts` cubre los 8 invariantes FIFO/50-50, supresión de ecos, preservación USD en deshacer y no-resurrección de tarjetas).

### Escenario 3: Ciclo de Vida Realtime Limpio y Arranque sin Duplicados
- **Premisa:** Los 7 servicios Realtime deben liberar sus canales al destruirse y `ExpensesService.loadExpenses()` no debe ejecutar auto-migraciones concurrentes en cliente.
- **Resultado:** APROBADO (`DestroyRef.onDestroy` remueve los 9 canales; `migrateSharedExpensesToTc` retirado del cliente y provisto en `supabase/migrate_shared_expenses_to_tc.sql`).

### Escenario 4: Rollback Optimista ante Fallos de Red o Supabase
- **Premisa:** Ante cualquier rechazo de Supabase/RLS o caída de red en mutaciones CRUD, el estado local y `localStorage` deben revertirse al snapshot previo notificando vía `ToastService.error`.
- **Resultado:** APROBADO (verificado mediante pruebas unitarias de fallo simulado en los 7 servicios CRUD).

### Escenario 5: Confirmaciones No Bloqueantes en UI
- **Premisa:** Ninguna acción destructiva debe bloquear el hilo de JavaScript con `window.confirm()` / `confirm()` nativo.
- **Resultado:** APROBADO (`ConfirmDialogComponent` montado en `app.html` y 9 sitios migrados a `ConfirmDialogService.confirm(...)`).
