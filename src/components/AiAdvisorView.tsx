import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Flame,
  PiggyBank,
  RefreshCw,
  Scissors,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  askFinancialAdvisor,
  fetchFinancialInsights,
  generateShockPlan,
  type ShockPlanGoalType,
} from '../lib/aiClient';
import { buildRichFinancialSnapshot } from '../lib/expenseDiagnostics';
import { formatCurrency, formatMonthLabel } from '../lib/financeUtils';
import { updateCategory } from '../services/financeService';
import type { NavSection } from '../types/finance';

interface AiAdvisorViewProps {
  selectedMonth: string;
  onNavigate: (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => void;
}

const QUICK_QUESTIONS = [
  '¿Qué deuda debo pagar primero y cómo distribuyo mi próximo pago?',
  '¿Dónde puedo bajar gastos esta semana sin afectar lo esencial?',
  '¿Cuánto interés estoy pagando al mes y cómo lo bajo rápido?',
  '¿Cómo reparto mejor mis pagos entre la 1ª Q (15–16) y la 2ª Q (30–1)?',
] as const;

export function AiAdvisorView({ selectedMonth, onNavigate }: AiAdvisorViewProps) {
  const {
    user,
    profile,
    transactions,
    categories,
    debts,
    fixedExpenses,
    debtPlanConfig,
    savingsPlan,
    quincenaBudgets,
    advisorMemory,
    currency,
    updateAdvisorMemory,
  } = useFinance();

  const [loadingInsights, setLoadingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  const [goalType, setGoalType] = useState<ShockPlanGoalType>('debt_freedom');
  const [targetCutInput, setTargetCutInput] = useState('');
  const [customGoalInput, setCustomGoalInput] = useState('');
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planFeedback, setPlanFeedback] = useState<string | null>(null);
  const [applyingBudgetKey, setApplyingBudgetKey] = useState<string | null>(null);

  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const snapshot = useMemo(
    () =>
      buildRichFinancialSnapshot({
        selectedMonth,
        currency,
        globalBudget: profile?.monthlyBudget ?? 0,
        transactions,
        categories,
        debts,
        fixedExpenses,
        debtPlanConfig,
        savingsPlan,
        quincenaBudgets,
      }),
    [
      selectedMonth,
      currency,
      profile?.monthlyBudget,
      transactions,
      categories,
      debts,
      fixedExpenses,
      debtPlanConfig,
      savingsPlan,
      quincenaBudgets,
    ]
  );

  const insights = advisorMemory.insights;
  const shockPlan = advisorMemory.shockPlan;
  const completedSteps = advisorMemory.completedSteps;
  const messages = advisorMemory.messages;

  const antTotalMonthly = useMemo(
    () => snapshot.antExpenses.reduce((acc, a) => acc + a.monthlyTotal, 0),
    [snapshot.antExpenses]
  );

  const handleGenerateInsights = async () => {
    setLoadingInsights(true);
    setInsightsError(null);
    try {
      const result = await fetchFinancialInsights(snapshot);
      updateAdvisorMemory((prev) => ({
        ...prev,
        insights: result,
        insightsMonthKey: selectedMonth,
        insightsUpdatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      setInsightsError(
        err instanceof Error ? err.message : 'No se pudo generar el diagnóstico financiero.'
      );
    } finally {
      setLoadingInsights(false);
    }
  };

  const handleGenerateShockPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingPlan(true);
    setPlanError(null);
    setPlanFeedback(null);
    try {
      const parsedTarget = Number(targetCutInput.replace(/[^\d.,]/g, '').replace(',', '.'));
      const result = await generateShockPlan({
        snapshot,
        goalType,
        targetMonthlyCut: Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : undefined,
        customGoal: goalType === 'custom' ? customGoalInput.trim() : undefined,
      });
      updateAdvisorMemory((prev) => ({
        ...prev,
        shockPlan: result,
        shockPlanUpdatedAt: new Date().toISOString(),
        completedSteps: [],
      }));
      setPlanFeedback('Plan de Choque guardado en tu cuenta para que hagas seguimiento.');
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'No se pudo construir el plan de choque.'
      );
    } finally {
      setLoadingPlan(false);
    }
  };

  const handleToggleChecklistStep = (stepId: string) => {
    updateAdvisorMemory((prev) => {
      const set = new Set(prev.completedSteps);
      if (set.has(stepId)) set.delete(stepId);
      else set.add(stepId);
      return { ...prev, completedSteps: Array.from(set) };
    });
  };

  const handleApplyCategoryBudgetCut = async (
    targetId: string,
    matchedCategoryName: string,
    targetMonthly: number
  ) => {
    if (!user || targetMonthly < 0) return;
    const norm = matchedCategoryName.trim().toLowerCase();
    const matchedCat = categories.find(
      (c) =>
        c.type === 'gasto' &&
        (c.name.trim().toLowerCase() === norm ||
          (norm && c.name.trim().toLowerCase().includes(norm)))
    );
    if (!matchedCat) {
      setPlanFeedback(
        `No se encontró una categoría exacta llamada "${matchedCategoryName}". Ajusta el tope desde Categorías.`
      );
      return;
    }

    setApplyingBudgetKey(targetId);
    try {
      await updateCategory(user.uid, matchedCat.id, {
        name: matchedCat.name,
        type: matchedCat.type,
        color: matchedCat.color,
        monthlyBudget: Math.round(targetMonthly),
      });
      setPlanFeedback(
        `Tope mensual de "${matchedCat.name}" actualizado a ${formatCurrency(targetMonthly, currency)}.`
      );
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'No se pudo aplicar el presupuesto en la categoría.'
      );
    } finally {
      setApplyingBudgetKey(null);
    }
  };

  const handleAsk = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || asking) return;
    setAskError(null);
    setQuestionInput('');

