import { computeDebtStatus, type DebtItem } from './debtsStore';
import {
  DEFAULT_DEBT_PLAN_CONFIG,
  simulateDebtPayoff,
  type DebtPlanConfig,
  type DebtStrategyMode,
} from './debtStrategy';
import { getRecentMonthKeys, getTodayDateStr } from './financeUtils';
import {
  computeFixedExpensesSummary,
  getMonthlyEquivalent,
  getQuincenaAllocation,
  isFixedExpenseApplicableToMonth,
  type FixedExpenseItem,
} from './fixedExpensesStore';
import { computePaymentCalendar } from './paymentCalendar';
import { computeQuincenaBudgetSummary, type QuincenaBudgetMap } from './quincenaBudget';
import { computeEmergencyFundStatus, computeExpensePareto } from './reportsAnalytics';
import { computeMonthlySavingsSummary, type SavingsPlanState } from './savingsPlan';
import type { Category, CurrencyCode, Transaction } from '../types/finance';

export interface AntExpenseItem {
  description: string;
  categoryName: string;
  count: number;
  averageAmount: number;
  monthlyTotal: number;
  annualProjection: number;
}

export interface RecurringMerchantItem {
  merchantKey: string;
  displayName: string;
  categoryName: string;
  count: number;
  distinctMonths: number;
  averageAmount: number;
  totalSpent: number;
  monthlyAverage: number;
}

export interface CategorySpikeItem {
  categoryId: string;
  categoryName: string;
  currentSpent: number;
  previousAvg: number;
  deltaAmount: number;
  deltaPct: number;
}

export interface SixMonthPoint {
  monthKey: string;
  income: number;
  expense: number;
  net: number;
}

export interface ZeroBasedCashFlow {
  monthlyIncome: number;
  q1Income: number;
  q2Income: number;
  fixedTotal: number;
  fixedEssential: number;
  fixedImportant: number;
  fixedCuttable: number;
  fixedQ1: number;
  fixedQ2: number;
  debtMonthlyPayments: number;
  debtQ1Payments: number;
  debtQ2Payments: number;
  debtMonthlyInterestBurn: number;
  variableExpense: number;
  freeCashFlow: number;
  q1Free: number;
  q2Free: number;
  quickCutPotential: number;
}

export interface RichFinancialSnapshot {
  selectedMonth: string;
  currency: CurrencyCode;
  monthIncome: number;
  monthExpense: number;
  netBalance: number;
  q1Income: number;
  q1Expense: number;
  q2Income: number;
  q2Expense: number;
  globalBudget: number;
  topExpenseCategories: { name: string; spent: number; budget: number }[];
  debts: {
    name: string;
    institution: string;
    remainingAmount: number;
    monthlyPayment: number;
    interestRate: number;
    monthlyInterestCost: number;
    insufficientPayment: boolean;
    dueDay: number;
    nextDueDate: string;
    status: string;
  }[];
  debtPlanSummary: {
    strategy: DebtStrategyMode;
    extraMonthlyBudget: number;
    totalMonthlyMinimums: number;
    monthlyInterestBurn: number;
    totalMonthsWithPlan: number | null;
    debtFreeMonthKey: string | null;
    interestSaved: number;
    monthsSaved: number;
    recommendedStrategy: string;
    orderedPriority: {
      rank: number;
      name: string;
      remainingAmount: number;
      interestRate: number;
      monthlyPayment: number;
      monthlyInterestCost: number;
      payoffMonthKey: string | null;
    }[];
  };
  fixedExpensesSummary: {
    count: number;
    monthlyTotal: number;
    esencialTotal: number;
    importanteTotal: number;
    recortableTotal: number;
    pendingAmountMonth: number;
    items: {
      name: string;
      categoryName: string;
      monthlyAmount: number;
      essentiality: string;
      frequency: string;
      payQuincena: string;
    }[];
  };
  cashFlow: ZeroBasedCashFlow;
  sixMonthHistory: SixMonthPoint[];
  antExpenses: AntExpenseItem[];
  recurringMerchants: RecurringMerchantItem[];
  categorySpikes: CategorySpikeItem[];
  savingsPlan: {
    monthlyTarget: number;
    effectiveMonthlySaved: number;
    goalsCount: number;
    totalGoalRemaining: number;
  };
  paretoSummary?: {
    vitalCount: number;
    vitalSharePct: number;
    topCategories: { name: string; amount: number; sharePct: number; cumulativePct: number }[];
  };
  calendarLoad?: {
    q1Total: number;
    q2Total: number;
    overloadSide: 'balanced' | 'q1' | 'q2';
    upcoming7DaysCount: number;
  };
  emergencyFundMonthsCovered?: number;
  quincenaOverruns?: { name: string; spent: number; cap: number; pct: number }[];
}

function normalizeMerchantKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0-9]+/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\b(pago|compra|pos|pse|deb|cred|trans|transferencia|suc|bogota|medellin|cali|colombia|co)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAntExpenseThreshold(currency: CurrencyCode): number {
  switch (currency) {
    case 'COP':
      return 35000;
    case 'CLP':
      return 9000;
    case 'ARS':
      return 12000;
    case 'MXN':
      return 220;
    case 'PEN':
      return 35;
    case 'EUR':
    case 'USD':
      return 12;
    default:
      return 35000;
  }
}

export function detectAntExpenses(
  transactions: Transaction[],
  selectedMonth: string,
  currency: CurrencyCode
): AntExpenseItem[] {
  const threshold = getAntExpenseThreshold(currency);
  const buckets = new Map<
    string,
    { display: string; categoryName: string; amounts: number[] }
  >();

  for (const tx of transactions) {
    if (tx.monthKey !== selectedMonth || tx.type !== 'gasto') continue;
    if (tx.amount <= 0 || tx.amount > threshold) continue;
    const key = normalizeMerchantKey(tx.description) || tx.categoryName.toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.amounts.push(tx.amount);
    } else {
      buckets.set(key, {
        display: tx.description.trim(),
        categoryName: tx.categoryName,
        amounts: [tx.amount],
      });
    }
  }

  return Array.from(buckets.values())
    .filter((b) => b.amounts.length >= 2)
    .map((b) => {
      const monthlyTotal = Math.round(b.amounts.reduce((a, v) => a + v, 0) * 100) / 100;
      const averageAmount = Math.round((monthlyTotal / b.amounts.length) * 100) / 100;
      return {
        description: b.display,
        categoryName: b.categoryName,
        count: b.amounts.length,
        averageAmount,
        monthlyTotal,
        annualProjection: Math.round(monthlyTotal * 12 * 100) / 100,
      };
    })
    .sort((a, b) => b.monthlyTotal - a.monthlyTotal)
    .slice(0, 8);
}

export function detectRecurringMerchants(
  transactions: Transaction[],
  selectedMonth: string
): RecurringMerchantItem[] {
  const recentKeys = new Set(getRecentMonthKeys(selectedMonth, 3));
  const buckets = new Map<
    string,
    {
      merchantKey: string;
      displayName: string;
      categoryName: string;
      amounts: number[];
      months: Set<string>;
    }
  >();

  for (const tx of transactions) {
    if (tx.type !== 'gasto' || !recentKeys.has(tx.monthKey)) continue;
    const key = normalizeMerchantKey(tx.description);
    if (!key || key.length < 3) continue;
    const existing = buckets.get(key);
    if (existing) {
      existing.amounts.push(tx.amount);
      existing.months.add(tx.monthKey);
    } else {
      buckets.set(key, {
        merchantKey: key,
        displayName: tx.description.trim(),
        categoryName: tx.categoryName,
        amounts: [tx.amount],
        months: new Set([tx.monthKey]),
      });
    }
  }

  return Array.from(buckets.values())
    .filter((b) => b.amounts.length >= 2)
    .map((b) => {
      const totalSpent = Math.round(b.amounts.reduce((a, v) => a + v, 0) * 100) / 100;
      const distinctMonths = b.months.size;
      return {
        merchantKey: b.merchantKey,
        displayName: b.displayName,
        categoryName: b.categoryName,
        count: b.amounts.length,
        distinctMonths,
        averageAmount: Math.round((totalSpent / b.amounts.length) * 100) / 100,
        totalSpent,
        monthlyAverage: Math.round((totalSpent / Math.max(1, distinctMonths)) * 100) / 100,
      };
    })
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 10);
}

