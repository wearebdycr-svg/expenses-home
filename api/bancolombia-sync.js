import {
  applyCors,
  createSupabaseClientForRequest,
  extractBearerToken,
  timingSafeEqualSecret,
} from './_security.js';

const ALLOWED_TABLES = new Set(['expenses', 'incomes', 'tc_expenses']);

function buildSanitizedPayload(targetTable, record) {
  const date = typeof record.date === 'string' ? record.date.trim() : '';
  const person = typeof record.person === 'string' ? record.person.trim() : '';
  const description = typeof record.description === 'string' ? record.description.trim() : '';
  const amount = Number(record.amount);

  if (!date || !person || !description || !Number.isFinite(amount) || amount <= 0) {
    return { error: 'Campos obligatorios inválidos en record (date, person, description, amount > 0)' };
  }

  if (targetTable === 'incomes') {
    const source = typeof record.source === 'string' && record.source.trim() ? record.source.trim() : 'Otros';
    return {
      payload: { date, person, source, description, amount },
    };
  }

  const category =
    typeof record.category === 'string' && record.category.trim() ? record.category.trim() : 'General';
  const payload = { date, person, category, description, amount };

  if (record.currency === 'USD') {
    const amountUsd = Number(record.amount_usd);
    const exchangeRate = Number(record.exchange_rate);
    if (Number.isFinite(amountUsd) && amountUsd > 0) {
      payload.currency = 'USD';
      payload.amount_usd = amountUsd;
      if (Number.isFinite(exchangeRate) && exchangeRate > 0) {
        payload.exchange_rate = exchangeRate;
      }
    }
  }

  return { payload };
}

export default async function handler(req, res, deps = {}) {
  const cors = applyCors(req, res, 'POST, OPTIONS');
  if (!cors.allowed) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const syncSecret = process.env.BANCOLOMBIA_SYNC_SECRET || '';
  const supabaseUrl = process.env.SUPABASE_URL || '';
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!syncSecret || !supabaseUrl || !supabaseServiceRoleKey) {
    return res.status(500).json({
      error: 'Server misconfigured: BANCOLOMBIA_SYNC_SECRET or Supabase service credentials are not configured',
    });
  }

  const token = extractBearerToken(req);
  if (!timingSafeEqualSecret(token, syncSecret)) {
    return res.status(401).json({ error: 'Unauthorized: BANCOLOMBIA_SYNC_SECRET inválido o ausente' });
  }

  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Payload inválido' });
  }

  const { targetTable, record } = req.body;
  if (typeof targetTable !== 'string' || !ALLOWED_TABLES.has(targetTable)) {
    return res.status(400).json({
      error: 'Tabla destino no permitida. Valores válidos: expenses, incomes, tc_expenses',
    });
  }

  if (!record || typeof record !== 'object') {
    return res.status(400).json({ error: 'El campo record es obligatorio' });
  }

  const { payload, error: validationError } = buildSanitizedPayload(targetTable, record);
  if (validationError || !payload) {
    return res.status(400).json({ error: validationError });
  }

  const supabase =
    typeof deps.createSupabaseClient === 'function'
      ? deps.createSupabaseClient({ supabaseUrl, supabaseServiceRoleKey })
      : createSupabaseClientForRequest({ supabaseUrl, supabaseServiceRoleKey });

  if (!supabase) {
    return res.status(500).json({ error: 'No se pudo inicializar el cliente Supabase' });
  }

  try {
    // 1. Deduplicación server-side (misma tabla, fecha, persona, monto y descripción)
    const { data: existing, error: dedupError } = await supabase
      .from(targetTable)
      .select('*')
      .eq('date', payload.date)
      .eq('person', payload.person)
      .eq('amount', payload.amount)
      .eq('description', payload.description)
      .limit(1);

    if (dedupError) {
      return res.status(500).json({ error: `Error verificando duplicados: ${dedupError.message}` });
    }

    if (Array.isArray(existing) && existing.length > 0) {
      return res.status(200).json({
        ok: true,
        duplicate: true,
        table: targetTable,
        record: existing[0],
      });
    }

    // 2. Inserción autenticada vía service_role en servidor
    const { data: inserted, error: insertError } = await supabase
      .from(targetTable)
      .insert([payload])
      .select()
      .single();

    if (insertError) {
      return res.status(500).json({ error: `Error insertando registro: ${insertError.message}` });
    }

    return res.status(201).json({
      ok: true,
      duplicate: false,
      table: targetTable,
      record: inserted,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Error interno procesando sincronización',
    });
  }
}
