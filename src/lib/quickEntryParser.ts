import { getDaysInMonth } from './financeUtils';
import type { Category, PaymentMethod, TransactionType } from '../types/finance';

export interface QuickEntryDraft {
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string;
  suggestedCategoryName: string;
  date: string; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
  notes: string;
  source: 'local' | 'ai';
}

function shiftDateDays(dateStr: string, deltaDays: number): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
  const y = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/** Normalizes Colombian shorthand amounts like "$45.000", "22 mil", "18.5k", "1.5 palos", "22000". */
function parseColombianNumber(numStr: string, unit: string): number {
  let clean = numStr.replace(/\$/g, '').replace(/\s+/g, '').trim();
  if (!clean) return 0;

  const u = unit.toLowerCase();
  const hasMultiplier = /^(k|mil|m|mill[oó]n|millones|palo|palos)$/i.test(u);

  if (hasMultiplier) {
    // When followed by "mil", "k", "palo", "millón", treat single dot/comma with 1-2 digits as decimal
    if (/^\d+[.,]\d{1,2}$/.test(clean)) {
      clean = clean.replace(',', '.');
    } else {
      clean = clean.replace(/[.,]/g, '');
    }
    const base = Number(clean);
    if (!Number.isFinite(base) || base <= 0) return 0;
    if (/^(k|mil)$/i.test(u)) return Math.round(base * 1000 * 100) / 100;
    return Math.round(base * 1_000_000 * 100) / 100;
  }

  // No explicit multiplier: handle Colombian thousand separators (22.000 / 1.250.000,50)
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(clean)) {
    clean = clean.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(clean)) {
    clean = clean.replace(/,/g, '');
  } else if (/^\d+,\d{1,2}$/.test(clean)) {
    clean = clean.replace(',', '.');
  }

  const val = Number(clean);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
}

const INCOME_KEYWORDS =
  /\b(salario|sueldo|quincena|n[oó]mina|nomina|ingreso|pago\s+recibido|me\s+pagaron|recib[ií]|honorarios|comisi[oó]n|venta|bono|prima|freelance|reembolso|devoluci[oó]n)\b/i;

const PAYMENT_METHOD_RULES: { pattern: RegExp; method: PaymentMethod }[] = [
  { pattern: /\b(nequi|daviplata|pse|transf|transferencia|bancolombia|davivienda|bre-?b|llave)\b/i, method: 'transferencia' },
  { pattern: /\b(cr[eé]dito|credito|tc|tarjeta\s+cr[eé]dito|nu\b|rappicard|visa|mastercard|amex)\b/i, method: 'credito' },
  { pattern: /\b(d[eé]bito|debito|tarjeta\s+d[eé]bito|datafono|dat[aá]fono)\b/i, method: 'debito' },
  { pattern: /\b(efectivo|cash|billete|plata)\b/i, method: 'efectivo' },
];

const CATEGORY_RULES: { pattern: RegExp; match: RegExp; type: TransactionType }[] = [
  {
    pattern: /almuerzo|desayuno|cena|comida|corrientazo|rappi|uber\s*eats|didi\s*food|restaurante|crepes|wok|juan\s*valdez|starbucks|mcdonald|kfc|burger|domicilio|caf[eé]|tinto|panader|empanada|pizza|sushi|cerveza|bar\b|ocio|cine/i,
    match: /restaurante|domicilio|ocio|comida|aliment/i,
    type: 'gasto',
  },
  {
    pattern: /exito|éxito|carulla|jumbo|metro\b|olimpica|olímpica|d1\b|ara\b|alkosto|makro|supermercado|despensa|mercado|tienda|fruver|carnicer|plaza/i,
    match: /mercado|supermercado|despensa|aliment/i,
    type: 'gasto',
  },
  {
    pattern: /uber\b|didi\b|cabify|indrive|taxi|bus|buseta|terpel|primax|biomax|texaco|gasolina|tanquear|parqueadero|peaje|transmilenio|sitp|mio\b|flypass|transporte|pasaje/i,
    match: /transporte|movilidad/i,
    type: 'gasto',
  },
  {
    pattern: /epm\b|enel|codensa|vanti|acueducto|agua|luz|energ[ií]a|gas\s*natural|claro|movistar|tigo|wom|etb\b|internet|celular|plan\s+m[oó]vil|arriendo|administraci[oó]n|servicios/i,
    match: /servicio|internet|hogar|vivienda|arriendo/i,
    type: 'gasto',
  },
  {
    pattern: /netflix|spotify|disney|hbo|max\b|prime|apple|icloud|google\s*one|youtube|openai|chatgpt|canva|suscrip|app\b/i,
    match: /suscrip|app|entreten/i,
    type: 'gasto',
  },
  {
    pattern: /farmatodo|cruz\s*verde|la\s*rebaja|droguer|farmacia|medicina|consulta|m[eé]dico|odonto|cl[ií]nica|eps\b|sanitas|sura|colmedica|colm[eé]dica|gimnasio|smart\s*fit|bodytech|salud/i,
    match: /salud|bienestar|farmacia/i,
    type: 'gasto',
  },
  {
    pattern: /cuota|tarjeta|abono\s+deuda|pr[eé]stamo|cr[eé]dito|banco|inter[eé]s/i,
    match: /deuda|cr[eé]dito|tarjeta|pr[eé]stamo/i,
    type: 'gasto',
  },
  {
    pattern: /ropa|zapatos|tenis|camisa|pantal[oó]n|falabella|zara|h&m|mercadolibre|amazon|compra/i,
    match: /ropa|compras|personal|hogar/i,
    type: 'gasto',
  },
  {
    pattern: /salario|sueldo|quincena|n[oó]mina|nomina/i,
    match: /salario|n[oó]mina|quincena|sueldo/i,
    type: 'ingreso',
  },
  {
    pattern: /freelance|honorarios|comisi[oó]n|venta|bono|prima/i,
    match: /extra|freelance|bono|otro|comisi/i,
    type: 'ingreso',
  },
];

