import { getDaysInMonth } from './financeUtils';
import type { Category, PaymentMethod, Transaction, TransactionType } from '../types/finance';

export const MAX_VERCEL_PDF_BYTES = 3.2 * 1024 * 1024; // ~3.2 MB raw PDF -> < 4.5 MB base64 payload

export interface StatementCandidateTx {
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  type: TransactionType;
  suggestedCategoryName: string;
  paymentMethod: PaymentMethod;
  isInternalTransfer?: boolean;
  isRecurringCandidate?: boolean;
  possibleDuplicate?: boolean;
  duplicateReason?: string;
}

export interface ParsedCsvResult {
  bankName: string;
  statementPeriod: string;
  summary: string;
  transactions: StatementCandidateTx[];
}

const INTERNAL_TRANSFER_REGEX =
  /pago\s*(tarjeta|tc|m[ií]nimo|total|cr[eé]dito)|abono\s*(tarjeta|tc)|pse\s*(tarjeta|bancolombia|nu|davivienda|bbva)|transferencia\s+entre\s+cuentas|traslado\s+entre\s+cuentas|pago\s+de\s+obligaci[oó]n/i;

const RECURRING_KEYWORDS_REGEX =
  /netflix|spotify|disney|hbo|max|prime\s*video|amazon\s*prime|apple\.com|icloud|google\s*one|youtube|chatgpt|openai|smart\s*fit|bodytech|gimnasio|claro|movistar|tigo|wom|epm|enel|codensa|vanti|acueducto|gas\s*natural|arriendo|administraci[oó]n|cuota\s*de\s*manejo|seguro/i;

const CATEGORY_KEYWORD_RULES: { pattern: RegExp; match: RegExp; type: TransactionType }[] = [
  {
    pattern: /exito|éxito|carulla|jumbo|metro\b|olimpica|olímpica|d1\b|ara\b|alkosto|makro|supermercado|despensa|mercado|tienda/i,
    match: /mercado|supermercado|despensa/i,
    type: 'gasto',
  },
  {
    pattern: /rappi|uber\s*eats|didi\s*food|restaurante|crepes|wok|juan\s*valdez|starbucks|mcdonald|kfc|burger|domicilio|caf[eé]|bar\b|panader/i,
    match: /restaurante|domicilio|ocio/i,
    type: 'gasto',
  },
  {
    pattern: /uber\b|didi\b|cabify|indrive|terpel|primax|biomax|texaco|gasolina|parqueadero|peaje|transmilenio|metro\s+medell|sitp|mio\b|flypass/i,
    match: /transporte|movilidad/i,
    type: 'gasto',
  },
  {
    pattern: /epm\b|enel|codensa|vanti|acueducto|gas\s*natural|claro|movistar|tigo|wom|etb\b|energ[ií]a|internet|celular/i,
    match: /servicio|internet|hogar/i,
    type: 'gasto',
  },
  {
    pattern: /netflix|spotify|disney|hbo|max\b|prime|apple|icloud|google\s*one|youtube|openai|chatgpt|canva|suscrip/i,
    match: /suscrip|app/i,
    type: 'gasto',
  },
  {
    pattern: /farmatodo|cruz\s*verde|la\s*rebaja|droguer|cl[ií]nica|eps\b|sanitas|sura|colmedica|colm[eé]dica|gimnasio|smart\s*fit|bodytech/i,
    match: /salud|bienestar/i,
    type: 'gasto',
  },
  {
    pattern: /arriendo|inmobiliaria|canon|administraci[oó]n|conjunto/i,
    match: /arriendo|vivienda|renta/i,
    type: 'gasto',
  },
  {
    pattern: /pago\s*(tarjeta|tc|pr[eé]stamo|cr[eé]dito)|cuota\s*de\s*manejo|inter[eé]s|abono\s*capital/i,
    match: /deuda|tarjeta|cr[eé]dito|pr[eé]stamo/i,
    type: 'gasto',
  },
  {
    pattern: /n[oó]mina|salario|sueldo|quincena|pago\s*de\s*empresa/i,
    match: /salario|n[oó]mina/i,
    type: 'ingreso',
  },
  {
    pattern: /honorario|factura|proyecto|freelance/i,
    match: /honorario|proyecto/i,
    type: 'ingreso',
  },
];

