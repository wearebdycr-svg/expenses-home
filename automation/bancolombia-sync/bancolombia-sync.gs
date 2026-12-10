/**
 * ==============================================================================
 * EXPENSES-HOME: Sincronizador Integral de Alertas de Bancolombia
 * ==============================================================================
 * Este script de Google Apps Script lee los correos de alertas de Bancolombia
 * en tu cuenta de Gmail, clasifica el tipo de transacción y registra:
 *
 * 1. 🛒 GASTOS DIARIOS (public.expenses):
 *    - Compras con Tarjeta Débito
 *    - Compras con Tarjetas de Crédito Personales
 *    - Pagos por PSE (servicios públicos, compras online)
 *    - Transferencias salientes
 * 
 * 2. 💳 TC COMPARTIDA (public.tc_expenses):
 *    - Compras realizadas con la(s) Tarjeta(s) Compartida(s)
 * 
 * 3. 💵 INGRESOS (public.incomes):
 *    - Transferencias recibidas
 *    - Abonos o pagos de Nómina / Salario
 *    - Consignaciones en cuenta
 *
 * 4. 📉 DEUDAS / CRÉDITOS:
 *    - Pagos de cuota o abonos a créditos (categorizados como 'Deudas')
 * ==============================================================================
 */

// ==============================================================================
// 1. CONFIGURACIÓN PERSONALIZADA
// ==============================================================================
const CONFIG = {
  // URL base del backend serverless en Vercel (configurar en Script Properties: APP_BASE_URL)
  APP_BASE_URL: (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('APP_BASE_URL')) || '',

  // Secreto compartido para autenticar /api/bancolombia-sync en Vercel (clave en Script Properties: BANCOLOMBIA_SYNC_SECRET)
  BANCOLOMBIA_SYNC_SECRET: (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('BANCOLOMBIA_SYNC_SECRET')) || '',

  // Secreto compartido para autenticar /api/notify y /api/cron-reminder en Vercel (claves en Script Properties: NOTIFY_SECRET / CRON_SECRET)
  NOTIFY_SECRET: (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('NOTIFY_SECRET')) || '',
  CRON_SECRET: (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('CRON_SECRET')) || '',

  // Persona a la que pertenece esta cuenta de Gmail ('Charlie' o 'Benny', en Script Properties: PERSON)
  PERSON: (() => {
    const raw = (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('PERSON')) || '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  })(),

  // Últimos 4 dígitos de la(s) Tarjeta(s) de Crédito Compartida(s) (ej: Script Property SHARED_TC_DIGITS="1234,5678")
  // Si la compra coincide con estos dígitos, se envía a 'tc_expenses'
  SHARED_TC_DIGITS: ((typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties().getProperty('SHARED_TC_DIGITS')) || '')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean),

  // Etiqueta de Gmail para marcar correos ya procesados y no duplicar
  LABEL_PROCESSED: 'ExpensesHome/Procesado',
  LABEL_ERROR: 'ExpensesHome/Error',

  // Límite de antigüedad para buscar correos en Gmail (ej: '2d' = últimos 2 días)
  // Evita que el script procese correos históricos de semanas, meses o años pasados
  MAX_DAYS_AGO: '2d',

  // Dominio o remitente oficial de Bancolombia (cubre subdominios como ayn. y an.)
  BANCOLOMBIA_SENDER: 'notificacionesbancolombia.com',

  // ------------------------------------------------------------------------
  // INTERVALO Y FRECUENCIA DE EJECUCIÓN (Configurable)
  // ------------------------------------------------------------------------
  // Frecuencia en minutos para el disparador automático.
  // Valores permitidos en Google Apps Script: 5, 10, 15, 30 o 60 (para 1 hora).
  TRIGGER_EVERY_MINUTES: 10,

  // ------------------------------------------------------------------------
  // OPTIMIZACIÓN NOCTURNA (Ahorro de cuotas)
  // ------------------------------------------------------------------------
  // En las noches rara vez se realizan compras. Si activas esto (true),
  // el script pausará las consultas automáticas entre NIGHT_START_HOUR y NIGHT_END_HOUR.
  // Apenas termine la noche (ej. 6:00 AM), procesará cualquier compra pendiente.
  NIGHT_MODE_SAVINGS: false, // Cambiar a true si deseas pausar escaneos en la noche
  NIGHT_START_HOUR: 23,      // 11:00 PM (hora Colombia)
  NIGHT_END_HOUR: 6,         // 6:00 AM (hora Colombia)
};

// ==============================================================================
// 2. REGLAS DE CATEGORIZACIÓN INTELIGENTE (15 Categorías Oficiales de Gastos)
// ==============================================================================
const CATEGORY_KEYWORDS = {
  'Deudas': [
    'pago de credito', 'pago credito', 'abono a credito', 'cuota hipoteca',
    'cuota vehiculo', 'credito consumo', 'sufi'
  ],
  'Mercado': [
    'exito', 'carulla', 'd1', 'ara', 'jumbo', 'metro', 'olimpica', 'olympica',
    'alkosto', 'euro', 'fruver', 'zapatoca', 'surtimax', 'pricesmart', 'colsubsidio',
    'plaza de mercado', 'supermercado'
  ],
  'Entretenimiento/salidas': [
    'cine', 'cine colombia', 'cinemark', 'procinal', 'crepes', 'el corral', 'corral',
    'frisby', 'mcdonalds', 'starbucks', 'juan valdez', 'tostao', 'kokoriko', 'archies',
    'wok', 'il forno', 'pub', 'cerveza', 'bbc', 'restaurante', 'cafe', 'bar', 'gastro',
    'pizzeria', 'hamburguesas', 'sandwich'
  ],
  'Transporte': [
    'uber', 'didi', 'cabify', 'indrive', 'beat', 'taxi', 'peaje', 'flypass',
    'facilpass', 'copetran', 'texaco', 'esso', 'mobil', 'terpel', 'primax',
    'gasolina', 'estacion de servicio', 'parqueadero', 'transmilenio', 'metro'
  ],
  'Servicios públicos': [
    'enel', 'codensa', 'epm', 'vanti', 'gas natural', 'acueducto', 'etb',
    'claro', 'tigo', 'movistar', 'emcali', 'aseo', 'energia'
  ],
  'Suscripciones': [
    'netflix', 'spotify', 'apple', 'google', 'prime video', 'amazon prime',
    'hbo', 'max', 'disney', 'youtube', 'chatgpt', 'openai', 'playstation',
    'xbox', 'patreon', 'github'
  ],
  'Salud': [
    'drogueria', 'farmacia', 'cruz verde', 'la rebaja', 'pasteur', 'colsubsidio drogueria',
    'eps', 'sanitas', 'colsanitas', 'sura', 'odontologia', 'clinica', 'optica', 'laboratorio'
  ],
  'Hogar': [
    'homecenter', 'easy', 'sodimac', 'ikea', 'panamericana', 'vidrios', 'ferreteria',
    'decoracion', 'muebles'
  ],
  'Compras': [
    'falabella', 'zara', 'bershka', 'pull and bear', 'stradivarius', 'mango',
    'koaj', 'adidas', 'nike', 'mercadolibre', 'mercado libre', 'amazon', 'shein',
    'arturo calle', 'velez', 'tennis', 'studio f'
  ],
  'Viajes': [
    'avianca', 'latam', 'wingo', 'booking', 'airbnb', 'despegar', 'hotel', 'aeropuerto'
  ],
  'Educación': [
    'universidad', 'colegio', 'coursera', 'udemy', 'platzi', 'libreria', 'curso'
  ],
};

/**
 * Función principal que busca correos no procesados y los sincroniza
 */
function syncBancolombiaEmails() {
  if (!CONFIG.APP_BASE_URL || !CONFIG.BANCOLOMBIA_SYNC_SECRET || !CONFIG.PERSON) {
    Logger.log('❌ Faltan propiedades obligatorias en Script Properties: APP_BASE_URL, BANCOLOMBIA_SYNC_SECRET o PERSON.');
    return;
  }

  // 1. Optimización Nocturna opcional
  if (CONFIG.NIGHT_MODE_SAVINGS) {
    const bogotaHour = parseInt(Utilities.formatDate(new Date(), 'America/Bogota', 'HH'), 10);
    const isNight = (CONFIG.NIGHT_START_HOUR > CONFIG.NIGHT_END_HOUR)
      ? (bogotaHour >= CONFIG.NIGHT_START_HOUR || bogotaHour < CONFIG.NIGHT_END_HOUR)
      : (bogotaHour >= CONFIG.NIGHT_START_HOUR && bogotaHour < CONFIG.NIGHT_END_HOUR);

    if (isNight) {
      Logger.log(`🌙 [Modo Nocturno] Son las ${bogotaHour}:00 (rango nocturno: ${CONFIG.NIGHT_START_HOUR}:00 a ${CONFIG.NIGHT_END_HOUR}:00). Omitiendo ejecución para optimizar cuota.`);
      return;
    }
  }

  // 2. Búsqueda de correos recientes de Bancolombia
  // NOTA CLAVE: NO filtramos por -label:Procesado en la consulta porque Gmail agrupa
  // correos nuevos dentro de hilos ya etiquetados. En su lugar, validamos mensaje por mensaje por su Message-ID único.
  const query = `from:${CONFIG.BANCOLOMBIA_SENDER} newer_than:${CONFIG.MAX_DAYS_AGO}`;
  const threads = GmailApp.search(query, 0, 30);

  if (threads.length === 0) {
    Logger.log('No se encontraron correos recientes de Bancolombia.');
    return;
  }

  const processedLabel = getOrCreateLabel(CONFIG.LABEL_PROCESSED);
  const errorLabel = getOrCreateLabel(CONFIG.LABEL_ERROR);
  const processedIds = new Set(getProcessedMessageIds());
  let newMessagesProcessed = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();
    let threadHasUnprocessed = false;

    for (const message of messages) {
      const msgId = message.getId();

      // Si este mensaje individual ya fue procesado antes, omitirlo de inmediato
      if (processedIds.has(msgId)) {
        continue;
      }

      const body = message.getPlainBody();
      const subject = message.getSubject();
      const date = message.getDate();

      try {
        const parsed = parseBancolombiaEmail(body, subject, date);

        if (parsed) {
          // Filtro de seguridad: ignorar transacciones con más de 7 días de antigüedad
          const txDate = new Date(parsed.date + 'T00:00:00');
          const now = new Date();
          const diffDays = (now - txDate) / (1000 * 60 * 60 * 24);
          if (diffDays > 7) {
            Logger.log(`⏭️ Omitiendo transacción antigua (${parsed.date}): ${parsed.description}`);
            markMessageAsProcessed(msgId);
            processedIds.add(msgId);
            message.markRead();
            continue;
          }

          Logger.log(`📥 [NUEVO] Mensaje procesado en hilo (${msgId}) [${parsed.type.toUpperCase()}]: $${parsed.amount} - ${parsed.description} (${parsed.targetTable})`);
          const saved = saveRecordToSupabase(parsed);
          if (saved) {
            sendPushNotification(parsed);
          }
          markMessageAsProcessed(msgId);
          processedIds.add(msgId);
          message.markRead();
          newMessagesProcessed++;
        } else {
          // No es un correo transaccional relevante (ej: seguridad, inicio de sesión, clave dinámica)
          markMessageAsProcessed(msgId);
          processedIds.add(msgId);
          message.markRead();
        }
      } catch (err) {
        Logger.log(`⚠️ Error procesando mensaje individual ${msgId}: ${err.message}`);
        threadHasUnprocessed = true;
        thread.addLabel(errorLabel);
      }
    }

    // Si todos los mensajes del hilo fueron procesados con éxito, asegurar la etiqueta visual en Gmail
    // y remover la etiqueta de error si la tenía previamente
    if (!threadHasUnprocessed) {
      thread.addLabel(processedLabel);
      if (hasLabel(thread, CONFIG.LABEL_ERROR)) {
        thread.removeLabel(errorLabel);
      }
    }
  }

  if (newMessagesProcessed > 0) {
    Logger.log(`🎉 Sincronización completada: se registraron ${newMessagesProcessed} nuevas transacciones.`);
  } else {
    Logger.log('ℹ️ Todos los mensajes dentro de los hilos ya se encontraban previamente procesados.');
  }
}

