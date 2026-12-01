# 03-UAT.md — User Acceptance Testing (Pruebas de Aceptación) Fase 3

> **Fase:** 03 — Tipado Estricto Progresivo, ESLint y Cierre `PLAN.md` 2.9  
> **Fecha:** 2026-11-25  
> **Estado:** **ACCEPTED (Aprobado)**

---

## Escenarios de Aceptación Evaluados

### Escenario 1: Política Cero `any` en Código Productivo
- **Premisa:** Ningún archivo productivo en `src/app/` debe usar `any` explícito, y ESLint debe bloquear cualquier nuevo uso como error, excluyendo artefactos generados (`android/`, `dist/`, `.planning/`).
- **Resultado:** APROBADO (`eslint.config.mjs` con `@typescript-eslint/no-explicit-any: 'error'` e `ignores` globales; `npx eslint .` y `npm run lint` con 0 errores).

### Escenario 2: Preservación de Tags en Descripciones Largas (`ExpenseFormModal`)
- **Premisa:** Si un usuario escribe una descripción de 95+ caracteres y vincula una deuda o proyecto, el sistema no debe superar 100 caracteres ni cortar el tag `[Deuda: ...]` / `[Evento: ...]`.
- **Resultado:** APROBADO (`expense-form-modal.spec.ts` valida truncado reservado a 100 caracteres con sufijo íntegro).

### Escenario 3: Compilación Estricta Total (`"strict": true`) y Cierre `PLAN.md` 2.9
- **Premisa:** El proyecto completo (código productivo y pruebas) debe compilar con `"strict": true` sin regresiones y cerrar la tarea `2.9` de `PLAN.md`.
- **Resultado:** APROBADO (`tsc --noEmit` con 0 errores, 390/390 tests frontend, 14/14 tests API y build productivo exitoso).
