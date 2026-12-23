import type { Category, CurrencyCode, PaymentMethod, TransactionType } from '../types/finance';
import type { RichFinancialSnapshot } from './expenseDiagnostics';
import { auth } from './firebase';
import { compressImageBlob, MAX_VERCEL_PDF_BYTES } from './statementImporter';

export type { RichFinancialSnapshot };

export interface ParsedStatementTransaction {
  date: string;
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

export interface ParsedStatementDebt {
  hasDebtInfo: boolean;
  name: string;
  institution: string;
  totalBalance: number;
  minimumPayment: number;
  dueDate: string;
  cutoffDay: number;
  interestRate: number;
}

export interface ParsedStatementResult {
  bankName: string;
  statementPeriod: string;
  summary: string;
  detectedDebt?: ParsedStatementDebt;
  transactions: ParsedStatementTransaction[];
}

export interface FinancialInsightAction {
  title: string;
  detail: string;
  impactLabel: string;
  area: 'deudas' | 'gastos' | 'ahorro' | 'quincenas';
}

export interface FinancialQuickWin {
  title: string;
  detail: string;
  monthlySavings: number;
}

export interface FinancialInsightsResult {
  headline: string;
  healthSummary: string;
  quickWins?: FinancialQuickWin[];
  priorityActions: FinancialInsightAction[];
  debtStrategy: string;
  quincenaTip: string;
}

export type ShockPlanGoalType = 'reduce_fast' | 'debt_freedom' | 'custom';

export interface ShockPlanCutTarget {
  id: string;
  categoryOrItem: string;
  currentMonthly: number;
  targetMonthly: number;
  monthlySavings: number;
  concreteAction: string;
  difficulty: 'rapido' | 'medio' | 'fuerte';
  matchedCategoryName: string;
}

export interface ShockPlanDebtStep {
  rank: number;
  debtName: string;
  action: string;
  monthlyTarget: number;
}

export interface ShockPlanChecklistItem {
  id: string;
  week: 1 | 2 | 3 | 4;
  title: string;
  detail: string;
  impactCop: number;
}

export interface ShockPlanResult {
  title: string;
  summary: string;
  estimatedMonthlyFreedom: number;
  weeklyVariableCap: number;
  projectedMonthsSaved: number;
  cutTargets: ShockPlanCutTarget[];
  debtAttackSteps: ShockPlanDebtStep[];
  thirtyDayChecklist: ShockPlanChecklistItem[];
}

export interface ShockPlanRequest {
  snapshot: RichFinancialSnapshot;
  goalType: ShockPlanGoalType;
  targetMonthlyCut?: number;
  customGoal?: string;
}

export type FinancialSnapshotPayload = RichFinancialSnapshot;

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(blob);
  });
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const targetUrl = API_BASE ? `${API_BASE}${url}` : url;
  const user = auth.currentUser;
  if (!user) throw new Error('Inicia sesión para utilizar el asesor de IA.');
  const idToken = await user.getIdToken();
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error(
        'El archivo supera el límite de tamaño del servidor de Vercel (4.5 MB). Intenta comprimir el PDF o subir un extracto CSV.'
      );
    }
    if (res.status === 405) {
      throw new Error(
        'Esta URL está en un hosting estático que no ejecuta el backend /api de análisis. Abre la app desplegada en Vercel o configura VITE_API_BASE_URL.'
      );
    }
    throw new Error(data.error || `Error del servidor (${res.status}).`);
  }
  return data;
}