/**
 * Parsea el texto del correo de Bancolombia y extrae datos de Gasto o Ingreso
 */
function parseBancolombiaEmail(body, subject, emailDate) {
  const cleanBody = body.replace(/\s+/g, ' ');
  const text = `${subject} ${cleanBody}`;

  // 1. Filtrar correos puramente informativos o de seguridad
  const securityPatterns = [
    /clave din[aá]mica/i,
    /ingreso a sucursal/i,
    /inicio de sesi[oó]n/i,
    /bloqueo de clave/i,
    /actualizaci[oó]n de datos/i,
    /bienvenido/i,
  ];
  for (const pat of securityPatterns) {
    if (pat.test(text)) return null;
  }

  // 2. Extraer Monto y Moneda (USD / US$ / COP / $, ej: USD 15,00, COP34.320,00, $34.320,00)
  const usdMatch = text.match(/(?:USD|US\$|U\$D)\s*([\d\.,]+)/i);
  const copMatch = text.match(/(?:\$|COP)\s*([\d\.,]+)/i) ||
                   text.match(/(?:por|valor:?|compraste|pagaste|transferiste)\s*(?:\$|COP)?\s*([\d\.,]+)/i);

  const isUsd = Boolean(usdMatch);
  const amountMatch = usdMatch || copMatch;
  if (!amountMatch) return null;

  const rawAmount = amountMatch[1];
  const parsedValue = parseAmount(rawAmount, isUsd);
  if (!parsedValue || parsedValue <= 0) return null;

  let amount = parsedValue;
  let amountUsd;
  let exchangeRate;
  const currency = isUsd ? 'USD' : 'COP';

  if (isUsd) {
    amountUsd = parsedValue;
    exchangeRate = fetchUsdToCopRate();
    amount = Math.round(amountUsd * exchangeRate);
    if (!amount || amount <= 0) return null;
  }

  // 3. Extraer Fecha (YYYY-MM-DD)
  let recordDate = Utilities.formatDate(emailDate, 'America/Bogota', 'yyyy-MM-dd');
  const dateMatch = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dateMatch) {
    recordDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
  }

  // ============================================================================
  // 4. DETECCIÓN DE INGRESOS (Nómina, Salarios, Transferencias recibidas, Consignaciones)
  // ============================================================================
  const isIncome = /recibiste|transferencia recibida|consignaci[oó]n|abono a su cuenta|abono de n[oó]mina/i.test(text);
  if (isIncome) {
    let source = 'Otros';
    if (/n[oó]mina|salario|sueldo/i.test(text)) {
      source = 'Salario';
    } else if (/inversi[oó]n|rendimiento|interes/i.test(text)) {
      source = 'Inversiones';
    } else if (/honorario|freelance/i.test(text)) {
      source = 'Freelance';
    } else if (/arriendo|alquiler/i.test(text)) {
      source = 'Arriendo';
    }

    let description = 'Ingreso Bancolombia';
    const pagoDeMatch = text.match(/recibiste\s+(?:un\s+)?pago\s+(?:de\s+)?([A-Za-z0-9\s\.\*\-]+?)(?:\s+por|\s+en\s+tu|\.|$)/i);
    const deMatch = text.match(/(?:de|desde)\s+([A-Za-z0-9\s\.\*\-]+?)(?:\s+el|\s+a\s+la|\s+por|\.|$)/i);

    if (pagoDeMatch && pagoDeMatch[1] && pagoDeMatch[1].trim().length < 60) {
      description = cleanMerchantName(pagoDeMatch[1].trim());
    } else if (deMatch && deMatch[1] && deMatch[1].trim().length < 60) {
      description = `De: ${cleanMerchantName(deMatch[1].trim())}`;
    } else if (/n[oó]mina/i.test(text)) {
      description = 'Pago de Nómina';
    } else {
      description = 'Transferencia recibida';
    }

    return {
      type: 'income',
      targetTable: 'incomes',
      amount,
      date: recordDate,
      person: CONFIG.PERSON,
      source,
      description,
    };
  }

  // ============================================================================
  // 5. DETECCIÓN DE GASTOS (Compras Débito/Crédito, Pagos, PSE, Transferencias enviadas)
  // ============================================================================
  let description = 'Compra Bancolombia';

  // Caso A: Pagaste a / Transferiste a (ej: "Pagaste $9,111.92 a NU Compania de Financiamiento desde tu producto...")
  const pagasteMatch = text.match(/(?:pagaste|transferiste)\s+(?:(?:USD|US\$|U\$D|COP|\$)\s*[\d\.,]+\s+)?a\s+([A-Za-z0-9\s\.\*\-]+?)(?:\s+desde|\s+el|\.|$)/i);
  // Caso B: Pago por PSE (ej: "pago por PSE a ENEL CODENSA por $...")
  const pseMatch = text.match(/PSE\s+(?:a|en)\s+([A-Za-z0-9\s\.\*\-]+?)(?:\s+por|\s+desde|\s+el)/i);
  // Caso C: Compra en Comercio (ej: "en EXITO CALLE 80 con...", "en D1 con t.deb...")
  const enMatch = text.match(/\ben\s+([A-Za-z0-9\s\.\*\-]+?)(?:\s+con|\s+el|\s+desde|\s+por)/i);
  // Caso D: Transferencia enviada a otra cuenta
  const transMatch = text.match(/a\s+la\s+cuenta\s+([A-Za-z0-9\*\-]+)/i);

  if (pagasteMatch && pagasteMatch[1]) {
    description = cleanMerchantName(pagasteMatch[1].trim());
  } else if (pseMatch && pseMatch[1]) {
    description = cleanMerchantName(pseMatch[1].trim());
  } else if (enMatch && enMatch[1]) {
    description = cleanMerchantName(enMatch[1].trim());
  } else if (transMatch && transMatch[1]) {
    description = `Transferencia a cta ${transMatch[1].trim()}`;
  } else if (/transferencia/i.test(text)) {
    description = 'Transferencia enviada';
  }

  // Detección de Tarjeta Compartida vs Tarjetas Personales
  let targetTable = 'expenses'; // Por defecto tabla general de Gastos Diarios
  let isSharedTC = false;

  const cardMatch = text.match(/(?:\*|terminada en\s*)(\d{4})/i);
  if (cardMatch && cardMatch[1]) {
    const lastDigits = cardMatch[1];
    if (CONFIG.SHARED_TC_DIGITS.includes(lastDigits)) {
      targetTable = 'tc_expenses';
      isSharedTC = true;
    }
  }

  // Clasificar categoría evaluando SOLO el comercio/destinatario para evitar falsos positivos
  const category = guessCategory(description, isSharedTC);
  const person = isSharedTC ? 'Compartido' : CONFIG.PERSON;

  return {
    type: 'expense',
    targetTable,
    amount,
    currency,
    amountUsd,
    exchangeRate,
    date: recordDate,
    person,
    category,
    description,
  };
}

