import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  formatCurrency,
  formatMonthLabel,
  getQuincenaRangeLabel,
  getRecentMonthKeys,
} from '../lib/financeUtils';
import {
  computeQuincenaBudgetSummary,
  type QuincenaBudgetRow,
} from '../lib/quincenaBudget';
import {
  createCategory,
  updateCategory,
  updateUserPreferences,
} from '../services/financeService';
import {
  CATEGORY_COLOR_SWATCHES,
  VALIDATION_LIMITS,
  type QuincenaFilter,
} from '../types/finance';

interface QuincenaBudgetViewProps {
  selectedMonth: string;
  selectedQuincena: QuincenaFilter;
  alertThresholdPct: number;
  onChangeQuincena: (q: QuincenaFilter) => void;
}

export function QuincenaBudgetView({
  selectedMonth,
  selectedQuincena,
  alertThresholdPct,
  onChangeQuincena,
}: QuincenaBudgetViewProps) {
  const {
    user,
    profile,
    categories,
    transactions,
    currency,
    quincenaBudgets,
    updateQuincenaBudgets,
  } = useFinance();

  const [editingGlobal, setEditingGlobal] = useState(false);
  const [globalInput, setGlobalInput] = useState('');
  const [savingGlobal, setSavingGlobal] = useState(false);

  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [splitEvenly, setSplitEvenly] = useState(true);
  const [editMonthly, setEditMonthly] = useState('');
  const [editQ1, setEditQ1] = useState('');
  const [editQ2, setEditQ2] = useState('');
  const [savingRow, setSavingRow] = useState(false);

  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatMonthly, setNewCatMonthly] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[1].hex);
  const [savingNewCat, setSavingNewCat] = useState(false);

  const [autoBusy, setAutoBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(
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

  // If user has set a global monthly budget higher than the sum of category caps, display it clearly
  const globalBudgetMonthly = profile?.monthlyBudget ?? 0;
  const globalForPeriod =
    selectedQuincena === 'all' ? globalBudgetMonthly : Math.round((globalBudgetMonthly / 2) * 100) / 100;
  const headlineBudget = summary.totalPlanned > 0 ? summary.totalPlanned : globalForPeriod;
  const headlinePct = headlineBudget > 0 ? (summary.totalSpent / headlineBudget) * 100 : 0;
  const headlineRemaining = headlineBudget - summary.totalSpent;

  const periodLabel =
    selectedQuincena === 1
      ? `1ª Q (${getQuincenaRangeLabel(selectedMonth, 1)})`
      : selectedQuincena === 2
        ? `2ª Q (${getQuincenaRangeLabel(selectedMonth, 2)})`
        : `Mes completo (${formatMonthLabel(selectedMonth)})`;

  const openEditRow = (row: QuincenaBudgetRow) => {
    setError(null);
    setFeedback(null);
    setEditingRowId(row.categoryId);
    setSplitEvenly(!row.isCustom);
    setEditMonthly(row.monthlyBudget > 0 ? String(Math.round(row.monthlyBudget)) : '');
    setEditQ1(row.q1Planned > 0 ? String(Math.round(row.q1Planned)) : '');
    setEditQ2(row.q2Planned > 0 ? String(Math.round(row.q2Planned)) : '');
  };

  const handleSaveRow = async (row: QuincenaBudgetRow) => {
    if (!user) return;
    const cat = categories.find((c) => c.id === row.categoryId);
    if (!cat) return;
    setError(null);
    setSavingRow(true);
    try {
      let nextMonthly = 0;
      let nextOverride: { q1: number; q2: number } | null = null;

      if (splitEvenly) {
        const val = editMonthly.trim() ? Number(editMonthly.replace(',', '.')) : 0;
        if (!Number.isFinite(val) || val < 0 || val > VALIDATION_LIMITS.AMOUNT_MAX) {
          setError('Ingresa un tope mensual válido mayor o igual a cero.');
          setSavingRow(false);
          return;
        }
        nextMonthly = Math.round(val * 100) / 100;
        nextOverride = null;
      } else {
        const q1 = editQ1.trim() ? Number(editQ1.replace(',', '.')) : 0;
        const q2 = editQ2.trim() ? Number(editQ2.replace(',', '.')) : 0;
        if (
          !Number.isFinite(q1) ||
          !Number.isFinite(q2) ||
          q1 < 0 ||
          q2 < 0 ||
          q1 + q2 > VALIDATION_LIMITS.AMOUNT_MAX
        ) {
          setError('Revisa los topes de 1ª Q y 2ª Q (deben ser números positivos o cero).');
          setSavingRow(false);
          return;
        }
        nextMonthly = Math.round((q1 + q2) * 100) / 100;
        nextOverride = q1 + q2 > 0 ? { q1: Math.round(q1 * 100) / 100, q2: Math.round(q2 * 100) / 100 } : null;
      }

      const relatedTxs = transactions.filter((t) => t.categoryId === cat.id);
      await updateCategory(
        user.uid,
        cat.id,
        {
          name: cat.name,
          type: cat.type,
          color: cat.color,
          monthlyBudget: nextMonthly,
        },
        relatedTxs
      );

      updateQuincenaBudgets((prev) => {
        const copy = { ...prev };
        if (nextOverride) copy[cat.id] = nextOverride;
        else delete copy[cat.id];
        return copy;
      });

      setEditingRowId(null);
      setFeedback(`Tope actualizado para "${cat.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el tope.');
    } finally {
      setSavingRow(false);
    }
  };

  const handleSaveGlobal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    const val = globalInput.trim() ? Number(globalInput.replace(',', '.')) : 0;
    if (!Number.isFinite(val) || val < 0 || val > VALIDATION_LIMITS.AMOUNT_MAX) {
      setError('Ingresa un presupuesto mensual global válido.');
      return;
    }
    setSavingGlobal(true);
    try {
      await updateUserPreferences(user.uid, { monthlyBudget: Math.round(val * 100) / 100 });
      setEditingGlobal(false);
      setFeedback('Presupuesto mensual global actualizado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el presupuesto global.');
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    if (!newCatName.trim()) {
      setError('Escribe un nombre para la nueva categoría.');
      return;
    }
    const monthly = newCatMonthly.trim() ? Number(newCatMonthly.replace(',', '.')) : 0;
    if (!Number.isFinite(monthly) || monthly < 0 || monthly > VALIDATION_LIMITS.AMOUNT_MAX) {
      setError('El tope mensual debe ser un número válido.');
      return;
    }
    setSavingNewCat(true);
    try {
      await createCategory(user.uid, {
        name: newCatName.trim(),
        type: 'gasto',
        color: newCatColor,
        monthlyBudget: Math.round(monthly * 100) / 100,
      });
      setNewCatName('');
      setNewCatMonthly('');
      setNewCatOpen(false);
      setFeedback(`Categoría "${newCatName.trim()}" creada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la categoría.');
    } finally {
      setSavingNewCat(false);
    }
  };

  const handleAutoSuggest = async () => {
    if (!user) return;
    setError(null);
    setFeedback(null);
    setAutoBusy(true);
    try {
      const recent3 = getRecentMonthKeys(selectedMonth, 3);
      const expenseCats = categories.filter((c) => c.type === 'gasto');
      const spendByCat = new Map<string, { q1: number; q2: number; monthsSeen: Set<string> }>();

      for (const tx of transactions) {
        if (tx.type !== 'gasto' || !recent3.includes(tx.monthKey)) continue;
        const entry = spendByCat.get(tx.categoryId) ?? {
          q1: 0,
          q2: 0,
          monthsSeen: new Set<string>(),
        };
        if (tx.quincena === 1) entry.q1 += tx.amount;
        else entry.q2 += tx.amount;
        entry.monthsSeen.add(tx.monthKey);
        spendByCat.set(tx.categoryId, entry);
      }

      const roundToStep = (value: number) => {
        if (value <= 0) return 0;
        if (currency === 'COP' || currency === 'CLP' || currency === 'ARS') {
          return Math.ceil(value / 10000) * 10000;
        }
        return Math.ceil(value / 10) * 10;
      };

      const nextOverrides = { ...quincenaBudgets };
      let updatedCount = 0;

      for (const cat of expenseCats) {
        const stats = spendByCat.get(cat.id);
        if (!stats || stats.monthsSeen.size === 0) continue;
        const divisor = Math.max(1, stats.monthsSeen.size);
        const avgQ1 = roundToStep(stats.q1 / divisor);
        const avgQ2 = roundToStep(stats.q2 / divisor);
        const avgMonthly = avgQ1 + avgQ2;
        if (avgMonthly <= 0) continue;

        const related = transactions.filter((t) => t.categoryId === cat.id);
        await updateCategory(
          user.uid,
          cat.id,
          { name: cat.name, type: cat.type, color: cat.color, monthlyBudget: avgMonthly },
          related
        );
        if (avgQ1 !== avgQ2) {
          nextOverrides[cat.id] = { q1: avgQ1, q2: avgQ2 };
        } else {
          delete nextOverrides[cat.id];
        }
        updatedCount += 1;
      }

      if (updatedCount > 0) {
        updateQuincenaBudgets(() => nextOverrides);
        setFeedback(
          `Se sugirieron topes quincenales para ${updatedCount} ${
            updatedCount === 1 ? 'categoría' : 'categorías'
          } según tu promedio de los últimos 3 meses.`
        );
      } else {
        setFeedback('No hay suficiente historial de gastos en los últimos 3 meses para sugerir topes.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron aplicar los topes sugeridos.');
    } finally {
      setAutoBusy(false);
    }
  };

  const progressBarPct = Math.min(100, Math.max(0, headlinePct));
  const isGlobalOver = headlineBudget > 0 && headlineRemaining < 0;
  const isGlobalWarn = headlineBudget > 0 && !isGlobalOver && headlinePct >= alertThresholdPct;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Dark Navy Hero Strip matching Mockup Screen 3 */}
      <section className="rounded-3xl bg-gradient-to-br from-[#09182D] via-[#0D2342] to-[#0B1F3A] text-white p-4 sm:p-6 shadow-[0_14px_34px_-14px_rgba(11,31,58,0.55)] border border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold font-display leading-tight">
              Presupuesto quincenal
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Presupuesto vs. real · {periodLabel}
            </p>
          </div>

          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full bg-white/10 border border-white/15 w-full sm:w-fit">
            {[
              { id: 1 as QuincenaFilter, label: '1ª Q (15–16)' },
              { id: 2 as QuincenaFilter, label: '2ª Q (30–1)' },
              { id: 'all' as QuincenaFilter, label: 'Mes' },
            ].map((opt) => (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => onChangeQuincena(opt.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-full transition-all whitespace-nowrap ${
                  selectedQuincena === opt.id
                    ? 'bg-[#22C55E] text-[#052E16] shadow-xs'
                    : 'text-slate-200 hover:text-white hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Floating Summary Card inside Hero */}
        <div className="mt-4 bg-white dark:bg-[#0F2440] text-slate-900 dark:text-slate-100 rounded-2xl p-4 sm:p-5 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-[#16B357] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Target className="w-6 h-6" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {summary.totalPlanned > 0 ? 'Presupuesto total asignado' : 'Presupuesto global de referencia'}
                </p>
                <p className="text-2xl sm:text-3xl font-mono font-bold tabular-nums leading-tight text-[#0B1F3A] dark:text-white truncate">
                  {formatCurrency(headlineBudget, currency)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setGlobalInput(globalBudgetMonthly > 0 ? String(Math.round(globalBudgetMonthly)) : '');
                setEditingGlobal((prev) => !prev);
              }}
              aria-label="Editar presupuesto mensual global"
              title="Editar tope mensual global"
              className="p-2 rounded-xl border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/10 shrink-0"
            >
              <Pencil className="w-4 h-4" />
            </button>
          </div>

          {editingGlobal && (
            <form onSubmit={handleSaveGlobal} className="mt-3 pt-3 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row gap-2">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={globalInput}
                onChange={(e) => setGlobalInput(e.target.value)}
                placeholder="Ej. 4000000"
                aria-label="Presupuesto mensual global"
                className="flex-1 px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#09182D] border border-slate-200 dark:border-white/15 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16B357]/30"
              />
              <button
                type="submit"
                disabled={savingGlobal}
                className="px-4 py-2 text-xs font-bold text-white bg-[#16B357] hover:bg-[#12994A] rounded-xl disabled:opacity-60 whitespace-nowrap"
              >
                {savingGlobal ? 'Guardando...' : 'Guardar tope global'}
              </button>
              <button
                type="button"
                onClick={() => setEditingGlobal(false)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 rounded-xl"
              >
                Cancelar
              </button>
            </form>
          )}

          <div className="mt-4 flex items-end justify-between gap-2 text-xs sm:text-sm">
            <div>
              <p className="text-slate-500 dark:text-slate-400 font-medium">Ejecutado</p>
              <p className="font-mono font-bold tabular-nums text-[#0B1F3A] dark:text-white">
                {formatCurrency(summary.totalSpent, currency)}{' '}
                <span className="text-slate-500 dark:text-slate-400 font-semibold">
                  ({Math.round(headlinePct)}%)
                </span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-slate-500 dark:text-slate-400 font-medium">
                {headlineRemaining < 0 ? 'Excedido' : 'Disponible'}
              </p>
              <p
                className={`font-mono font-bold tabular-nums ${
                  headlineRemaining < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-[#16B357] dark:text-emerald-400'
                }`}
              >
                {headlineRemaining < 0
                  ? `−${formatCurrency(Math.abs(headlineRemaining), currency)}`
                  : formatCurrency(headlineRemaining, currency)}
                {headlineBudget > 0 && (
                  <span className="text-slate-500 dark:text-slate-400 font-semibold ml-1">
                    ({Math.round(Math.max(0, 100 - headlinePct))}%)
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="mt-2.5 w-full h-2.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isGlobalOver
                  ? 'bg-rose-500'
                  : isGlobalWarn
                    ? 'bg-amber-400'
                    : 'bg-[#16B357]'
              }`}
              style={{ width: `${progressBarPct}%` }}
            />
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold">
                {summary.overrunCategories.length} pasadas
              </span>
              <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">
                {summary.warningCategories.length} en alerta
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={autoBusy}
                onClick={() => void handleAutoSuggest()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0B1F3A] dark:text-slate-100 bg-slate-100 dark:bg-white/10 hover:bg-slate-200/80 dark:hover:bg-white/15 rounded-xl disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#16B357]" />
                {autoBusy ? 'Calculando...' : 'Auto-sugerir (3 meses)'}
              </button>
              <button
                type="button"
                onClick={() => setNewCatOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#22C55E] dark:text-[#052E16] rounded-xl whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva categoría
              </button>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="px-4 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/30 rounded-xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#16B357] shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold hover:underline">
            Cerrar
          </button>
        </div>
      )}

      {/* Inline New Category Form */}
      {newCatOpen && (
        <form onSubmit={handleCreateCategory} className="mf-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
              Crear categoría de gasto
            </h3>
            <button
              type="button"
              onClick={() => setNewCatOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Ej. Educación / Mascotas"
              maxLength={VALIDATION_LIMITS.CATEGORY_NAME_MAX}
              className="px-3 py-2 text-sm bg-slate-50 dark:bg-[#09182D] border border-slate-200 dark:border-white/15 rounded-xl"
            />
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={newCatMonthly}
              onChange={(e) => setNewCatMonthly(e.target.value)}
              placeholder="Tope mensual (COP)"
              className="px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#09182D] border border-slate-200 dark:border-white/15 rounded-xl"
            />
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 flex-wrap flex-1">
                {CATEGORY_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    aria-label={`Color ${sw.name}`}
                    onClick={() => setNewCatColor(sw.hex)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      newCatColor === sw.hex ? 'border-[#0B1F3A] dark:border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={savingNewCat}
                className="px-4 py-2 text-xs font-bold text-white bg-[#16B357] hover:bg-[#12994A] rounded-xl disabled:opacity-60 whitespace-nowrap"
              >
                {savingNewCat ? 'Creando...' : 'Crear'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Category List ("Presupuesto por categoría") */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A] dark:text-white">
              Presupuesto por categoría
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Toca cualquier categoría para asignar su tope 50/50 o montos distintos para 1ª Q y 2ª Q
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/10">
          {summary.rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Crea tu primera categoría de gasto para armar tu presupuesto quincenal.
            </div>
          ) : (
            summary.rows.map((row) => {
              const visual = getCategoryVisual(row.name, 'gasto');
              const Icon = visual.icon;
              const isEditing = editingRowId === row.categoryId;
              const barPct = Math.min(100, Math.max(0, row.pct));
              const barColorClass =
                row.status === 'exceeded'
                  ? 'bg-rose-500'
                  : row.status === 'warning'
                    ? 'bg-amber-400'
                    : row.status === 'ok'
                      ? 'bg-[#16B357]'
                      : 'bg-slate-300 dark:bg-slate-600';

              return (
                <div key={row.categoryId} className="px-4 sm:px-5 py-3.5 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-10 h-10 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-bold text-[#0B1F3A] dark:text-slate-100 truncate">
                            {row.name}
                          </span>
                          {row.planned > 0 && (
                            <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {row.isCustom ? 'Q1/Q2 propio' : '50/50'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-mono font-bold tabular-nums ${
                              row.status === 'exceeded'
                                ? 'text-rose-600 dark:text-rose-400'
                                : row.status === 'warning'
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : row.status === 'ok'
                                    ? 'text-[#0B1F3A] dark:text-slate-100'
                                    : 'text-slate-400'
                            }`}
                          >
                            {row.planned > 0 ? `${Math.round(row.pct)}%` : 'Sin tope'}
                          </span>
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingRowId(null) : openEditRow(row))}
                            aria-label={`Editar presupuesto de ${row.name}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#0B1F3A] dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                        <span>
                          {formatCurrency(row.spent, currency)} /{' '}
                          {row.planned > 0 ? formatCurrency(row.planned, currency) : '—'}
                        </span>
                        {row.planned > 0 && (
                          <span
                            className={
                              row.remaining < 0
                                ? 'text-rose-600 dark:text-rose-400 font-bold'
                                : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            }
                          >
                            {row.remaining < 0
                              ? `Pasado ${formatCurrency(Math.abs(row.remaining), currency)}`
                              : `Quedan ${formatCurrency(row.remaining, currency)}`}
                          </span>
                        )}
                      </div>

                      <div className="mt-2 w-full h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                          style={{ width: `${row.planned > 0 ? barPct : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 ml-0 sm:ml-13 p-3 rounded-2xl bg-[#F2F6FA] dark:bg-[#08172B] border border-slate-200 dark:border-white/10 space-y-2.5">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={splitEvenly}
                          onChange={(e) => setSplitEvenly(e.target.checked)}
                          className="rounded border-slate-300 text-[#16B357] focus:ring-[#16B357]"
                        />
                        Dividir presupuesto mensual 50/50 entre 1ª Q y 2ª Q
                      </label>

                      {splitEvenly ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex-1">
                            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                              Tope mensual total ({currency})
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editMonthly}
                              onChange={(e) => setEditMonthly(e.target.value)}
                              className="w-full px-3 py-1.5 text-sm font-mono bg-white dark:bg-[#0C1C31] border border-slate-200 dark:border-white/15 rounded-xl"
                              placeholder="0"
                            />
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 sm:pt-4 font-mono tabular-nums">
                            {formatCurrency((Number(editMonthly.replace(',', '.')) || 0) / 2, currency)} por quincena
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                              Tope 1ª Q (15–16)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editQ1}
                              onChange={(e) => setEditQ1(e.target.value)}
                              className="w-full px-3 py-1.5 text-sm font-mono bg-white dark:bg-[#0C1C31] border border-slate-200 dark:border-white/15 rounded-xl"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                              Tope 2ª Q (30–1)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editQ2}
                              onChange={(e) => setEditQ2(e.target.value)}
                              className="w-full px-3 py-1.5 text-sm font-mono bg-white dark:bg-[#0C1C31] border border-slate-200 dark:border-white/15 rounded-xl"
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingRowId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 rounded-xl"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={savingRow}
                          onClick={() => void handleSaveRow(row)}
                          className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-bold text-white bg-[#16B357] hover:bg-[#12994A] rounded-xl disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingRow ? 'Guardando...' : 'Guardar'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