export async function analyzeStatementWithAi(params: {
  blob: Blob;
  mimeType: string;
  fileName: string;
  currency: CurrencyCode;
  defaultMonthKey: string;
  categories: Category[];
}): Promise<ParsedStatementResult> {
  let uploadBlob = params.blob;
  let uploadMime = (params.mimeType || params.blob.type || '').toLowerCase();

  if (uploadMime.startsWith('image/')) {
    const compressed = await compressImageBlob(params.blob, 1800, 0.82);
    uploadBlob = compressed.blob;
    uploadMime = compressed.mimeType;
  } else if (uploadMime === 'application/pdf' && params.blob.size > MAX_VERCEL_PDF_BYTES) {
    throw new Error(
      `El PDF pesa ${(params.blob.size / (1024 * 1024)).toFixed(1)} MB y supera el límite seguro de Vercel (3.2 MB antes de codificar). Descarga el extracto en CSV o sube capturas de las páginas de movimientos.`
    );
  }

  const fileBase64 = await blobToBase64(uploadBlob);
  const raw = await postJson<ParsedStatementResult>('/api/ai/parse-statement', {
    fileBase64,
    mimeType: uploadMime,
    fileName: params.fileName,
    currency: params.currency,
    defaultMonthKey: params.defaultMonthKey,
    categories: params.categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
    })),
  });

  const validMethods: PaymentMethod[] = [
    'transferencia',
    'debito',
    'credito',
    'efectivo',
    'otro',
  ];

  const cleanTxs: ParsedStatementTransaction[] = Array.isArray(raw.transactions)
    ? raw.transactions
        .filter((t) => t && typeof t.amount === 'number' && t.amount > 0 && t.description)
        .map((t) => ({
          date:
            typeof t.date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(t.date)
              ? t.date
              : `${params.defaultMonthKey}-15`,
          description: String(t.description).trim().slice(0, 140),
          amount: Math.round(Math.abs(Number(t.amount)) * 100) / 100,
          type: t.type === 'ingreso' ? 'ingreso' : 'gasto',
          suggestedCategoryName: String(t.suggestedCategoryName || '').trim(),
          paymentMethod: validMethods.includes(t.paymentMethod) ? t.paymentMethod : 'debito',
          isInternalTransfer: Boolean(t.isInternalTransfer),
          isRecurringCandidate: Boolean(t.isRecurringCandidate),
        }))
    : [];

  return {
    bankName: String(raw.bankName || '').trim(),
    statementPeriod: String(raw.statementPeriod || '').trim(),
    summary: String(raw.summary || '').trim(),
    detectedDebt: raw.detectedDebt?.hasDebtInfo ? raw.detectedDebt : undefined,
    transactions: cleanTxs,
  };
}

export async function fetchFinancialInsights(
  snapshot: RichFinancialSnapshot
): Promise<FinancialInsightsResult> {
  return postJson<FinancialInsightsResult>('/api/ai/financial-insights', { snapshot });
}

export async function generateShockPlan(
  request: ShockPlanRequest
): Promise<ShockPlanResult> {
  return postJson<ShockPlanResult>('/api/ai/shock-plan', request);
}

export async function askFinancialAdvisor(params: {
  question: string;
  snapshot: RichFinancialSnapshot;
  activeShockPlan?: {
    title: string;
    estimatedMonthlyFreedom: number;
    weeklyVariableCap: number;
    topCuts: string[];
  } | null;
  history: { role: 'user' | 'assistant'; text: string }[];
}): Promise<{ answer: string }> {
  return postJson<{ answer: string }>('/api/ai/ask', params);
}

export interface QuickEntryAiResult {
  type: TransactionType;
  amount: number;
  description: string;
  suggestedCategoryName: string;
  date: string;
  paymentMethod: PaymentMethod;
  notes: string;
}

export async function parseQuickEntryWithAi(params: {
  text?: string;
  imageBlob?: Blob;
  mimeType?: string;
  currency: CurrencyCode;
  todayDate: string;
  categories: Category[];
}): Promise<QuickEntryAiResult> {
  let imageBase64: string | undefined;
  let uploadMime: string | undefined;

  if (params.imageBlob) {
    const compressed = await compressImageBlob(params.imageBlob, 1400, 0.8);
    imageBase64 = await blobToBase64(compressed.blob);
    uploadMime = compressed.mimeType;
  }

  const raw = await postJson<Partial<QuickEntryAiResult>>('/api/ai/quick-parse', {
    text: params.text?.trim() || undefined,
    imageBase64,
    mimeType: uploadMime,
    currency: params.currency,
    todayDate: params.todayDate,
    categories: params.categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
    })),
  });

  const validMethods: PaymentMethod[] = [
    'transferencia',
    'debito',
    'credito',
    'efectivo',
    'otro',
  ];

  const amount = Math.round(Math.abs(Number(raw.amount ?? 0)) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('No se pudo detectar un monto válido. Escríbelo manualmente para continuar.');
  }

  return {
    type: raw.type === 'ingreso' ? 'ingreso' : 'gasto',
    amount,
    description: String(raw.description || '').trim().slice(0, 140) || 'Movimiento rápido',
    suggestedCategoryName: String(raw.suggestedCategoryName || '').trim(),
    date:
      typeof raw.date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(raw.date)
        ? raw.date
        : params.todayDate,
    paymentMethod: validMethods.includes(raw.paymentMethod as PaymentMethod)
      ? (raw.paymentMethod as PaymentMethod)
      : 'debito',
    notes: String(raw.notes || '').trim().slice(0, 200),
  };
}
