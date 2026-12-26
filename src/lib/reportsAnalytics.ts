import type { DebtItem } from './debtsStore';
import { formatShortMonthLabel, getRecentMonthKeys } from './financeUtils';
import { computeFixedExpensesSummary, type FixedExpenseItem } from './fixedExpensesStore';
import type { SavingsGoal, SavingsPlanState } from './savingsPlan';
import type { Category, QuincenaFilter, Transaction } from '../types/finance';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ParetoCategoryItem {
  categoryId: string;
  name: string;
  color: string;
  amount: number;
  sharePct: number;
  cumulativePct: number;
  isVitalFew: boolean;
}

export interface ExpenseParetoResult {
  items: ParetoCategoryItem[];
  total: number;
  vitalCount: number;
  vitalSharePct: number;
}

export function computeExpensePareto(params: {
  transactions: Transaction[];
  categories: Category[];
  selectedMonth: string;
  quincena?: QuincenaFilter;
}): ExpenseParetoResult {
  const { transactions, categories, selectedMonth, quincena = 'all' } = params;
  const catMeta = new Map<string, { name: string; color: string }>();
  for (const c of categories) {
    catMeta.set(c.id, { name: c.name, color: c.color });
  }

  const buckets = new Map<string, { name: string; color: string; amount: number }>();
  let total = 0;

  for (const tx of transactions) {
    if (tx.monthKey !== selectedMonth || tx.type !== 'gasto') continue;
    if (quincena !== 'all' && tx.quincena !== quincena) continue;
    total += tx.amount;
    const meta = catMeta.get(tx.categoryId);
    const prev = buckets.get(tx.categoryId);
    if (prev) {
      prev.amount += tx.amount;
    } else {
      buckets.set(tx.categoryId, {
        name: meta?.name ?? tx.categoryName,
        color: meta?.color ?? '#334155',
        amount: tx.amount,
      });
    }
  }

  total = round2(total);
  if (total <= 0) {
    return { items: [], total: 0, vitalCount: 0, vitalSharePct: 0 };
  }

  const sorted = Array.from(buckets.entries())
    .map(([categoryId, data]) => ({ categoryId, ...data }))
    .sort((a, b) => b.amount - a.amount);

  let cumulative = 0;
  let reached80 = false;
  let vitalCount = 0;
  let vitalSharePct = 0;

  const items: ParetoCategoryItem[] = sorted.map((entry) => {
    const amount = round2(entry.amount);
    const sharePct = round2((amount / total) * 100);
    cumulative = Math.min(100, round2(cumulative + sharePct));
    const isVitalFew = !reached80;
    if (!reached80) {
      vitalCount += 1;
      vitalSharePct = cumulative;
      if (cumulative >= 80) {
        reached80 = true;
      }
    }
    return {
      categoryId: entry.categoryId,
      name: entry.name,
      color: entry.color,
      amount,
      sharePct,
      cumulativePct: cumulative,
      isVitalFew,
    };
  });

  return {
    items,
    total,
    vitalCount,
    vitalSharePct: round2(vitalSharePct),
  };
}

export interface DebtHistoryPoint {
  monthKey: string;
  label: string;
  balance: number;
  paidInMonth: number;
}

export interface DebtReductionHistoryResult {
  points: DebtHistoryPoint[];
  startBalance: number;
  currentBalance: number;
  totalReduced: number;
  reductionPct: number;
  trend: 'bajando' | 'estable' | 'sin_datos';
}

