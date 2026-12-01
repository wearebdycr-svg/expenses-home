-- ==============================================================================
-- LEGACY (DEPRECATED): PLANTILLA SANITIZADA DE SEED PARA ENTORNOS
-- Reemplazado por supabase/migrations/ (0001_initial_schema.sql .. 0003).
-- Proyecto destino: <YOUR_SUPABASE_PROJECT_ID>
-- ==============================================================================

-- 1. PERSONAS BASE (Placeholders)
INSERT INTO public.persons (id, name, color)
VALUES
  ('benny', 'Benny', '#3B82F6'),
  ('charlie', 'Charlie', '#F59E0B'),
  ('compartido', 'Compartido', '#10B981')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  color = EXCLUDED.color;

-- Nota: Los registros de balances y transacciones reales fueron purgados por higiene de datos (REQ-HYG-01).
