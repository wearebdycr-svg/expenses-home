-- ==============================================================================
-- 0001_initial_schema.sql
-- Esquema Consolidado y Reproducible de Finanzas Hogar (expenses-home)
-- Reconcilia tipos DEV/PROD (UUID en tablas de negocio, TEXT en catálogos/legacy)
-- y restricciones de dominio definidas en CONTEXT.md §7.1.
-- ==============================================================================

-- 1. Personas del hogar
CREATE TABLE IF NOT EXISTS public.persons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Gastos diarios
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  amount_usd NUMERIC,
  exchange_rate NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Ingresos
CREATE TABLE IF NOT EXISTS public.incomes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  source TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Deudas / Créditos (Amortización Francesa)
CREATE TABLE IF NOT EXISTS public.debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  start_date DATE NOT NULL,
  original_amount NUMERIC NOT NULL CHECK (original_amount >= 0),
  current_balance NUMERIC NOT NULL CHECK (current_balance >= 0),
  monthly_payment NUMERIC NOT NULL CHECK (monthly_payment >= 0),
  annual_interest_rate NUMERIC NOT NULL CHECK (annual_interest_rate >= 0),
  total_months INTEGER,
  color TEXT NOT NULL DEFAULT '#3B82F6',
  status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'saldada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Catálogo de Tarjetas de Crédito (IDs textuales compatibles con 'tc-compartida')
CREATE TABLE IF NOT EXISTS public.tc_cards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bank TEXT NOT NULL,
  last_digits TEXT NOT NULL DEFAULT '',
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  theme_id TEXT NOT NULL DEFAULT 'emerald',
  color TEXT NOT NULL,
  gradient TEXT NOT NULL,
  quota NUMERIC,
  payment_category TEXT NOT NULL DEFAULT 'TC-compartida',
  is_default BOOLEAN NOT NULL DEFAULT false,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'cancelada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Consumos de Tarjeta de Crédito
CREATE TABLE IF NOT EXISTS public.tc_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  description TEXT NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  category TEXT NOT NULL DEFAULT 'General',
  currency TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  amount_usd NUMERIC,
  exchange_rate NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Proyectos y Eventos (IDs textuales compatibles con legacy/DEV)
CREATE TABLE IF NOT EXISTS public.projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  budget_amount NUMERIC NOT NULL CHECK (budget_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  icon TEXT NOT NULL DEFAULT '🎯',
  color TEXT NOT NULL DEFAULT '#3B82F6',
  start_date DATE,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'completado')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Gastos de Proyectos
CREATE TABLE IF NOT EXISTS public.project_expenses (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  category TEXT NOT NULL DEFAULT 'General',
  currency TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  amount_usd NUMERIC,
  exchange_rate NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Gastos Fijos Mensuales (tipos smallint y CHECKs según CONTEXT.md §7.1)
CREATE TABLE IF NOT EXISTS public.fixed_expenses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  expected_amount NUMERIC NOT NULL CHECK (expected_amount > 0),
  person TEXT NOT NULL CHECK (person IN ('Benny', 'Charlie', 'Compartido')),
  due_day SMALLINT CHECK (due_day BETWEEN 1 AND 31),
  dia_limite_mes SMALLINT CHECK (dia_limite_mes BETWEEN 1 AND 31),
  dias_anticipacion_alerta SMALLINT CHECK (dias_anticipacion_alerta >= 0),
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'pausado')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Topes Presupuestales por Categoría
CREATE TABLE IF NOT EXISTS public.category_budgets (
  category TEXT PRIMARY KEY,
  amount NUMERIC NOT NULL CHECK (amount > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Estado Operacional e Idempotencia de Crons Serverless
CREATE TABLE IF NOT EXISTS public.cron_executions (
  job_name TEXT PRIMARY KEY,
  last_run_date NUMERIC NOT NULL,
  last_run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. Tokens FCM para Notificaciones Push
CREATE TABLE IF NOT EXISTS public.fcm_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'family-home',
  token TEXT NOT NULL UNIQUE,
  device_info TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 13. Usuarios de aplicación (protegido sin acceso cliente)
CREATE TABLE IF NOT EXISTS public.app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