export function detectCategorySpikes(
  transactions: Transaction[],
  selectedMonth: string
): CategorySpikeItem[] {
  const fourMonths = getRecentMonthKeys(selectedMonth, 4);
  const prevMonths = fourMonths.slice(0, 3);
  const prevSet = new Set(prevMonths);

  const currentMap = new Map<string, { name: string; total: number }>();
  const prevMap = new Map<string, { name: string; byMonth: Map<string, number> }>();

  for (const tx of transactions) {
    if (tx.type !== 'gasto') continue;
    if (tx.monthKey === selectedMonth) {
      const cur = currentMap.get(tx.categoryId);
      if (cur) cur.total += tx.amount;
      else currentMap.set(tx.categoryId, { name: tx.categoryName, total: tx.amount });
    } else if (prevSet.has(tx.monthKey)) {
      let prev = prevMap.get(tx.categoryId);
      if (!prev) {
        prev = { name: tx.categoryName, byMonth: new Map() };
        prevMap.set(tx.categoryId, prev);
      }
      prev.byMonth.set(tx.monthKey, (prev.byMonth.get(tx.monthKey) ?? 0) + tx.amount);
    }
  }

  const spikes: CategorySpikeItem[] = [];
  for (const [categoryId, cur] of currentMap.entries()) {
    const prev = prevMap.get(categoryId);
    if (!prev || prev.byMonth.size === 0) continue;
    const prevTotal = Array.from(prev.byMonth.values()).reduce((a, v) => a + v, 0);
    const previousAvg = prevTotal / prev.byMonth.size;
    if (previousAvg <= 0) continue;
    const deltaAmount = cur.total - previousAvg;
    const deltaPct = (deltaAmount / previousAvg) * 100;
    if (deltaPct >= 15 && deltaAmount > 0) {
      spikes.push({
        categoryId,
        categoryName: cur.name,
        currentSpent: Math.round(cur.total * 100) / 100,
        previousAvg: Math.round(previousAvg * 100) / 100,
        deltaAmount: Math.round(deltaAmount * 100) / 100,
        deltaPct: Math.round(deltaPct),
      });
    }
  }

  return spikes.sort((a, b) => b.deltaAmount - a.deltaAmount).slice(0, 6);
}

export function computeSixMonthHistory(
  transactions: Transaction[],
  selectedMonth: string
): SixMonthPoint[] {
  const keys = getRecentMonthKeys(selectedMonth, 6);
  const buckets = new Map<string, { income: number; expense: number }>();
  for (const k of keys) {
    buckets.set(k, { income: 0, expense: 0 });
  }
  for (const tx of transactions) {
    const b = buckets.get(tx.monthKey);
    if (!b) continue;
    if (tx.type === 'ingreso') b.income += tx.amount;
    else b.expense += tx.amount;
  }
  return keys.map((monthKey) => {
    const b = buckets.get(monthKey)!;
    const income = Math.round(b.income * 100) / 100;
    const expense = Math.round(b.expense * 100) / 100;
    return {
      monthKey,
      income,
      expense,
      net: Math.round((income - expense) * 100) / 100,
    };
  });
}

