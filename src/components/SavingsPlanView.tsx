import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Coins,
  Compass,
  Pencil,
  PiggyBank,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  formatShortDate,
  getDefaultDateForPeriod,
  getQuincenaFromDate,
  getQuincenaRangeLabel,
  getTodayDateStr,
} from '../lib/financeUtils';
import { computeEmergencyFundStatus } from '../lib/reportsAnalytics';
import {
  addMonthsToDateStr,
  buildSavingsProjection,
  computeGoalSchedule,
  computeMonthlySavingsSummary,
  findDefaultSavingsCategory,
  SAVINGS_GOAL_TEMPLATES,
  type MonthlySavingsRule,
  type SavingsGoal,
  type SavingsGoalPriority,
  type SavingsRuleMode,
} from '../lib/savingsPlan';
import { createTransaction } from '../services/financeService';
import {
  CATEGORY_COLOR_SWATCHES,
  VALIDATION_LIMITS,
  type QuincenaNumber,
} from '../types/finance';

interface SavingsPlanViewProps {
  selectedMonth: string;
}

const PCT_PRESETS = [10, 15, 20, 25, 30] as const;

const PRIORITY_LABELS: Record<SavingsGoalPriority, string> = {
  alta: 'Prioridad alta',
  media: 'Prioridad media',
  baja: 'Prioridad baja',
};

