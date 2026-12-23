import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Repeat,
  Scissors,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { downloadPaymentRemindersIcs } from '../lib/calendarExport';
import {
  formatCurrency,
  formatMonthLabel,
  getQuincenaRangeLabel,
} from '../lib/financeUtils';
import {
  buildFixedExpenseDate,
  buildFixedPeriodKey,
  computeFixedExpensesSummary,
  findCategoryForFixedExpense,
  FIXED_ESSENTIALITY_OPTIONS,
  FIXED_EXPENSE_TEMPLATES,
  FIXED_FREQUENCY_OPTIONS,
  getEssentialityLabel,
  getFrequencyLabel,
  getMonthlyEquivalent,
  getQuincenaAllocation,
  isFixedExpensePaidForPeriod,
  type FixedExpenseEssentiality,
  type FixedExpenseFrequency,
  type FixedExpenseItem,
  type FixedExpensePayQuincena,
} from '../lib/fixedExpensesStore';
import { computeZeroBasedCashFlow } from '../lib/expenseDiagnostics';
import { createTransaction, createTransactionsBatch } from '../services/financeService';
import {
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  type PaymentMethod,
  type QuincenaNumber,
  type TransactionInput,
} from '../types/finance';

interface FixedExpensesViewProps {
  selectedMonth: string;
}

type FilterTab = 'all' | 'pending' | 'paid' | 'recortable' | 'q1' | 'q2';

