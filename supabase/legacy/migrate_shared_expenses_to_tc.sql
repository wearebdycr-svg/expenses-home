-- ====================================================================
-- Migración Idempotente: Gastos 'Compartido' de expenses a tc_expenses
-- Fase 2: REQ-RT-01
-- ====================================================================

BEGIN;

INSERT INTO public.tc_expenses (
  date,
  person,
  category,
  description,
  amount,
  currency,
  amount_usd,
  exchange_rate,
  created_at
)
SELECT
  e.date,
  'Compartido',
  CASE
    WHEN e.category IN ('TC-compartida') OR e.category LIKE 'TC:%' THEN 'General'
    ELSE COALESCE(e.category, 'General')
  END,
  e.description,
  e.amount,
  COALESCE(e.currency, 'COP'),
  e.amount_usd,
  e.exchange_rate,
  COALESCE(e.created_at, now())
FROM public.expenses e
WHERE e.person = 'Compartido';

DELETE FROM public.expenses WHERE person = 'Compartido';

COMMIT;
