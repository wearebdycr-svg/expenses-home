# RESEARCH.md — Fase 2: Sincronización Realtime, Rollback Optimista y Resumen Anual

> **Fase:** 02-sincronizacion-realtime-rollback-resumen  
> **Fecha:** 2026-11-13  
> **Requerimientos asociados:** `REQ-SYNC-01`, `REQ-SYNC-02`, `REQ-RT-01`, `REQ-UX-01`, `REQ-UX-02`  
> **Prioridad origen:** `P1.2` (de `.planning/codebase/CONCERNS.md`) + `P2` (Realtime, Rollback, Lifecycle, UI Diálogos)

---

## 1. Diagnóstico del Estado Actual

### 1.1. Inconsistencia y Estancamiento en Resumen Anual (`REQ-SYNC-01`)
- **Archivos analizados:**
  - `src/app/features/resumen/data/resumen.service.ts` (líneas 30–90, 97–162, 163–220).
  - `src/app/features/resumen/data/resumen.service.spec.ts` (líneas 20–85).
- **Diagnóstico del problema:**
  1. En `ResumenService`, el método `loadFromView(year)` (líneas 56–90) consulta la vista SQL de Supabase `v_monthly_summary` y almacena el resultado en el signal `dbRows = signal<Record<number, DbMonthlySummaryRow> | null>(null)`.
  2. En el cálculo derivado `summaryRows = computed(...)` (línea 103), si `dbData` tiene datos (`Object.keys(dbData).length > 0`), el servicio calcula las métricas mensuales exclusivamente con base en ese snapshot estático:
     ```typescript
     // Línea 103: Si la vista SQL entregó datos preagrupados
     if (dbData && Object.keys(dbData).length > 0) {
       // Itera sobre dbData[m] sin leer allExpenses() ni allIncomes()
       ...
       return rows;
     }
     ```
  3. Ni `ExpensesService` ni `IncomesService` notifican a `ResumenService` cuando se crea, edita o elimina un registro en la sesión activa. Tampoco existe un `effect` reactivo en `ResumenService` que vigile las señales `allExpenses()` o `allIncomes()`.
  4. En consecuencia, si un usuario está en `Gastos` o `Ingresos` y registra o elimina un movimiento, al regresar a `ResumenPage`, los KPIs y filas mensuales muestran cifras desactualizadas hasta que se fuerce un cambio manual de año (`setYear()`) o una recarga completa del navegador (`F5`).

---

### 1.2. Defectos en `TcService` — Zona Crítica (`REQ-SYNC-02`)
- **Archivos analizados:**
  - `src/app/features/tc-compartida/data/tc.service.ts` (líneas 110–187, 332–368, 835–988, 1065–1111).
  - `src/app/features/tc-compartida/data/tc.service.spec.ts` (líneas 1–451).