export function computeZeroBasedCashFlow(params: {
  selectedMonth: string;
  transactions: Transaction[];
  fixedExpenses: FixedExpenseItem[];
  debts: DebtItem[];
  antExpensesTotal?: number;
}): ZeroBasedCashFlow {
  const { selectedMonth, transactions, fixedExpenses, debts, antExpensesTotal = 0 } = params;
  const monthTxs = transactions.filter((t) => t.monthKey === selectedMonth);

  let q1Income = 0;
  let q2Income = 0;
  let monthExpense = 0;

  for (const tx of monthTxs) {
    if (tx.type === 'ingreso') {
      if (tx.quincena === 1) q1Income += tx.amount;
      else q2Income += tx.amount;
    } else {
      monthExpense += tx.amount;
    }
  }

  const fixedSummary = computeFixedExpensesSummary(fixedExpenses, selectedMonth);

  let debtMonthlyPayments = 0;
  let debtQ1Payments = 0;
  let debtQ2Payments = 0;
  let debtMonthlyInterestBurn = 0;

  for (const debt of debts) {
    if (debt.remainingAmount <= 0) continue;
    const status = computeDebtStatus(debt, selectedMonth);
    debtMonthlyPayments += debt.monthlyPayment;
    debtMonthlyInterestBurn += status.monthlyInterestCost;
    if (debt.payQuincena === 1) debtQ1Payments += debt.monthlyPayment;
    else if (debt.payQuincena === 2) debtQ2Payments += debt.monthlyPayment;
    else {
      debtQ1Payments += debt.monthlyPayment / 2;
      debtQ2Payments += debt.monthlyPayment / 2;
    }
  }

  // Gastos variables registrados aparte de lo fijo pagado este mes (aproximación conservadora)
  const variableExpense = Math.max(0, Math.round((monthExpense - fixedSummary.paidAmountMonth) * 100) / 100);
  const monthlyIncome = Math.round((q1Income + q2Income) * 100) / 100;
  const fixedTotal = fixedSummary.monthlyTotal;
  const freeCashFlow =
    Math.round((monthlyIncome - fixedTotal - debtMonthlyPayments) * 100) / 100;
  const q1Free =
    Math.round((q1Income - fixedSummary.q1Total - debtQ1Payments) * 100) / 100;
  const q2Free =
    Math.round((q2Income - fixedSummary.q2Total - debtQ2Payments) * 100) / 100;

  // Potencial realista de recorte rápido: fijos recortables + 50% de gastos hormiga detectados
  const quickCutPotential =
    Math.round((fixedSummary.recortableTotal + antExpensesTotal * 0.5) * 100) / 100;

  return {
    monthlyIncome,
    q1Income: Math.round(q1Income * 100) / 100,
    q2Income: Math.round(q2Income * 100) / 100,
    fixedTotal,
    fixedEssential: fixedSummary.esencialTotal,
    fixedImportant: fixedSummary.importanteTotal,
    fixedCuttable: fixedSummary.recortableTotal,
    fixedQ1: fixedSummary.q1Total,
    fixedQ2: fixedSummary.q2Total,
    debtMonthlyPayments: Math.round(debtMonthlyPayments * 100) / 100,
    debtQ1Payments: Math.round(debtQ1Payments * 100) / 100,
    debtQ2Payments: Math.round(debtQ2Payments * 100) / 100,
    debtMonthlyInterestBurn: Math.round(debtMonthlyInterestBurn * 100) / 100,
    variableExpense,
    freeCashFlow,
    q1Free,
    q2Free,
    quickCutPotential,
  };
}

