import type { DebtItem } from './debtsStore';
import { computeWeeklyPocketBudget, computeZeroBasedCashFlow } from './expenseDiagnostics';
import type { FixedExpenseItem } from './fixedExpensesStore';
import { VALIDATION_LIMITS, type Category, type QuincenaFilter, type Transaction } from '../types/finance';

export interface QuincenaBudgetOverride {
  q1: number;
  q2: number;
}

export type QuincenaBudgetMap = Record<string, QuincenaBudgetOverride>;

const STORAGE_PREFIX = 'moneyflow_qbudgets_v1:';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function sanitizeQuincenaBudgets(raw: unknown): QuincenaBudgetMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: QuincenaBudgetMap = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 120);
  for (const [key, val] of entries) {
    if (!VALIDATION_LIMITS.ID_PATTERN.test(key) || key.length > VALIDATION_LIMITS.ID_MAX) continue;
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as Record<string, unknown>;
    const q1Raw = Number(obj.q1 ?? 0);
    const q2Raw = Number(obj.q2 ?? 0);
    const q1 =
      Number.isFinite(q1Raw) && q1Raw >= 0 && q1Raw <= VALIDATION_LIMITS.AMOUNT_MAX
        ? round2(q1Raw)
        : 0;
    const q2 =
      Number.isFinite(q2Raw) && q2Raw >= 0 && q2Raw <= VALIDATION_LIMITS.AMOUNT_MAX
        ? round2(q2Raw)
        : 0;
    if (q1 > 0 || q2 > 0) {
      result[key] = { q1, q2 };
    }
  }
  return result;
}