export function guessCategoryNameForDescription(
  description: string,
  type: TransactionType,
  categories: Category[]
): string {
  const byType = categories.filter((c) => c.type === type);
  for (const rule of CATEGORY_KEYWORD_RULES) {
    if (rule.type === type && rule.pattern.test(description)) {
      const cat = byType.find((c) => rule.match.test(c.name));
      if (cat) return cat.name;
    }
  }
  return byType[0]?.name ?? '';
}

/**
 * Comprime una imagen usando <canvas> para mantenerse muy por debajo del límite
 * de 4.5 MB de cuerpo HTTP en Vercel Serverless.
 */
export async function compressImageBlob(
  blob: Blob,
  maxEdge = 1800,
  quality = 0.82
): Promise<{ blob: Blob; mimeType: string }> {
  if (!blob.type.startsWith('image/') || typeof document === 'undefined') {
    return { blob, mimeType: blob.type || 'image/jpeg' };
  }
  // Si ya es pequeña (< 800 KB) y es JPEG/WEBP estándar, no recompresionar
  if (
    blob.size < 800 * 1024 &&
    (blob.type === 'image/jpeg' || blob.type === 'image/webp')
  ) {
    return { blob, mimeType: blob.type };
  }

  try {
    const objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen para comprimirla.'));
      el.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      return { blob, mimeType: blob.type };
    }

    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob, mimeType: blob.type };
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);

    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    if (!compressed || compressed.size >= blob.size * 1.15) {
      return { blob, mimeType: blob.type };
    }
    return { blob: compressed, mimeType: 'image/jpeg' };
  } catch {
    return { blob, mimeType: blob.type || 'image/jpeg' };
  }
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(sampleLines: string[]): string {
  const candidates = [';', ',', '\t'];
  let best = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines
      .slice(0, 8)
      .filter((l) => l.trim().length > 0)
      .map((l) => splitCsvLine(l, delim).length);
    if (counts.length === 0) continue;
    const maxCols = Math.max(...counts);
    const consistent = counts.filter((c) => c === maxCols && c >= 2).length;
    const score = maxCols >= 3 ? consistent * 10 + maxCols : 0;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/**
 * Parsea números monetarios colombianos e internacionales:
 * "$ 1.250.000,00" -> 1250000
 * "-45.000" -> -45000
 * "(120,000.50)" -> -120000.5
 * "1,250,000" -> 1250000
 */
export function parseBankAmount(raw: string): number {
  let s = (raw || '').trim();
  if (!s) return NaN;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.includes('-')) {
    negative = true;
  }

  s = s.replace(/[^\d.,]/g, '');
  if (!s) return NaN;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // Formato latino/colombiano: 1.250.000,50
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato US: 1,250,000.50
      s = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const afterComma = s.length - lastComma - 1;
    const commaCount = (s.match(/,/g) || []).length;
    if (commaCount > 1 || afterComma === 3) {
      s = s.replace(/,/g, '');
    } else {
      s = s.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    const afterDot = s.length - lastDot - 1;
    const dotCount = (s.match(/\./g) || []).length;
    if (dotCount > 1 || afterDot === 3) {
      s = s.replace(/\./g, '');
    }
  }

  const num = Number(s);
  if (!Number.isFinite(num)) return NaN;
  return negative ? -Math.abs(num) : num;
}