export function computeDebtReductionHistory(params: {
  debts: DebtItem[];
  transactions: Transaction[];
  selectedMonth: string;
  monthsSpan: 6 | 12;
}): DebtReductionHistoryResult {
  const { debts, transactions, selectedMonth, monthsSpan } = params;
  const keys = getRecentMonthKeys(selectedMonth, monthsSpan);

  if (debts.length === 0) {
    return {
      points: keys.map((monthKey) => ({
        monthKey,
        label: formatShortMonthLabel(monthKey),
        balance: 0,
        paidInMonth: 0,
      })),
      startBalance: 0,
      currentBalance: 0,
      totalReduced: 0,
      reductionPct: 0,
      trend: 'sin_datos',
    };
  }

  // Build map of payments per month from explicit debt.payments (with fallback to "Pago deuda: <name>" txs)
  const paidByMonth = new Map<string, number>();
  for (const k of keys) paidByMonth.set(k, 0);

  for (const debt of debts) {
    if (Array.isArray(debt.payments) && debt.payments.length > 0) {
      for (const p of debt.payments) {
        const mk = p.date.slice(0, 7);
        if (paidByMonth.has(mk)) {
          paidByMonth.set(mk, (paidByMonth.get(mk) ?? 0) + Math.max(0, p.amount));
        }
      }
    } else {
      const prefix = `pago deuda: ${debt.name.trim().toLowerCase()}`;
      for (const tx of transactions) {
        if (tx.type !== 'gasto' || !paidByMonth.has(tx.monthKey)) continue;
        if ((tx.description || '').trim().toLowerCase().startsWith(prefix)) {
          paidByMonth.set(tx.monthKey, (paidByMonth.get(tx.monthKey) ?? 0) + tx.amount);
        }
      }
    }
  }

  const currentBalance = round2(
    debts.reduce((acc, d) => acc + Math.max(0, d.remainingAmount), 0)
  );

  // Walk backward from the latest month to reconstruct end-of-month total balance
  const pointsReverse: DebtHistoryPoint[] = [];
  let runningEndBalance = currentBalance;

  for (let i = keys.length - 1; i >= 0; i--) {
    const mk = keys[i];
    const paidInMonth = round2(paidByMonth.get(mk) ?? 0);
    pointsReverse.push({
      monthKey: mk,
      label: formatShortMonthLabel(mk),
      balance: round2(runningEndBalance),
      paidInMonth,
    });
    runningEndBalance = round2(runningEndBalance + paidInMonth);
  }

  const points = pointsReverse.reverse();
  const startBalance = round2(runningEndBalance);
  const totalReduced = round2(Math.max(0, startBalance - currentBalance));
  const reductionPct = startBalance > 0 ? round2((totalReduced / startBalance) * 100) : 0;

  let trend: DebtReductionHistoryResult['trend'] = 'sin_datos';
  if (totalReduced > 0) trend = 'bajando';
  else if (currentBalance > 0) trend = 'estable';

  return {
    points,
    startBalance,
    currentBalance,
    totalReduced,
    reductionPct,
    trend,
  };
}

export interface EmergencyFundStatus {
  monthlyEssentialBase: number;
  baseSource: 'esenciales' | 'fijos' | 'gastos_promedio' | 'sin_base';
  target3Months: number;
  target6Months: number;
  existingGoal: SavingsGoal | null;
  savedAmount: number;
  monthsCovered: number;
  pctOf3m: number;
  pctOf6m: number;
  suggestedBiweeklyFor3m: number;
}

const EMERGENCY_NAME_REGEX = /emergenc|colch[oó]n|imprevist|respaldo/i;

export function computeEmergencyFundStatus(params: {
  savingsPlan: SavingsPlanState;
  fixedExpenses: FixedExpenseItem[];
  transactions: Transaction[];
  selectedMonth: string;
}): EmergencyFundStatus {
  const { savingsPlan, fixedExpenses, transactions, selectedMonth } = params;
  const fixedSummary = computeFixedExpensesSummary(fixedExpenses, selectedMonth);

  let monthlyEssentialBase = 0;
  let baseSource: EmergencyFundStatus['baseSource'] = 'sin_base';

  if (fixedSummary.esencialTotal > 0) {
    monthlyEssentialBase = round2(fixedSummary.esencialTotal);
    baseSource = 'esenciales';
  } else if (fixedSummary.esencialTotal + fixedSummary.importanteTotal > 0) {
    monthlyEssentialBase = round2(fixedSummary.esencialTotal + fixedSummary.importanteTotal);
    baseSource = 'fijos';
  } else {
    const recent3 = getRecentMonthKeys(selectedMonth, 3);
    const monthTotals = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type !== 'gasto' || !recent3.includes(tx.monthKey)) continue;
      monthTotals.set(tx.monthKey, (monthTotals.get(tx.monthKey) ?? 0) + tx.amount);
    }
    if (monthTotals.size > 0) {
      const sum = Array.from(monthTotals.values()).reduce((a, v) => a + v, 0);
      monthlyEssentialBase = round2(sum / monthTotals.size);
      baseSource = 'gastos_promedio';
    }
  }

  const target3Months = round2(monthlyEssentialBase * 3);
  const target6Months = round2(monthlyEssentialBase * 6);
  const existingGoal =
    savingsPlan.goals.find((g) => EMERGENCY_NAME_REGEX.test(g.name)) ?? null;
  const savedAmount = round2(existingGoal?.savedAmount ?? 0);
  const monthsCovered =
    monthlyEssentialBase > 0 ? round2(savedAmount / monthlyEssentialBase) : 0;
  const pctOf3m = target3Months > 0 ? Math.min(100, round2((savedAmount / target3Months) * 100)) : 0;
  const pctOf6m = target6Months > 0 ? Math.min(100, round2((savedAmount / target6Months) * 100)) : 0;

  // Suggest building 3 months over 12 months (24 quincenas)
  const remaining3m = Math.max(0, target3Months - savedAmount);
  const suggestedBiweeklyFor3m = remaining3m > 0 ? Math.round(remaining3m / 24) : 0;

  return {
    monthlyEssentialBase,
    baseSource,
    target3Months,
    target6Months,
    existingGoal,
    savedAmount,
    monthsCovered,
    pctOf3m,
    pctOf6m,
    suggestedBiweeklyFor3m,
  };
}