- **Diagnóstico de los 3 bugs identificados:**
  1. **Ecos Realtime y duplicidad de notificaciones por falta de `lastLocalMutationTime`:**
     - En `addTcExpense` (línea 836), se ejecuta correctamente `this.lastLocalMutationTime = Date.now();` para evitar que el evento WebSocket de Supabase (`setupRealtime()`, líneas 1078 y 1101) recargue la tabla o dispare notificaciones locales redundantes en los siguientes 2500 ms.
     - Sin embargo, en `updateTcExpense` (línea 902) y en `deleteTcExpense` (línea 946), **se omitió por completo** la asignación `this.lastLocalMutationTime = Date.now();`.
     - **Impacto:** Al editar o eliminar un consumo, el evento Realtime devuelto por Supabase no es reconocido como eco local. La aplicación ejecuta un `loadTcExpenses()` redundante y, en el caso de eliminación (línea 1084), `pushNotificationService.notifyIncomingTcExpenseDeleted(payload.old)` notifica al mismo usuario que acaba de borrar el consumo.
  2. **Pérdida de campos USD en la acción "Deshacer" (`deleteTcExpense`):**
     - En `deleteTcExpense` (líneas 956–964), al construir el snapshot de restauración `backupDraft: TcExpenseDraft` para el toast de deshacer:
       ```typescript
       const backupDraft: TcExpenseDraft = {
         date: existing.date,
         person: existing.person,
         description: existing.description,
         amount: existing.amount,
         category: existing.category,
         cardId: existing.cardId,
       };
       ```
     - Se descartan `currency`, `amountUsd` y `exchangeRate`.
     - **Impacto:** Si se elimina un consumo internacional en USD y el usuario presiona "Deshacer", el registro restaurado se convierte en COP puro, destruyendo el monto original en dólares y la TRM asociada.
  3. **Resurrección de tarjetas eliminadas entre múltiples dispositivos:**
     - En `deleteCard` (líneas 332–351), la eliminación se registra en el `localStorage` local mediante `markCardAsDeleted(id)` (`STORAGE_DELETED_CARDS_KEY`) y se envía un delete a Supabase (`deleteCardFromDb(id)`).
     - Cuando un **segundo dispositivo** (ej. móvil del cónyuge) inicia la aplicación o ejecuta `loadCards()` (líneas 156–170):
       ```typescript
       const localCards = this.loadCardsFromStorage(); // No tiene el ID en su STORAGE_DELETED_CARDS_KEY
       const dbCardIds = new Set(dbCards.map((c) => c.id));
       const missingOnDb = localCards.filter((c) => !dbCardIds.has(c.id));

       if (missingOnDb.length > 0) {
         for (const card of missingOnDb) {
           await this.insertCardToDb(card); // ¡Resurrección!
           dbCards.push(card);
         }
       }
       ```
     - El segundo dispositivo detecta que la tarjeta eliminada en la base de datos existe en su caché local y asume que "falta en la BD", procediendo a reinsertarla en Supabase (`insertCardToDb`). La tarjeta resucita en todos los clientes.

---

### 1.3. Ciclo de Vida Realtime y Carrera de Carga Inicial (`REQ-RT-01`)
- **Archivos analizados:**
  - Servicios con canales Supabase: `RemoteConfigService`, `DebtsService`, `ExpensesService`, `FixedExpensesService`, `IncomesService`, `ProjectsService`, `TcService`.
  - `src/app/features/gastos/data/expenses.service.ts` (líneas 201–265).
- **Diagnóstico del problema:**
  1. **Fuga de canales Realtime y listeners sin `DestroyRef`:**
     - Los 7 servicios invocan `this.supabase.client.channel(...)` sin guardar la referencia al canal `RealtimeChannel` ni registrar la destrucción con `DestroyRef.onDestroy(() => this.supabase.client.removeChannel(channel))`.
     - En `FixedExpensesService` (línea 467), `setupRealtime()` ni siquiera valida si el entorno es de pruebas (`isTest`), provocando suscripciones huérfanas en mocks.
     - Durante la ejecución de pruebas unitarias o si los servicios fueran reinicializados dinámicamente, las instancias previas retienen suscripciones abiertas en Supabase.
  2. **Condición de carrera por auto-migración client-side en `ExpensesService.loadExpenses`:**
     - En `ExpensesService.loadExpenses()` (líneas 201–232 y 243–265), se ejecuta una lógica de auto-migración:
       ```typescript
       if (sharedToMigrate.length > 0) {
         this.migrateSharedExpensesToTc(sharedToMigrate);
       }
       ```
     - En `migrateSharedExpensesToTc(sharedExpenses)`:
       ```typescript
       for (const item of sharedExpenses) {
         await this.supabase.client.from('tc_expenses').insert([...]);
         await this.supabase.client.from('expenses').delete().eq('id', item.id);
       }
       ```
     - **Impacto:** Si dos dispositivos abren la aplicación de forma concurrente cuando existen filas con `person === 'Compartido'`, ambos leen los mismos registros antes de que el primero los elimine. Ambos ejecutan `insert` en `tc_expenses`, duplicando los consumos compartidos en la base de datos de producción.

---

### 1.4. Ausencia de Rollback Optimista Estandarizado (`REQ-UX-01`)
- **Archivos analizados:**
  - Los 7 servicios CRUD: `ExpensesService`, `IncomesService`, `TcService`, `DebtsService`, `ProjectsService`, `FixedExpensesService`, `RemoteConfigService` / `CategoriaService`.