export function loadQuincenaBudgetsLocal(uid: string): QuincenaBudgetMap {
  if (!uid || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    return sanitizeQuincenaBudgets(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveQuincenaBudgetsLocal(uid: string, map: QuincenaBudgetMap): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(sanitizeQuincenaBudgets(map)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCategoryQuincenaCap(
  category: Pick<Category, 'id' | 'monthlyBudget'>,
  quincena: 1 | 2,
  overrides: QuincenaBudgetMap
): { cap: number; isCustom: boolean } {
  const custom = overrides[category.id];
  if (custom && (custom.q1 > 0 || custom.q2 > 0)) {
    return {
      cap: quincena === 1 ? custom.q1 : custom.q2,
      isCustom: true,
    };
  }
  const monthly = Number.isFinite(category.monthlyBudget) && category.monthlyBudget > 0
    ? category.monthlyBudget
    : 0;
  const half = round2(monthly / 2);
  return {
    cap: quincena === 1 ? half : round2(monthly - half),
    isCustom: false,
  };
}

export type QuincenaBudgetStatus = 'ok' | 'warning' | 'exceeded' | 'unbudgeted';

export interface QuincenaBudgetRow {
  categoryId: string;
  name: string;
  color: string;
  monthlyBudget: number;
  q1Planned: number;
  q2Planned: number;
  planned: number;
  spent: number;
  remaining: number;
  pct: number;
  status: QuincenaBudgetStatus;
  isCustom: boolean;
}

export interface QuincenaBudgetSummary {
  rows: QuincenaBudgetRow[];
  totalPlanned: number;
  totalSpent: number;
  totalRemaining: number;
  overallPct: number;
  overrunCategories: QuincenaBudgetRow[];
  warningCategories: QuincenaBudgetRow[];
}

export function computeQuincenaBudgetSummary(params: {
  selectedMonth: string;
  quincena: QuincenaFilter;
  categories: Category[];
  transactions: Transaction[];
  overrides: QuincenaBudgetMap;
  alertThresholdPct: number;
}): QuincenaBudgetSummary {
  const { selectedMonth, quincena, categories, transactions, overrides, alertThresholdPct } = params;
  const expenseCats = categories.filter((c) => c.type === 'gasto');

  const spendMap = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.monthKey !== selectedMonth || tx.type !== 'gasto') continue;
    if (quincena !== 'all' && tx.quincena !== quincena) continue;
    spendMap.set(tx.categoryId, (spendMap.get(tx.categoryId) ?? 0) + tx.amount);
  }

  const rows: QuincenaBudgetRow[] = expenseCats.map((cat) => {
    const q1Info = getCategoryQuincenaCap(cat, 1, overrides);
    const q2Info = getCategoryQuincenaCap(cat, 2, overrides);
    const isCustom = q1Info.isCustom || q2Info.isCustom;
    const q1Planned = q1Info.cap;
    const q2Planned = q2Info.cap;
    const planned =
      quincena === 1
        ? q1Planned
        : quincena === 2
          ? q2Planned
          : round2(q1Planned + q2Planned);
    const spent = round2(spendMap.get(cat.id) ?? 0);
    const remaining = round2(planned - spent);
    const pct = planned > 0 ? round2((spent / planned) * 100) : 0;

    let status: QuincenaBudgetStatus = 'unbudgeted';
    if (planned > 0) {
      if (pct >= 100 || spent > planned) status = 'exceeded';
      else if (pct >= alertThresholdPct) status = 'warning';
      else status = 'ok';
    }

    return {
      categoryId: cat.id,
      name: cat.name,
      color: cat.color,
      monthlyBudget: isCustom ? round2(q1Planned + q2Planned) : cat.monthlyBudget,
      q1Planned,
      q2Planned,
      planned,
      spent,
      remaining,
      pct,
      status,
      isCustom,
    };
  });

  const severityOrder: Record<QuincenaBudgetStatus, number> = {
    exceeded: 0,
    warning: 1,
    ok: 2,
    unbudgeted: 3,
  };

  rows.sort((a, b) => {
    const sevDiff = severityOrder[a.status] - severityOrder[b.status];
    if (sevDiff !== 0) return sevDiff;
    if (a.planned > 0 && b.planned > 0 && b.pct !== a.pct) return b.pct - a.pct;
    if (b.spent !== a.spent) return b.spent - a.spent;
    return a.name.localeCompare(b.name, 'es');
  });

  const budgetedRows = rows.filter((r) => r.planned > 0);
  const totalPlanned = round2(budgetedRows.reduce((acc, r) => acc + r.planned, 0));
  const totalSpent = round2(rows.reduce((acc, r) => acc + r.spent, 0));
  const totalRemaining = round2(totalPlanned - totalSpent);
  const overallPct = totalPlanned > 0 ? round2((totalSpent / totalPlanned) * 100) : 0;

  return {
    rows,
    totalPlanned,
    totalSpent,
    totalRemaining,
    overallPct,
    overrunCategories: rows.filter((r) => r.status === 'exceeded'),
    warningCategories: rows.filter((r) => r.status === 'warning'),
  };
}

export interface QuickSpendDecision {
  quincenaFreeBefore: number;
  quincenaFreeAfter: number;
  weeklyRemainingBefore: number;
  weeklyRemainingAfter: number;
  hasBaseline: boolean;
  verdict: 'si' | 'cuidado' | 'no';
  headline: string;
  detail: string;
}

export function computeQuickSpendDecision(params: {
  amount: number;
  selectedMonth: string;
  activeQuincena: 1 | 2;
  todayStr: string;
  transactions: Transaction[];
  fixedExpenses: FixedExpenseItem[];
  debts: DebtItem[];
  globalBudget: number;
  extraMonthlyDebtBudget?: number;
  shockPlanWeeklyCap?: number;
}): QuickSpendDecision {
  const {
    amount,
    selectedMonth,
    activeQuincena,
    todayStr,
    transactions,
    fixedExpenses,
    debts,
    globalBudget,
    extraMonthlyDebtBudget = 0,
    shockPlanWeeklyCap = 0,
  } = params;

  const spend = Number.isFinite(amount) && amount > 0 ? round2(amount) : 0;

  const cf = computeZeroBasedCashFlow({
    selectedMonth,
    transactions,
    fixedExpenses,
    debts,
  });

  const weekly = computeWeeklyPocketBudget({
    selectedMonth,
    todayStr,
    transactions,
    fixedExpenses,
    debts,
    globalBudget,
    extraMonthlyDebtBudget,
    shockPlanWeeklyCap,
  });

  const isAutomated = (tx: Transaction) =>
    /^(gasto fijo:|pago deuda:)/i.test((tx.description || '').trim());

  let qVariableSpent = 0;
  for (const tx of transactions) {
    if (tx.monthKey !== selectedMonth || tx.type !== 'gasto' || tx.quincena !== activeQuincena) {
      continue;
    }
    if (isAutomated(tx)) continue;
    qVariableSpent += tx.amount;
  }
  qVariableSpent = round2(qVariableSpent);

  const qIncome = activeQuincena === 1 ? cf.q1Income : cf.q2Income;
  const qFixed = activeQuincena === 1 ? cf.fixedQ1 : cf.fixedQ2;
  const qDebts = activeQuincena === 1 ? cf.debtQ1Payments : cf.debtQ2Payments;

  const hasIncomeBaseline = qIncome > 0;
  const hasGlobalFallback = !hasIncomeBaseline && globalBudget > 0;
  const hasBaseline = hasIncomeBaseline || hasGlobalFallback || weekly.status !== 'unconfigured';

  const baseForQ = hasIncomeBaseline
    ? qIncome
    : hasGlobalFallback
      ? round2(globalBudget / 2)
      : 0;

  const quincenaFreeBefore = hasIncomeBaseline || hasGlobalFallback
    ? round2(baseForQ - qFixed - qDebts - qVariableSpent)
    : 0;
  const quincenaFreeAfter = round2(quincenaFreeBefore - spend);

  const weeklyRemainingBefore = weekly.status !== 'unconfigured' ? weekly.remaining : 0;
  const weeklyRemainingAfter = round2(weeklyRemainingBefore - spend);

  if (!hasBaseline) {
    return {
      quincenaFreeBefore: 0,
      quincenaFreeAfter: -spend,
      weeklyRemainingBefore: 0,
      weeklyRemainingAfter: -spend,
      hasBaseline: false,
      verdict: 'cuidado',
      headline: 'Configura ingresos o presupuesto',
      detail: 'Registra tu ingreso quincenal o tu presupuesto mensual para saber con certeza si te alcanza.',
    };
  }

  if (spend === 0) {
    if ((hasIncomeBaseline || hasGlobalFallback) && quincenaFreeBefore < 0) {
      return {
        quincenaFreeBefore,
        quincenaFreeAfter: quincenaFreeBefore,
        weeklyRemainingBefore,
        weeklyRemainingAfter: weeklyRemainingBefore,
        hasBaseline: true,
        verdict: 'no',
        headline: 'Quincena en déficit',
        detail: 'Ya comprometiste o gastaste más de lo disponible en esta quincena. Evita nuevos gastos variables.',
      };
    }
    if (weekly.status === 'exceeded') {
      return {
        quincenaFreeBefore,
        quincenaFreeAfter: quincenaFreeBefore,
        weeklyRemainingBefore,
        weeklyRemainingAfter: weeklyRemainingBefore,
        hasBaseline: true,
        verdict: 'cuidado',
        headline: 'Cupo semanal excedido',
        detail: 'Aún puedes revisar tu libre quincenal, pero ya superaste tu tope de esta semana.',
      };
    }
    return {
      quincenaFreeBefore,
      quincenaFreeAfter: quincenaFreeBefore,
      weeklyRemainingBefore,
      weeklyRemainingAfter: weeklyRemainingBefore,
      hasBaseline: true,
      verdict: 'si',
      headline: 'Tienes margen disponible',
      detail: 'Escribe un valor para comprobar en 1 segundo cómo quedaría tu saldo antes de pagar.',
    };
  }

  const exceedsQuincena = (hasIncomeBaseline || hasGlobalFallback) && quincenaFreeAfter < 0;
  const exceedsWeekly = weekly.status !== 'unconfigured' && weeklyRemainingAfter < 0;
  const tightQuincena =
    (hasIncomeBaseline || hasGlobalFallback) &&
    quincenaFreeBefore > 0 &&
    quincenaFreeAfter < quincenaFreeBefore * 0.2;

  if (exceedsQuincena) {
    return {
      quincenaFreeBefore,
      quincenaFreeAfter,
      weeklyRemainingBefore,
      weeklyRemainingAfter,
      hasBaseline: true,
      verdict: 'no',
      headline: 'Mejor no hacerlo ahora',
      detail: 'Este gasto dejaría tu quincena en negativo. Evalúa aplazarlo para la próxima quincena o recortar otra partida.',
    };
  }

  if (exceedsWeekly || tightQuincena) {
    return {
      quincenaFreeBefore,
      quincenaFreeAfter,
      weeklyRemainingBefore,
      weeklyRemainingAfter,
      hasBaseline: true,
      verdict: 'cuidado',
      headline: 'Con cuidado: reduce tu margen',
      detail: exceedsWeekly
        ? 'Cabe en tu quincena, pero te saca de tu cupo semanal de bolsillo.'
        : 'Deja menos del 20% libre en tu quincena; úsalo solo si es prioritario.',
    };
  }

  return {
    quincenaFreeBefore,
    quincenaFreeAfter,
    weeklyRemainingBefore,
    weeklyRemainingAfter,
    hasBaseline: true,
    verdict: 'si',
    headline: 'Sí puedes hacer este gasto',
    detail: 'Se mantiene dentro de tu disponible quincenal y respeta tu cupo semanal.',
  };
}