export function parseBankDate(raw: string, defaultMonthKey: string): string | null {
  const s = (raw || '').trim().split(' ')[0];
  if (!s) return null;

  const fallbackYear = Number(defaultMonthKey.slice(0, 4)) || new Date().getFullYear();
  const fallbackMonth = Number(defaultMonthKey.slice(5, 7)) || new Date().getMonth() + 1;

  // YYYY-MM-DD o YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= getDaysInMonth(y, mo)) {
      return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY o DD-MM-YYYY o DD/MM/YY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= getDaysInMonth(y, mo)) {
      return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM (sin año)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= getDaysInMonth(fallbackYear, mo)) {
      return `${String(fallbackYear).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Solo día num
  if (/^\d{1,2}$/.test(s)) {
    const d = Number(s);
    if (d >= 1 && d <= getDaysInMonth(fallbackYear, fallbackMonth)) {
      return `${defaultMonthKey}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function parseCsvBankStatement(
  rawText: string,
  defaultMonthKey: string,
  categories: Category[],
  fileName = 'extracto.csv'
): ParsedCsvResult {
  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('El archivo CSV no tiene suficientes filas para leer movimientos.');
  }

  const delimiter = detectDelimiter(lines);

  // Buscar la fila de encabezados en las primeras 10 líneas
  let headerIdx = -1;
  let dateCol = -1;
  let descCol = -1;
  let amountCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let typeCol = -1;

  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const cols = splitCsvLine(lines[i], delimiter).map(normalizeHeader);
    const dIdx = cols.findIndex((c) => /fecha|date/.test(c));
    const descIdx = cols.findIndex((c) =>
      /descrip|concepto|comercio|detalle|movimiento|establecimiento|glosa|referencia/.test(c)
    );
    const amtIdx = cols.findIndex((c) => /^(valor|monto|importe|amount|total|valor\s*cop)$/.test(c) || /valor|monto|importe/.test(c));
    const debIdx = cols.findIndex((c) => /debito|cargo|egreso|salida|retiro/.test(c));
    const credIdx = cols.findIndex((c) => /credito|abono|ingreso|entrada|deposito/.test(c));
    const tpIdx = cols.findIndex((c) => /^(tipo|naturaleza|type)$/.test(c));

    if (dIdx !== -1 && (descIdx !== -1 || cols.length >= 3) && (amtIdx !== -1 || debIdx !== -1 || credIdx !== -1)) {
      headerIdx = i;
      dateCol = dIdx;
      descCol = descIdx !== -1 ? descIdx : dIdx === 0 ? 1 : 0;
      amountCol = amtIdx;
      debitCol = debIdx;
      creditCol = credIdx;
      typeCol = tpIdx;
      break;
    }
  }

  // Fallback si no había encabezado reconocible: asumir [fecha, descripción, monto]
  const startRow = headerIdx !== -1 ? headerIdx + 1 : 0;
  if (headerIdx === -1) {
    dateCol = 0;
    descCol = 1;
    amountCol = 2;
  }

  const transactions: StatementCandidateTx[] = [];
  for (let i = startRow; i < lines.length && transactions.length < 400; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;

    const date = parseBankDate(cols[dateCol] ?? '', defaultMonthKey);
    if (!date) continue;

    const description = (cols[descCol] ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!description) continue;

    let signedAmount = NaN;
    if (debitCol !== -1 || creditCol !== -1) {
      const deb = debitCol !== -1 ? Math.abs(parseBankAmount(cols[debitCol] ?? '')) : 0;
      const cred = creditCol !== -1 ? Math.abs(parseBankAmount(cols[creditCol] ?? '')) : 0;
      if (Number.isFinite(deb) && deb > 0) signedAmount = -deb;
      else if (Number.isFinite(cred) && cred > 0) signedAmount = cred;
    }
    if (!Number.isFinite(signedAmount) && amountCol !== -1) {
      signedAmount = parseBankAmount(cols[amountCol] ?? '');
    }
    if (!Number.isFinite(signedAmount) || signedAmount === 0) continue;

    let txType: TransactionType = signedAmount > 0 ? 'ingreso' : 'gasto';
    if (typeCol !== -1) {
      const tpNorm = normalizeHeader(cols[typeCol] ?? '');
      if (/ingr|abon|cred|depos|entrad/.test(tpNorm)) txType = 'ingreso';
      else if (/gast|deb|carg|egr|retir|salid|compr/.test(tpNorm)) txType = 'gasto';
    }

    const amount = Math.round(Math.abs(signedAmount) * 100) / 100;
    transactions.push({
      date,
      description,
      amount,
      type: txType,
      suggestedCategoryName: guessCategoryNameForDescription(description, txType, categories),
      paymentMethod: /credito|cr[eé]dito|tc\b/i.test(fileName) ? 'credito' : 'debito',
      isInternalTransfer: INTERNAL_TRANSFER_REGEX.test(description),
      isRecurringCandidate: RECURRING_KEYWORDS_REGEX.test(description),
    });
  }

  if (transactions.length === 0) {
    throw new Error(
      'No se pudieron detectar movimientos válidos en el CSV. Verifica que tenga columnas de Fecha, Descripción y Valor.'
    );
  }

  const dates = transactions.map((t) => t.date).sort();
  const statementPeriod =
    dates[0].slice(0, 7) === dates[dates.length - 1].slice(0, 7)
      ? dates[0].slice(0, 7)
      : `${dates[0]} a ${dates[dates.length - 1]}`;

  return {
    bankName: fileName.replace(/\.[^.]+$/, '').slice(0, 40) || 'Extracto CSV',
    statementPeriod,
    summary: `Se leyeron ${transactions.length} movimientos directamente desde el archivo CSV (sin consumir cuota de IA).`,
    transactions,
  };
}

function normalizeDescForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function daysBetween(dateA: string, dateB: string): number {
  const [ay, am, ad] = dateA.split('-').map(Number);
  const [by, bm, bd] = dateB.split('-').map(Number);
  const aUtc = Date.UTC(ay || 2026, (am || 1) - 1, ad || 1);
  const bUtc = Date.UTC(by || 2026, (bm || 1) - 1, bd || 1);
  return Math.abs(Math.round((aUtc - bUtc) / 86_400_000));
}

/**
 * Marca posibles duplicados (fecha ±1 día + monto igual + descripción parecida)
 * y posibles transferencias internas / pagos de tarjeta.
 */
export function annotateStatementCandidates(
  candidates: StatementCandidateTx[],
  existingTransactions: Transaction[]
): StatementCandidateTx[] {
  return candidates.map((cand) => {
    const normCand = normalizeDescForMatch(cand.description);
    const candTokens = new Set(normCand.split(' ').filter((w) => w.length >= 3));

    const matchedExisting = existingTransactions.find((tx) => {
      if (tx.type !== cand.type) return false;
      if (Math.abs(tx.amount - cand.amount) > 1) return false;
      const dayDiff = daysBetween(tx.date, cand.date);
      if (dayDiff > 1) return false;
      if (dayDiff === 0) return true;

      const normTx = normalizeDescForMatch(tx.description);
      if (normTx === normCand || normTx.includes(normCand) || normCand.includes(normTx)) {
        return true;
      }
      const txTokens = normTx.split(' ').filter((w) => w.length >= 3);
      return txTokens.some((t) => candTokens.has(t));
    });

    const isInternal =
      Boolean(cand.isInternalTransfer) || INTERNAL_TRANSFER_REGEX.test(cand.description);
    const isRecurring =
      Boolean(cand.isRecurringCandidate) || RECURRING_KEYWORDS_REGEX.test(cand.description);

    return {
      ...cand,
      isInternalTransfer: isInternal,
      isRecurringCandidate: isRecurring,
      possibleDuplicate: Boolean(matchedExisting),
      duplicateReason: matchedExisting
        ? `Coincide con "${matchedExisting.description}" (${matchedExisting.date})`
        : undefined,
    };
  });
}