/**
 * Limpia y da formato Title Case a nombres de comercios y destinatarios
 */
function cleanMerchantName(name) {
  let cleaned = name.replace(/[\*\#\_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const keepUpper = ['SAS', 'SA', 'LTDA', 'PSE', 'NU', 'AFC', 'EPS', 'D1'];
  const lowerWords = ['de', 'la', 'el', 'los', 'las', 'en', 'a', 'por', 'y', 'del'];

  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const upper = word.toUpperCase();
      if (keepUpper.includes(upper)) return upper;
      if (lowerWords.includes(word.toLowerCase())) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Parsea de forma robusta cualquier formato numérico de moneda (Bancolombia)
 * Maneja miles con coma o punto, y decimales con punto o coma.
 * Ejemplos:
 * "100,000.00" -> 100000
 * "100.000,00" -> 100000
 * "100,000"    -> 100000
 * "100.000"    -> 100000
 * "3.500.000"  -> 3500000
 * "3,500,000"  -> 3500000
 * "18.500"     -> 18500
 * "60,000"     -> 60000
 */
function parseAmount(rawStr, keepDecimals = false) {
  if (!rawStr) return 0;
  // Conservar solo dígitos, puntos y comas
  const str = rawStr.replace(/[^\d,\.]/g, '').trim();
  if (!str) return 0;

  const finalize = (val) => (keepDecimals ? Math.round(val * 100) / 100 : Math.round(val));

  const lastDot = str.lastIndexOf('.');
  const lastComma = str.lastIndexOf(',');

  // Caso 1: Tiene tanto punto como coma (ej: 100,000.00 o 100.000,00)
  if (lastDot !== -1 && lastComma !== -1) {
    if (lastDot > lastComma) {
      // El punto está al final -> el punto es decimal (ej: 100,000.00)
      const integerPart = str.substring(0, lastDot).replace(/[^\d]/g, '');
      const decimalPart = str.substring(lastDot + 1).replace(/[^\d]/g, '');
      const decVal = decimalPart ? Number(decimalPart) / Math.pow(10, decimalPart.length) : 0;
      return finalize(Number(integerPart) + decVal);
    } else {
      // La coma está al final -> la coma es decimal (ej: 100.000,00)
      const integerPart = str.substring(0, lastComma).replace(/[^\d]/g, '');
      const decimalPart = str.substring(lastComma + 1).replace(/[^\d]/g, '');
      const decVal = decimalPart ? Number(decimalPart) / Math.pow(10, decimalPart.length) : 0;
      return finalize(Number(integerPart) + decVal);
    }
  }

  // Caso 2: Solo punto O solo coma
  const sep = lastDot !== -1 ? '.' : (lastComma !== -1 ? ',' : null);
  if (!sep) {
    // Solo dígitos
    return Number(str);
  }

  const parts = str.split(sep);
  // Si hay más de un separador (ej: 3.500.000 o 3,500,000) -> definitivamente son separadores de miles
  if (parts.length > 2) {
    return Number(parts.join(''));
  }

  // Hay exactamente un separador: parts[0] y parts[1]
  // Si la parte derecha tiene exactamente 3 dígitos (ej: 100,000 o 60.000 o 18.500) -> son miles
  if (parts[1].length === 3) {
    return Number(parts[0] + parts[1]);
  }

  // Si tiene 1 o 2 dígitos después del separador (ej: 100000.00 o 15,50) -> son decimales (centavos)
  if (parts[1].length <= 2) {
    const intVal = Number(parts[0]);
    const decVal = Number(parts[1]) / Math.pow(10, parts[1].length);
    return finalize(intVal + decVal);
  }

  return Number(str.replace(/[^\d]/g, ''));
}

/**
 * Obtiene la TRM oficial del día (USD -> COP) con caché diaria en Script Properties.
 * Prioriza Superfinanciera Colombia (datos.gov.co), luego open.er-api.com y finalmente respaldo 4000.
 */
function fetchUsdToCopRate() {
  const FALLBACK_TRM = 4000;
  const today = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd');
  const props = typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties() : null;

  if (props) {
    try {
      const cachedRaw = props.getProperty('CACHED_TRM_USD_COP');
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && cached.date === today && cached.rate > 1000) {
          return cached.rate;
        }
      }
    } catch (e) {
      // Ignorar caché corrupta
    }
  }

  const saveRate = (rate) => {
    if (props && rate > 1000) {
      props.setProperty('CACHED_TRM_USD_COP', JSON.stringify({ date: today, rate }));
    }
    return rate;
  };

  try {
    const officialUrl = 'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciahasta%20DESC';
    const resp = UrlFetchApp.fetch(officialUrl, { muteHttpExceptions: true });
    if (resp.getResponseCode() >= 200 && resp.getResponseCode() < 300) {
      const data = JSON.parse(resp.getContentText());
      if (Array.isArray(data) && data.length > 0 && data[0].valor) {
        const rate = Math.round(parseFloat(data[0].valor) * 100) / 100;
        if (rate > 1000) return saveRate(rate);
      }
    }
  } catch (e) {
    Logger.log(`⚠️ Error consultando TRM Superfinanciera: ${e.message}`);
  }

  try {
    const fallbackResp = UrlFetchApp.fetch('https://open.er-api.com/v6/latest/USD', { muteHttpExceptions: true });
    if (fallbackResp.getResponseCode() >= 200 && fallbackResp.getResponseCode() < 300) {
      const data = JSON.parse(fallbackResp.getContentText());
      const cop = data && data.rates && data.rates.COP;
      if (cop && Number(cop) > 1000) {
        return saveRate(Math.round(Number(cop) * 100) / 100);
      }
    }
  } catch (e) {
    Logger.log(`⚠️ Error consultando TRM open.er-api: ${e.message}`);
  }

  Logger.log(`⚠️ No se pudo obtener TRM en línea; usando respaldo ${FALLBACK_TRM} COP/USD.`);
  return FALLBACK_TRM;
}

/**
 * Clasifica automáticamente el gasto evaluando SOLO el comercio o descripción
 * Evita falsos positivos causados por links en el pie del correo (Google Play, etc.)
 */
function guessCategory(description, isSharedTC) {
  const desc = (description || '').toLowerCase();

  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const kw of keywords) {
      // Usar límites de palabra \b para evitar falsos positivos
      const escaped = kw.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (regex.test(desc)) {
        return cat;
      }
    }
  }

  // Si no coincide con ninguna palabra clave, asigna Otros (o General si es TC Compartida)
  return isSharedTC ? 'General' : 'Otros';
}