export function SavingsPlanView({ selectedMonth }: SavingsPlanViewProps) {
  const {
    user,
    transactions,
    categories,
    fixedExpenses,
    currency,
    loadingData,
    savingsPlan: plan,
    updateSavingsPlan: updatePlan,
  } = useFinance();
  const { isDark } = useTheme();

  // Monthly rule editor state
  const [editingRule, setEditingRule] = useState(false);
  const [ruleMode, setRuleMode] = useState<SavingsRuleMode>('percentage');
  const [rulePct, setRulePct] = useState('20');
  const [ruleFixed, setRuleFixed] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);

  // Goal create/edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalSaved, setGoalSaved] = useState('');
  const [goalDate, setGoalDate] = useState(() => addMonthsToDateStr(getTodayDateStr(), 6));
  const [goalPriority, setGoalPriority] = useState<SavingsGoalPriority>('alta');
  const [goalColor, setGoalColor] = useState('#34C759');
  const [goalNotes, setGoalNotes] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);

  // Quick contribution inline state
  const [contributingGoalId, setContributingGoalId] = useState<string | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribQuincena, setContribQuincena] = useState<QuincenaNumber>(() =>
    getQuincenaFromDate(getTodayDateStr())
  );
  const [contribRecordTx, setContribRecordTx] = useState(true);
  const [contribCategoryId, setContribCategoryId] = useState('');
  const [contribBusy, setContribBusy] = useState(false);
  const [contribError, setContribError] = useState<string | null>(null);

  // Delete confirmation & feedback
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'gasto'),
    [categories]
  );

  const defaultSavingsCat = useMemo(
    () => findDefaultSavingsCategory(categories),
    [categories]
  );

  const summary = useMemo(
    () =>
      computeMonthlySavingsSummary({
        monthKey: selectedMonth,
        transactions,
        categories,
        monthlyRule: plan.monthlyRule,
      }),
    [selectedMonth, transactions, categories, plan.monthlyRule]
  );

  const emergencyStatus = useMemo(
    () =>
      computeEmergencyFundStatus({
        savingsPlan: plan,
        fixedExpenses,
        transactions,
        selectedMonth,
      }),
    [plan, fixedExpenses, transactions, selectedMonth]
  );

  const todayStr = getTodayDateStr();

  const goalsWithSchedule = useMemo(() => {
    const priorityRank: Record<SavingsGoalPriority, number> = { alta: 0, media: 1, baja: 2 };
    return plan.goals
      .map((goal) => ({
        goal,
        schedule: computeGoalSchedule(goal, todayStr),
      }))
      .sort((a, b) => {
        if (a.schedule.isCompleted !== b.schedule.isCompleted) {
          return a.schedule.isCompleted ? 1 : -1;
        }
        if (priorityRank[a.goal.priority] !== priorityRank[b.goal.priority]) {
          return priorityRank[a.goal.priority] - priorityRank[b.goal.priority];
        }
        return a.goal.targetDate.localeCompare(b.goal.targetDate);
      });
  }, [plan.goals, todayStr]);

  const goalsTotals = useMemo(() => {
    let totalSaved = 0;
    let totalTarget = 0;
    let totalReqPerQuincena = 0;
    let activeCount = 0;
    let completedCount = 0;

    for (const { goal, schedule } of goalsWithSchedule) {
      totalSaved += goal.savedAmount;
      totalTarget += goal.targetAmount;
      if (schedule.isCompleted) {
        completedCount += 1;
      } else {
        activeCount += 1;
        totalReqPerQuincena += schedule.requiredPerQuincena;
      }
    }

    return {
      totalSaved: Math.round(totalSaved * 100) / 100,
      totalTarget: Math.round(totalTarget * 100) / 100,
      totalReqPerQuincena: Math.round(totalReqPerQuincena * 100) / 100,
      totalReqPerMonth: Math.round(totalReqPerQuincena * 2 * 100) / 100,
      activeCount,
      completedCount,
    };
  }, [goalsWithSchedule]);

  const projectionData = useMemo(() => {
    const plannedMonthly =
      summary.monthlyTargetAmount > 0
        ? summary.monthlyTargetAmount
        : goalsTotals.totalReqPerMonth;
    return buildSavingsProjection({
      startMonthKey: selectedMonth,
      initialSaved: goalsTotals.totalSaved,
      plannedMonthly,
      actualMonthly: summary.effectiveMonthlySaved,
      months: 12,
    });
  }, [
    selectedMonth,
    goalsTotals.totalSaved,
    goalsTotals.totalReqPerMonth,
    summary.monthlyTargetAmount,
    summary.effectiveMonthlySaved,
  ]);

  const openRuleEditor = () => {
    setRuleMode(plan.monthlyRule.mode);
    setRulePct(String(plan.monthlyRule.targetPercentage));
    setRuleFixed(
      plan.monthlyRule.targetFixedAmount > 0 ? String(plan.monthlyRule.targetFixedAmount) : ''
    );
    setRuleError(null);
    setEditingRule(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);

    if (ruleMode === 'percentage') {
      const pct = Number(rulePct.replace(',', '.'));
      if (!Number.isFinite(pct) || pct < 1 || pct > 80) {
        setRuleError('Ingresa un porcentaje entre 1% y 80%.');
        return;
      }
      const nextRule: MonthlySavingsRule = {
        ...plan.monthlyRule,
        mode: 'percentage',
        targetPercentage: Math.round(pct),
      };
      updatePlan((prev) => ({ ...prev, monthlyRule: nextRule }));
    } else {
      const fixed = Number(ruleFixed.replace(',', '.'));
      if (!Number.isFinite(fixed) || fixed <= 0 || fixed > VALIDATION_LIMITS.AMOUNT_MAX) {
        setRuleError('Ingresa un monto mensual fijo mayor a cero.');
        return;
      }
      const nextRule: MonthlySavingsRule = {
        ...plan.monthlyRule,
        mode: 'fixed',
        targetFixedAmount: Math.round(fixed * 100) / 100,
      };
      updatePlan((prev) => ({ ...prev, monthlyRule: nextRule }));
    }

    setEditingRule(false);
    setFeedback('Plan de ahorro mensual actualizado.');
  };

  const handleQuickPctSelect = (pct: number) => {
    updatePlan((prev) => ({
      ...prev,
      monthlyRule: {
        ...prev.monthlyRule,
        mode: 'percentage',
        targetPercentage: pct,
      },
    }));
    setEditingRule(false);
  };

  const openNewGoalForm = (template?: (typeof SAVINGS_GOAL_TEMPLATES)[number]) => {
    setEditingGoalId(null);
    setGoalName(template?.name ?? '');
    setGoalTarget(template ? String(template.suggestedTarget) : '');
    setGoalSaved('0');
    setGoalDate(addMonthsToDateStr(todayStr, template?.monthsAhead ?? 6));
    setGoalPriority(template?.priority ?? 'alta');
    setGoalColor(template?.color ?? '#34C759');
    setGoalNotes(template?.notes ?? '');
    setGoalError(null);
    setFormOpen(true);
  };

  const openEditGoalForm = (goal: SavingsGoal) => {
    setEditingGoalId(goal.id);
    setGoalName(goal.name);
    setGoalTarget(String(goal.targetAmount));
    setGoalSaved(String(goal.savedAmount));
    setGoalDate(goal.targetDate);
    setGoalPriority(goal.priority);
    setGoalColor(goal.color);
    setGoalNotes(goal.notes);
    setGoalError(null);
    setFormOpen(true);
    setContributingGoalId(null);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    setGoalError(null);

    const cleanName = goalName.trim().slice(0, 80);
    if (!cleanName) {
      setGoalError('Ingresa un nombre para la meta de ahorro.');
      return;
    }

    const parsedTarget = Math.round(Number(goalTarget.replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0 || parsedTarget > VALIDATION_LIMITS.AMOUNT_MAX) {
      setGoalError('Ingresa un monto objetivo válido mayor a cero.');
      return;
    }

    const parsedSaved =
      goalSaved.trim() === ''
        ? 0
        : Math.round(Number(goalSaved.replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(parsedSaved) || parsedSaved < 0 || parsedSaved > VALIDATION_LIMITS.AMOUNT_MAX) {
      setGoalError('Ingresa un monto ahorrado válido mayor o igual a cero.');
      return;
    }

    if (!VALIDATION_LIMITS.DATE_PATTERN.test(goalDate)) {
      setGoalError('Selecciona una fecha objetivo válida.');
      return;
    }

    if (editingGoalId) {
      updatePlan((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === editingGoalId
            ? {
                ...g,
                name: cleanName,
                targetAmount: parsedTarget,
                savedAmount: parsedSaved,
                targetDate: goalDate,
                priority: goalPriority,
                color: goalColor,
                notes: goalNotes.trim().slice(0, 200),
              }
            : g
        ),
      }));
      setFeedback(`Meta "${cleanName}" actualizada.`);
    } else {
      const newGoal: SavingsGoal = {
        id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        targetAmount: parsedTarget,
        savedAmount: parsedSaved,
        targetDate: goalDate,
        priority: goalPriority,
        color: goalColor,
        notes: goalNotes.trim().slice(0, 200),
        createdAt: new Date().toISOString(),
      };
      updatePlan((prev) => ({
        ...prev,
        goals: [newGoal, ...prev.goals],
      }));
      setFeedback(`Meta "${cleanName}" creada en tu plan de ahorro.`);
    }

    setFormOpen(false);
    setEditingGoalId(null);
  };

  const handleDeleteGoal = (id: string) => {
    const target = plan.goals.find((g) => g.id === id);
    updatePlan((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== id),
    }));
    setConfirmDeleteId(null);
    if (contributingGoalId === id) setContributingGoalId(null);
    if (target) setFeedback(`Se eliminó la meta "${target.name}".`);
  };

  const openContributePanel = (goal: SavingsGoal, suggestedQuincena: number) => {
    setContributingGoalId(goal.id);
    setContribAmount(suggestedQuincena > 0 ? String(suggestedQuincena) : '');
    setContribQuincena(getQuincenaFromDate(todayStr));
    setContribCategoryId(defaultSavingsCat?.id ?? '');
    setContribRecordTx(Boolean(defaultSavingsCat));
    setContribError(null);
    setConfirmDeleteId(null);
  };

  const handleConfirmContribution = async (goal: SavingsGoal) => {
    setContribError(null);
    const parsed = Math.round(Number(contribAmount.replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > VALIDATION_LIMITS.AMOUNT_MAX) {
      setContribError('Ingresa un aporte válido mayor a cero.');
      return;
    }

    setContribBusy(true);
    try {
      let syncedToLedger = false;
      if (contribRecordTx && user && contribCategoryId) {
        const matchedCat = expenseCategories.find((c) => c.id === contribCategoryId);
        if (matchedCat) {
          const txDate = getDefaultDateForPeriod(selectedMonth, contribQuincena);
          await createTransaction(user.uid, {
            type: 'gasto',
            amount: parsed,
            description: `Aporte ahorro: ${goal.name}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
            categoryId: matchedCat.id,
            categoryName: matchedCat.name,
            date: txDate,
            quincena: contribQuincena,
            paymentMethod: 'transferencia',
            notes: 'Aporte registrado desde Plan de ahorro.',
          });
          syncedToLedger = true;
        }
      }

      updatePlan((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goal.id
            ? { ...g, savedAmount: Math.round((g.savedAmount + parsed) * 100) / 100 }
            : g
        ),
      }));

      setContributingGoalId(null);
      setFeedback(
        syncedToLedger
          ? `Aporte de ${formatCurrency(parsed, currency)} sumado a "${goal.name}" y registrado en tus movimientos.`
          : `Aporte de ${formatCurrency(parsed, currency)} sumado a "${goal.name}".`
      );
    } catch (err) {
      setContribError(err instanceof Error ? err.message : 'No se pudo registrar el aporte.');
    } finally {
      setContribBusy(false);
    }
  };

  // 50 / 30 / 20 reference numbers based on selected month's income
  const rule503020 = useMemo(() => {
    const inc = summary.monthIncome;
    return {
      needs: Math.round(inc * 0.5 * 100) / 100,
      wants: Math.round(inc * 0.3 * 100) / 100,
      savings: Math.round(inc * 0.2 * 100) / 100,
    };
  }, [summary.monthIncome]);

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Feedback banner */}
      {feedback && (
        <div className="px-3.5 py-2 text-[13px] sm:text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-[#2C2C2E] border border-emerald-200/80 dark:border-white/15 rounded-xl shadow-xs flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* 4-Column Unified Savings KPI Strip */}
      <section
        aria-label="Resumen del plan de ahorro"
        className="mf-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden"
      >
        <div className="p-3 sm:p-4 lg:p-5 border-b border-r border-slate-200/80 dark:border-white/10 lg:border-b-0 bg-gradient-to-b from-emerald-50/40 dark:from-emerald-500/[0.07] to-transparent">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Meta mensual
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#F5F5F7] dark:bg-emerald-500/15 border border-slate-200/75 dark:border-white/12 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </span>
          </div>
          {loadingData ? (
            <div className="h-6 sm:h-7 w-24 bg-slate-100 dark:bg-[#2C2C2E] rounded mt-2 animate-pulse" />
          ) : (
            <p className="text-lg sm:text-2xl font-mono font-bold sm:font-semibold text-[#1D1D1F] dark:text-emerald-300 tabular-nums mt-1 sm:mt-1.5 truncate">
              {formatCurrency(summary.monthlyTargetAmount, currency)}
            </p>
          )}
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            {plan.monthlyRule.mode === 'percentage'
              ? `${plan.monthlyRule.targetPercentage}% sobre ingresos`
              : 'Monto fijo mensual'}
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/10 bg-gradient-to-b from-teal-50/30 dark:from-teal-500/[0.06] to-transparent">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Por quincena
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </span>
          </div>
          {loadingData ? (
            <div className="h-6 sm:h-7 w-24 bg-slate-100 dark:bg-[#2C2C2E] rounded mt-2 animate-pulse" />
          ) : (
            <p className="text-lg sm:text-2xl font-mono font-bold sm:font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 sm:mt-1.5 truncate">
              {formatCurrency(summary.quincenaTargetAmount, currency)}
            </p>
          )}
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            Apartar en 1ª Q (15–16) y 2ª Q (30–1)
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5 border-r border-slate-200/80 dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Ahorro del mes
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-white/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <PiggyBank className="w-4 h-4" />
            </span>
          </div>
          {loadingData ? (
            <div className="h-6 sm:h-7 w-24 bg-slate-100 dark:bg-[#2C2C2E] rounded mt-2 animate-pulse" />
          ) : (
            <p
              className={`text-lg sm:text-2xl font-mono font-bold sm:font-semibold tabular-nums mt-1 sm:mt-1.5 truncate ${
                summary.targetReached
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatCurrency(summary.effectiveMonthlySaved, currency)}
            </p>
          )}
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            {summary.monthlyTargetAmount > 0
              ? `${Math.round(summary.progressPct)}% de tu meta`
              : `${summary.savingsRatePct.toFixed(1)}% de ingresos`}
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Total en metas
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-400/25 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Coins className="w-4 h-4" />
            </span>
          </div>
          <p className="text-lg sm:text-2xl font-mono font-bold sm:font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1 sm:mt-1.5 truncate">
            {formatCurrency(goalsTotals.totalSaved, currency)}
          </p>
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            {goalsTotals.totalTarget > 0
              ? `De ${formatCurrency(goalsTotals.totalTarget, currency)}`
              : 'Sin metas activas'}
          </p>
        </div>
      </section>

      {/* Fondo de emergencia (Meta #1) */}
      <section
        aria-label="Fondo de emergencia Meta número 1"
        className="mf-card p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl bg-[#E6F4EA] dark:bg-[#30D158]/18 text-[#137333] dark:text-[#30D158] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5.5 h-5.5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 text-[10.5px] font-semibold rounded-full bg-[#E6F4EA] dark:bg-[#30D158]/18 text-[#137333] dark:text-[#30D158]">
                  Meta #1 recomendada
                </span>
                {emergencyStatus.monthsCovered > 0 && (
                  <span className="text-xs font-mono font-semibold text-[#137333] dark:text-[#30D158]">
                    {emergencyStatus.monthsCovered.toFixed(1)} meses cubiertos
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-bold font-display tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight mt-1">
                Fondo de emergencia (3 a 6 meses esenciales)
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                {emergencyStatus.baseSource === 'sin_base'
                  ? 'Registra gastos fijos esenciales o movimientos para calcular tu colchón ideal automáticamente.'
                  : `Base mensual estimada: ${formatCurrency(emergencyStatus.monthlyEssentialBase, currency)} (${
                      emergencyStatus.baseSource === 'esenciales'
                        ? 'gastos fijos esenciales'
                        : emergencyStatus.baseSource === 'fijos'
                          ? 'gastos fijos'
                          : 'promedio últimos 3 meses'
                    }).`}
              </p>
            </div>
          </div>

          {!emergencyStatus.existingGoal && (
            <button
              type="button"
              onClick={() => {
                const target =
                  emergencyStatus.target3Months > 0 ? Math.round(emergencyStatus.target3Months) : 6000000;
                const newGoal: SavingsGoal = {
                  id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                  name: 'Fondo de emergencia (3 meses)',
                  targetAmount: target,
                  savedAmount: 0,
                  targetDate: addMonthsToDateStr(todayStr, 12),
                  priority: 'alta',
                  color: '#34C759',
                  notes: 'Meta #1 creada automáticamente con 3 meses de gastos esenciales.',
                  createdAt: new Date().toISOString(),
                };
                updatePlan((prev) => ({ ...prev, goals: [newGoal, ...prev.goals] }));
                setFeedback(
                  `Fondo de emergencia creado (${formatCurrency(target, currency)}). Aparta cada quincena para blindarte.`
                );
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Crear Fondo de Emergencia (3 meses)
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="mf-tile p-3">
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">Meta inicial (3 meses)</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5 truncate">
              {emergencyStatus.target3Months > 0
                ? formatCurrency(emergencyStatus.target3Months, currency)
                : 'Por calcular'}
            </p>
          </div>
          <div className="mf-tile p-3">
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">Meta ideal (6 meses)</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5 truncate">
              {emergencyStatus.target6Months > 0
                ? formatCurrency(emergencyStatus.target6Months, currency)
                : 'Por calcular'}
            </p>
          </div>
          <div className="mf-tile p-3">
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">Ahorrado hoy</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#137333] dark:text-[#30D158] mt-0.5 truncate">
              {formatCurrency(emergencyStatus.savedAmount, currency)}
            </p>
          </div>
          <div className="mf-tile p-3">
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">Apartar / quincena (12m)</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#0071E3] dark:text-[#64B5FF] mt-0.5 truncate">
              {emergencyStatus.suggestedBiweeklyFor3m > 0
                ? formatCurrency(emergencyStatus.suggestedBiweeklyFor3m, currency)
                : emergencyStatus.pctOf3m >= 100
                  ? '¡Listo!'
                  : '—'}
            </p>
          </div>
        </div>

        {emergencyStatus.target3Months > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
              <span>Avance hacia los 3 meses</span>
              <span className="font-mono font-bold text-[#137333] dark:text-[#30D158]">
                {Math.round(emergencyStatus.pctOf3m)}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#34C759] transition-all duration-300"
                style={{ width: `${Math.min(100, emergencyStatus.pctOf3m)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Monthly & Biweekly Plan Configuration Card */}
      <section className="mf-card p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#F5F5F7] dark:bg-emerald-500/15 border border-slate-200/75 dark:border-white/12 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold sm:font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                Regla de ahorro · {formatMonthLabel(selectedMonth)}
              </h2>
              <p className="text-[13px] sm:text-xs font-medium sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5">
                Define cuánto apartar cada mes (se divide automáticamente en 1ª y 2ª quincena).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!editingRule && (
              <>
                <div className="inline-flex items-center gap-0.5 p-1 bg-[#F1F5F9] dark:bg-[#2C2C2E] border border-slate-200/80 dark:border-white/10 rounded-xl">
                  {PCT_PRESETS.map((pct) => {
                    const active =
                      plan.monthlyRule.mode === 'percentage' &&
                      plan.monthlyRule.targetPercentage === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleQuickPctSelect(pct)}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                          active
                            ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:text-[#1D1D1F] dark:hover:text-emerald-200 hover:bg-white/60 dark:hover:bg-emerald-400/10'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={openRuleEditor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] sm:text-xs font-bold sm:font-semibold text-[#1D1D1F] dark:text-emerald-200 bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/12 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 hover:border-emerald-800/30 rounded-xl transition-all whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#34C759] dark:text-emerald-400" />
                  Personalizar
                </button>
              </>
            )}
          </div>
        </div>

        {editingRule && (
          <form
            onSubmit={handleSaveRule}
            className="pt-3 border-t border-slate-200/80 dark:border-white/10 space-y-3"
          >
            <div className="inline-flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#2C2C2E] border border-slate-200/80 dark:border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => setRuleMode('percentage')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                  ruleMode === 'percentage'
                    ? 'bg-white dark:bg-[#1A3456] text-[#1D1D1F] dark:text-emerald-200 shadow-xs ring-1 ring-emerald-950/10 dark:ring-emerald-400/20'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Porcentaje de ingresos
              </button>
              <button
                type="button"
                onClick={() => setRuleMode('fixed')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                  ruleMode === 'fixed'
                    ? 'bg-white dark:bg-[#1A3456] text-[#1D1D1F] dark:text-emerald-200 shadow-xs ring-1 ring-emerald-950/10 dark:ring-emerald-400/20'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Monto fijo mensual
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              {ruleMode === 'percentage' ? (
                <div className="flex-1 max-w-xs">
                  <label
                    htmlFor="savings-rule-pct"
                    className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Porcentaje a ahorrar (1% – 80%)
                  </label>
                  <input
                    id="savings-rule-pct"
                    type="number"
                    min="1"
                    max="80"
                    step="1"
                    value={rulePct}
                    onChange={(e) => setRulePct(e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                  />
                </div>
              ) : (
                <div className="flex-1 max-w-xs">
                  <label
                    htmlFor="savings-rule-fixed"
                    className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Monto fijo mensual ({currency})
                  </label>
                  <input
                    id="savings-rule-fixed"
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="0.01"
                    max={VALIDATION_LIMITS.AMOUNT_MAX}
                    placeholder="Ej. 5000.00"
                    value={ruleFixed}
                    onChange={(e) => setRuleFixed(e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 text-sm sm:text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-lg transition-colors whitespace-nowrap"
                >
                  Guardar plan
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRule(false)}
                  className="px-3 py-2 text-sm sm:text-xs font-bold sm:font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-emerald-400/10 rounded-lg transition-colors whitespace-nowrap"
                >
                  Cancelar
                </button>
              </div>
            </div>

            {ruleError && (
              <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                {ruleError}
              </p>
            )}
          </form>
        )}

        {/* Monthly progress bar + Q1/Q2 breakdown */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
              {summary.targetReached && (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              )}
              {summary.monthlyTargetAmount > 0
                ? summary.targetReached
                  ? 'Meta mensual cumplida'
                  : `Faltan ${formatCurrency(summary.remainingToGoal, currency)} para completar tu meta`
                : 'Registra tus ingresos del mes o define un monto fijo para activar el seguimiento'}
            </span>
            <span className="font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-emerald-300">
              {Math.round(summary.progressPct)}%
            </span>
          </div>

          <div
            className="h-3 w-full bg-emerald-950/[0.07] dark:bg-[#2C2C2E] ring-1 ring-inset ring-emerald-950/[0.05] dark:ring-emerald-400/15 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(summary.progressPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progreso del plan de ahorro mensual"
          >
            <div
              className={`h-full rounded-full transition-all ${
                summary.targetReached
                  ? 'bg-gradient-to-r from-[#0071E3] to-[#34C759] dark:from-[#0A84FF] dark:to-[#30D158]'
                  : 'bg-gradient-to-r from-[#0B4A2B] to-[#10B981] dark:from-emerald-600 dark:to-emerald-400'
              }`}
              style={{ width: `${Math.min(100, summary.progressPct)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-semibold sm:font-normal text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#1D1D1F] dark:bg-emerald-400" aria-hidden="true" />
                1ª Q: {formatCurrency(summary.q1Saved, currency)}
              </span>
              <span aria-hidden="true" className="text-emerald-900/25 dark:text-emerald-400/30">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-teal-300" aria-hidden="true" />
                2ª Q: {formatCurrency(summary.q2Saved, currency)}
              </span>
              {summary.explicitSavingsLogged > 0 && (
                <>
                  <span aria-hidden="true" className="text-emerald-900/25 dark:text-emerald-400/30">
                    ·
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Aportes en Ahorro: {formatCurrency(summary.explicitSavingsLogged, currency)}
                  </span>
                </>
              )}
            </div>
            <span className="text-[11.5px] text-slate-500 dark:text-slate-400">
              Incluye excedente neto + aportes en categoría Ahorro
            </span>
          </div>
        </div>
      </section>

      {/* Savings Goals Section */}
      <section className="mf-card overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3 border-b border-slate-200/80 dark:border-white/10 bg-gradient-to-r from-[#F5F5F7] to-white dark:from-[#1C1C1E] dark:to-[#1C1C1E] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-white dark:bg-emerald-500/15 border border-slate-200/80 dark:border-white/12 shadow-2xs text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold sm:font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                Metas de ahorro ({plan.goals.length})
              </h2>
              <p className="text-[12.5px] sm:text-xs font-medium sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {goalsTotals.activeCount > 0
                  ? `Aporte combinado sugerido: ${formatCurrency(goalsTotals.totalReqPerQuincena, currency)} / quincena`
                  : 'Crea objetivos concretos con fecha límite y cuota quincenal'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openNewGoalForm()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] sm:text-xs font-bold text-white bg-gradient-to-b from-[#0071E3] to-[#0066CC] hover:from-[#0077ED] hover:to-[#0071E3] shadow-xs shadow-emerald-950/20 rounded-xl transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            Nueva meta
          </button>
        </div>

        {/* Inline Create / Edit Goal Form */}
        {formOpen && (
          <form
            onSubmit={handleSaveGoal}
            className="p-3 sm:p-5 bg-[#F7FAF8] dark:bg-[#2C2C2E] border-b border-slate-200/80 dark:border-white/10 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#1D1D1F] dark:text-emerald-300">
                {editingGoalId ? 'Editar meta de ahorro' : 'Crear nueva meta de ahorro'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingGoalId(null);
                }}
                className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                Cerrar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="sm:col-span-2">
                <label
                  htmlFor="goal-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nombre de la meta
                </label>
                <input
                  id="goal-name"
                  type="text"
                  required
                  maxLength={80}
                  placeholder="Ej. Fondo de emergencia, Vacaciones..."
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-target"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Meta total ({currency})
                </label>
                <input
                  id="goal-target"
                  type="number"
                  inputMode="decimal"
                  required
                  min="1"
                  step="0.01"
                  max={VALIDATION_LIMITS.AMOUNT_MAX}
                  placeholder="30000"
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-saved"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Ya ahorrado ({currency})
                </label>
                <input
                  id="goal-saved"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  max={VALIDATION_LIMITS.AMOUNT_MAX}
                  placeholder="0"
                  value={goalSaved}
                  onChange={(e) => setGoalSaved(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-date"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Fecha objetivo
                </label>
                <input
                  id="goal-date"
                  type="date"
                  required
                  value={goalDate}
                  onChange={(e) => setGoalDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                />
              </div>

              <div>
                <label
                  htmlFor="goal-priority"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Prioridad
                </label>
                <select
                  id="goal-priority"
                  value={goalPriority}
                  onChange={(e) => setGoalPriority(e.target.value as SavingsGoalPriority)}
                  className="w-full px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                >
                  <option value="alta">Alta</option>
                  <option value="media">Media</option>
                  <option value="baja">Baja</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="goal-notes"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Notas (opcional)
                </label>
                <input
                  id="goal-notes"
                  type="text"
                  maxLength={200}
                  placeholder="Ej. Cuenta de rendimiento, fondo separado..."
                  value={goalNotes}
                  onChange={(e) => setGoalNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 mr-1">Color:</span>
                {CATEGORY_COLOR_SWATCHES.slice(0, 8).map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    aria-label={`Color ${sw.name}`}
                    onClick={() => setGoalColor(sw.hex)}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      goalColor.toUpperCase() === sw.hex.toUpperCase()
                        ? 'ring-2 ring-offset-2 dark:ring-offset-[#2C2C2E] ring-slate-900 dark:ring-emerald-300 scale-105'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingGoalId(null);
                  }}
                  className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-emerald-400/10 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-lg whitespace-nowrap"
                >
                  {editingGoalId ? 'Guardar cambios' : 'Agregar meta'}
                </button>
              </div>
            </div>

            {goalError && (
              <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                {goalError}
              </p>
            )}
          </form>
        )}

        {/* Empty State with 1-Click Starter Templates */}
        {goalsWithSchedule.length === 0 ? (
          <div className="p-4 sm:p-6 text-center space-y-4">
            <div className="max-w-md mx-auto space-y-1">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/60 dark:border-white/12 text-[#34C759] dark:text-emerald-300 flex items-center justify-center mx-auto mb-2">
                <PiggyBank className="w-5 h-5" />
              </div>
              <p className="text-base sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Crea tu primera meta de ahorro
              </p>
              <p className="text-[13px] sm:text-xs font-medium sm:font-normal text-slate-600 dark:text-slate-400">
                Calculamos automáticamente cuánto apartar cada quincena y mes para lograrla a tiempo.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-2xl mx-auto text-left">
              {SAVINGS_GOAL_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => openNewGoalForm(tpl)}
                  className="p-3 bg-[#F7FAF8] dark:bg-[#2C2C2E] hover:bg-emerald-50/80 dark:hover:bg-emerald-500/15 border border-slate-200/80 dark:border-white/10 rounded-xl transition-colors flex flex-col justify-between gap-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tpl.color }}
                    />
                    <span className="text-sm sm:text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {tpl.name}
                    </span>
                  </div>
                  <p className="text-xs font-mono font-bold text-[#34C759] dark:text-emerald-400 tabular-nums">
                    Meta sug.: {formatCurrency(tpl.suggestedTarget, currency)} · {tpl.monthsAhead} meses
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-white/8">
            {goalsWithSchedule.map(({ goal, schedule }) => {
              const isContributing = contributingGoalId === goal.id;
              const isDeleting = confirmDeleteId === goal.id;

              return (
                <li key={goal.id} className="px-3.5 sm:px-5 py-3 sm:py-3.5 space-y-2 hover:bg-[#F7FBF8]/70 dark:hover:bg-emerald-400/[0.05] transition-colors">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full ring-2 ring-white dark:ring-[#1C1C1E] shadow-xs shrink-0"
                          style={{ backgroundColor: goal.color }}
                        />
                        <h3 className="text-[15px] sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate leading-tight">
                          {goal.name}
                        </h3>
                        {schedule.isCompleted && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Lograda
                          </span>
                        )}
                      </div>
                      <p className="text-[12.5px] sm:text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {PRIORITY_LABELS[goal.priority]} · Objetivo: {formatShortDate(goal.targetDate)}
                        {schedule.isOverdue ? ' · Fecha vencida' : ` · ${schedule.quincenasRemaining} quincenas`}
                        {goal.notes ? ` · ${goal.notes}` : ''}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[15px] sm:text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
                        {formatCurrency(goal.savedAmount, currency)}
                        <span className="text-slate-400 dark:text-slate-500 font-normal">
                          {' '}
                          / {formatCurrency(goal.targetAmount, currency)}
                        </span>
                      </p>
                      <p className="text-xs font-mono font-bold text-[#34C759] dark:text-emerald-400 tabular-nums mt-0.5">
                        {Math.round(schedule.progressPct)}%
                        {!schedule.isCompleted &&
                          ` · ${formatCurrency(schedule.requiredPerQuincena, currency)}/Q`}
                      </p>
                    </div>
                  </div>

                  {/* Compact progress bar */}
                  <div className="h-2.5 w-full bg-emerald-950/[0.07] dark:bg-[#2C2C2E] ring-1 ring-inset ring-emerald-950/[0.04] dark:ring-emerald-400/15 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, schedule.progressPct)}%`,
                        backgroundColor: schedule.isCompleted ? '#15803D' : goal.color,
                      }}
                    />
                  </div>

                  {/* Row footer: required cadence + compact actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="text-xs font-semibold sm:font-normal text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      {schedule.isCompleted
                        ? 'Meta completada al 100%'
                        : `Faltan ${formatCurrency(schedule.remainingAmount, currency)} (${formatCurrency(schedule.requiredPerMonth, currency)}/mes)`}
                    </span>

                    {isDeleting ? (
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <span className="font-bold text-rose-800 dark:text-rose-300">¿Eliminar?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteGoal(goal.id)}
                          className="px-2.5 py-1 font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-md"
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            isContributing
                              ? setContributingGoalId(null)
                              : openContributePanel(goal, schedule.requiredPerQuincena)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-[#1D1D1F] dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-slate-200 dark:border-white/15 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#34C759] dark:text-emerald-400" />
                          Aportar
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditGoalForm(goal)}
                          aria-label={`Editar ${goal.name}`}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-emerald-400/10 rounded-md transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(goal.id);
                            setContributingGoalId(null);
                          }}
                          aria-label={`Eliminar ${goal.name}`}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick inline contribution panel */}
                  {isContributing && (
                    <div className="mt-2 p-3 bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-slate-200/90 dark:border-white/12 rounded-lg space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-4">
                          <label
                            htmlFor={`contrib-amount-${goal.id}`}
                            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                          >
                            Monto a aportar ({currency})
                          </label>
                          <input
                            id={`contrib-amount-${goal.id}`}
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            step="0.01"
                            value={contribAmount}
                            onChange={(e) => setContribAmount(e.target.value)}
                            className="w-full px-3 py-1.5 text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                          />
                        </div>

                        <div className="sm:col-span-4">
                          <label
                            htmlFor={`contrib-q-${goal.id}`}
                            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                          >
                            Quincena
                          </label>
                          <select
                            id={`contrib-q-${goal.id}`}
                            value={contribQuincena}
                            onChange={(e) =>
                              setContribQuincena(Number(e.target.value) as QuincenaNumber)
                            }
                            className="w-full px-2.5 py-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/25 focus:border-[#34C759] dark:focus:border-emerald-400"
                          >
                            <option value={1}>
                              1ª Q ({getQuincenaRangeLabel(selectedMonth, 1)})
                            </option>
                            <option value={2}>
                              2ª Q ({getQuincenaRangeLabel(selectedMonth, 2)})
                            </option>
                          </select>
                        </div>

                        <div className="sm:col-span-4 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setContributingGoalId(null)}
                            className="px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-emerald-400/10 rounded-lg"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={contribBusy}
                            onClick={() => handleConfirmContribution(goal)}
                            className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] disabled:opacity-60 rounded-lg whitespace-nowrap"
                          >
                            {contribBusy ? 'Guardando...' : 'Confirmar aporte'}
                          </button>
                        </div>
                      </div>

                      {expenseCategories.length > 0 && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1.5 border-t border-slate-200/80 dark:border-white/10 text-xs">
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={contribRecordTx}
                              onChange={(e) => setContribRecordTx(e.target.checked)}
                              className="rounded border-slate-300 dark:border-emerald-400/30 text-[#34C759] focus:ring-emerald-700/30"
                            />
                            Registrar también en mis movimientos
                          </label>
                          {contribRecordTx && (
                            <select
                              aria-label="Categoría del aporte"
                              value={contribCategoryId}
                              onChange={(e) => setContribCategoryId(e.target.value)}
                              className="px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-[#2C2C2E] border border-slate-300 dark:border-white/15 rounded-md"
                            >
                              {expenseCategories.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}

                      {contribError && (
                        <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                          {contribError}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Analytical Split: 12-Month Savings Projection Chart + 50/30/20 Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-stretch">
        <section className="lg:col-span-7 mf-card p-3.5 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#F5F5F7] dark:bg-emerald-500/15 border border-slate-200/75 dark:border-white/12 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-bold sm:font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  Proyección de ahorro (12 meses)
                </h2>
                <p className="text-[12.5px] sm:text-xs font-medium sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5">
                  Saldo acumulado partiendo de tus metas actuales
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#34C759] dark:bg-emerald-400 ring-2 ring-emerald-100 dark:ring-emerald-500/20" aria-hidden="true" />
                Plan objetivo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0D9488] dark:bg-teal-300 ring-2 ring-teal-100 dark:ring-teal-500/20" aria-hidden="true" />
                Ritmo actual
              </span>
            </div>
          </div>

          <div className="h-56 sm:h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={projectionData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="mfSavingsPlanFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isDark ? '#34D399' : '#34C759'} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={isDark ? '#34D399' : '#34C759'} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="mfSavingsActualFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isDark ? '#2DD4BF' : '#0D9488'} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={isDark ? '#2DD4BF' : '#0D9488'} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#183829' : '#E2ECE5'}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: isDark ? '#94A3B8' : '#475569', fontSize: 11, fontWeight: 600 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={64}
                  tick={{
                    fill: isDark ? '#94A3B8' : '#475569',
                    fontSize: 11,
                    fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif',
                    fontWeight: 600,
                  }}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0].payload as {
                      planAcumulado: number;
                      ritmoActualAcumulado: number;
                    };
                    return (
                      <div className="bg-white dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/15 rounded-xl px-3 py-2 shadow-md text-xs space-y-1">
                        <p className="font-bold text-slate-900 dark:text-slate-100">{label}</p>
                        <p className="font-mono font-semibold tabular-nums text-[#34C759] dark:text-emerald-400">
                          Plan objetivo: {formatCurrency(row.planAcumulado, currency)}
                        </p>
                        <p className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-300">
                          Ritmo actual: {formatCurrency(row.ritmoActualAcumulado, currency)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="planAcumulado"
                  name="Plan objetivo"
                  stroke={isDark ? '#34D399' : '#34C759'}
                  strokeWidth={2.5}
                  fill="url(#mfSavingsPlanFill)"
                />
                <Area
                  type="monotone"
                  dataKey="ritmoActualAcumulado"
                  name="Ritmo actual"
                  stroke={isDark ? '#2DD4BF' : '#0D9488'}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  fill="url(#mfSavingsActualFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 mf-card p-3.5 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#F5F5F7] dark:bg-emerald-500/15 border border-slate-200/75 dark:border-white/12 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-bold sm:font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  Guía 50 / 30 / 20
                </h2>
                <p className="text-[12.5px] sm:text-xs font-medium sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5">
                  Referencia sobre tus ingresos de {formatMonthLabel(selectedMonth)}
                </p>
              </div>
            </div>

            {summary.monthIncome > 0 ? (
              <div className="divide-y divide-slate-200/70 dark:divide-white/10">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-500 dark:bg-slate-400 mt-1.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Necesidades (50%)</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Vivienda, despensa, servicios, transporte</p>
                    </div>
                  </div>
                  <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                    {formatCurrency(rule503020.needs, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 dark:bg-amber-400 mt-1.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Estilo de vida (30%)</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Restaurantes, ocio, compras personales</p>
                    </div>
                  </div>
                  <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                    {formatCurrency(rule503020.wants, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#34C759] dark:bg-emerald-400 mt-1.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold text-[#1D1D1F] dark:text-emerald-300">Ahorro e inversión (20%)</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatCurrency(rule503020.savings / 2, currency)} cada quincena
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                    {formatCurrency(rule503020.savings, currency)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400 py-3">
                Registra tus ingresos en {formatMonthLabel(selectedMonth)} para calcular tu distribución sugerida 50/30/20 automáticamente.
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Target className="w-3.5 h-3.5 text-[#34C759] dark:text-emerald-400 shrink-0" />
              <span>Cobertura de tus metas activas</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {goalsTotals.activeCount === 0 ? (
                'Cuando agregues metas activas, aquí verás si tu ahorro quincenal planeado es suficiente para cumplirlas a tiempo.'
              ) : summary.quincenaTargetAmount >= goalsTotals.totalReqPerQuincena ? (
                <>
                  Tu ahorro planeado de{' '}
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatCurrency(summary.quincenaTargetAmount, currency)}/Q
                  </span>{' '}
                  cubre los{' '}
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(goalsTotals.totalReqPerQuincena, currency)}/Q
                  </span>{' '}
                  necesarios para tus {goalsTotals.activeCount}{' '}
                  {goalsTotals.activeCount === 1 ? 'meta activa' : 'metas activas'}.
                </>
              ) : (
                <>
                  Tus metas requieren{' '}
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                    {formatCurrency(goalsTotals.totalReqPerQuincena, currency)}/Q
                  </span>
                  , frente a tu meta actual de{' '}
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(summary.quincenaTargetAmount, currency)}/Q
                  </span>
                  . Considera ajustar el plazo o incrementar tu cuota quincenal.
                </>
              )}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