export function buildRichFinancialSnapshot(params: {
  selectedMonth: string;
  currency: CurrencyCode;
  globalBudget: number;
  transactions: Transaction[];
  categories: Category[];
  debts: DebtItem[];
  fixedExpenses: FixedExpenseItem[];
  debtPlanConfig?: DebtPlanConfig;
  quincenaBudgets?: QuincenaBudgetMap;
  savingsPlan: SavingsPlanState;
}): RichFinancialSnapshot {
  const {
    selectedMonth,
    currency,
    globalBudget,
    transactions,
    categories,
    debts,
    fixedExpenses,
    debtPlanConfig = DEFAULT_DEBT_PLAN_CONFIG,
    quincenaBudgets = {},
    savingsPlan,
  } = params;

  const monthTxs = transactions.filter((t) => t.monthKey === selectedMonth);
  let monthIncome = 0;
  let monthExpense = 0;
  let q1Income = 0;
  let q1Expense = 0;
  let q2Income = 0;
  let q2Expense = 0;

  const budgetMap = new Map<string, number>();
  for (const c of categories) {
    budgetMap.set(c.id, c.monthlyBudget);
  }

  const spentByCat = new Map<string, { name: string; spent: number; budget: number }>();
  for (const tx of monthTxs) {
    if (tx.type === 'ingreso') {
      monthIncome += tx.amount;
      if (tx.quincena === 1) q1Income += tx.amount;
      else q2Income += tx.amount;
    } else {
      monthExpense += tx.amount;
      if (tx.quincena === 1) q1Expense += tx.amount;
      else q2Expense += tx.amount;
      const prev = spentByCat.get(tx.categoryId);
      spentByCat.set(tx.categoryId, {
        name: tx.categoryName,
        spent: (prev?.spent ?? 0) + tx.amount,
        budget: budgetMap.get(tx.categoryId) ?? 0,
      });
    }
  }

  const topExpenseCategories = Array.from(spentByCat.values())
    .sort((a, b) => b.spent - a.spent)
    .slice(0, 10)
    .map((item) => ({
      name: item.name,
      spent: Math.round(item.spent * 100) / 100,
      budget: Math.round(item.budget * 100) / 100,
    }));

  const activeDebts = debts
    .filter((d) => d.remainingAmount > 0)
    .map((d) => {
      const st = computeDebtStatus(d, selectedMonth);
      return {
        name: d.name,
        institution: d.institution,
        remainingAmount: d.remainingAmount,
        monthlyPayment: d.monthlyPayment,
        interestRate: d.interestRate,
        monthlyInterestCost: st.monthlyInterestCost,
        insufficientPayment: st.insufficientPayment,
        dueDay: d.dueDay,
        nextDueDate: st.dueDateForMonth,
        status: st.status,
      };
    });

  const debtSim = simulateDebtPayoff({
    debts,
    extraMonthlyBudget: debtPlanConfig.extraMonthlyBudget,
    strategy: debtPlanConfig.strategy,
    startMonthKey: selectedMonth,
    oneTimeInjections: debtPlanConfig.oneTimeInjections,
  });

  const fixedSummary = computeFixedExpensesSummary(fixedExpenses, selectedMonth);
  const antExpenses = detectAntExpenses(transactions, selectedMonth, currency);
  const antTotal = antExpenses.reduce((acc, a) => acc + a.monthlyTotal, 0);
  const recurringMerchants = detectRecurringMerchants(transactions, selectedMonth);
  const categorySpikes = detectCategorySpikes(transactions, selectedMonth);
  const sixMonthHistory = computeSixMonthHistory(transactions, selectedMonth);
  const cashFlow = computeZeroBasedCashFlow({
    selectedMonth,
    transactions,
    fixedExpenses,
    debts,
    antExpensesTotal: antTotal,
  });

  const savingsSummary = computeMonthlySavingsSummary({
    monthKey: selectedMonth,
    transactions,
    categories,
    monthlyRule: savingsPlan.monthlyRule,
  });
  const totalGoalRemaining = savingsPlan.goals.reduce(
    (acc, g) => acc + Math.max(0, g.targetAmount - g.savedAmount),
    0
  );

  const pareto = computeExpensePareto({
    transactions,
    categories,
    selectedMonth,
    quincena: 'all',
  });

  const calendarSummary = computePaymentCalendar({
    selectedMonth,
    todayStr: getTodayDateStr(),
    fixedExpenses,
    debts,
  });

  const emergencyStatus = computeEmergencyFundStatus({
    savingsPlan,
    fixedExpenses,
    transactions,
    selectedMonth,
  });

  const qBudgetSummary = computeQuincenaBudgetSummary({
    selectedMonth,
    quincena: 'all',
    categories,
    transactions,
    overrides: quincenaBudgets,
    alertThresholdPct: 80,
  });

  return {
    selectedMonth,
    currency,
    monthIncome: Math.round(monthIncome * 100) / 100,
    monthExpense: Math.round(monthExpense * 100) / 100,
    netBalance: Math.round((monthIncome - monthExpense) * 100) / 100,
    q1Income: Math.round(q1Income * 100) / 100,
    q1Expense: Math.round(q1Expense * 100) / 100,
    q2Income: Math.round(q2Income * 100) / 100,
    q2Expense: Math.round(q2Expense * 100) / 100,
    globalBudget,
    topExpenseCategories,
    debts: activeDebts,
    debtPlanSummary: {
      strategy: debtSim.strategy,
      extraMonthlyBudget: debtSim.extraMonthlyBudget,
      totalMonthlyMinimums: debtSim.totalMonthlyMinimums,
      monthlyInterestBurn: debtSim.monthlyInterestBurn,
      totalMonthsWithPlan: debtSim.totalMonths,
      debtFreeMonthKey: debtSim.debtFreeMonthKey,
      interestSaved: debtSim.interestSaved,
      monthsSaved: debtSim.monthsSaved,
      recommendedStrategy: debtSim.recommendedStrategy,
      orderedPriority: debtSim.orderedPlan.slice(0, 8).map((p) => ({
        rank: p.rank,
        name: p.name,
        remainingAmount: p.remainingAmount,
        interestRate: p.interestRate,
        monthlyPayment: p.monthlyPayment,
        monthlyInterestCost: p.monthlyInterestCost,
        payoffMonthKey: p.payoffMonthKey,
      })),
    },
    fixedExpensesSummary: {
      count: fixedSummary.totalActiveCount,
      monthlyTotal: fixedSummary.monthlyTotal,
      esencialTotal: fixedSummary.esencialTotal,
      importanteTotal: fixedSummary.importanteTotal,
      recortableTotal: fixedSummary.recortableTotal,
      pendingAmountMonth: fixedSummary.pendingAmountMonth,
      items: fixedExpenses
        .filter((f) => isFixedExpenseApplicableToMonth(f, selectedMonth))
        .slice(0, 20)
        .map((f) => {
          const alloc = getQuincenaAllocation(f, selectedMonth);
          return {
            name: f.name,
            categoryName: f.categoryName,
            monthlyAmount: getMonthlyEquivalent(f),
            essentiality: f.essentiality,
            frequency: f.frequency,
            payQuincena:
              alloc.q1 > 0 && alloc.q2 > 0 ? 'ambas' : alloc.q1 > 0 ? '1ª Q' : '2ª Q',
          };
        }),
    },
    cashFlow,
    sixMonthHistory,
    antExpenses,
    recurringMerchants,
    categorySpikes,
    savingsPlan: {
      monthlyTarget: Math.round(savingsSummary.monthlyTargetAmount * 100) / 100,
      effectiveMonthlySaved: Math.round(savingsSummary.effectiveMonthlySaved * 100) / 100,
      goalsCount: savingsPlan.goals.length,
      totalGoalRemaining: Math.round(totalGoalRemaining * 100) / 100,
    },
    paretoSummary: {
      vitalCount: pareto.vitalCount,
      vitalSharePct: pareto.vitalSharePct,
      topCategories: pareto.items.slice(0, 5).map((item) => ({
        name: item.name,
        amount: item.amount,
        sharePct: item.sharePct,
        cumulativePct: item.cumulativePct,
      })),
    },
    calendarLoad: {
      q1Total: calendarSummary.q1Total,
      q2Total: calendarSummary.q2Total,
      overloadSide: calendarSummary.overloadSide,
      upcoming7DaysCount: calendarSummary.upcoming7Days.length,
    },
    emergencyFundMonthsCovered: emergencyStatus.monthsCovered,
    quincenaOverruns: qBudgetSummary.overrunCategories.slice(0, 6).map((r) => ({
      name: r.name,
      spent: r.spent,
      cap: r.planned,
      pct: Math.round(r.pct),
    })),
  };
}

