---
phase: 02-sincronizacion-realtime-rollback-resumen
plan: 01
subsystem: tc-compartida
tags:
  - characterization-tests
  - fifo-amortization
  - realtime-echo-suppression
  - multi-currency-undo
  - card-sync
requires: []
provides:
  - "Characterization suite for FIFO amortization and 50/50 quota split in TcService"
  - "Realtime echo suppression in updateTcExpense and deleteTcExpense via lastLocalMutationTime"
  - "Multi-currency preservation (currency, amountUsd, exchangeRate) on deleteTcExpense undo toast"
  - "Removal of deleted card resurrection in loadCards()"
affects:
  - src/app/features/tc-compartida/data/tc.service.ts
  - src/app/features/tc-compartida/data/tc.service.spec.ts
tech-stack:
  added: []
  patterns:
    - "Characterization testing before Critical Zone mutation"
    - "2500ms Realtime echo suppression window via lastLocalMutationTime"
    - "Database-as-source-of-truth card reconciliation"
key-files:
  created: []
  modified:
    - src/app/features/tc-compartida/data/tc.service.ts
    - src/app/features/tc-compartida/data/tc.service.spec.ts
decisions:
  - "Froze FIFO amortization and 50/50 shared quota invariants with 8 characterization tests before modifying TcService"
  - "Removed missingOnDb auto-reinsertion in loadCards() so Supabase tc_cards acts as single source of truth when non-empty"
metrics:
  duration: "3m"
  completed: "2026-11-19"
status: complete
---

# Phase 2 Plan 01: Caracterización y Corrección de Bugs en `TcService` (Zona Crítica) Summary

Suite de caracterización de 8 escenarios para amortización cronológica FIFO y división 50/50 en `TcService`, seguida de la corrección de ecos Realtime en edición/borrado, preservación de campos USD en acción "Deshacer" y eliminación de resurrección de tarjetas borradas.

## Tasks Completed

| Task | Description | Status |
| ---- | ----------- | ------ |
| 1 | Suite de Caracterización de Invariantes FIFO y Cuotas 50/50 (`REQ-SYNC-02`) ejecutada y validada antes de tocar `tc.service.ts` | Completed |
| 2 | Supresión de Ecos Realtime (`this.lastLocalMutationTime = Date.now()`) en `updateTcExpense` y `deleteTcExpense` + test unitario | Completed |
| 3 | Preservación de `currency`, `amountUsd` y `exchangeRate` en `backupDraft` del toast "Deshacer" de `deleteTcExpense` + test unitario | Completed |
| 4 | Eliminación de bloque `missingOnDb` en `loadCards()` para erradicar la resurrección de tarjetas eliminadas entre dispositivos + test unitario | Completed |

## Deviations from Plan

None - plan executed exactly as written.

## Verification Results

- `HOME=/tmp npx ng test --include=src/app/features/tc-compartida/data/tc.service.spec.ts --watch=false`: **24/24 tests passing (100%)** (13 existentes + 8 caracterización FIFO/50-50 + 3 de regresión de bugs).
- `npx tsc --noEmit`: **0 errors**.
- `HOME=/tmp npm run lint`: **0 errors** (0 new `@typescript-eslint/no-explicit-any` warnings introduced).

## Self-Check: PASSED