- **Diagnóstico del problema:**
  1. **Actualizaciones en signals sin captura de snapshot previo:**
     - `ExpensesService.updateExpense` y `deleteExpense` mutan `this.expenses` optimistamente. Si Supabase rechaza la petición (por timeout, fallo de red o violación de RLS), el método muestra un toast de error pero **no revierte** el signal al estado anterior.
     - En `ExpensesService.addExpense` e `IncomesService.addIncome`, al recibir respuesta exitosa de Supabase, ejecutan una mutación in-place del objeto:
       ```typescript
       const found = this.expenses().find((exp) => exp.id === tempId);
       if (found) {
         found.id = String(data.id); // Mutación de propiedad en objeto dentro de signal inmutable
       }
       ```
       Esto viola el principio de inmutabilidad de signals en Angular.
     - En `DebtsService`, `ProjectsService` y `FixedExpensesService`, los métodos `add*`, `update*` y `delete*` persisten inmediatamente en `localStorage`. Si Supabase falla, el estado local y el almacenamiento offline quedan desincronizados permanentemente con la base de datos.
     - En `FixedExpensesService` (líneas 342, 434), ante un error de Supabase, el servicio muestra un toast confuso: `"Guardado localmente. (BD: ...)"` o `"Eliminado localmente"`, dejando datos huérfanos que el usuario cree válidos.

---

### 1.5. Bloqueo de UI por Diálogos `confirm()` Nativos (`REQ-UX-02`)
- **Inventario exhaustivo de llamadas a `confirm()` / `window.confirm()` en `src/app/` (9 sitios identificados):**
  1. `src/app/features/deudas/components/debt-table/debt-table.ts:53` — `window.confirm` para eliminar crédito.
  2. `src/app/features/gastos/components/expense-table/expense-table.ts:34` — `window.confirm` para eliminar gasto.
  3. `src/app/features/gastos-fijos/gastos-fijos.ts:87` — `confirm` para eliminar gasto fijo.
  4. `src/app/features/ingresos/components/income-table/income-table.ts:36` — `window.confirm` para eliminar ingreso.
  5. `src/app/features/proyectos/proyectos.ts:71` — `confirm` para eliminar proyecto y sus gastos asociados.
  6. `src/app/features/proyectos/proyectos.ts:110` — `confirm` para eliminar gasto de proyecto.
  7. `src/app/features/tc-compartida/components/tc-cards-grid/tc-cards-grid.ts:48` — `confirm` para eliminar tarjeta de crédito.
  8. `src/app/features/tc-compartida/components/tc-table/tc-table.ts:60` — `window.confirm` para eliminar consumo TC.
  9. `src/app/features/tc-compartida/tc.ts:146` — `confirm` para eliminar tarjeta desde la página principal.
- **Problema de UX e Integridad:**
  - Los diálogos nativos bloquean el hilo principal de JavaScript, no respetan el diseño estético de la aplicación (glassmorphism / dark mode), no son accesibles en entornos híbridos (Capacitor/Android webview pueden congelarse o requerir permisos), y no permiten transiciones ni personalización de acciones destructivas (`danger`).
  - Adicionalmente, en `GastosFijosPage.onSave` (`src/app/features/gastos-fijos/gastos-fijos.ts:76–84`):
    ```typescript
    onSave(draft: FixedExpenseDraft): void {
      const current = this.editingFixedExpense();
      if (current) {
        this.service.updateFixedExpense(current.id, draft);
      } else {
        this.service.addFixedExpense(draft);
      }
      this.closeModal();
    }
    ```
    El método es sincrónico (`void`), no espera la resolución de las promesas de guardado, no atrapa excepciones y cierra el modal ciegamente sin informar al usuario si ocurrió un error en base de datos.

---

## 2. Arquitectura de la Solución y Decisiones Técnicas

### 2.1. Reactividad e Invalidación de `ResumenService` (`REQ-SYNC-01`)
1. **Contrato de API de Resumen:**
   - Incorporar el método `loadYearSummary(year?: number): Promise<void>` como método primario público, manteniendo `loadFromView` como alias delegado para preservar compatibilidad con código existente.
   - Añadir método explícito `invalidateSummary(): void` que limpie `this.dbRows.set(null)` y dispare `loadYearSummary()`.