    const userMsg = {
      id: `u_${Date.now()}`,
      role: 'user' as const,
      text: q,
      createdAt: new Date().toISOString(),
    };
    const prevHistory = messages.map((m) => ({ role: m.role, text: m.text }));
    updateAdvisorMemory((prev) => ({
      ...prev,
      messages: [...prev.messages, userMsg].slice(-24),
    }));
    setAsking(true);

    try {
      const res = await askFinancialAdvisor({
        question: q,
        snapshot,
        activeShockPlan: shockPlan
          ? {
              title: shockPlan.title,
              estimatedMonthlyFreedom: shockPlan.estimatedMonthlyFreedom,
              weeklyVariableCap: shockPlan.weeklyVariableCap,
              topCuts: shockPlan.cutTargets.slice(0, 4).map((c) => `${c.categoryOrItem}: -${c.monthlySavings}`),
            }
          : null,
        history: prevHistory,
      });
      updateAdvisorMemory((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `a_${Date.now()}`,
            role: 'assistant' as const,
            text: res.answer || 'No se recibió respuesta del asesor.',
            createdAt: new Date().toISOString(),
          },
        ].slice(-24),
      }));
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'No se pudo completar la consulta.');
    } finally {
      setAsking(false);
    }
  };

  const handleClearChat = () => {
    updateAdvisorMemory((prev) => ({ ...prev, messages: [] }));
  };

  const areaIcon = (area: string) => {
    if (area === 'deudas') return CreditCard;
    if (area === 'ahorro') return PiggyBank;
    if (area === 'quincenas') return CalendarClock;
    return Wallet;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Real Data Context Strip */}
      <section className="mf-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div className="p-3 sm:p-4 border-b border-r border-emerald-950/[0.08] dark:border-emerald-400/12 lg:border-b-0">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Libre real ({formatMonthLabel(selectedMonth)})
          </p>
          <p
            className={`text-base sm:text-lg font-mono font-bold tabular-nums mt-1 truncate ${
              snapshot.cashFlow.freeCashFlow < 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {snapshot.cashFlow.freeCashFlow >= 0 ? '+' : '−'}
            {formatCurrency(Math.abs(snapshot.cashFlow.freeCashFlow), currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            Ingresos − Fijos − Cuotas
          </p>
        </div>

        <div className="p-3 sm:p-4 border-b lg:border-b-0 lg:border-r border-emerald-950/[0.08] dark:border-emerald-400/12">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Quema mensual en intereses
          </p>
          <p className="text-base sm:text-lg font-mono font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-1 truncate">
            {formatCurrency(snapshot.debtPlanSummary.monthlyInterestBurn, currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {snapshot.debts.length} {snapshot.debts.length === 1 ? 'deuda activa' : 'deudas activas'}
          </p>
        </div>

        <div className="p-3 sm:p-4 border-r border-emerald-950/[0.08] dark:border-emerald-400/12">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Potencial recorte rápido
          </p>
          <p className="text-base sm:text-lg font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums mt-1 truncate">
            {formatCurrency(snapshot.cashFlow.quickCutPotential, currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            Fijos recortables + hormiga
          </p>
        </div>

        <div className="p-3 sm:p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Meta de ahorro mensual
          </p>
          <p className="text-base sm:text-lg font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 truncate">
            {formatCurrency(snapshot.savingsPlan.monthlyTarget, currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums truncate">
            Logrado {formatCurrency(snapshot.savingsPlan.effectiveMonthlySaved, currency)}
          </p>
        </div>
      </section>

      {/* BLOCK 1: Instant Local Radiografía de Fugas y Presión Financiera */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-400/25 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display leading-tight">
                Radiografía de fugas detectadas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cálculo automático instantáneo sobre tus movimientos, gastos fijos y deudas.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('presupuesto')}
              className="font-bold text-[#16B357] dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Presupuesto quincenal
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => onNavigate('fijos')}
              className="font-bold text-[#0B1F3A] dark:text-emerald-300 hover:underline whitespace-nowrap"
            >
              Calendario de pagos
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => onNavigate('deudas', { debtsTab: 'simulator' })}
              className="font-bold text-[#0B1F3A] dark:text-emerald-300 hover:underline whitespace-nowrap"
            >
              Simulador deudas
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Gastos Hormiga */}
          <div className="p-3.5 rounded-xl bg-[#FAFCFA] dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Gastos hormiga ({formatMonthLabel(selectedMonth)})
              </p>
              <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                {formatCurrency(antTotalMonthly, currency)}
              </span>
            </div>
            {snapshot.antExpenses.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sin gastos pequeños repetitivos detectados este mes.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {snapshot.antExpenses.slice(0, 4).map((item, i) => (
                  <li key={`${item.description}-${i}`} className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {item.description} <span className="text-slate-400">({item.count}x)</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                      {formatCurrency(item.monthlyTotal, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Comercios repetidos (90 días) */}
          <div className="p-3.5 rounded-xl bg-[#FAFCFA] dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Comercios / cargos repetidos (3 meses)
            </p>
            {snapshot.recurringMerchants.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Importa más extractos o movimientos para detectar suscripciones y hábitos.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {snapshot.recurringMerchants.slice(0, 4).map((m) => (
                  <li key={m.merchantKey} className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {m.displayName} <span className="text-slate-400">({m.count}x)</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                      {formatCurrency(m.monthlyAverage, currency)}/m
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Alzas vs promedio 3 meses */}
          <div className="p-3.5 rounded-xl bg-[#FAFCFA] dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              Categorías disparadas (+15% vs promedio)
            </p>
            {snapshot.categorySpikes.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No hay categorías disparadas respecto a tus meses anteriores.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {snapshot.categorySpikes.slice(0, 4).map((sp) => (
                  <li key={sp.categoryId} className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {sp.categoryName}
                    </span>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-400 shrink-0">
                      +{sp.deltaPct}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* BLOCK 2: Plan de Choque 30/90 Días (Gemini + Persisted Checklist) */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-300/60 dark:border-emerald-400/30 text-[#0B3B24] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display leading-tight">
                Plan de Choque 30/90 días (Bajar gastos rápido)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Diseña recortes exactos por categoría, fija topes en un clic y redirige cada peso a
                tu deuda #1.
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleGenerateShockPlan}
          className="px-4 sm:px-5 py-3.5 bg-[#F6FAF7] dark:bg-[#0A1A13] border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-col lg:flex-row lg:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Objetivo principal
            </label>
            <select
              value={goalType}
              onChange={(e) => setGoalType(e.target.value as ShockPlanGoalType)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0D2118] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
            >
              <option value="debt_freedom">Salir de deudas lo más rápido posible</option>
              <option value="reduce_fast">Bajar gastos variables al máximo en 30 días</option>
              <option value="custom">Meta personalizada</option>
            </select>
          </div>

          <div className="sm:w-52 shrink-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Recorte deseado/mes ({currency})
            </label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="Ej. 500000"
              value={targetCutInput}
              onChange={(e) => setTargetCutInput(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0D2118] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          {goalType === 'custom' && (
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Describe tu meta
              </label>
              <input
                type="text"
                maxLength={200}
                placeholder="Ej. Liberar $600.000 para pagar tarjeta Nu"
                value={customGoalInput}
                onChange={(e) => setCustomGoalInput(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0D2118] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loadingPlan}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-gradient-to-b from-[#157548] to-[#0F5A36] hover:from-[#12663F] hover:to-[#0B472A] dark:from-emerald-500 dark:to-emerald-600 dark:text-[#041A10] disabled:opacity-60 rounded-xl shadow-xs whitespace-nowrap shrink-0 h-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingPlan ? 'animate-spin' : ''}`} />
            {loadingPlan
              ? 'Diseñando plan...'
              : shockPlan
                ? 'Regenerar Plan de Choque'
                : 'Crear Plan de Choque'}
          </button>
        </form>

        <div className="p-4 sm:p-5 space-y-4">
          {planError && (
            <div className="px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{planError}</span>
            </div>
          )}
          {planFeedback && (
            <div className="px-3.5 py-2.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-400/25 rounded-xl flex items-center justify-between gap-2">
              <span>{planFeedback}</span>
              <button
                type="button"
                onClick={() => setPlanFeedback(null)}
                className="font-bold hover:underline"
              >
                Cerrar
              </button>
            </div>
          )}

          {!shockPlan && !loadingPlan && (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
              Genera tu Plan de Choque para obtener recortes concretos en pesos, un tope semanal de
              gasto variable y una lista de tareas semana a semana que queda guardada en tu cuenta.
            </p>
          )}

          {shockPlan && !loadingPlan && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#F4F9F5] dark:bg-[#0D2118] border border-emerald-900/12 dark:border-emerald-400/20 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-sm sm:text-base font-bold text-[#0B3B24] dark:text-emerald-200 font-display">
                    {shockPlan.title}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {shockPlan.summary}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 shrink-0">
                  <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#0B1D15] border border-emerald-950/10 dark:border-emerald-400/20">
                    <p className="text-[11px] font-semibold text-slate-500">Libera al mes</p>
                    <p className="text-sm font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      +{formatCurrency(shockPlan.estimatedMonthlyFreedom || 0, currency)}
                    </p>
                  </div>
                  {shockPlan.weeklyVariableCap > 0 && (
                    <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#0B1D15] border border-emerald-950/10 dark:border-emerald-400/20">
                      <p className="text-[11px] font-semibold text-slate-500">Tope semanal variable</p>
                      <p className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100">
                        {formatCurrency(shockPlan.weeklyVariableCap, currency)}
                      </p>
                    </div>
                  )}
                  {shockPlan.projectedMonthsSaved > 0 && (
                    <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#0B1D15] border border-emerald-950/10 dark:border-emerald-400/20">
                      <p className="text-[11px] font-semibold text-slate-500">Deuda más rápida</p>
                      <p className="text-sm font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        −{shockPlan.projectedMonthsSaved} meses
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {shockPlan.cutTargets?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Recortes propuestos
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {shockPlan.cutTargets.map((cut, idx) => {
                      const key = cut.id || `cut_${idx}`;
                      return (
                        <div
                          key={key}
                          className="p-3.5 rounded-xl bg-white dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                {cut.categoryOrItem}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                De {formatCurrency(cut.currentMonthly, currency)} →{' '}
                                {formatCurrency(cut.targetMonthly, currency)} /mes
                              </p>
                            </div>
                            <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-400/25 shrink-0">
                              −{formatCurrency(cut.monthlySavings, currency)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {cut.concreteAction}
                          </p>
                          {cut.matchedCategoryName && (
                            <button
                              type="button"
                              disabled={applyingBudgetKey === key}
                              onClick={() =>
                                void handleApplyCategoryBudgetCut(
                                  key,
                                  cut.matchedCategoryName,
                                  cut.targetMonthly
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-[#0B3B24] dark:text-emerald-200 bg-[#F2F7F4] dark:bg-[#122D20] hover:bg-emerald-100/80 dark:hover:bg-[#1A3F2D] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg"
                            >
                              {applyingBudgetKey === key
                                ? 'Aplicando...'
                                : `Aplicar tope en "${cut.matchedCategoryName}"`}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {shockPlan.debtAttackSteps?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Orden de ataque a deudas con el dinero liberado
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {shockPlan.debtAttackSteps.map((step) => (
                      <div
                        key={`${step.rank}-${step.debtName}`}
                        className="p-3 rounded-xl bg-white dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-1"
                      >
                        <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                          #{step.rank} · {step.debtName}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {step.action}
                        </p>
                        {step.monthlyTarget > 0 && (
                          <p className="text-[11px] font-mono font-bold text-slate-900 dark:text-slate-100">
                            Objetivo: {formatCurrency(step.monthlyTarget, currency)}/mes
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {shockPlan.thirtyDayChecklist?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Checklist de ejecución (30 días) —{' '}
                    {completedSteps.length}/{shockPlan.thirtyDayChecklist.length} completados
                  </h3>
                  <div className="divide-y divide-emerald-950/[0.06] dark:divide-emerald-400/10 border border-emerald-950/[0.08] dark:border-emerald-400/15 rounded-xl overflow-hidden">
                    {shockPlan.thirtyDayChecklist.map((task, idx) => {
                      const taskId = task.id || `step_${idx}`;
                      const done = completedSteps.includes(taskId);
                      return (
                        <label
                          key={taskId}
                          className={`p-3 flex items-start gap-3 cursor-pointer transition-colors ${
                            done
                              ? 'bg-emerald-50/50 dark:bg-emerald-950/25'
                              : 'bg-white dark:bg-[#0B1D15] hover:bg-[#F6FAF7] dark:hover:bg-[#0F261B]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={() => handleToggleChecklistStep(taskId)}
                            className="mt-1 rounded border-emerald-900/30 text-[#0F5A36] focus:ring-emerald-600/40 shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <p
                              className={`text-xs sm:text-sm font-bold ${
                                done
                                  ? 'line-through text-slate-500 dark:text-slate-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              Semana {task.week}: {task.title}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                              {task.detail}
                            </p>
                          </div>
                          {task.impactCop > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                              +{formatCurrency(task.impactCop, currency)}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* BLOCK 3: Diagnóstico Inteligente del Mes (Persisted) */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EEF6F1] dark:bg-emerald-500/15 border border-emerald-900/10 dark:border-emerald-400/20 text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <BrainCircuit className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display leading-tight">
                Diagnóstico ejecutivo
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {advisorMemory.insightsMonthKey
                  ? `Último análisis guardado (${formatMonthLabel(advisorMemory.insightsMonthKey)}).`
                  : `Analiza tus últimos 6 meses, quincenas, fijos, deudas y ahorro.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingInsights}
            onClick={handleGenerateInsights}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-gradient-to-b from-[#157548] to-[#0F5A36] hover:from-[#12663F] hover:to-[#0B472A] dark:from-emerald-500 dark:to-emerald-600 dark:text-[#041A10] disabled:opacity-60 rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingInsights ? 'animate-spin' : ''}`} />
            {loadingInsights
              ? 'Analizando...'
              : insights
                ? 'Actualizar diagnóstico'
                : 'Generar diagnóstico'}
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {insightsError && (
            <div className="px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{insightsError}</span>
            </div>
          )}

          {!insights && !loadingInsights && (
            <div className="py-4 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Obtén un diagnóstico completo basado en tus números reales
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                Incluye victorias rápidas para bajar gastos, orden exacto de pago de deudas y
                equilibrio entre 1ª y 2ª quincena.
              </p>
            </div>
          )}

          {loadingInsights && (
            <div className="space-y-3 py-2">
              <div className="h-5 w-2/3 bg-emerald-950/[0.06] dark:bg-emerald-400/10 rounded animate-pulse" />
              <div className="h-4 w-full bg-emerald-950/[0.06] dark:bg-emerald-400/10 rounded animate-pulse" />
            </div>
          )}

          {insights && !loadingInsights && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#F4F9F5] dark:bg-[#0D2118] border border-emerald-900/10 dark:border-emerald-400/15 space-y-1.5">
                <p className="text-sm sm:text-base font-bold text-[#0B3B24] dark:text-emerald-200 font-display">
                  {insights.headline}
                </p>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {insights.healthSummary}
                </p>
              </div>

              {Array.isArray(insights.quickWins) && insights.quickWins.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {insights.quickWins.map((qw, idx) => (
                    <div
                      key={`${qw.title}-${idx}`}
                      className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-500/30 space-y-1"
                    >
                      <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                        {qw.title}
                      </p>
                      <p className="text-xs text-amber-900/80 dark:text-amber-100/80 leading-relaxed">
                        {qw.detail}
                      </p>
                      {qw.monthlySavings > 0 && (
                        <p className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          Ahorro est.: {formatCurrency(qw.monthlySavings, currency)}/mes
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {Array.isArray(insights.priorityActions) && insights.priorityActions.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {insights.priorityActions.map((act, idx) => {
                    const Icon = areaIcon(act.area);
                    return (
                      <div
                        key={`${act.title}-${idx}`}
                        className="p-3.5 rounded-xl bg-white dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-1.5"
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="w-7 h-7 rounded-lg bg-[#EEF6F1] dark:bg-emerald-500/15 text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {act.title}
                            </p>
                            {act.impactLabel && (
                              <p className="text-[11px] font-bold text-[#12663F] dark:text-emerald-400 mt-0.5">
                                {act.impactLabel}
                              </p>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pl-9">
                          {act.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {insights.debtStrategy && (
                  <div className="p-3.5 rounded-xl bg-white dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                      <TrendingUp className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      <span>Estrategia de deudas</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {insights.debtStrategy}
                    </p>
                  </div>
                )}

                {insights.quincenaTip && (
                  <div className="p-3.5 rounded-xl bg-white dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      <span>Balance entre quincenas (15–16 y 30–1)</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {insights.quincenaTip}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Shortcut to Statements Reader */}
      <section className="mf-card px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#EEF6F1] dark:bg-emerald-500/15 border border-emerald-900/10 dark:border-emerald-400/20 text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Lectura inteligente de extractos (CSV, PDF y fotos)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sube tus extractos en Deudas y extractos con detección de duplicados y pagos internos.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('deudas')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0B3B24] dark:text-emerald-200 bg-[#F2F7F4] dark:bg-[#0F261B] hover:bg-emerald-100/80 dark:hover:bg-emerald-500/15 border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl transition-colors whitespace-nowrap shrink-0"
        >
          <span>Ir a extractos</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>

      {/* BLOCK 4: Contextual Financial Q&A with Persistent Memory */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 font-display">
              Asesor personal (con memoria)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tu conversación se guarda en tu cuenta y el asesor conoce todos tus datos y plan activo.
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/15"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking}
                  onClick={() => void handleAsk(q)}
                  className="text-left px-3 py-2 text-xs font-semibold text-[#0B3B24] dark:text-emerald-200 bg-[#F4F8F5] dark:bg-[#0D2118] hover:bg-emerald-100/70 dark:hover:bg-emerald-500/15 border border-emerald-900/12 dark:border-emerald-400/20 rounded-xl transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {messages.length > 0 && (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                      m.role === 'user'
                        ? 'bg-[#0B3B24] dark:bg-[#166E43] text-white'
                        : 'bg-[#F4F8F5] dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}
              {asking && (
                <div className="flex justify-start">
                  <div className="rounded-2xl px-3.5 py-2.5 text-xs text-slate-500 dark:text-slate-400 bg-[#F4F9F5] dark:bg-[#0D2118] border border-emerald-950/[0.08] dark:border-emerald-400/15">
                    Analizando tus datos y haciendo cuentas...
                  </div>
                </div>
              )}
            </div>
          )}

          {askError && (
            <div className="px-3.5 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{askError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(questionInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              maxLength={600}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ej. Si recibo $400.000 extra hoy, ¿a qué deuda se los abono?"
              className="flex-1 px-3.5 py-2.5 text-sm bg-[#F6FAF7] dark:bg-[#0D2118] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
            />
            <button
              type="submit"
              disabled={asking || !questionInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-gradient-to-b from-[#157548] to-[#0F5A36] hover:from-[#12663F] hover:to-[#0B472A] dark:from-emerald-500 dark:to-emerald-600 dark:text-[#041A10] disabled:opacity-50 rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Consultar</span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