/**
 * Envía el registro al endpoint seguro /api/bancolombia-sync de Vercel,
 * evitando exponer SUPABASE_SERVICE_ROLE_KEY en Google Apps Script.
 */
function saveRecordToSupabase(record) {
  if (!CONFIG.APP_BASE_URL || !CONFIG.BANCOLOMBIA_SYNC_SECRET) {
    throw new Error('Falta configurar APP_BASE_URL o BANCOLOMBIA_SYNC_SECRET en Propiedades del Script.');
  }

  let payloadRecord;
  if (record.targetTable === 'incomes') {
    payloadRecord = {
      date: record.date,
      person: record.person,
      source: record.source,
      description: record.description,
      amount: record.amount,
    };
  } else {
    payloadRecord = {
      date: record.date,
      person: record.person,
      category: record.category,
      description: record.description,
      amount: record.amount,
    };
    if (record.currency === 'USD' && record.amountUsd > 0) {
      payloadRecord.currency = 'USD';
      payloadRecord.amount_usd = record.amountUsd;
      if (record.exchangeRate > 0) {
        payloadRecord.exchange_rate = record.exchangeRate;
      }
    }
  }

  const syncUrl = `${CONFIG.APP_BASE_URL.replace(/\/$/, '')}/api/bancolombia-sync`;
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: `Bearer ${CONFIG.BANCOLOMBIA_SYNC_SECRET}`,
    },
    payload: JSON.stringify({
      targetTable: record.targetTable,
      record: payloadRecord,
    }),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(syncUrl, options);
  const code = response.getResponseCode();
  const bodyText = response.getContentText();

  if (code >= 200 && code < 300) {
    const parsed = JSON.parse(bodyText);
    if (parsed.duplicate) {
      Logger.log(`⚠️ Registro ya existe en servidor [${record.targetTable}] ($${record.amount} del ${record.date}). Omitiendo.`);
      return false;
    }
    Logger.log(`✅ Guardado con éxito vía /api/bancolombia-sync [${record.targetTable}]: ${bodyText}`);
    return true;
  }

  throw new Error(`Error /api/bancolombia-sync HTTP ${code}: ${bodyText}`);
}