2. **Reactividad Automática vía `effect`:**
   - En el constructor de `ResumenService`, registrar un `effect()` en el contexto de inyección que escuche las mutaciones de `allExpenses()` de `ExpensesService` y `allIncomes()` de `IncomesService`:
     ```typescript
     effect(() => {
       // Suscripción reactiva a cambios en colecciones
       this.expensesService.allExpenses();
       this.incomesService.allIncomes();

       // Al mutar los datos en sesión, invalidar el cache de vista para cálculo instantáneo en memoria
       this.dbRows.set(null);
       // Revalidar en segundo plano contra Supabase
       untracked(() => {
         this.loadYearSummary(this.year());
       });
     });
     ```
   - **Beneficio dual:**
     - **Inmediatez (0 ms):** Al poner `dbRows` en `null`, `summaryRows` computa instantáneamente sobre los signals optimistas de memoria (`allExpenses`, `allIncomes`).
     - **Consistencia eventual:** Una vez que Supabase persiste la mutación en la base de datos, `loadYearSummary()` repuebla `dbRows` con los datos consolidados de la vista `v_monthly_summary`.

---

### 2.2. Correcciones en `TcService` — Zona Crítica (`REQ-SYNC-02`)
1. **Preservación de `lastLocalMutationTime`:**
   - Agregar `this.lastLocalMutationTime = Date.now();` en la primera línea de `updateTcExpense` y `deleteTcExpense`.
2. **Preservación de Moneda y TRM en Deshacer (`deleteTcExpense`):**
   - Asegurar que `backupDraft` incluya todos los campos multimoneda:
     ```typescript
     const backupDraft: TcExpenseDraft = {
       date: existing.date,
       person: existing.person,
       description: existing.description,
       amount: existing.amount,
       category: existing.category,
       cardId: existing.cardId,
       currency: existing.currency,
       amountUsd: existing.amountUsd,
       exchangeRate: existing.exchangeRate,
     };
     ```
3. **Persistencia y Reconciliación de Tarjetas (`tc_cards`):**
   - Eliminar la lógica de "resurrección" en `loadCards()`: si Supabase retorna registros válidos (`data.length > 0`), la base de datos es la única fuente de verdad; los dispositivos no deben intentar re-subir tarjetas locales que no existan en el resultado remoto.
   - Sincronizar el borrado de tarjetas directamente con Supabase (`tc_cards.delete()`). En caso de soporte offline, sincronizar una bandera `status: 'cancelada'` o sincronizar el listado real de eliminaciones.
4. **Batería de Caracterización Previa (Invariantes FIFO y 50/50):**
   - **Regla estricta:** Antes de modificar cualquier línea de `tc.service.ts`, crear pruebas de caracterización en `tc.service.spec.ts` que congelen:
     - El comportamiento de amortización cronológica FIFO (`calculateAmortizedPendingDebt`).
     - La deducción de abonos según la fecha de consumo vs. fecha de abono ($D_{consumo} \le D_{abono}$).
     - La división de cuotas 50/50 entre Benny y Charlie en consumos compartidos.

---

### 2.3. Estabilidad del Ciclo de Vida Realtime y Carga Inicial (`REQ-RT-01`)
1. **Teardown Limpio con `DestroyRef`:**
   - Inyectar `private readonly destroyRef = inject(DestroyRef);` en los 7 servicios con Realtime:
     - `ExpensesService`
     - `IncomesService`
     - `TcService`
     - `DebtsService`
     - `ProjectsService`
     - `FixedExpensesService`
     - `RemoteConfigService`
   - Guardar la referencia al canal retornado por `this.supabase.client.channel(...)` y registrar en `destroyRef.onDestroy`:
     ```typescript
     const channel = this.supabase.client
       .channel('public:expenses')
       .on(...)
       .subscribe();

     this.destroyRef.onDestroy(() => {
       this.supabase.client.removeChannel(channel);
     });
     ```
   - Añadir guardas anti-duplicación para que múltiples llamadas accidentales a `setupRealtime()` no abran canales concurrentes sobre el mismo tópico.