export function FixedExpensesView({ selectedMonth }: FixedExpensesViewProps) {
  const {
    user,
    categories,
    transactions,
    debts,
    fixedExpenses,
    currency,
    updateFixedExpenses,
  } = useFinance();

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<FixedExpenseFrequency>('mensual');
  const [essentiality, setEssentiality] = useState<FixedExpenseEssentiality>('esencial');
  const [dueDay, setDueDay] = useState('15');
  const [payQuincena, setPayQuincena] = useState<FixedExpensePayQuincena>(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('transferencia');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'gasto'),
    [categories]
  );

  const summary = useMemo(
    () => computeFixedExpensesSummary(fixedExpenses, selectedMonth),
    [fixedExpenses, selectedMonth]
  );

  const cashFlow = useMemo(
    () =>
      computeZeroBasedCashFlow({
        selectedMonth,
        transactions,
        fixedExpenses,
        debts,
      }),
    [selectedMonth, transactions, fixedExpenses, debts]
  );

  const filteredItems = useMemo(() => {
    return fixedExpenses
      .filter((item) => {
        if (!item.active) return filterTab === 'all';
        const isPaid = isFixedExpensePaidForPeriod(item, selectedMonth);
        const alloc = getQuincenaAllocation(item);
        if (filterTab === 'pending' && isPaid) return false;
        if (filterTab === 'paid' && !isPaid) return false;
        if (filterTab === 'recortable' && item.essentiality !== 'recortable') return false;
        if (filterTab === 'q1' && alloc.q1 <= 0) return false;
        if (filterTab === 'q2' && alloc.q2 <= 0) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        const paidA = isFixedExpensePaidForPeriod(a, selectedMonth) ? 1 : 0;
        const paidB = isFixedExpensePaidForPeriod(b, selectedMonth) ? 1 : 0;
        if (paidA !== paidB) return paidA - paidB;
        return a.dueDay - b.dueDay;
      });
  }, [fixedExpenses, filterTab, selectedMonth]);

  const pendingForQuincena = useMemo(() => {
    const buildList = (q: QuincenaNumber) =>
      fixedExpenses.filter((item) => {
        if (!item.active) return false;
        const alloc = getQuincenaAllocation(item);
        const share = q === 1 ? alloc.q1 : alloc.q2;
        if (share <= 0) return false;
        return !isFixedExpensePaidForPeriod(item, selectedMonth, q);
      });
    return { q1: buildList(1), q2: buildList(2) };
  }, [fixedExpenses, selectedMonth]);

  const openNewForm = (template?: (typeof FIXED_EXPENSE_TEMPLATES)[number]) => {
    setEditingId(null);
    setName(template?.name ?? '');
    setAmount(template ? String(template.suggestedAmount) : '');
    const matchedCat = template
      ? findCategoryForFixedExpense(
          { categoryId: '', categoryName: template.categoryName, name: template.name },
          categories
        )
      : expenseCategories[0];
    setCategoryId(matchedCat?.id ?? '');
    setFrequency(template?.frequency ?? 'mensual');
    setEssentiality(template?.essentiality ?? 'esencial');
    setDueDay(String(template?.dueDay ?? 15));
    setPayQuincena(template?.payQuincena ?? 1);
    setPaymentMethod(template?.paymentMethod ?? 'transferencia');
    setNotes(template?.notes ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: FixedExpenseItem) => {
    setEditingId(item.id);
    setName(item.name);
    setAmount(String(item.amount));
    const matchedCat = findCategoryForFixedExpense(item, categories);
    setCategoryId(item.categoryId || matchedCat?.id || '');
    setFrequency(item.frequency);
    setEssentiality(item.essentiality);
    setDueDay(String(item.dueDay));
    setPayQuincena(item.payQuincena);
    setPaymentMethod(item.paymentMethod);
    setNotes(item.notes);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = name.trim().slice(0, 80);
    if (!cleanName) {
      setFormError('Ingresa el nombre del gasto fijo.');
      return;
    }

    const parsedAmount = Number(amount.replace(',', '.'));
    if (
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0 ||
      parsedAmount > VALIDATION_LIMITS.AMOUNT_MAX
    ) {
      setFormError('Ingresa un monto válido mayor a cero.');
      return;
    }

    const parsedDue = Number(dueDay);
    if (!Number.isFinite(parsedDue) || parsedDue < 1 || parsedDue > 31) {
      setFormError('El día habitual de pago debe estar entre 1 y 31.');
      return;
    }

    const catObj = expenseCategories.find((c) => c.id === categoryId) ?? expenseCategories[0];
    const nowIso = new Date().toISOString();
    const resolvedPayQ: FixedExpensePayQuincena =
      frequency === 'quincenal' || frequency === 'semanal' ? 'both' : payQuincena;

    if (editingId) {
      updateFixedExpenses((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                name: cleanName,
                amount: Math.round(parsedAmount * 100) / 100,
                categoryId: catObj?.id ?? item.categoryId,
                categoryName: catObj?.name ?? item.categoryName,
                frequency,
                essentiality,
                dueDay: Math.round(parsedDue),
                payQuincena: resolvedPayQ,
                paymentMethod,
                notes: notes.trim().slice(0, 240),
                updatedAt: nowIso,
              }
            : item
        )
      );
      setFeedback(`Se actualizó el gasto fijo "${cleanName}".`);
    } else {
      const nextItem: FixedExpenseItem = {
        id: `fix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        amount: Math.round(parsedAmount * 100) / 100,
        categoryId: catObj?.id ?? '',
        categoryName: catObj?.name ?? 'Servicios públicos e internet',
        frequency,
        essentiality,
        dueDay: Math.round(parsedDue),
        payQuincena: resolvedPayQ,
        paymentMethod,
        active: true,
        paidPeriods: [],
        notes: notes.trim().slice(0, 240),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      updateFixedExpenses((prev) => [nextItem, ...prev]);
      setFeedback(`Se agregó "${cleanName}" a tus gastos fijos.`);
    }

    setFormOpen(false);
    setEditingId(null);
  };

  const handleToggleActive = (item: FixedExpenseItem) => {
    updateFixedExpenses((prev) =>
      prev.map((f) =>
        f.id === item.id
          ? { ...f, active: !f.active, updatedAt: new Date().toISOString() }
          : f
      )
    );
  };

  const handleDelete = (id: string) => {
    const target = fixedExpenses.find((f) => f.id === id);
    updateFixedExpenses((prev) => prev.filter((f) => f.id !== id));
    setConfirmDeleteId(null);
    if (target) {
      setFeedback(`Se eliminó "${target.name}" de tus gastos fijos.`);
    }
  };

  const handlePayOne = async (item: FixedExpenseItem, targetQuincena?: QuincenaNumber) => {
    if (!user) return;
    const cat = findCategoryForFixedExpense(item, categories);
    if (!cat) {
      setFeedback('Crea primero al menos una categoría de gasto para registrar el pago.');
      return;
    }

    const q: QuincenaNumber =
      targetQuincena ?? (item.payQuincena === 2 ? 2 : 1);
    const alloc = getQuincenaAllocation(item);
    const payAmount =
      item.frequency === 'quincenal' || item.payQuincena === 'both'
        ? q === 1
          ? alloc.q1
          : alloc.q2
        : getMonthlyEquivalent(item);

    const periodKey =
      item.frequency === 'quincenal' || item.payQuincena === 'both'
        ? buildFixedPeriodKey(selectedMonth, q)
        : selectedMonth;

    setBusyId(`${item.id}:${periodKey}`);
    try {
      await createTransaction(user.uid, {
        type: 'gasto',
        amount: Math.round(payAmount * 100) / 100,
        description: `Gasto fijo: ${item.name}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
        categoryId: cat.id,
        categoryName: cat.name,
        date: buildFixedExpenseDate(selectedMonth, item.dueDay, q),
        quincena: q,
        paymentMethod: item.paymentMethod,
        notes: `${getEssentialityLabel(item.essentiality)} · ${getFrequencyLabel(item.frequency)}`,
      });

      updateFixedExpenses((prev) =>
        prev.map((f) => {
          if (f.id !== item.id) return f;
          const nextPaid = new Set(f.paidPeriods);
          nextPaid.add(periodKey);
          return {
            ...f,
            paidPeriods: Array.from(nextPaid).slice(-120),
            updatedAt: new Date().toISOString(),
          };
        })
      );
      setFeedback(
        `Registrado "${item.name}" (${formatCurrency(payAmount, currency)}) en Movimientos.`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo registrar el gasto fijo.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchPayQuincena = async (q: QuincenaNumber) => {
    if (!user) return;
    const list = q === 1 ? pendingForQuincena.q1 : pendingForQuincena.q2;
    if (list.length === 0) return;

    const txInputs: TransactionInput[] = [];
    const updates = new Map<string, string>();

    for (const item of list) {
      const cat = findCategoryForFixedExpense(item, categories);
      if (!cat) continue;
      const alloc = getQuincenaAllocation(item);
      const payAmount =
        item.frequency === 'quincenal' || item.payQuincena === 'both'
          ? q === 1
            ? alloc.q1
            : alloc.q2
          : getMonthlyEquivalent(item);
      if (payAmount <= 0) continue;

      const periodKey =
        item.frequency === 'quincenal' || item.payQuincena === 'both'
          ? buildFixedPeriodKey(selectedMonth, q)
          : selectedMonth;

      txInputs.push({
        type: 'gasto',
        amount: Math.round(payAmount * 100) / 100,
        description: `Gasto fijo: ${item.name}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
        categoryId: cat.id,
        categoryName: cat.name,
        date: buildFixedExpenseDate(selectedMonth, item.dueDay, q),
        quincena: q,
        paymentMethod: item.paymentMethod,
        notes: `${getEssentialityLabel(item.essentiality)} · ${getFrequencyLabel(item.frequency)}`,
      });
      updates.set(item.id, periodKey);
    }

    if (txInputs.length === 0) return;
    setBatchBusy(true);
    try {
      const written = await createTransactionsBatch(user.uid, txInputs);
      updateFixedExpenses((prev) =>
        prev.map((f) => {
          const pKey = updates.get(f.id);
          if (!pKey) return f;
          const nextPaid = new Set(f.paidPeriods);
          nextPaid.add(pKey);
          return {
            ...f,
            paidPeriods: Array.from(nextPaid).slice(-120),
            updatedAt: new Date().toISOString(),
          };
        })
      );
      setFeedback(
        `Se registraron ${written} gastos fijos pendientes de la ${q === 1 ? '1ª' : '2ª'} quincena.`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Ocurrió un error al registrar los gastos fijos.'
      );
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {feedback && (
        <div className="px-4 py-2.5 text-[13px] sm:text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-400/25 rounded-xl shadow-xs flex items-center justify-between gap-3">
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

      {/* 4-Column KPI Strip */}
      <section className="mf-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div className="p-3 sm:p-4 lg:p-5 border-b border-r border-emerald-950/[0.08] dark:border-emerald-400/12 lg:border-b-0 bg-gradient-to-b from-slate-50/70 dark:from-emerald-500/[0.05] to-transparent">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Total fijo mensual
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#EEF6F1] dark:bg-emerald-500/15 border border-emerald-900/10 dark:border-emerald-400/20 text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Repeat className="w-4 h-4" />
            </span>
          </div>
          <p className="text-[15px] min-[400px]:text-base sm:text-2xl font-mono font-bold sm:font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1 sm:mt-1.5 truncate">
            {formatCurrency(summary.monthlyTotal, currency)}
          </p>
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            1ª Q {formatCurrency(summary.q1Total, currency)} · 2ª Q{' '}
            {formatCurrency(summary.q2Total, currency)}
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5 border-b lg:border-b-0 lg:border-r border-emerald-950/[0.08] dark:border-emerald-400/12 bg-gradient-to-b from-amber-50/40 dark:from-amber-500/[0.07] to-transparent">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Potencial recortable
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-100/80 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-400/25 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Scissors className="w-4 h-4" />
            </span>
          </div>
          <p className="text-[15px] min-[400px]:text-base sm:text-2xl font-mono font-bold sm:font-semibold text-amber-800 dark:text-amber-300 tabular-nums mt-1 sm:mt-1.5 truncate">
            {formatCurrency(summary.recortableTotal, currency)}
          </p>
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            Esenciales {formatCurrency(summary.esencialTotal, currency)}
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5 border-r border-emerald-950/[0.08] dark:border-emerald-400/12">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Pendiente del mes
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200/70 dark:border-rose-400/25 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </span>
          </div>
          <p className="text-[15px] min-[400px]:text-base sm:text-2xl font-mono font-bold sm:font-semibold text-rose-700 dark:text-rose-400 tabular-nums mt-1 sm:mt-1.5 truncate">
            {formatCurrency(summary.pendingAmountMonth, currency)}
          </p>
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            {summary.pendingCount} pend. · {summary.paidCount} pag.
          </p>
        </div>

        <div className="p-3 sm:p-4 lg:p-5 bg-gradient-to-b from-emerald-50/40 dark:from-emerald-500/[0.07] to-transparent">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] sm:text-xs font-bold sm:font-semibold text-slate-700 sm:text-slate-500 dark:text-slate-300">
              Libre tras fijos y deudas
            </p>
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-emerald-400/25 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p
            className={`text-[15px] min-[400px]:text-base sm:text-2xl font-mono font-bold sm:font-semibold tabular-nums mt-1 sm:mt-1.5 truncate ${
              cashFlow.freeCashFlow < 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {cashFlow.freeCashFlow >= 0 ? '+' : '−'}
            {formatCurrency(Math.abs(cashFlow.freeCashFlow), currency)}
          </p>
          <p className="text-xs font-semibold sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
            Ingresos {formatCurrency(cashFlow.monthlyIncome, currency)}
          </p>
        </div>
      </section>

      {/* Main Card: Fixed Expenses Checklist & Editor */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#EEF6F1] dark:bg-emerald-500/15 border border-emerald-900/10 dark:border-emerald-400/20 text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ListChecks className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display leading-tight">
                Gastos fijos y recurrentes ({formatMonthLabel(selectedMonth)})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Separa esenciales vs. recortables y registra los pagos de cada quincena en un clic.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pendingForQuincena.q1.length > 0 && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleBatchPayQuincena(1)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0B3B24] dark:text-emerald-200 bg-[#F2F7F4] dark:bg-[#0F261B] hover:bg-emerald-100/80 dark:hover:bg-emerald-500/15 border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl whitespace-nowrap"
              >
                {batchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Registrar 1ª Q ({pendingForQuincena.q1.length})
              </button>
            )}
            {pendingForQuincena.q2.length > 0 && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleBatchPayQuincena(2)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0B3B24] dark:text-emerald-200 bg-[#F2F7F4] dark:bg-[#0F261B] hover:bg-emerald-100/80 dark:hover:bg-emerald-500/15 border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl whitespace-nowrap"
              >
                {batchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Registrar 2ª Q ({pendingForQuincena.q2.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const res = downloadPaymentRemindersIcs({
                  debts,
                  fixedExpenses,
                  selectedMonth,
                  currency,
                });
                setFeedback(
                  res.count > 0
                    ? `Calendario descargado (${res.count} recordatorios con alerta 2 días antes). Ábrelo para importarlo en tu celular.`
                    : 'Agrega al menos un gasto fijo o deuda activa para generar recordatorios.'
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0B3B24] dark:text-emerald-200 bg-white dark:bg-[#0F261B] hover:bg-emerald-50 dark:hover:bg-emerald-500/15 border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
              Exportar calendario (.ics)
            </button>
            <button
              type="button"
              onClick={() => (formOpen && !editingId ? setFormOpen(false) : openNewForm())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-b from-[#157548] to-[#0F5A36] hover:from-[#12663F] hover:to-[#0B472A] dark:from-emerald-500 dark:to-emerald-600 dark:text-[#041A10] rounded-xl shadow-xs whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {formOpen && !editingId ? 'Ocultar' : 'Agregar gasto fijo'}
            </button>
          </div>
        </div>

        {/* Create/Edit Form */}
        {formOpen && (
          <form
            onSubmit={handleSave}
            className="px-4 sm:px-5 py-4 bg-[#F6FAF7] dark:bg-[#0D2118] border-b border-emerald-950/[0.08] dark:border-emerald-400/12 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingId ? 'Editar gasto fijo' : 'Nuevo gasto fijo o suscripción'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                  setFormError(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white rounded-lg"
                aria-label="Cerrar formulario"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="px-3.5 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nombre *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Arriendo, EPM, Netflix"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Monto por periodo ({currency}) *
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  required
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Ej. 1100000"
                  className="w-full px-3 py-2 text-sm font-mono font-bold tabular-nums bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Frecuencia
                </label>
                <select
                  value={frequency}
                  onChange={(e) => {
                    const nextF = e.target.value as FixedExpenseFrequency;
                    setFrequency(nextF);
                    if (nextF === 'quincenal' || nextF === 'semanal') {
                      setPayQuincena('both');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                >
                  {FIXED_FREQUENCY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nivel de prioridad / recorte
                </label>
                <select
                  value={essentiality}
                  onChange={(e) => setEssentiality(e.target.value as FixedExpenseEssentiality)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                >
                  {FIXED_ESSENTIALITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.description}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Quincena de pago
                </label>
                <select
                  value={String(payQuincena)}
                  disabled={frequency === 'quincenal' || frequency === 'semanal'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPayQuincena(val === 'both' ? 'both' : val === '2' ? 2 : 1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  <option value="1">1ª Quincena ({getQuincenaRangeLabel(selectedMonth, 1)})</option>
                  <option value="2">2ª Quincena ({getQuincenaRangeLabel(selectedMonth, 2)})</option>
                  <option value="both">Dividido entre ambas quincenas</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Día habitual de pago (1–31)
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Categoría en Movimientos
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                >
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Método de pago
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nota breve (opcional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Contrato vence en junio"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1D15] border border-emerald-900/15 dark:border-emerald-400/20 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-emerald-950/[0.08] dark:border-emerald-400/12">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-white/10 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#12663F] hover:bg-[#0D4F30] rounded-xl"
              >
                {editingId ? 'Guardar cambios' : 'Guardar gasto fijo'}
              </button>
            </div>
          </form>
        )}

        {/* Quick Templates Row when list is empty or small */}
        {fixedExpenses.length < 4 && (
          <div className="px-4 sm:px-5 py-3 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 bg-[#FAFCFA] dark:bg-[#0A1A13]">
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
              Plantillas rápidas (Colombia):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {FIXED_EXPENSE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => openNewForm(tpl)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B24] dark:text-emerald-200 bg-white dark:bg-[#0F261B] hover:bg-emerald-50 dark:hover:bg-emerald-500/15 border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg transition-colors"
                >
                  + {tpl.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-emerald-950/[0.08] dark:border-emerald-400/12 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `Todos (${fixedExpenses.length})` },
              { id: 'pending', label: `Pendientes (${summary.pendingCount})` },
              { id: 'paid', label: `Pagados (${summary.paidCount})` },
              { id: 'recortable', label: 'Recortables' },
              { id: 'q1', label: '1ª Q (15–16)' },
              { id: 'q2', label: '2ª Q (30–1)' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                filterTab === tab.id
                  ? 'bg-[#0B3B24] dark:bg-[#166E43] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-emerald-950/[0.05] dark:hover:bg-emerald-400/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* List */}
        {filteredItems.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-2">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {fixedExpenses.length === 0
                ? 'Aún no has registrado tus gastos fijos'
                : 'No hay gastos fijos con este filtro'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Registra arriendo, servicios, transporte, mercado base y suscripciones para que el
              asesor calcule exactamente cuánto dinero te queda libre cada quincena y qué recortar.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-emerald-950/[0.06] dark:divide-emerald-400/10">
            {filteredItems.map((item) => {
              const monthlyEq = getMonthlyEquivalent(item);
              const isSplit = item.frequency === 'quincenal' || item.payQuincena === 'both';
              const paidFull = isFixedExpensePaidForPeriod(item, selectedMonth);
              const paidQ1 = isFixedExpensePaidForPeriod(item, selectedMonth, 1);
              const paidQ2 = isFixedExpensePaidForPeriod(item, selectedMonth, 2);
              const isConfirmingDel = confirmDeleteId === item.id;

              const essBadge =
                item.essentiality === 'esencial'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  : item.essentiality === 'importante'
                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-500/30'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30';

              return (
                <div
                  key={item.id}
                  className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    !item.active
                      ? 'opacity-55 bg-slate-50/50 dark:bg-[#07130E]'
                      : 'hover:bg-[#F5FAF7] dark:hover:bg-emerald-400/[0.04]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </p>
                      <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full border ${essBadge}`}>
                        {getEssentialityLabel(item.essentiality)}
                      </span>
                      {paidFull && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-400/25">
                          <CheckCircle2 className="w-3 h-3" />
                          Pagado
                        </span>
                      )}
                      {!item.active && (
                        <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          Pausado
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{item.categoryName}</span>
                      <span>·</span>
                      <span>{getFrequencyLabel(item.frequency)}</span>
                      <span>·</span>
                      <span>
                        {isSplit ? '1ª y 2ª Q' : item.payQuincena === 1 ? '1ª Q (15–16)' : '2ª Q (30–1)'}
                      </span>
                      <span>·</span>
                      <span>Día {item.dueDay}</span>
                      {item.notes && (
                        <>
                          <span>·</span>
                          <span className="italic">{item.notes}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatCurrency(monthlyEq, currency)}
                        <span className="text-[11px] font-sans font-normal text-slate-500"> /mes</span>
                      </p>
                      {item.frequency !== 'mensual' && (
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {formatCurrency(item.amount, currency)} {getFrequencyLabel(item.frequency).toLowerCase()}
                        </p>
                      )}
                    </div>

                    {item.active && !paidFull && (
                      <div className="flex items-center gap-1.5">
                        {isSplit ? (
                          <>
                            {!paidQ1 && (
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={() => void handlePayOne(item, 1)}
                                className="px-2.5 py-1.5 text-xs font-bold text-white bg-[#12663F] hover:bg-[#0D4F30] disabled:opacity-50 rounded-lg whitespace-nowrap"
                              >
                                {busyId === `${item.id}:${selectedMonth}-Q1` ? '...' : 'Pagar 1ª Q'}
                              </button>
                            )}
                            {!paidQ2 && (
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={() => void handlePayOne(item, 2)}
                                className="px-2.5 py-1.5 text-xs font-bold text-white bg-[#12663F] hover:bg-[#0D4F30] disabled:opacity-50 rounded-lg whitespace-nowrap"
                              >
                                {busyId === `${item.id}:${selectedMonth}-Q2` ? '...' : 'Pagar 2ª Q'}
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handlePayOne(item)}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-[#12663F] hover:bg-[#0D4F30] disabled:opacity-50 rounded-lg whitespace-nowrap"
                          >
                            {busyId === `${item.id}:${selectedMonth}` ? 'Guardando...' : 'Pagar y registrar'}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        title={item.active ? 'Pausar gasto fijo' : 'Reactivar'}
                        className="px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 rounded-lg"
                      >
                        {item.active ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        aria-label={`Editar ${item.name}`}
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-white/10"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {isConfirmingDel ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="px-2 py-1 text-xs font-bold text-white bg-rose-600 rounded-lg"
                          >
                            Sí
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-1 text-xs font-semibold text-slate-500"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Eliminar ${item.name}`}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
