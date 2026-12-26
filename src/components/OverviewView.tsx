import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart2,
  BarChart3,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  Copy,
  CreditCard,
  Landmark,
  PiggyBank,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import type { BudgetAlertItem } from '../lib/budgetAlerts';
import { getCategoryVisual } from '../lib/categoryIcons';
import { computeDebtStatus } from '../lib/debtsStore';
import {
  computeWeeklyPocketBudget,
  computeZeroBasedCashFlow,
} from '../lib/expenseDiagnostics';
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  formatShortDate,
  formatShortMonthLabel,
  getPaymentMethodLabel,
  getQuincenaFromDate,
  getQuincenaRangeLabel,
  getRecentMonthKeys,
  getTodayDateStr,
  shiftMonthKey,
} from '../lib/financeUtils';
import { computePaymentCalendar } from '../lib/paymentCalendar';
import {
  computeQuincenaBudgetSummary,
  computeQuickSpendDecision,
} from '../lib/quincenaBudget';
import { copyTransactionsToQuincena } from '../services/financeService';
import type {
  NavSection,
  QuincenaFilter,
  QuincenaNumber,
  Transaction,
} from '../types/finance';
import { BudgetGaugeArc } from './BudgetGaugeArc';
import { QuickEntryBar } from './QuickEntryBar';