2. **Eliminación de la Carrera de Auto-Migración en `ExpensesService.loadExpenses`:**
   - Retirar completamente la invocación a `this.migrateSharedExpensesToTc(sharedToMigrate)` dentro de `loadExpenses()`.
   - Crear un script SQL seguro e idempotente en `supabase/migrate_shared_expenses_to_tc.sql` para ejecutar la migración a nivel de base de datos una sola vez:
     ```sql
     -- Migración idempotente de gastos históricos compartidos a tc_expenses
     INSERT INTO public.tc_expenses (date, person, category, description, amount, currency, amount_usd, exchange_rate)
     SELECT date, 'Compartido',
            CASE WHEN category IN ('TC-compartida') OR category LIKE 'TC:%' THEN 'General' ELSE COALESCE(category, 'General') END,
            description, amount, COALESCE(currency, 'COP'), amount_usd, exchange_rate
     FROM public.expenses
     WHERE person = 'Compartido';

     DELETE FROM public.expenses WHERE person = 'Compartido';
     ```
   - En el cliente, mantener únicamente el filtro defensivo en `loadExpenses()` para que cualquier fila con `person === 'Compartido'` sea ignorada sin generar escrituras concurrentes.

---

### 2.4. Patrón Canónico de Snapshot & Rollback Optimista (`REQ-UX-01`)
Estandarizar en los 7 servicios el flujo canónico de actualización optimista resiliente:

```typescript
async mutationMethod(id: string, draft: Draft): Promise<void> {
  this.lastLocalMutationTime = Date.now();

  // 1. Snapshot inmutable del estado previo
  const previousState = this.itemsSignal();
  const previousStorage = this.loadFromStorage(); // o snapshot de almacenamiento local

  // 2. Aplicación optimista en memoria y almacenamiento local
  const optimisticState = ...;
  this.itemsSignal.set(optimisticState);
  this.saveToStorage(optimisticState);

  try {
    // 3. Mutación en Supabase
    const { data, error } = await this.supabase.client
      .from('table')
      .operation(...);

    if (error) {
      throw error;
    }

    // 4. Conciliación limpia de ID temporal si aplica (creando nuevo array, sin mutar objetos in-place)
    if (data && isAddOperation) {
      this.itemsSignal.update((list) =>
        list.map((item) => (item.id === tempId ? { ...item, id: String(data.id) } : item))
      );
      this.saveToStorage(this.itemsSignal());
    }

    this.toastService.success('Operación exitosa');
  } catch (err: any) {
    // 5. ROLLBACK AUTOMÁTICO ANTE CUALQUIER FALLO
    this.itemsSignal.set(previousState);
    this.saveToStorage(previousState);
    this.error.set(err?.message ?? 'Error de conexión');
    this.toastService.error(`No se pudo guardar en la base de datos: ${err?.message ?? 'Error de conexión'}`);
    throw err; // Permitir que la UI gestione el estado de guardado si lo requiere
  }
}
```

---

### 2.5. Diálogo de Confirmación Reutilizable No Bloqueante (`REQ-UX-02`)
1. **Nuevo Servicio `ConfirmDialogService` (`src/app/shared/ui/confirm-dialog/confirm-dialog.service.ts`):**
   - Estado reactivo vía signals:
     ```typescript
     export interface ConfirmDialogOptions {
       title?: string;
       message: string;
       confirmText?: string;
       cancelText?: string;
       confirmVariant?: 'danger' | 'primary';
     }

     @Injectable({ providedIn: 'root' })
     export class ConfirmDialogService {
       readonly state = signal<{
         isOpen: boolean;
         options: ConfirmDialogOptions;
         resolve?: (value: boolean) => void;
       }>({
         isOpen: false,
         options: { message: '' },
       });

       confirm(options: string | ConfirmDialogOptions): Promise<boolean> {
         const opts = typeof options === 'string' ? { message: options } : options;
         return new Promise<boolean>((resolve) => {
           this.state.set({
             isOpen: true,
             options: opts,
             resolve,
           });
         });
       }

       handleConfirm(): void {
         const current = this.state();
         current.resolve?.(true);
         this.close();
       }

       handleCancel(): void {
         const current = this.state();
         current.resolve?.(false);
         this.close();
       }

       private close(): void {
         this.state.set({ isOpen: false, options: { message: '' } });
       }
     }
     ```
2. **Nuevo Componente `ConfirmDialog` (`src/app/shared/ui/confirm-dialog/`):**
   - Renderiza un modal flotante con `role="alertdialog"`, `aria-modal="true"`, soporte de cierre con tecla `Escape` y enfoque automático en el botón de cancelar por seguridad.
   - Integrado en `src/app/app.html` justo junto a `<app-toast-container />`:
     ```html
     <app-confirm-dialog />
     ```
