import { getDaysInMonth } from './financeUtils';
import {
  VALIDATION_LIMITS,
  type Category,
  type PaymentMethod,
  type QuincenaNumber,
} from '../types/finance';

export type FixedExpenseFrequency = 'mensual' | 'quincenal' | 'semanal' | 'bimestral' | 'anual' | 'unico';
export type FixedExpenseEssentiality = 'esencial' | 'importante' | 'recortable';
export type FixedExpensePayQuincena = 1 | 2 | 'both';
export type FixedExpenseKind = 'fijo' | 'impuesto';

export const DEFAULT_BUDGET_GROUPS = [
  'Servicios públicos',
  'Bancos y deudas',
  'Hogar y familia',
  'Vehículo',
  'Suscripciones y apps',
  'Personales',
] as const;

export interface FixedExpenseItem {
  id: string;
  name: string;
  kind?: FixedExpenseKind;
  budgetGroup?: string;
  isAutomatic?: boolean;
  categoryName: string;
  categoryId: string;
  amount: number; // monto por ocurrencia
  frequency: FixedExpenseFrequency;
  targetMonth?: string; // 'YYYY-MM' cuando frequency === 'unico'
  essentiality: FixedExpenseEssentiality;
  dueDay: number; // 1..31
  payQuincena: FixedExpensePayQuincena;
  paymentMethod: PaymentMethod;
  active: boolean;
  paidPeriods: string[]; // 'YYYY-MM' (mensual/bimestral/anual/semanal/unico) o 'YYYY-MM-Q1' / 'YYYY-MM-Q2' (quincenal o ambos)
  paidAmounts?: Record<string, number>; // periodKey -> monto real pagado
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixedExpensesSummary {
  totalActiveCount: number;
  monthlyTotal: number;
  q1Total: number;
  q2Total: number;
  esencialTotal: number;
  importanteTotal: number;
  recortableTotal: number;
  paidCount: number;
  pendingCount: number;
  paidAmountMonth: number;
  pendingAmountMonth: number;
  q1PendingAmount: number;
  q2PendingAmount: number;
}

const STORAGE_PREFIX = 'moneyflow_fixed_expenses_v1:';

export const FIXED_FREQUENCY_OPTIONS: { value: FixedExpenseFrequency; label: string }[] = [
  { value: 'mensual', label: 'Mensual' },
  { value: 'quincenal', label: 'Quincenal' },
  { value: 'unico', label: 'Solo este mes' },
  { value: 'semanal', label: 'Semanal' },
  { value: 'bimestral', label: 'Bimestral' },
  { value: 'anual', label: 'Anual' },
];

export const FIXED_ESSENTIALITY_OPTIONS: {
  value: FixedExpenseEssentiality;
  label: string;
  description: string;
}[] = [
  {
    value: 'esencial',
    label: 'Esencial',
    description: 'Vivienda, servicios básicos, alimentación mínima, salud obligatoria.',
  },
  {
    value: 'importante',
    label: 'Importante',
    description: 'Útil o difícil de cancelar ya, pero reducible o renegociable.',
  },
  {
    value: 'recortable',
    label: 'Recortable',
    description: 'Suscripciones, ocio, planes premium o gastos eliminables rápido.',
  },
];

export const FIXED_EXPENSE_TEMPLATES: {
  name: string;
  kind?: 'fijo' | 'impuesto';
  categoryName: string;
  frequency: FixedExpenseFrequency;
  essentiality: FixedExpenseEssentiality;
  dueDay: number;
  payQuincena: FixedExpensePayQuincena;
  paymentMethod: PaymentMethod;
  suggestedAmount: number;
  notes: string;
}[] = [
  {
    name: 'Arriendo / Administración',
    categoryName: 'Arriendo / Vivienda',
    frequency: 'mensual',
    essentiality: 'esencial',
    dueDay: 5,
    payQuincena: 2,
    paymentMethod: 'transferencia',
    suggestedAmount: 1100000,
    notes: 'Canon de arrendamiento y administración mensual.',
  },
  {
    name: 'Servicios públicos (agua, luz, gas)',
    categoryName: 'Servicios públicos e internet',
    frequency: 'mensual',
    essentiality: 'esencial',
    dueDay: 18,
    payQuincena: 1,
    paymentMethod: 'transferencia',
    suggestedAmount: 250000,
    notes: 'EPM, Enel, acueducto, gas natural.',
  },
  {
    name: 'Internet hogar y celular',
    categoryName: 'Servicios públicos e internet',
    frequency: 'mensual',
    essentiality: 'importante',
    dueDay: 20,
    payQuincena: 1,
    paymentMethod: 'debito',
    suggestedAmount: 130000,
    notes: 'Revisa si puedes bajar de plan para ahorrar cada mes.',
  },
  {
    name: 'Transporte / Gasolina',
    categoryName: 'Transporte y movilidad',
    frequency: 'quincenal',
    essentiality: 'esencial',
    dueDay: 15,
    payQuincena: 'both',
    paymentMethod: 'debito',
    suggestedAmount: 120000,
    notes: 'Pasajes, TransMilenio/Metro, parqueadero o gasolina.',
  },
  {
    name: 'Mercado base',
    categoryName: 'Mercado y despensa',
    frequency: 'quincenal',
    essentiality: 'esencial',
    dueDay: 16,
    payQuincena: 'both',
    paymentMethod: 'debito',
    suggestedAmount: 350000,
    notes: 'Despensa básica quincenal (D1, Ara, Éxito, plaza).',
  },
  {
    name: 'Suscripciones (streaming / apps)',
    categoryName: 'Suscripciones y apps',
    frequency: 'mensual',
    essentiality: 'recortable',
    dueDay: 15,
    payQuincena: 1,
    paymentMethod: 'credito',
    suggestedAmount: 65000,
    notes: 'Netflix, Spotify, Prime, almacenamiento en la nube, etc.',
  },
  {
    name: 'Gimnasio / Clubes',
    categoryName: 'Salud y bienestar',
    frequency: 'mensual',
    essentiality: 'recortable',
    dueDay: 1,
    payQuincena: 2,
    paymentMethod: 'debito',
    suggestedAmount: 90000,
    notes: 'Evalúa pausar o cambiar a alternativa económica si necesitas flujo.',
  },
  {
    name: 'Seguros / Salud complementaria',
    categoryName: 'Salud y bienestar',
    frequency: 'mensual',
    essentiality: 'importante',
    dueDay: 28,
    payQuincena: 1,
    paymentMethod: 'debito',
    suggestedAmount: 150000,
    notes: 'Medicina prepagada, póliza o seguro obligatorio.',
  },
  {
    name: 'Impuesto predial',
    kind: 'impuesto',
    categoryName: 'Arriendo / Vivienda',
    frequency: 'anual',
    essentiality: 'esencial',
    dueDay: 15,
    payQuincena: 1,
    paymentMethod: 'transferencia',
    suggestedAmount: 1200000,
    notes: 'Se provisiona como equivalente mensual para evitar golpe de caja.',
  },
  {
    name: 'Impuesto vehicular / SOAT',
    kind: 'impuesto',
    categoryName: 'Transporte y movilidad',
    frequency: 'anual',
    essentiality: 'esencial',
    dueDay: 20,
    payQuincena: 1,
    paymentMethod: 'transferencia',
    suggestedAmount: 900000,
    notes: 'Provisión anual de impuesto vehicular, SOAT y tecnomecánica.',
  },
  {
    name: 'Declaración de renta / ICA',
    kind: 'impuesto',
    categoryName: 'Servicios públicos e internet',
    frequency: 'anual',
    essentiality: 'esencial',
    dueDay: 10,
    payQuincena: 2,
    paymentMethod: 'transferencia',
    suggestedAmount: 1500000,
    notes: 'Apartado mensual para obligaciones tributarias ante la DIAN o municipio.',
  },
];

export function getFrequencyLabel(freq: FixedExpenseFrequency): string {
  return FIXED_FREQUENCY_OPTIONS.find((f) => f.value === freq)?.label ?? freq;
}

export function getEssentialityLabel(ess: FixedExpenseEssentiality): string {
  return FIXED_ESSENTIALITY_OPTIONS.find((e) => e.value === ess)?.label ?? ess;
}

export function getMonthlyEquivalent(
  item: Pick<FixedExpenseItem, 'amount' | 'frequency'>
): number {
  const amt = Number.isFinite(item.amount) && item.amount > 0 ? item.amount : 0;
  let monthly = amt;
  switch (item.frequency) {
    case 'quincenal':
      monthly = amt * 2;
      break;
    case 'semanal':
      monthly = amt * 4.33;
      break;
    case 'bimestral':
      monthly = amt / 2;
      break;
    case 'anual':
      monthly = amt / 12;
      break;
    default:
      monthly = amt;
  }
  return Math.round(monthly * 100) / 100;
}

export function isFixedExpenseApplicableToMonth(
  item: Pick<FixedExpenseItem, 'active' | 'frequency' | 'targetMonth'>,
  monthKey: string
): boolean {
  if (!item.active) return false;
  if (item.frequency === 'unico') {
    return !item.targetMonth || item.targetMonth === monthKey;
  }
  return true;
}

export function getQuincenaAllocation(
  item: Pick<FixedExpenseItem, 'amount' | 'frequency' | 'payQuincena' | 'active' | 'targetMonth'>,
  selectedMonth?: string
): { q1: number; q2: number } {
  if (!item.active) return { q1: 0, q2: 0 };
  if (selectedMonth && !isFixedExpenseApplicableToMonth(item, selectedMonth)) {
    return { q1: 0, q2: 0 };
  }
  const monthly = getMonthlyEquivalent(item);
  if (item.frequency === 'quincenal' || item.frequency === 'semanal' || item.payQuincena === 'both') {
    const half = Math.round((monthly / 2) * 100) / 100;
    return { q1: half, q2: Math.round((monthly - half) * 100) / 100 };
  }
  if (item.payQuincena === 1) {
    return { q1: monthly, q2: 0 };
  }
  return { q1: 0, q2: monthly };
}

export function buildFixedPeriodKey(monthKey: string, quincena?: QuincenaNumber): string {
  if (quincena === 1) return `${monthKey}-Q1`;
  if (quincena === 2) return `${monthKey}-Q2`;
  return monthKey;
}

export function isFixedExpensePaidForPeriod(
  item: Pick<FixedExpenseItem, 'frequency' | 'payQuincena' | 'paidPeriods'>,
  monthKey: string,
  quincena?: QuincenaNumber
): boolean {
  const paid = Array.isArray(item.paidPeriods) ? item.paidPeriods : [];
  if (quincena === 1 || quincena === 2) {
    if (paid.includes(buildFixedPeriodKey(monthKey, quincena))) return true;
    // Un gasto mensual marcado a nivel mes cubre su quincena asignada
    if (item.frequency !== 'quincenal' && paid.includes(monthKey)) return true;
    return false;
  }
  if (paid.includes(monthKey)) return true;
  if (item.frequency === 'quincenal' || item.payQuincena === 'both') {
    return paid.includes(`${monthKey}-Q1`) && paid.includes(`${monthKey}-Q2`);
  }
  return (
    paid.includes(`${monthKey}-Q1`) ||
    paid.includes(`${monthKey}-Q2`)
  );
}

export function buildFixedExpenseDate(monthKey: string, dueDay: number, quincena: QuincenaNumber): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;
  const maxDay = getDaysInMonth(y, m);
  let targetDay = Math.max(1, Math.min(maxDay, Math.round(dueDay || 15)));
  const secondPayDay = Math.min(30, maxDay);
  if (quincena === 1 && (targetDay < 15 || targetDay >= secondPayDay)) {
    targetDay = 15;
  } else if (quincena === 2 && targetDay >= 15 && targetDay < secondPayDay) {
    targetDay = secondPayDay;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

export function findCategoryForFixedExpense(
  item: Pick<FixedExpenseItem, 'categoryId' | 'categoryName' | 'name'>,
  categories: Category[]
): Category | undefined {
  const expenseCats = categories.filter((c) => c.type === 'gasto');
  if (expenseCats.length === 0) return undefined;
  if (item.categoryId) {
    const byId = expenseCats.find((c) => c.id === item.categoryId);
    if (byId) return byId;
  }
  const norm = (item.categoryName || item.name).trim().toLowerCase();
  const exact = expenseCats.find((c) => c.name.trim().toLowerCase() === norm);
  if (exact) return exact;
  const partial = expenseCats.find(
    (c) =>
      c.name.trim().toLowerCase().includes(norm) ||
      norm.includes(c.name.trim().toLowerCase())
  );
  return partial ?? expenseCats[0];
}

export function computeFixedExpensesSummary(
  items: FixedExpenseItem[],
  selectedMonth: string
): FixedExpensesSummary {
  let totalActiveCount = 0;
  let monthlyTotal = 0;
  let q1Total = 0;
  let q2Total = 0;
  let esencialTotal = 0;
  let importanteTotal = 0;
  let recortableTotal = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let paidAmountMonth = 0;
  let pendingAmountMonth = 0;
  let q1PendingAmount = 0;
  let q2PendingAmount = 0;

  for (const item of items) {
    if (!isFixedExpenseApplicableToMonth(item, selectedMonth)) continue;
    totalActiveCount += 1;
    const eq = getMonthlyEquivalent(item);
    monthlyTotal += eq;
    const alloc = getQuincenaAllocation(item, selectedMonth);
    q1Total += alloc.q1;
    q2Total += alloc.q2;

    if (item.essentiality === 'esencial') esencialTotal += eq;
    else if (item.essentiality === 'importante') importanteTotal += eq;
    else recortableTotal += eq;

    const paidFull = isFixedExpensePaidForPeriod(item, selectedMonth);
    if (paidFull) {
      paidCount += 1;
      paidAmountMonth += eq;
    } else {
      pendingCount += 1;
      if (item.frequency === 'quincenal' || item.payQuincena === 'both') {
        const q1Paid = isFixedExpensePaidForPeriod(item, selectedMonth, 1);
        const q2Paid = isFixedExpensePaidForPeriod(item, selectedMonth, 2);
        if (q1Paid) paidAmountMonth += alloc.q1;
        else {
          pendingAmountMonth += alloc.q1;
          q1PendingAmount += alloc.q1;
        }
        if (q2Paid) paidAmountMonth += alloc.q2;
        else {
          pendingAmountMonth += alloc.q2;
          q2PendingAmount += alloc.q2;
        }
      } else {
        pendingAmountMonth += eq;
        if (item.payQuincena === 1) q1PendingAmount += eq;
        else q2PendingAmount += eq;
      }
    }
  }

  return {
    totalActiveCount,
    monthlyTotal: Math.round(monthlyTotal * 100) / 100,
    q1Total: Math.round(q1Total * 100) / 100,
    q2Total: Math.round(q2Total * 100) / 100,
    esencialTotal: Math.round(esencialTotal * 100) / 100,
    importanteTotal: Math.round(importanteTotal * 100) / 100,
    recortableTotal: Math.round(recortableTotal * 100) / 100,
    paidCount,
    pendingCount,
    paidAmountMonth: Math.round(paidAmountMonth * 100) / 100,
    pendingAmountMonth: Math.round(pendingAmountMonth * 100) / 100,
    q1PendingAmount: Math.round(q1PendingAmount * 100) / 100,
    q2PendingAmount: Math.round(q2PendingAmount * 100) / 100,
  };
}

export function inferBudgetGroup(
  item: Pick<FixedExpenseItem, 'budgetGroup' | 'categoryName' | 'name' | 'kind'>
): string {
  if (typeof item.budgetGroup === 'string' && item.budgetGroup.trim()) {
    return item.budgetGroup.trim().slice(0, 40);
  }
  const haystack = `${item.categoryName} ${item.name}`;
  if (/servicio|energ[ií]a|agua|luz|\bgas\b|internet|acueducto/i.test(haystack)) {
    return 'Servicios públicos';
  }
  if (/deuda|tarjeta|banco|pr[eé]stamo|cr[eé]dito/i.test(haystack)) {
    return 'Bancos y deudas';
  }
  if (/suscrip|smart\s*fit|chatgpt|google|apple|rappi|netflix|spotify|truecaller|whatsapp|gimnasio/i.test(haystack)) {
    return 'Suscripciones y apps';
  }
  if (/veh[ií]culo|carro|gasolina|lavado|tr[aá]nsito|soat|transporte|movilidad/i.test(haystack)) {
    return 'Vehículo';
  }
  if (/mercado|alimenta|despensa|mam[aá]|familiar|arriendo|vivienda|hogar/i.test(haystack)) {
    return 'Hogar y familia';
  }
  return 'Personales';
}

export function isAutomaticPaymentItem(
  item: Pick<FixedExpenseItem, 'isAutomatic' | 'paymentMethod' | 'categoryName' | 'name' | 'frequency'>
): boolean {
  if (typeof item.isAutomatic === 'boolean') return item.isAutomatic;
  if (item.frequency === 'unico') return false;
  return (
    item.paymentMethod === 'credito' ||
    /suscrip|smart\s*fit|chatgpt|google\s*ai|apple|rappi|netflix|spotify|truecaller|whatsapp|seguro/i.test(
      `${item.categoryName} ${item.name}`
    )
  );
}

export function sanitizeFixedExpenseItem(raw: unknown): FixedExpenseItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const f = raw as Record<string, unknown>;
  const name = typeof f.name === 'string' ? f.name.trim().slice(0, 80) : '';
  if (!name) return null;

  const amountRaw = Number(f.amount ?? 0);
  if (!Number.isFinite(amountRaw) || amountRaw <= 0 || amountRaw > VALIDATION_LIMITS.AMOUNT_MAX) {
    return null;
  }

  const validFreq: FixedExpenseFrequency[] = [
    'mensual',
    'quincenal',
    'semanal',
    'bimestral',
    'anual',
    'unico',
  ];
  const frequency: FixedExpenseFrequency = validFreq.includes(f.frequency as FixedExpenseFrequency)
    ? (f.frequency as FixedExpenseFrequency)
    : 'mensual';

  const validEss: FixedExpenseEssentiality[] = ['esencial', 'importante', 'recortable'];
  const essentiality: FixedExpenseEssentiality = validEss.includes(
    f.essentiality as FixedExpenseEssentiality
  )
    ? (f.essentiality as FixedExpenseEssentiality)
    : 'esencial';

  const validMethods: PaymentMethod[] = ['transferencia', 'debito', 'credito', 'efectivo', 'otro'];
  const paymentMethod: PaymentMethod = validMethods.includes(f.paymentMethod as PaymentMethod)
    ? (f.paymentMethod as PaymentMethod)
    : 'transferencia';

  const dueDayRaw = Number(f.dueDay ?? 15);
  const dueDay = Number.isFinite(dueDayRaw) && dueDayRaw >= 1 && dueDayRaw <= 31 ? Math.round(dueDayRaw) : 15;

  const payQuincena: FixedExpensePayQuincena =
    f.payQuincena === 1 || f.payQuincena === 2 || f.payQuincena === 'both'
      ? f.payQuincena
      : frequency === 'quincenal' || frequency === 'semanal'
        ? 'both'
        : dueDay >= 15 && dueDay < 30
          ? 1
          : 2;

  const targetMonth =
    frequency === 'unico' &&
    typeof f.targetMonth === 'string' &&
    /^[0-9]{4}-[0-9]{2}$/.test(f.targetMonth.trim())
      ? f.targetMonth.trim()
      : undefined;

  const budgetGroup =
    typeof f.budgetGroup === 'string' && f.budgetGroup.trim()
      ? f.budgetGroup.trim().slice(0, 40)
      : undefined;

  const isAutomatic =
    typeof f.isAutomatic === 'boolean' ? f.isAutomatic : undefined;

  const paidPeriods = Array.isArray(f.paidPeriods)
    ? f.paidPeriods
        .filter((p): p is string => typeof p === 'string' && /^[0-9]{4}-[0-9]{2}(-Q[12])?$/.test(p))
        .slice(-120)
    : [];

  let paidAmounts: Record<string, number> | undefined;
  if (f.paidAmounts && typeof f.paidAmounts === 'object' && !Array.isArray(f.paidAmounts)) {
    const entries = Object.entries(f.paidAmounts as Record<string, unknown>)
      .filter(([k, v]) => {
        if (!/^[0-9]{4}-[0-9]{2}(-Q[12])?$/.test(k)) return false;
        const num = Number(v);
        return Number.isFinite(num) && num > 0 && num <= VALIDATION_LIMITS.AMOUNT_MAX;
      })
      .slice(-120);
    if (entries.length > 0) {
      paidAmounts = {};
      for (const [k, v] of entries) {
        paidAmounts[k] = Math.round(Number(v) * 100) / 100;
      }
    }
  }

  const nowIso = new Date().toISOString();

  return {
    id:
      typeof f.id === 'string' && f.id.trim()
        ? f.id.trim().slice(0, 64)
        : `fix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    kind: f.kind === 'impuesto' ? 'impuesto' : 'fijo',
    ...(budgetGroup ? { budgetGroup } : {}),
    ...(isAutomatic !== undefined ? { isAutomatic } : {}),
    categoryName:
      typeof f.categoryName === 'string' ? f.categoryName.trim().slice(0, 60) : 'Servicios públicos e internet',
    categoryId: typeof f.categoryId === 'string' ? f.categoryId.trim().slice(0, 128) : '',
    amount: Math.round(amountRaw * 100) / 100,
    frequency,
    ...(targetMonth ? { targetMonth } : {}),
    essentiality,
    dueDay,
    payQuincena,
    paymentMethod,
    active: f.active === undefined ? true : Boolean(f.active),
    paidPeriods,
    ...(paidAmounts ? { paidAmounts } : {}),
    notes: typeof f.notes === 'string' ? f.notes.trim().slice(0, 240) : '',
    createdAt: typeof f.createdAt === 'string' ? f.createdAt : nowIso,
    updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : nowIso,
  };
}

export function sanitizeFixedExpensesList(raw: unknown): FixedExpenseItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(sanitizeFixedExpenseItem)
    .filter((item): item is FixedExpenseItem => item !== null)
    .slice(0, 120);
}

export function loadFixedExpensesLocal(uid: string): FixedExpenseItem[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeFixedExpensesList(parsed);
  } catch {
    return [];
  }
}

export function saveFixedExpensesLocal(uid: string, list: FixedExpenseItem[]): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}