/**
 * Envía una notificación push a los dispositivos móviles y web del hogar
 * a través del endpoint serverless /api/notify de Vercel.
 */
function sendPushNotification(record) {
  if (!record) {
    Logger.log('⚠️ sendPushNotification requiere los datos de una transacción. Para hacer una prueba manual, selecciona la función "testPushNotification" en el menú desplegable superior y presiona Ejecutar.');
    return;
  }

  if (!CONFIG.APP_BASE_URL) {
    Logger.log('ℹ️ APP_BASE_URL no está configurado. Omitiendo notificación push.');
    return;
  }

  const notifyUrl = `${CONFIG.APP_BASE_URL.replace(/\/$/, '')}/api/notify`;
  const formattedAmount = formatCurrency(record.amount);

  let title = '💸 Transacción Registrada';
  let body = `${formattedAmount} - ${record.description}`;
  let url = '/#gastos';

  if (record.targetTable === 'tc_expenses') {
    title = '💳 Compra TC Compartida (*0066)';
    body = `${formattedAmount} en ${record.description}`;
    url = '/#tc-compartida';
  } else if (record.targetTable === 'expenses') {
    title = `💸 Gasto Registrado (${record.person})`;
    body = `${formattedAmount} en ${record.description} (${record.category || 'Varios'})`;
    url = '/#gastos';
  } else if (record.targetTable === 'incomes') {
    title = `💰 Ingreso Registrado (${record.person})`;
    body = `${formattedAmount} - ${record.description}`;
    url = '/#ingresos';
  }

  const payload = {
    title: title,
    body: body,
    data: {
      url: url,
      type: record.targetTable,
      amount: String(record.amount),
      person: record.person,
    },
  };

  const notifySecret = CONFIG.NOTIFY_SECRET || CONFIG.CRON_SECRET;
  if (!notifySecret) {
    Logger.log('⚠️ NOTIFY_SECRET / CRON_SECRET no está configurado en Propiedades del Script. Omitiendo notificación push.');
    return;
  }

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: `Bearer ${notifySecret}`,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  try {
    const response = UrlFetchApp.fetch(notifyUrl, options);
    const code = response.getResponseCode();
    if (code >= 200 && code < 300) {
      Logger.log(`📲 Notificación push despachada con éxito: "${title}" - "${body}"`);
    } else {
      Logger.log(`⚠️ Advertencia despachando notificación push (HTTP ${code}): ${response.getContentText()}`);
    }
  } catch (err) {
    Logger.log(`⚠️ Excepción enviando notificación push: ${err.message}`);
  }
}