3. **Reemplazo de los 9 Sitios:**
   - En cada uno de los 9 archivos, inyectar `ConfirmDialogService` y sustituir la llamada nativa sincrónica por `await this.confirmDialog.confirm(...)`.
4. **Protección en `GastosFijosPage`:**
   - Convertir `onSave` y `onDelete` en métodos asíncronos que muestren estados de carga o atrapen errores con `ToastService`.

---

## 3. Análisis de Riesgos y Zonas Críticas

| Riesgo / Zona Crítica | Nivel de Riesgo | Impacto Potencial | Estrategia de Mitigación Obligatoria |
| :--- | :---: | :--- | :--- |
| **`tc.service.ts` — Algoritmo FIFO (`calculateAmortizedPendingDebt`)** | 🔴 **CRÍTICO** | Descuadre en el cálculo de deuda acumulada de tarjetas de crédito y conciliación de abonos con gastos diarios. | **Protocolo de Caracterización:** Escribir una suite exhaustiva de pruebas en `tc.service.spec.ts` antes de modificar `tc.service.ts`, validando casos con pagos parciales, pagos exactos, abonos con fecha anterior a consumos y consumos multimoneda. |
| **`ResumenService` — Bucle infinito reactivo con `effect`** | 🟠 **ALTO** | Ciclo de re-renderizados continuos si `effect` reacciona a cambios que él mismo provoca. | Envolver la llamada `loadYearSummary()` dentro de `untracked()`, asegurando que únicamente las lecturas de `allExpenses` y `allIncomes` disparen el efecto de invalidación. |
| **Eliminación de auto-migración en `ExpensesService.loadExpenses`** | 🟡 **MEDIO** | Si existieran gastos compartidos en producción no migrados, quedarían invisibles en gastos diarios sin llegar a TC. | Proporcionar el script SQL `supabase/migrate_shared_expenses_to_tc.sql` verificado e idempotente para ejecutar en Supabase antes o durante el despliegue. |
| **Rotura de tests existentes al remover `window.confirm`** | 🟡 **MEDIO** | Fallo en suites de componentes (`expense-table.spec.ts`, `income-table.spec.ts`) que usan `vi.spyOn(window, 'confirm')`. | Actualizar las pruebas para mockear `ConfirmDialogService.confirm` retornando `Promise.resolve(true/false)`. |

---

## 4. Plan de Validación y Verificación

### 4.1. Verificación Estática y de Tipos
```bash
# 1. Verificación estricta de TypeScript (cero errores)
npx tsc --noEmit

# 2. Verificación de linter (cero errores, no introducir nuevos any)
HOME=/tmp npm run lint

# 3. Auditoría de confirm() nativo en el código fuente (debe retornar 0 resultados en src/app/)
grep -rn "confirm(" src/app/
```

### 4.2. Batería de Pruebas Unitarias Automatizadas
```bash
# 1. Pruebas de API serverless (regresión base)
npm run test:api

# 2. Suite de pruebas Angular completa
HOME=/tmp npx ng test --watch=false
```

### 4.3. Casos de Prueba Específicos por Requerimiento
1. **`REQ-SYNC-01` (`resumen.service.spec.ts`):**
   - Verificar que al agregar o eliminar un gasto en `ExpensesService`, `ResumenService.summaryRows()` recalcula de inmediato sin recarga de página.
   - Probar que `loadYearSummary()` actualiza `dbRows` cuando la vista SQL responde favorablemente.
2. **`REQ-SYNC-02` (`tc.service.spec.ts`):**
   - Caracterización FIFO y división 50/50.
   - Verificar que `updateTcExpense` y `deleteTcExpense` actualizan `lastLocalMutationTime`.
   - Verificar que el callback de deshacer en `deleteTcExpense` restaura `currency`, `amountUsd` y `exchangeRate`.
   - Verificar que `loadCards` no reinserta tarjetas eliminadas.
3. **`REQ-RT-01` (Servicios con Realtime):**
   - Simular destrucción de servicios con `TestBed.resetTestingModule()` y verificar invocación de `supabase.removeChannel`.
   - Probar que `ExpensesService.loadExpenses()` concurrente no ejecuta duplicados de migración.