export interface WeeklyPocketBudget {
  weekLabel: string;
  weekStartDate: string;
  weekEndDate: string;
  isCurrentMonthView: boolean;
  daysRemainingInWeek: number;
  weeklyCap: number;
  spentThisWeek: number;
  remaining: number;
  dailyAllowance: number;
  pctUsed: number;
  sourceLabel: string;
  status: 'ok' | 'warning' | 'exceeded' | 'unconfigured';
}

const WEEKDAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function toIsoLocal(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeWeeklyPocketBudget(params: {
  selectedMonth: string;
  todayStr: string;
  transactions: Transaction[];
  fixedExpenses: FixedExpenseItem[];
  debts: DebtItem[];
  globalBudget: number;
  extraMonthlyDebtBudget?: number;
  shockPlanWeeklyCap?: number;
}): WeeklyPocketBudget {
  const {
    selectedMonth,
    todayStr,
    transactions,
    fixedExpenses,
    debts,
    globalBudget,
    extraMonthlyDebtBudget = 0,
    shockPlanWeeklyCap = 0,
  } = params;

  const isCurrentMonthView = todayStr.slice(0, 7) === selectedMonth;
  const [yr, mo] = selectedMonth.split('-').map(Number);
  const daysInMonth = Number.isFinite(yr) && Number.isFinite(mo)
    ? new Date(yr, mo, 0).getDate()
    : 30;
  const weeksInMonth = daysInMonth / 7;

  const cashFlow = computeZeroBasedCashFlow({
    selectedMonth,
    transactions,
    fixedExpenses,
    debts,
  });

  // Determine Monday–Sunday window
  let weekStartDate = `${selectedMonth}-01`;
  let weekEndDate = `${selectedMonth}-${String(daysInMonth).padStart(2, '0')}`;
  let daysRemainingInWeek = 7;
  let weekLabel = 'Promedio semanal del mes';

  if (isCurrentMonthView && /^\d{4}-\d{2}-\d{2}$/.test(todayStr)) {
    const [ty, tm, td] = todayStr.split('-').map(Number);
    const today = new Date(ty, tm - 1, td);
    const dayOfWeek = today.getDay(); // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(ty, tm - 1, td + diffToMonday);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    weekStartDate = toIsoLocal(monday);
    weekEndDate = toIsoLocal(sunday);
    const msPerDay = 24 * 60 * 60 * 1000;
    daysRemainingInWeek = Math.max(
      1,
      Math.min(7, Math.floor((sunday.getTime() - today.getTime()) / msPerDay) + 1)
    );
    weekLabel = `${WEEKDAY_SHORT_ES[monday.getDay()]} ${monday.getDate()} – ${WEEKDAY_SHORT_ES[sunday.getDay()]} ${sunday.getDate()}`;
  }

  let weeklyCap = 0;
  let sourceLabel = 'Configura tus ingresos, presupuesto o Plan de Choque IA';

  if (shockPlanWeeklyCap > 0) {
    weeklyCap = Math.round(shockPlanWeeklyCap);
    sourceLabel = 'Tope semanal de tu Plan de Choque IA';
  } else if (cashFlow.monthlyIncome > 0) {
    const monthlyVariable = Math.max(
      0,
      cashFlow.freeCashFlow - Math.max(0, extraMonthlyDebtBudget)
    );
    weeklyCap = Math.round(monthlyVariable / weeksInMonth);
    sourceLabel = 'Calculado desde tu Dinero Libre Real';
  } else if (globalBudget > 0) {
    const monthlyVariable = Math.max(
      0,
      globalBudget - cashFlow.fixedTotal - cashFlow.debtMonthlyPayments
    );
    weeklyCap = Math.round(monthlyVariable / weeksInMonth);
    sourceLabel = 'Calculado desde tu presupuesto mensual';
  }

  const isAutomatedObligation = (tx: Transaction) =>
    /^(gasto fijo:|pago deuda:)/i.test((tx.description || '').trim());

  let spentThisWeek = 0;
  if (isCurrentMonthView) {
    for (const tx of transactions) {
      if (tx.type !== 'gasto' || isAutomatedObligation(tx)) continue;
      if (tx.date >= weekStartDate && tx.date <= weekEndDate) {
        spentThisWeek += tx.amount;
      }
    }
  } else {
    let monthVarTotal = 0;
    for (const tx of transactions) {
      if (tx.monthKey !== selectedMonth || tx.type !== 'gasto' || isAutomatedObligation(tx)) continue;
      monthVarTotal += tx.amount;
    }
    spentThisWeek = monthVarTotal / weeksInMonth;
  }
  spentThisWeek = Math.round(spentThisWeek * 100) / 100;

  if (weeklyCap <= 0) {
    return {
      weekLabel,
      weekStartDate,
      weekEndDate,
      isCurrentMonthView,
      daysRemainingInWeek,
      weeklyCap: 0,
      spentThisWeek,
      remaining: 0,
      dailyAllowance: 0,
      pctUsed: 0,
      sourceLabel,
      status: 'unconfigured',
    };
  }

  const remaining = Math.round((weeklyCap - spentThisWeek) * 100) / 100;
  const dailyAllowance = remaining > 0 ? Math.round(remaining / daysRemainingInWeek) : 0;
  const pctUsed = Math.round((spentThisWeek / weeklyCap) * 1000) / 10;
  const status: WeeklyPocketBudget['status'] =
    pctUsed >= 100 ? 'exceeded' : pctUsed >= 80 ? 'warning' : 'ok';

  return {
    weekLabel,
    weekStartDate,
    weekEndDate,
    isCurrentMonthView,
    daysRemainingInWeek,
    weeklyCap,
    spentThisWeek,
    remaining,
    dailyAllowance,
    pctUsed,
    sourceLabel,
    status,
  };
}