interface OverviewViewProps {
  selectedMonth: string;
  selectedQuincena: QuincenaFilter;
  alertThresholdPct: number;
  onChangeQuincena: (q: QuincenaFilter) => void;
  onSelectMonth: (monthKey: string) => void;
  onNavigate: (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => void;
  onOpenNewTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onBudgetAlertTriggered?: (alerts: BudgetAlertItem[]) => void;
}

export function OverviewView({
  selectedMonth,
  selectedQuincena,
  alertThresholdPct,
  onChangeQuincena,
  onSelectMonth,
  onNavigate,
  onOpenNewTransaction,
  onEditTransaction,
  onBudgetAlertTriggered,
}: OverviewViewProps) {
  const {
    user,
    profile,
    transactions,
    categories,
    debts,
    fixedExpenses,
    debtPlanConfig,
    quincenaBudgets,
    advisorMemory,
    currency,
    loadingData,
  } = useFinance();
  const { isDark } = useTheme();
  const [confirmingCopy, setConfirmingCopy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [checkAmountInput, setCheckAmountInput] = useState('');

  const todayStr = getTodayDateStr();
  const activeDecisionQuincena: QuincenaNumber =
    selectedQuincena === 'all' ? getQuincenaFromDate(todayStr) : selectedQuincena;

  const firstName = useMemo(() => {
    const raw = (profile?.displayName || user?.displayName || '').trim();
    if (!raw) return 'tu cuenta';
    return raw.split(/\s+/)[0];
  }, [profile?.displayName, user?.displayName]);

  const monthTransactions = useMemo(
    () => transactions.filter((t) => t.monthKey === selectedMonth),
    [transactions, selectedMonth]
  );

  const periodTransactions = useMemo(() => {
    if (selectedQuincena === 'all') return monthTransactions;
    return monthTransactions.filter((t) => t.quincena === selectedQuincena);
  }, [monthTransactions, selectedQuincena]);

  const kpis = useMemo(() => {
    let income = 0;
    let expense = 0;
    let incomeCount = 0;
    let expenseCount = 0;
    for (const tx of periodTransactions) {
      if (tx.type === 'ingreso') {
        income += tx.amount;
        incomeCount += 1;
      } else {
        expense += tx.amount;
        expenseCount += 1;
      }
    }
    const net = income - expense;
    return { income, expense, net, incomeCount, expenseCount };
  }, [periodTransactions]);

  const quincenaSummary = useMemo(() => {
    const build = (q: QuincenaNumber) => {
      const list = monthTransactions.filter((t) => t.quincena === q);
      const income = list.filter((t) => t.type === 'ingreso').reduce((acc, t) => acc + t.amount, 0);
      const expense = list.filter((t) => t.type === 'gasto').reduce((acc, t) => acc + t.amount, 0);
      return { income, expense, net: income - expense, count: list.length };
    };
    return { q1: build(1), q2: build(2) };
  }, [monthTransactions]);

  const zeroCashFlow = useMemo(
    () =>
      computeZeroBasedCashFlow({
        selectedMonth,
        transactions,
        fixedExpenses,
        debts,
      }),
    [selectedMonth, transactions, fixedExpenses, debts]
  );

  const weeklyPocketBudget = useMemo(
    () =>
      computeWeeklyPocketBudget({
        selectedMonth,
        todayStr,
        transactions,
        fixedExpenses,
        debts,
        globalBudget: profile?.monthlyBudget ?? 0,
        extraMonthlyDebtBudget: debtPlanConfig.extraMonthlyBudget,
        shockPlanWeeklyCap: advisorMemory.shockPlan?.weeklyVariableCap ?? 0,
      }),
    [
      selectedMonth,
      todayStr,
      transactions,
      fixedExpenses,
      debts,
      profile?.monthlyBudget,
      debtPlanConfig.extraMonthlyBudget,
      advisorMemory.shockPlan?.weeklyVariableCap,
    ]
  );

  const budgetSummary = useMemo(
    () =>
      computeQuincenaBudgetSummary({
        selectedMonth,
        quincena: selectedQuincena,
        categories,
        transactions,
        overrides: quincenaBudgets,
        alertThresholdPct,
      }),
    [selectedMonth, selectedQuincena, categories, transactions, quincenaBudgets, alertThresholdPct]
  );

  const calendar = useMemo(
    () =>
      computePaymentCalendar({
        selectedMonth,
        todayStr,
        fixedExpenses,
        debts,
      }),
    [selectedMonth, todayStr, fixedExpenses, debts]
  );

  const urgentEvents = useMemo(() => {
    const overdue = calendar.events.filter((e) => e.status === 'overdue');
    const dueSoon = calendar.events.filter((e) => e.status === 'due_soon');
    return [...overdue, ...dueSoon].slice(0, 4);
  }, [calendar.events]);

  const parsedCheckAmount = useMemo(() => {
    const cleaned = checkAmountInput.replace(/[^\d.,]/g, '').replace(',', '.');
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [checkAmountInput]);

  const spendDecision = useMemo(
    () =>
      computeQuickSpendDecision({
        amount: parsedCheckAmount,
        selectedMonth,
        activeQuincena: activeDecisionQuincena,
        todayStr,
        transactions,
        fixedExpenses,
        debts,
        globalBudget: profile?.monthlyBudget ?? 0,
        extraMonthlyDebtBudget: debtPlanConfig.extraMonthlyBudget,
        shockPlanWeeklyCap: advisorMemory.shockPlan?.weeklyVariableCap ?? 0,
      }),
    [
      parsedCheckAmount,
      selectedMonth,
      activeDecisionQuincena,
      todayStr,
      transactions,
      fixedExpenses,
      debts,
      profile?.monthlyBudget,
      debtPlanConfig.extraMonthlyBudget,
      advisorMemory.shockPlan?.weeklyVariableCap,
    ]
  );

  // Gauge percentage: global/category budget when set, otherwise spending vs income
  const globalBudget = profile?.monthlyBudget ?? 0;
  const targetBudgetForPeriod =
    selectedQuincena === 'all'
      ? globalBudget > 0
        ? globalBudget
        : budgetSummary.totalPlanned
      : budgetSummary.totalPlanned > 0
        ? budgetSummary.totalPlanned
        : globalBudget > 0
          ? globalBudget / 2
          : 0;

  const gaugePct =
    targetBudgetForPeriod > 0
      ? (kpis.expense / targetBudgetForPeriod) * 100
      : kpis.income > 0
        ? (kpis.expense / kpis.income) * 100
        : 0;

  const gaugeLabel =
    targetBudgetForPeriod > 0 ? 'del presupuesto usado' : kpis.income > 0 ? 'del ingreso gastado' : 'sin meta aún';

  const heroAvailable =
    selectedQuincena !== 'all' && spendDecision.hasBaseline
      ? spendDecision.quincenaFreeBefore
      : targetBudgetForPeriod > 0
        ? targetBudgetForPeriod - kpis.expense
        : kpis.net;

  const previousQuincenaInfo = useMemo(() => {
    if (selectedQuincena === 'all') return null;
    const sourceMonth = selectedQuincena === 2 ? selectedMonth : shiftMonthKey(selectedMonth, -1);
    const sourceQ: QuincenaNumber = selectedQuincena === 2 ? 1 : 2;
    const sourceTxs = transactions.filter(
      (t) => t.monthKey === sourceMonth && t.quincena === sourceQ
    );
    return {
      sourceMonth,
      sourceQ,
      sourceTxs,
      label: `${sourceQ === 1 ? '1ª' : '2ª'} Q de ${formatShortMonthLabel(sourceMonth)}`,
    };
  }, [selectedMonth, selectedQuincena, transactions]);

  const sixMonthData = useMemo(() => {
    const keys = getRecentMonthKeys(selectedMonth, 6);
    const map = new Map<string, { ingresos: number; gastos: number }>();
    for (const k of keys) map.set(k, { ingresos: 0, gastos: 0 });
    for (const tx of transactions) {
      const bucket = map.get(tx.monthKey);
      if (!bucket) continue;
      if (tx.type === 'ingreso') bucket.ingresos += tx.amount;
      else bucket.gastos += tx.amount;
    }
    return keys.map((monthKey) => {
      const entry = map.get(monthKey) ?? { ingresos: 0, gastos: 0 };
      return {
        monthKey,
        label: formatShortMonthLabel(monthKey),
        ingresos: Math.round(entry.ingresos * 100) / 100,
        gastos: Math.round(entry.gastos * 100) / 100,
        balance: Math.round((entry.ingresos - entry.gastos) * 100) / 100,
      };
    });
  }, [selectedMonth, transactions]);

  const recentTransactions = useMemo(() => periodTransactions.slice(0, 7), [periodTransactions]);

  const debtOverview = useMemo(() => {
    const active = debts
      .filter((d) => d.remainingAmount > 0)
      .map((debt) => ({ debt, schedule: computeDebtStatus(debt, selectedMonth) }))
      .sort((a, b) => a.schedule.dueDateForMonth.localeCompare(b.schedule.dueDateForMonth));
    const totalRemaining = active.reduce((acc, item) => acc + item.debt.remainingAmount, 0);
    return { activeDebts: active, totalRemaining };
  }, [debts, selectedMonth]);

  const handleCopyPreviousQuincena = async () => {
    if (!user || !previousQuincenaInfo || selectedQuincena === 'all') return;
    setCopying(true);
    setCopyFeedback(null);
    try {
      const validIds = new Set(categories.map((c) => c.id));
      const copied = await copyTransactionsToQuincena(
        user.uid,
        previousQuincenaInfo.sourceTxs,
        selectedMonth,
        selectedQuincena,
        validIds
      );
      setCopyFeedback(
        copied > 0
          ? `Se copiaron ${copied} movimientos desde ${previousQuincenaInfo.label}.`
          : 'No había movimientos con categorías activas para copiar.'
      );
      setConfirmingCopy(false);
    } finally {
      setCopying(false);
    }
  };

  const featuredBudgetRows = useMemo(() => {
    const withBudgetOrSpend = budgetSummary.rows.filter((r) => r.planned > 0 || r.spent > 0);
    return withBudgetOrSpend.slice(0, 5);
  }, [budgetSummary.rows]);

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* APPLE BENTO HERO DECISION CARD (5-second answer) */}
      <section
        aria-label="Pantalla de decisión financiera"
        className="mf-card p-5 sm:p-7 space-y-5 sm:space-y-6"
      >
        {/* Greeting + Period Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11px] font-semibold">
              {formatMonthLabel(selectedMonth)}
              {selectedQuincena !== 'all' ? ` · ${selectedQuincena === 1 ? '1ª Q (15–16)' : '2ª Q (30–1)'}` : ''}
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold font-display tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight truncate">
              Hola, {firstName}
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6E73] dark:text-[#98989D]">
              {selectedQuincena === 'all'
                ? 'Tu salud financiera este mes'
                : `Tu salud financiera · ${selectedQuincena}ª Quincena`}
            </p>
          </div>

          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] rounded-full w-full sm:w-fit shrink-0">
            <button
              type="button"
              onClick={() => {
                onChangeQuincena(1);
                setConfirmingCopy(false);
              }}
              className={`px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                selectedQuincena === 1
                  ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              1ª Q
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeQuincena(2);
                setConfirmingCopy(false);
              }}
              className={`px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                selectedQuincena === 2
                  ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              2ª Q
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeQuincena('all');
                setConfirmingCopy(false);
              }}
              className={`px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                selectedQuincena === 'all'
                  ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              Mes
            </button>
          </div>
        </div>

        {/* Gauge + 3 KPIs | Interactive "¿Puedo hacer este gasto?" */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-center">
          {/* Left: Gauge + 3 Clean Apple KPI Tiles */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <div className="pt-1">
              <BudgetGaugeArc
                pct={gaugePct}
                label={gaugeLabel}
                sublabel={
                  targetBudgetForPeriod > 0
                    ? `Tope: ${formatCompactCurrency(targetBudgetForPeriod, currency)}`
                    : undefined
                }
                thresholdPct={alertThresholdPct}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="mf-tile py-3.5 px-2 sm:px-4 text-center flex flex-col items-center gap-0.5">
                <ArrowDown className="w-4 h-4 text-[#34C759]" aria-hidden="true" />
                <p className="text-[10.5px] sm:text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Ingresos
                </p>
                {loadingData ? (
                  <div className="h-5 w-14 bg-black/[0.06] dark:bg-white/10 rounded animate-pulse mt-0.5" />
                ) : (
                  <p className="text-[13px] min-[400px]:text-sm sm:text-base font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate w-full">
                    {formatCompactCurrency(kpis.income, currency)}
                  </p>
                )}
              </div>

              <div className="mf-tile py-3.5 px-2 sm:px-4 text-center flex flex-col items-center gap-0.5">
                <ArrowUp className="w-4 h-4 text-[#FF3B30]" aria-hidden="true" />
                <p className="text-[10.5px] sm:text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Gastos
                </p>
                {loadingData ? (
                  <div className="h-5 w-14 bg-black/[0.06] dark:bg-white/10 rounded animate-pulse mt-0.5" />
                ) : (
                  <p className="text-[13px] min-[400px]:text-sm sm:text-base font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate w-full">
                    {formatCompactCurrency(kpis.expense, currency)}
                  </p>
                )}
              </div>

              <div className="mf-tile py-3.5 px-2 sm:px-4 text-center flex flex-col items-center gap-0.5">
                <BarChart2 className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" aria-hidden="true" />
                <p className="text-[10.5px] sm:text-xs font-medium text-[#6E6E73] dark:text-[#98989D] truncate w-full">
                  {selectedQuincena === 'all' ? 'Disponible' : 'Libre en Q'}
                </p>
                {loadingData ? (
                  <div className="h-5 w-14 bg-black/[0.06] dark:bg-white/10 rounded animate-pulse mt-0.5" />
                ) : (
                  <p
                    className={`text-[13px] min-[400px]:text-sm sm:text-base font-mono font-bold tabular-nums truncate w-full ${
                      heroAvailable < 0
                        ? 'text-[#D93025] dark:text-[#FF453A]'
                        : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                    }`}
                  >
                    {heroAvailable < 0 ? '−' : ''}
                    {formatCompactCurrency(Math.abs(heroAvailable), currency)}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right: Interactive "¿Puedo hacer este gasto?" */}
          <div className="lg:col-span-5 mf-tile p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
                <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
                  ¿Puedo hacer este gasto?
                </p>
              </div>
              <span className="text-[10.5px] font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/18 px-2.5 py-0.5 rounded-full shrink-0">
                {activeDecisionQuincena === 1 ? '1ª Q' : '2ª Q'}
              </span>
            </div>

            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#86868B]">
                {currency}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={checkAmountInput}
                onChange={(e) => setCheckAmountInput(e.target.value)}
                placeholder="Ej. 85000"
                aria-label="Monto a evaluar antes de gastar"
                className="w-full pl-12 pr-3.5 py-2.5 text-sm font-mono font-bold tabular-nums bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            {/* Live Verdict */}
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-xs border space-y-0.5 ${
                parsedCheckAmount === 0
                  ? 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-[#6E6E73] dark:text-[#98989D]'
                  : spendDecision.verdict === 'si'
                    ? 'bg-[#E6F4EA] border-[#34C759]/25 text-[#137333] dark:bg-[#30D158]/16 dark:border-[#30D158]/30 dark:text-[#30D158]'
                    : spendDecision.verdict === 'cuidado'
                      ? 'bg-[#FEF3C7] border-[#FF9500]/25 text-[#B45309] dark:bg-[#FF9F0A]/16 dark:border-[#FF9F0A]/30 dark:text-[#FF9F0A]'
                      : 'bg-[#FCE8E6] border-[#FF3B30]/25 text-[#D93025] dark:bg-[#FF453A]/16 dark:border-[#FF453A]/30 dark:text-[#FF453A]'
              }`}
            >
              <p className="font-semibold flex items-center gap-1.5">
                {parsedCheckAmount > 0 && spendDecision.verdict === 'si' && (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                )}
                {parsedCheckAmount > 0 && spendDecision.verdict === 'cuidado' && (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                )}
                {parsedCheckAmount > 0 && spendDecision.verdict === 'no' && (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {parsedCheckAmount === 0
                    ? 'Escribe un valor para evaluar antes de comprar'
                    : spendDecision.headline}
                </span>
              </p>
              <p className="text-[11.5px] opacity-90 leading-snug">
                {parsedCheckAmount === 0
                  ? `Libre ${activeDecisionQuincena === 1 ? '1ª Q' : '2ª Q'}: ${formatCurrency(
                      spendDecision.quincenaFreeBefore,
                      currency
                    )}`
                  : spendDecision.detail}
              </p>
            </div>

            {/* Compact Weekly Pocket Line */}
            {weeklyPocketBudget.status !== 'unconfigured' && (
              <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 text-[11.5px]">
                <div className="min-w-0">
                  <p className="text-[#6E6E73] dark:text-[#98989D] font-medium truncate">
                    Cupo semanal ({weeklyPocketBudget.weekLabel})
                  </p>
                  <p
                    className={`font-mono font-bold tabular-nums ${
                      weeklyPocketBudget.remaining < 0
                        ? 'text-[#D93025] dark:text-[#FF453A]'
                        : weeklyPocketBudget.status === 'warning'
                          ? 'text-[#B45309] dark:text-[#FF9F0A]'
                          : 'text-[#137333] dark:text-[#30D158]'
                    }`}
                  >
                    {weeklyPocketBudget.remaining >= 0
                      ? `${formatCurrency(weeklyPocketBudget.remaining, currency)} disp.`
                      : `−${formatCurrency(Math.abs(weeklyPocketBudget.remaining), currency)} exc.`}
                  </p>
                </div>
                {weeklyPocketBudget.isCurrentMonthView && weeklyPocketBudget.remaining > 0 && (
                  <span className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.1] px-2.5 py-1 rounded-full whitespace-nowrap shrink-0">
                    {formatCompactCurrency(weeklyPocketBudget.dailyAllowance, currency)}/día
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Mobile Quick-Jump Pills (direct access to non-bottom-bar modules) */}
      <div className="lg:hidden grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => onNavigate('presupuesto')}
          className="mf-card py-2 px-1 flex flex-col items-center gap-1 text-[11px] font-bold text-[#1D1D1F] dark:text-slate-200 active:scale-95 transition-transform"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#34C759]" />
          <span className="truncate">Presup.</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('fijos')}
          className="mf-card py-2 px-1 flex flex-col items-center gap-1 text-[11px] font-bold text-[#1D1D1F] dark:text-slate-200 active:scale-95 transition-transform"
        >
          <CalendarClock className="w-4 h-4 text-amber-500" />
          <span className="truncate">Calendario</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('ahorro')}
          className="mf-card py-2 px-1 flex flex-col items-center gap-1 text-[11px] font-bold text-[#1D1D1F] dark:text-slate-200 active:scale-95 transition-transform"
        >
          <PiggyBank className="w-4 h-4 text-sky-500" />
          <span className="truncate">Ahorros</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('graficas')}
          className="mf-card py-2 px-1 flex flex-col items-center gap-1 text-[11px] font-bold text-[#1D1D1F] dark:text-slate-200 active:scale-95 transition-transform"
        >
          <BarChart3 className="w-4 h-4 text-indigo-500" />
          <span className="truncate">Reportes</span>
        </button>
      </div>

      {/* Quick Entry Bar + Optional Copy Previous Quincena */}
      <div className="space-y-2">
        <QuickEntryBar
          selectedMonth={selectedMonth}
          alertThresholdPct={alertThresholdPct}
          onBudgetAlertTriggered={onBudgetAlertTriggered}
        />

        {previousQuincenaInfo && previousQuincenaInfo.sourceTxs.length > 0 && (
          <div className="flex justify-end">
            {confirmingCopy ? (
              <div className="flex flex-wrap items-center gap-2 text-xs bg-white dark:bg-[#1C1C1E] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 shadow-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  ¿Copiar {previousQuincenaInfo.sourceTxs.length} mov. de {previousQuincenaInfo.label}?
                </span>
                <button
                  type="button"
                  disabled={copying}
                  onClick={handleCopyPreviousQuincena}
                  className="px-3 py-1 font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] disabled:opacity-60 rounded-lg"
                >
                  {copying ? 'Copiando...' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingCopy(false)}
                  className="px-2 py-1 text-slate-600 dark:text-slate-300"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingCopy(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1D1D1F] dark:text-emerald-200 bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 rounded-xl hover:bg-slate-50 dark:hover:bg-white/10"
              >
                <Copy className="w-3.5 h-3.5 text-[#34C759]" />
                Copiar {previousQuincenaInfo.label}
              </button>
            )}
          </div>
        )}
      </div>

      {copyFeedback && (
        <div className="px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-400/25 rounded-xl flex items-center justify-between">
          <span>{copyFeedback}</span>
          <button type="button" onClick={() => setCopyFeedback(null)} className="font-bold hover:underline ml-4">
            Cerrar
          </button>
        </div>
      )}

      {/* 2-Column Decision Strip: Vence pronto (7 días) + Presupuesto por categoría */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-stretch">
        {/* Vence pronto (7 días) */}
        <section className="lg:col-span-5 mf-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                    Vence pronto (7 días)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {calendar.overdueCount > 0
                      ? `${calendar.overdueCount} vencidos · ${calendar.dueSoonCount} próximos`
                      : `${calendar.dueSoonCount} compromisos próximos`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('fijos')}
                className="text-xs font-bold text-[#34C759] hover:underline whitespace-nowrap shrink-0"
              >
                Ver calendario ›
              </button>
            </div>

            {urgentEvents.length === 0 ? (
              <div className="py-5 text-center space-y-1">
                <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100">
                  Todo al día por los próximos 7 días
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No tienes pagos vencidos ni cuotas próximas urgentes.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/8">
                {urgentEvents.map((ev) => {
                  const visual =
                    ev.sourceType === 'deuda'
                      ? {
                          icon: CreditCard,
                          bgLight: 'bg-rose-50',
                          bgDark: 'dark:bg-rose-500/15',
                          iconColor: 'text-rose-600 dark:text-rose-300',
                        }
                      : ev.sourceType === 'impuesto'
                        ? {
                            icon: Landmark,
                            bgLight: 'bg-amber-50',
                            bgDark: 'dark:bg-amber-500/15',
                            iconColor: 'text-amber-700 dark:text-amber-300',
                          }
                        : getCategoryVisual(ev.categoryName, 'gasto');
                  const Icon = visual.icon;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onNavigate(ev.sourceType === 'deuda' ? 'deudas' : 'fijos')}
                      className="w-full py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03] rounded-lg px-1 -mx-1 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                            {ev.name}
                          </p>
                          <span
                            className={`inline-block text-[10.5px] font-bold px-1.5 py-0.5 rounded-full mt-0.5 ${
                              ev.status === 'overdue'
                                ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {ev.daysUntilDue < 0
                              ? `Vencido ${Math.abs(ev.daysUntilDue)}d`
                              : ev.daysUntilDue === 0
                                ? 'Vence hoy'
                                : `En ${ev.daysUntilDue} días`}
                          </span>
                        </div>
                      </div>
                      <span className="text-sm font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-white shrink-0">
                        {formatCurrency(ev.amount, currency)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Presupuesto por categoría (mockup screen 1) */}
        <section className="lg:col-span-7 mf-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#34C759]/12 text-[#34C759] flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                    Presupuesto por categoría
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {budgetSummary.overrunCategories.length > 0
                      ? `${budgetSummary.overrunCategories.length} excedidas en ${
                          selectedQuincena === 'all' ? 'el mes' : `${selectedQuincena}ª Q`
                        }`
                      : `Ejecución ${selectedQuincena === 'all' ? 'mensual' : `de la ${selectedQuincena}ª Q`}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('presupuesto')}
                className="text-xs font-bold text-[#34C759] hover:underline whitespace-nowrap shrink-0"
              >
                Ver todo ›
              </button>
            </div>

            {featuredBudgetRows.length === 0 ? (
              <div className="py-5 text-center space-y-2">
                <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100">
                  Aún no has asignado topes por categoría
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('presupuesto')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-xl"
                >
                  Configurar presupuesto de gastos
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {featuredBudgetRows.map((row) => {
                  const visual = getCategoryVisual(row.name, 'gasto');
                  const Icon = visual.icon;
                  const barColor =
                    row.status === 'exceeded'
                      ? 'bg-rose-500'
                      : row.status === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-[#34C759]';
                  return (
                    <button
                      key={row.categoryId}
                      type="button"
                      onClick={() => onNavigate('presupuesto')}
                      className="w-full flex items-center gap-3 text-left rounded-2xl p-1.5 -mx-1.5 hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E]/70 transition-colors group"
                    >
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                            {row.name}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            <span
                              className={`font-bold ${
                                row.status === 'exceeded'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-[#1D1D1F] dark:text-slate-100'
                              }`}
                            >
                              {formatCompactCurrency(row.spent, currency)}
                            </span>
                            {row.planned > 0
                              ? ` / ${formatCompactCurrency(row.planned, currency)} (${Math.round(row.pct)}%)`
                              : ' sin tope'}
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${row.planned > 0 ? Math.min(100, row.pct) : 0}%` }}
                          />
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#1D1D1F] dark:group-hover:text-slate-200 transition-colors shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Zero-Based Free Cash Flow Card */}
      <section
        aria-label="Dinero libre real del mes"
        className={`mf-card p-3.5 sm:p-5 space-y-3 ${
          zeroCashFlow.freeCashFlow < 0 ? 'border-rose-300/80 dark:border-rose-500/40' : ''
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
              Dinero libre real del mes (Base cero)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ingresos − Gastos fijos − Cuotas de deudas = Margen real para variables o abonos extra
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('fijos')}
              className="px-3 py-1.5 text-xs font-bold text-[#1D1D1F] dark:text-emerald-200 bg-slate-100 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/15 rounded-xl hover:bg-slate-200/80 dark:hover:bg-white/10 whitespace-nowrap"
            >
              Calendario de pagos
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ia')}
              className="px-3 py-1.5 text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-xl shadow-xs whitespace-nowrap"
            >
              Plan de Choque IA
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3 pt-2 border-t border-slate-200/70 dark:border-white/10">
          <div className="mf-tile p-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Ingresos</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#34C759] dark:text-emerald-400 mt-0.5 truncate">
              +{formatCurrency(zeroCashFlow.monthlyIncome, currency)}
            </p>
          </div>
          <div className="mf-tile p-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Gastos fijos</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-slate-100 mt-0.5 truncate">
              −{formatCurrency(zeroCashFlow.fixedTotal, currency)}
            </p>
            {zeroCashFlow.fixedCuttable > 0 && (
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 truncate">
                Recortable: {formatCurrency(zeroCashFlow.fixedCuttable, currency)}
              </p>
            )}
          </div>
          <div className="mf-tile p-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Cuotas deudas</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5 truncate">
              −{formatCurrency(zeroCashFlow.debtMonthlyPayments, currency)}
            </p>
            {zeroCashFlow.debtMonthlyInterestBurn > 0 && (
              <p className="text-[11px] font-semibold text-rose-500 dark:text-rose-300 truncate">
                Interés/mes ~{formatCurrency(zeroCashFlow.debtMonthlyInterestBurn, currency)}
              </p>
            )}
          </div>
          <div className="mf-tile p-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Por quincena libre</p>
            <p className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
              1ª Q: {formatCurrency(zeroCashFlow.q1Free, currency)}
            </p>
            <p className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              2ª Q: {formatCurrency(zeroCashFlow.q2Free, currency)}
            </p>
          </div>
          <div
            className={`col-span-2 lg:col-span-1 mf-tile p-3 ${
              zeroCashFlow.freeCashFlow < 0
                ? 'bg-rose-50/90 dark:bg-rose-500/12 border-rose-200/80 dark:border-rose-500/30'
                : 'bg-emerald-50/80 dark:bg-emerald-500/12 border-emerald-200/80 dark:border-emerald-500/30'
            }`}
          >
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Libre real</p>
            <p
              className={`text-base sm:text-lg font-mono font-bold tabular-nums mt-0.5 truncate ${
                zeroCashFlow.freeCashFlow < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-[#34C759] dark:text-emerald-400'
              }`}
            >
              {zeroCashFlow.freeCashFlow >= 0 ? '+' : '−'}
              {formatCurrency(Math.abs(zeroCashFlow.freeCashFlow), currency)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {zeroCashFlow.freeCashFlow < 0
                ? 'Déficit estructural'
                : 'Disponible para abonar/ahorrar'}
            </p>
          </div>
        </div>
      </section>

      {/* Main Analytical Split: 6-Month Bar Chart + Q1 vs Q2 Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-stretch">
        <section className="lg:col-span-7 mf-card p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                  Flujo mensual
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Ingresos vs. gastos (6 meses)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#34C759]" />
                Ingresos
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1D1D1F] dark:bg-rose-400" />
                Gastos
              </span>
            </div>
          </div>

          <div className="h-56 sm:h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={sixMonthData}
                margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                onClick={(state) => {
                  const clickedKey = (state as { activePayload?: { payload?: { monthKey?: string } }[] })
                    ?.activePayload?.[0]?.payload?.monthKey;
                  if (clickedKey) onSelectMonth(clickedKey);
                }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#182C46' : '#E2E8F0'} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: isDark ? '#94A3B8' : '#475569', fontSize: 12, fontWeight: 600 }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={64}
                  tick={{ fill: isDark ? '#94A3B8' : '#475569', fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif', fontWeight: 600 }}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(34, 197, 94, 0.08)' : '#F1F5F9' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0].payload as { ingresos: number; gastos: number; balance: number };
                    return (
                      <div className="bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1">
                        <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{label}</p>
                        <p className="font-mono font-semibold text-[#34C759]">
                          Ingresos: +{formatCurrency(row.ingresos, currency)}
                        </p>
                        <p className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                          Gastos: −{formatCurrency(row.gastos, currency)}
                        </p>
                        <p className="font-mono font-bold text-[#1D1D1F] dark:text-slate-100 pt-1 border-t border-slate-100 dark:border-white/10">
                          Neto: {row.balance >= 0 ? '+' : '−'}
                          {formatCurrency(Math.abs(row.balance), currency)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="ingresos" fill="#34C759" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="gastos" fill={isDark ? '#FB7185' : '#1D1D1F'} radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 mf-card p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-3.5">
              <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <CalendarRange className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                  Comparativa quincenal
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Desglose de {formatMonthLabel(selectedMonth)}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-white/8">
              {([1, 2] as QuincenaNumber[]).map((q) => {
                const stats = q === 1 ? quincenaSummary.q1 : quincenaSummary.q2;
                const ratio =
                  stats.income > 0 ? Math.min(100, Math.round((stats.expense / stats.income) * 100)) : 0;
                const isSelected = selectedQuincena === q;

                return (
                  <div key={q} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            q === 1 ? 'bg-[#0071E3] dark:bg-[#0A84FF]' : 'bg-[#34C759]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => onChangeQuincena(isSelected ? 'all' : q)}
                          className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100 hover:text-[#34C759] transition-colors"
                        >
                          {q === 1 ? '1ª Quincena' : '2ª Quincena'}
                        </button>
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {getQuincenaRangeLabel(selectedMonth, q)}
                        </span>
                      </div>
                      <span
                        className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                          stats.net >= 0 ? 'text-[#1D1D1F] dark:text-white' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {stats.net >= 0 ? '+' : '−'}
                        {formatCurrency(Math.abs(stats.net), currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono font-semibold mb-1.5">
                      <span className="text-[#34C759]">+{formatCurrency(stats.income, currency)}</span>
                      <span className="text-rose-600 dark:text-rose-400">−{formatCurrency(stats.expense, currency)}</span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 dark:bg-white/10 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          stats.expense > stats.income && stats.expense > 0 ? 'bg-rose-500' : 'bg-[#34C759]'
                        }`}
                        style={{ width: `${stats.income > 0 ? ratio : stats.expense > 0 ? 100 : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">Pareto y deuda real</span>
            <button
              type="button"
              onClick={() => onNavigate('graficas')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#34C759] hover:underline"
            >
              Ver reportes
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>

      {/* Recent Ledger Section */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ReceiptText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                Movimientos recientes
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {selectedQuincena === 'all'
                  ? formatMonthLabel(selectedMonth)
                  : `${selectedQuincena === 1 ? '1ª' : '2ª'} Quincena · ${formatMonthLabel(selectedMonth)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('movimientos')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#34C759] hover:underline whitespace-nowrap shrink-0"
          >
            Ver todos
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingData ? (
          <div className="divide-y divide-slate-100 dark:divide-white/8">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="px-4 py-2.5 flex items-center justify-between">
                <div className="h-3.5 w-44 bg-slate-100 dark:bg-white/10 rounded animate-pulse" />
                <div className="h-3.5 w-20 bg-slate-100 dark:bg-white/10 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : recentTransactions.length === 0 ? (
          <div className="px-4 py-8 text-center space-y-3">
            <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100">
              Aún no hay movimientos en este periodo
            </p>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              Registrar primer movimiento
            </button>
          </div>
        ) : (
          <>
            <ul className="sm:hidden divide-y divide-slate-100 dark:divide-white/8">
              {recentTransactions.map((tx) => {
                const visual = getCategoryVisual(tx.categoryName, tx.type);
                const Icon = visual.icon;
                return (
                  <li
                    key={tx.id}
                    onClick={() => onEditTransaction(tx)}
                    className="px-3 py-2.5 active:bg-slate-50 dark:active:bg-white/5 cursor-pointer flex items-center gap-2.5"
                  >
                    <span
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                          {tx.description}
                        </p>
                        <span
                          className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                            tx.type === 'ingreso'
                              ? 'text-[#34C759]'
                              : 'text-[#1D1D1F] dark:text-slate-100'
                          }`}
                        >
                          {tx.type === 'ingreso' ? '+' : '−'}
                          {formatCurrency(tx.amount, currency)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {formatShortDate(tx.date)} · {tx.categoryName} · {tx.quincena === 1 ? '1ª Q' : '2ª Q'}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-[#081525] text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-5 pr-2">Fecha</th>
                    <th className="py-2.5 px-2">Concepto</th>
                    <th className="py-2.5 px-2">Categoría</th>
                    <th className="py-2.5 px-2">Periodo</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/8 text-sm">
                  {recentTransactions.map((tx) => {
                    const visual = getCategoryVisual(tx.categoryName, tx.type);
                    const Icon = visual.icon;
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => onEditTransaction(tx)}
                        className="hover:bg-slate-50/90 dark:hover:bg-white/[0.04] cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 pl-5 pr-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatShortDate(tx.date)}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                            >
                              <Icon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#1D1D1F] dark:text-slate-100 truncate max-w-xs leading-tight">
                                {tx.description}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5 truncate max-w-xs">
                                {getPaymentMethodLabel(tx.paymentMethod)}
                                {tx.notes ? ` · ${tx.notes}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {tx.categoryName}
                        </td>
                        <td className="py-2.5 px-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {tx.quincena === 1 ? '1ª Quincena' : '2ª Quincena'}
                        </td>
                        <td
                          className={`py-2.5 pl-2 pr-5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            tx.type === 'ingreso' ? 'text-[#34C759]' : 'text-[#1D1D1F] dark:text-slate-100'
                          }`}
                        >
                          {tx.type === 'ingreso' ? '+' : '−'}
                          {formatCurrency(tx.amount, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Debts Quick Block */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                Deudas activas
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {debtOverview.activeDebts.length > 0
                  ? `${debtOverview.activeDebts.length} activas · Saldo ${formatCurrency(debtOverview.totalRemaining, currency)}`
                  : 'Registra tus tarjetas, préstamos y extractos.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('deudas')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#34C759] hover:underline whitespace-nowrap shrink-0"
          >
            Gestionar
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {debtOverview.activeDebts.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-white/8">
            {debtOverview.activeDebts.slice(0, 3).map(({ debt, schedule }) => (
              <div
                key={debt.id}
                onClick={() => onNavigate('deudas')}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: debt.color }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                      {debt.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {debt.institution ? `${debt.institution} · ` : ''}
                      Pago {formatShortDate(schedule.dueDateForMonth)}
                      {debt.remainingInstallments && debt.remainingInstallments > 0
                        ? ` · ${debt.remainingInstallments} cuotas`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-white">
                    {formatCurrency(debt.remainingAmount, currency)}
                  </p>
                  {debt.monthlyPayment > 0 && (
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Cuota {formatCurrency(debt.monthlyPayment, currency)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