export function matchCategoryByHint(
  categories: Category[],
  type: TransactionType,
  hintText: string
): Category | undefined {
  const pool = categories.filter((c) => c.type === type);
  if (pool.length === 0) return undefined;

  const norm = hintText.trim().toLowerCase();
  if (norm) {
    const exact = pool.find((c) => c.name.trim().toLowerCase() === norm);
    if (exact) return exact;
    const partial = pool.find(
      (c) =>
        c.name.trim().toLowerCase().includes(norm) ||
        norm.includes(c.name.trim().toLowerCase())
    );
    if (partial) return partial;
  }

  for (const rule of CATEGORY_RULES) {
    if (rule.type !== type) continue;
    if (rule.pattern.test(hintText)) {
      const matched = pool.find((c) => rule.match.test(c.name));
      if (matched) return matched;
    }
  }
  return pool[0];
}

export function isValidIsoDate(value: string): boolean {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return false;
  const maxDay = getDaysInMonth(year, month);
  return day >= 1 && day <= maxDay && year >= 2000 && year <= 2100;
}

/**
 * Fast local Colombian natural-language parser.
 * Returns null if no valid positive amount can be found so caller can fall back to Gemini AI.
 */
export function parseQuickEntryLocal(
  rawText: string,
  categories: Category[],
  todayDate: string
): QuickEntryDraft | null {
  const text = rawText.trim();
  if (!text) return null;

  // Match first Colombian monetary expression (with optional $ prefix and optional multiplier)
  const amountRegex =
    /(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(mil|k|mill[oó]n|millones|palo|palos|m)?\b/gi;

  let bestAmount = 0;
  let matchedRaw = '';
  let match: RegExpExecArray | null;
  while ((match = amountRegex.exec(text)) !== null) {
    const rawNum = match[1];
    const unit = match[2] || '';
    // Avoid picking single-digit standalone words like "1" or "2" unless attached to a unit or "$"
    const hasCurrencySymbol = match[0].trim().startsWith('$');
    const numericVal = parseColombianNumber(rawNum, unit);
    if (numericVal <= 0) continue;
    if (!hasCurrencySymbol && !unit && numericVal < 100 && !/[.,]\d{3}/.test(rawNum)) {
      continue;
    }
    bestAmount = numericVal;
    matchedRaw = match[0];
    break;
  }

  if (bestAmount <= 0 || bestAmount > 1_000_000_000) {
    return null;
  }

  const type: TransactionType = INCOME_KEYWORDS.test(text) ? 'ingreso' : 'gasto';

  let paymentMethod: PaymentMethod = 'debito';
  for (const rule of PAYMENT_METHOD_RULES) {
    if (rule.pattern.test(text)) {
      paymentMethod = rule.method;
      break;
    }
  }

  let date = isValidIsoDate(todayDate) ? todayDate : new Date().toISOString().slice(0, 10);
  if (/\b(antier|anteayer)\b/i.test(text)) {
    date = shiftDateDays(date, -2);
  } else if (/\bayer\b/i.test(text)) {
    date = shiftDateDays(date, -1);
  }

  // Build clean human-readable description stripping amount, date words, and payment shorthand
  let description = text
    .replace(matchedRaw, ' ')
    .replace(/\b(antier|anteayer|ayer|hoy|por|con|en|de|el|la|un|una)\b/gi, ' ')
    .replace(/\b(nequi|daviplata|pse|efectivo|cash|d[eé]bito|debito|cr[eé]dito|credito|tc|transferencia|transf|bre-?b)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '')
    .trim();

  if (!description) {
    description = type === 'ingreso' ? 'Ingreso rápido' : 'Gasto rápido';
  } else {
    description = description.charAt(0).toUpperCase() + description.slice(1);
  }

  const matchedCat = matchCategoryByHint(categories, type, text);

  return {
    type,
    amount: bestAmount,
    description: description.slice(0, 140),
    categoryId: matchedCat?.id ?? '',
    suggestedCategoryName: matchedCat?.name ?? '',
    date,
    paymentMethod,
    notes: 'Registro rápido',
    source: 'local',
  };
}