4. **`REQ-UX-01` (Rollback en los 7 servicios):**
   - Mockear fallo en Supabase (`error: { message: 'RLS violation' }`) y validar que el signal y el `localStorage` recuperan exactamente el valor previo y se invoca `toastService.error`.
5. **`REQ-UX-02` (`confirm-dialog.spec.ts` y componentes UI):**
   - Probar interacción de confirmación y cancelación en `ConfirmDialogService`.
   - Probar `GastosFijosPage` (`onSave` y `onDelete`) ante guardado exitoso y ante rechazo con toast.

---

## 5. Recomendación de Descomposición en Planes (Waves)

Se recomienda descomponer la Fase 2 en 4 planes secuenciales y atómicos para minimizar el acoplamiento y blindar la Zona Crítica de `TcService`:

```text
[Plan 02-01: Caracterización y Corrección de Bugs en TcService (REQ-SYNC-02)]
                           │
                           ▼
[Plan 02-02: Resumen Anual Reactivo & Ciclo de Vida Realtime (REQ-SYNC-01, REQ-RT-01)]
                           │
                           ▼
[Plan 02-03: Estandarización de Rollback Optimista en los 7 Servicios (REQ-UX-01)]
                           │
                           ▼
[Plan 02-04: ConfirmDialog No Bloqueante en UI & GastosFijosPage (REQ-UX-02)]
```

### Detalle de Waves y Tareas:

1. **Wave 1 — Plan 02-01: Zona Crítica `TcService` (`REQ-SYNC-02`)**
   - **Tarea 1.1:** Escribir suite de caracterización en `tc.service.spec.ts` para amortización FIFO y 50/50.
   - **Tarea 1.2:** Implementar `lastLocalMutationTime = Date.now()` en `updateTcExpense` y `deleteTcExpense`.
   - **Tarea 1.3:** Preservar campos USD (`currency`, `amountUsd`, `exchangeRate`) en el toast de deshacer de `deleteTcExpense`.
   - **Tarea 1.4:** Corregir sincronización en `loadCards` y `deleteCard` para erradicar la resurrección de tarjetas eliminadas en `tc_cards`.

2. **Wave 2 — Plan 02-02: Resumen Anual Reactivo y Ciclo de Vida Realtime (`REQ-SYNC-01`, `REQ-RT-01`)**
   - **Tarea 2.1:** Invalidación y reactividad en `ResumenService` (`effect` que vigila `ExpensesService` e `IncomesService`, método `loadYearSummary`).
   - **Tarea 2.2:** Integrar `DestroyRef` y `supabase.client.removeChannel(channel)` en los 7 servicios con Realtime.
   - **Tarea 2.3:** Eliminar la auto-migración de `loadExpenses()` en `ExpensesService` y generar el script SQL idempotente `supabase/migrate_shared_expenses_to_tc.sql`.

3. **Wave 3 — Plan 02-03: Rollback Optimista Estandarizado (`REQ-UX-01`)**
   - **Tarea 3.1:** Implementar snapshot y rollback ante error de Supabase/red en `ExpensesService` e `IncomesService` (eliminando la mutación in-place de `found.id`).
   - **Tarea 3.2:** Implementar snapshot y rollback en `TcService` y `DebtsService`.
   - **Tarea 3.3:** Implementar snapshot y rollback en `ProjectsService`, `FixedExpensesService` y `RemoteConfigService` / `CategoriaService`.
   - **Tarea 3.4:** Batería de pruebas unitarias de simulación de error de red y rollback para los 7 servicios.

4. **Wave 4 — Plan 02-04: Eliminación de `confirm()` Nativos y UI No Bloqueante (`REQ-UX-02`)**
   - **Tarea 4.1:** Crear `ConfirmDialogService` y componente `ConfirmDialog` en `src/app/shared/ui/confirm-dialog/` e integrarlo en `app.html`.
   - **Tarea 4.2:** Reemplazar las 9 llamadas nativas a `confirm()` / `window.confirm()` en tablas y páginas.
   - **Tarea 4.3:** Corregir manejo asíncrono y feedback de errores en `GastosFijosPage` (`onSave` y `onDelete`).
   - **Tarea 4.4:** Crear suite de pruebas `gastos-fijos.spec.ts` y actualizar pruebas de tablas para usar `ConfirmDialogService`.