/**
 * Helper para dar formato de moneda COP ($XX.XXX)
 */
function formatCurrency(amount) {
  return '$' + Math.round(Number(amount) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Helper para obtener o crear una etiqueta en Gmail
 */
function getOrCreateLabel(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

function hasLabel(thread, name) {
  const labels = thread.getLabels();
  return labels.some((l) => l.getName() === name);
}

/**
 * Obtiene la lista de IDs de mensajes individuales de Gmail ya procesados
 * (Persistidos en PropertiesService de Google Apps Script para no duplicar correos dentro de un mismo hilo)
 */
function getProcessedMessageIds() {
  const props = PropertiesService.getUserProperties();
  const raw = props.getProperty('PROCESSED_MESSAGE_IDS');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

/**
 * Guarda un ID de mensaje en el almacén de propiedades (con rotación de los últimos 250)
 */
function markMessageAsProcessed(msgId) {
  if (!msgId) return;
  const props = PropertiesService.getUserProperties();
  let ids = getProcessedMessageIds();
  if (!ids.includes(msgId)) {
    ids.push(msgId);
    // Limitar a los últimos 250 IDs para no superar el límite de 9KB de PropertiesService
    if (ids.length > 250) {
      ids = ids.slice(ids.length - 200);
    }
    props.setProperty('PROCESSED_MESSAGE_IDS', JSON.stringify(ids));
  }
}

/**
 * Utilidad manual para reiniciar la memoria de mensajes procesados si se necesita forzar reproceso
 */
function resetProcessedMessageCache() {
  PropertiesService.getUserProperties().deleteProperty('PROCESSED_MESSAGE_IDS');
  Logger.log('🧹 Caché de mensajes procesados reiniciada con éxito.');
}

// ==============================================================================
// 3. UTILIDADES DE PRUEBA Y AUTOMATIZACIÓN
// ==============================================================================

/**
 * Prueba simulada con varios tipos de transacciones de Bancolombia
 */
function testWithSampleEmail() {
  const samples = [
    {
      sub: 'Bancolombia: Compra con tarjeta débito',
      body: 'Bancolombia: Compra por $18.500 en D1 con t.deb *9876 el 30/09/2026. Dudas al 018000912345.',
    },
    {
      sub: 'Comprobante de pago PSE',
      body: 'Bancolombia le informa pago por PSE a ENEL CODENSA por $145.000,00 el 30/09/2026.',
    },
    {
      sub: 'Bancolombia: Transferencia recibida',
      body: 'Bancolombia le informa: Transferencia recibida por $3.500.000 de EMPRESA SA el 30/09/2026 por abono de nómina.',
    },
    {
      sub: 'Bancolombia: Compra con tarjeta de crédito compartida',
      body: 'Bancolombia le informa compra con su tarjeta *1234 por $89.000 en RESTAURANTE WOK el 30/09/2026.',
    },
    {
      sub: 'Alertas y Notificaciones Bancolombia',
      body: 'Bancolombia: Pagaste $9,111.92 a NU Compania de Financiamiento desde tu producto 4312 el 30/09/2026 21:06:43. ¿Dudas? Llamanos al 6045109095. Estamos cerca',
    },
    {
      sub: 'Alertas y Notificaciones Bancolombia',
      body: 'Bancolombia: Compraste COP34.320,00 en TIENDA D1 CHAPINERO con tu T.Cred *0066, el 01/10/2026 a las 08:09. Si tienes dudas, encuentranos aqui: 6045109095 o 018000931987. Estamos cerca.',
    },
  ];

  Logger.log('🧪 Iniciando pruebas de extracción...');
  for (const s of samples) {
    const res = parseBancolombiaEmail(s.body, s.sub, new Date());
    Logger.log(`--------------------------------------------------`);
    Logger.log(`Tipo: ${res.type.toUpperCase()} -> Tabla: ${res.targetTable}`);
    Logger.log(`Detalle: $${res.amount.toLocaleString()} | ${res.description} | Persona: ${res.person}`);
    if (res.category) Logger.log(`Categoría: ${res.category}`);
    if (res.source) Logger.log(`Fuente ingreso: ${res.source}`);
  }
}

/**
 * Ejecuta esta función para instalar o actualizar el disparador automático según CONFIG.TRIGGER_EVERY_MINUTES
 */
function installTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    if (t.getHandlerFunction() === 'syncBancolombiaEmails') {
      ScriptApp.deleteTrigger(t);
    }
  }

  const minutes = Number(CONFIG.TRIGGER_EVERY_MINUTES) || 10;
  const builder = ScriptApp.newTrigger('syncBancolombiaEmails').timeBased();

  if (minutes >= 60) {
    const hours = Math.max(1, Math.floor(minutes / 60));
    builder.everyHours(hours).create();
    Logger.log(`✅ Disparador instalado: Se ejecutará automáticamente cada ${hours} hora(s).`);
  } else {
    // Valores válidos en Google Apps Script: 1, 5, 10, 15, 30
    const validMinutes = [1, 5, 10, 15, 30].includes(minutes) ? minutes : 10;
    builder.everyMinutes(validMinutes).create();
    Logger.log(`✅ Disparador instalado: Se ejecutará automáticamente cada ${validMinutes} minutos.`);
  }
}

/**
 * Función de prueba manual para enviar una notificación push de prueba al teléfono/app.
 * Selecciónala en el desplegable de funciones de Google Apps Script y presiona "Ejecutar".
 */
function testPushNotification() {
  Logger.log('🔔 Iniciando prueba de despacho de notificación push...');
  const sampleRecord = {
    targetTable: 'tc_expenses',
    amount: 33869,
    description: 'Bold Sa Galu Mic',
    category: 'Entretenimiento/salidas',
    person: 'Compartido',
  };
  sendPushNotification(sampleRecord);
}

// ==============================================================================
// 4. RECORDATORIOS DIARIOS PROGRAMADOS (9:00 AM y 9:00 PM)
// ==============================================================================

/**
 * Envía el recordatorio diario de gastos (7:00 PM hora Colombia)
 */
function sendDailyReminder7pm() {
  if (!CONFIG.APP_BASE_URL) return;
  const cronSecret = CONFIG.CRON_SECRET || CONFIG.NOTIFY_SECRET;
  if (!cronSecret) {
    Logger.log('⚠️ CRON_SECRET no está configurado en Propiedades del Script. Omitiendo recordatorio.');
    return;
  }
  const url = `${CONFIG.APP_BASE_URL.replace(/\/$/, '')}/api/cron-reminder`;
  try {
    const resp = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: `Bearer ${cronSecret}` },
      muteHttpExceptions: true,
    });
    Logger.log(`⏰ Recordatorio 7:00 PM ejecutado (HTTP ${resp.getResponseCode()}): ${resp.getContentText()}`);
  } catch (e) {
    Logger.log(`⚠️ Error despachando recordatorio 7:00 PM: ${e.message}`);
  }
}

/**
 * Instala o actualiza el disparador diario de las 7:00 PM en Google Apps Script
 * Selecciónala en el desplegable de Apps Script y presiona "Ejecutar" una sola vez.
 */
function installDailyReminders() {
  // Limpiar disparadores existentes de recordatorios
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    const fn = t.getHandlerFunction();
    if (fn === 'sendDailyReminder7pm' || fn === 'sendMorningReminder' || fn === 'sendEveningReminder') {
      ScriptApp.deleteTrigger(t);
    }
  }

  // Disparador 7:00 PM / 19:00 (hora Colombia)
  ScriptApp.newTrigger('sendDailyReminder7pm')
    .timeBased()
    .atHour(19)
    .everyDays(1)
    .inTimezone('America/Bogota')
    .create();

  Logger.log('✅ Disparador de recordatorio instalado con éxito para las 7:00 PM (hora Colombia).');
}


