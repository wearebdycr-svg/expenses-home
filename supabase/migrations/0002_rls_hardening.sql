-- ==============================================================================
-- 0002_rls_hardening.sql
-- Políticas Row Level Security (RLS) estrictas para todas las tablas.
-- Bloquea todo acceso anónimo (anon) y exige sesión JWT válida (authenticated).
-- ==============================================================================

DO $$
DECLARE
  tbl TEXT;
  business_tables TEXT[] := ARRAY[
    'persons',
    'expenses',
    'incomes',
    'debts',
    'tc_cards',
    'tc_expenses',
    'projects',
    'project_expenses',
    'fixed_expenses',
    'category_budgets',
    'fcm_tokens'
  ];
BEGIN
  FOREACH tbl IN ARRAY business_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "app_access_%I" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "app_access_%I" ON public.%I FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)',
      tbl,
      tbl
    );
  END LOOP;
END $$;

-- cron_executions: lectura únicamente para autenticados; escritura exclusiva vía service_role
ALTER TABLE public.cron_executions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cron_executions FROM anon;
DROP POLICY IF EXISTS "Solo autenticados pueden ver cron_executions" ON public.cron_executions;
CREATE POLICY "Solo autenticados pueden ver cron_executions"
  ON public.cron_executions
  FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

-- app_users: sin acceso desde roles cliente (solo service_role)
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_users FROM anon, authenticated;
