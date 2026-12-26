import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { computeMonthlyBudgetAlerts, type BudgetAlertItem } from '../lib/budgetAlerts';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  formatCurrency,
  formatMonthLabel,
  getQuincenaRangeLabel,
  getRecentMonthKeys,
  getTodayDateStr,
} from '../lib/financeUtils';
import {
  FIXED_FREQUENCY_OPTIONS,
  getFrequencyLabel,
  type FixedExpenseFrequency,
  type FixedExpenseItem,
  type FixedExpensePayQuincena,
} from '../lib/fixedExpensesStore';
import { computePaymentCalendar, type PaymentCalendarEvent } from '../lib/paymentCalendar';
import { payDebtEvent, payFixedExpenseEvent } from '../lib/plannedPayments';
import {
  computeQuincenaBudgetSummary,
  type QuincenaBudgetRow,
} from '../lib/quincenaBudget';
import {
  createCategory,
  deleteCategory,
  updateCategory,
  updateUserPreferences,
} from '../services/financeService';
import {
  CATEGORY_COLOR_SWATCHES,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  type NavSection,
  type PaymentMethod,
  type QuincenaFilter,
} from '../types/finance';

interface QuincenaBudgetViewProps {
  selectedMonth: string;
  selectedQuincena: QuincenaFilter;
  alertThresholdPct: number;
  onChangeQuincena: (q: QuincenaFilter) => void;
  onNavigate?: (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => void;
  onBudgetAlertTriggered?: (alerts: BudgetAlertItem[]) => void;
}

const PLANNED_QUICK_CHIPS: {
  label: string;
  name: string;
  categoryHint: string;
  frequency: FixedExpenseFrequency;
  dueDay: number;
  payQuincena: FixedExpensePayQuincena;
}[] = [
  { label: 'Energía', name: 'Energía eléctrica', categoryHint: 'servicio', frequency: 'mensual', dueDay: 18, payQuincena: 1 },
  { label: 'Agua', name: 'Agua y alcantarillado', categoryHint: 'servicio', frequency: 'mensual', dueDay: 20, payQuincena: 1 },
  { label: 'Internet', name: 'Internet hogar', categoryHint: 'internet', frequency: 'mensual', dueDay: 22, payQuincena: 1 },
  { label: 'Arriendo', name: 'Arriendo', categoryHint: 'arriendo', frequency: 'mensual', dueDay: 5, payQuincena: 2 },
  { label: 'Mercado', name: 'Mercado base', categoryHint: 'mercado', frequency: 'quincenal', dueDay: 15, payQuincena: 'both' },
  { label: 'Gas', name: 'Gas natural', categoryHint: 'servicio', frequency: 'mensual', dueDay: 24, payQuincena: 1 },
];

export function QuincenaBudgetView({
  selectedMonth,
  selectedQuincena,
  alertThresholdPct,
  onChangeQuincena,
  onNavigate,
  onBudgetAlertTriggered,
}: QuincenaBudgetViewProps) {
  const {
    user,
    profile,
    categories,
    transactions,
    fixedExpenses,
    debts,
    currency,
    quincenaBudgets,
    updateQuincenaBudgets,
    updateFixedExpenses,
    updateDebts,
  } = useFinance();

  // Global budget editing
  const [editingGlobal, setEditingGlobal] = useState(false);
  const [globalInput, setGlobalInput] = useState('');
  const [savingGlobal, setSavingGlobal] = useState(false);

  // Planned expense form state
  const [plannedFormOpen, setPlannedFormOpen] = useState(false);
  const [editingPlannedId, setEditingPlannedId] = useState<string | null>(null);
  const [pName, setPName] = useState('');
  const [pAmount, setPAmount] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pQuincena, setPQuincena] = useState<FixedExpensePayQuincena>(1);
  const [pFrequency, setPFrequency] = useState<FixedExpenseFrequency>('mensual');
  const [pDueDay, setPDueDay] = useState('15');
  const [pMethod, setPMethod] = useState<PaymentMethod>('transferencia');
  const [pError, setPError] = useState<string | null>(null);
  const [confirmDeletePlannedId, setConfirmDeletePlannedId] = useState<string | null>(null);
  const [payingEventId, setPayingEventId] = useState<string | null>(null);

  // Category row editing & deleting
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(CATEGORY_COLOR_SWATCHES[0].hex);
  const [splitEvenly, setSplitEvenly] = useState(true);
  const [editMonthly, setEditMonthly] = useState('');
  const [editQ1, setEditQ1] = useState('');
  const [editQ2, setEditQ2] = useState('');
  const [savingRow, setSavingRow] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);

  // New category inline form
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatMonthly, setNewCatMonthly] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[1].hex);
  const [savingNewCat, setSavingNewCat] = useState(false);

  const [autoBusy, setAutoBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'gasto'),
    [categories]
  );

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

  const calendar = useMemo(
    () =>
      computePaymentCalendar({
        selectedMonth,
        todayStr: getTodayDateStr(),
        fixedExpenses,
        debts,
      }),
    [selectedMonth, fixedExpenses, debts]
  );

  const plannedEvents = useMemo(
    () =>
      calendar.events.filter(
        (ev) => selectedQuincena === 'all' || ev.quincena === selectedQuincena
      ),
    [calendar.events, selectedQuincena]
  );

  const plannedPendingEvents = useMemo(
    () => plannedEvents.filter((ev) => !ev.paid),
    [plannedEvents]
  );

  const plannedTotals = useMemo(() => {
    let estimated = 0;
    let pending = 0;
    let paid = 0;
    for (const ev of plannedEvents) {
      estimated += ev.amount;
      if (ev.paid) paid += ev.paidActualAmount ?? ev.amount;
      else pending += ev.amount;
    }
    return {
      estimated: Math.round(estimated * 100) / 100,
      pending: Math.round(pending * 100) / 100,
      paid: Math.round(paid * 100) / 100,
    };
  }, [plannedEvents]);

  const globalBudgetMonthly = profile?.monthlyBudget ?? 0;
  const globalForPeriod =
    selectedQuincena === 'all'
      ? globalBudgetMonthly
      : Math.round((globalBudgetMonthly / 2) * 100) / 100;
  const headlineBudget = summary.totalPlanned > 0 ? summary.totalPlanned : globalForPeriod;
  const headlinePct = headlineBudget > 0 ? (summary.totalSpent / headlineBudget) * 100 : 0;
  const headlineRemaining = headlineBudget - summary.totalSpent;

  const periodLabel =
    selectedQuincena === 1
      ? `1ª Q (${getQuincenaRangeLabel(selectedMonth, 1)})`
      : selectedQuincena === 2
        ? `2ª Q (${getQuincenaRangeLabel(selectedMonth, 2)})`
        : `Mes completo (${formatMonthLabel(selectedMonth)})`;

  // ---------- Planned expenses handlers ----------
  const findDefaultCategoryId = (hint?: string) => {
    if (expenseCategories.length === 0) return '';
    if (hint) {
      const h = hint.toLowerCase();
      const found = expenseCategories.find((c) => c.name.toLowerCase().includes(h));
      if (found) return found.id;
    }
    return expenseCategories[0].id;
  };

  const openNewPlanned = (chip?: (typeof PLANNED_QUICK_CHIPS)[number]) => {
    setError(null);
    setFeedback(null);
    setPError(null);
    setEditingPlannedId(null);
    setPName(chip?.name ?? '');
    setPAmount('');
    setPCategoryId(findDefaultCategoryId(chip?.categoryHint));
    const defaultQ: FixedExpensePayQuincena = chip
      ? chip.payQuincena
      : selectedQuincena === 2
        ? 2
        : 1;
    setPQuincena(defaultQ);
    setPFrequency(chip?.frequency ?? 'mensual');
    setPDueDay(String(chip?.dueDay ?? (defaultQ === 2 ? 30 : 15)));
    setPMethod('transferencia');
    setPlannedFormOpen(true);
  };

  const openEditPlanned = (item: FixedExpenseItem) => {
    setError(null);
    setFeedback(null);
    setPError(null);
    setEditingPlannedId(item.id);
    setPName(item.name);
    setPAmount(String(Math.round(item.amount)));
    setPCategoryId(item.categoryId || findDefaultCategoryId(item.categoryName));
    setPQuincena(item.payQuincena);
    setPFrequency(item.frequency);
    setPDueDay(String(item.dueDay));
    setPMethod(item.paymentMethod);
    setPlannedFormOpen(true);
  };

  const handleChangePQuincena = (nextQ: FixedExpensePayQuincena) => {
    setPQuincena(nextQ);
    if (nextQ === 'both') {
      setPFrequency('quincenal');
      setPDueDay('15');
    } else if (nextQ === 1) {
      setPDueDay('15');
    } else {
      setPDueDay('30');
    }
  };

  const handleSavePlanned = (e: React.FormEvent) => {
    e.preventDefault();
    setPError(null);
    const cleanName = pName.trim().slice(0, 80);
    if (!cleanName) {
      setPError('Escribe el nombre del gasto estimado (ej. Energía, Agua, Tarjeta).');
      return;
    }
    const parsedAmount = Number(pAmount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
      setPError('Ingresa un valor estimado mayor que cero.');
      return;
    }
    const parsedDue = Number(pDueDay);
    if (!Number.isFinite(parsedDue) || parsedDue < 1 || parsedDue > 31) {
      setPError('El día estimado de pago debe estar entre 1 y 31.');
      return;
    }

    const catObj = expenseCategories.find((c) => c.id === pCategoryId) ?? expenseCategories[0];
    const resolvedQ: FixedExpensePayQuincena =
      pFrequency === 'quincenal' ? 'both' : pQuincena;
    const nowIso = new Date().toISOString();

    if (editingPlannedId) {
      updateFixedExpenses((prev) =>
        prev.map((item) => {
          if (item.id !== editingPlannedId) return item;
          const next: FixedExpenseItem = {
            ...item,
            name: cleanName,
            amount: Math.round(parsedAmount * 100) / 100,
            categoryId: catObj?.id ?? item.categoryId,
            categoryName: catObj?.name ?? item.categoryName,
            frequency: pFrequency,
            dueDay: Math.round(parsedDue),
            payQuincena: resolvedQ,
            paymentMethod: pMethod,
            updatedAt: nowIso,
          };
          if (pFrequency === 'unico') {
            next.targetMonth = item.targetMonth || selectedMonth;
          } else {
            delete next.targetMonth;
          }
          return next;
        })
      );
      setFeedback(`Gasto estimado "${cleanName}" actualizado. Ya está sincronizado con Movimientos.`);
    } else {
      const nextItem: FixedExpenseItem = {
        id: `fix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        kind: 'fijo',
        categoryId: catObj?.id ?? '',
        categoryName: catObj?.name ?? 'Servicios públicos e internet',
        amount: Math.round(parsedAmount * 100) / 100,
        frequency: pFrequency,
        ...(pFrequency === 'unico' ? { targetMonth: selectedMonth } : {}),
        essentiality: 'esencial',
        dueDay: Math.round(parsedDue),
        payQuincena: resolvedQ,
        paymentMethod: pMethod,
        active: true,
        paidPeriods: [],
        notes: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      updateFixedExpenses((prev) => [nextItem, ...prev]);
      setFeedback(
        `Agregado "${cleanName}" (${formatCurrency(nextItem.amount, currency)}). Listo para pagar en 1 clic desde Movimientos.`
      );
    }

    setPlannedFormOpen(false);
    setEditingPlannedId(null);
  };

  const handleDeletePlanned = (id: string) => {
    const target = fixedExpenses.find((f) => f.id === id);
    updateFixedExpenses((prev) => prev.filter((f) => f.id !== id));
    setConfirmDeletePlannedId(null);
    if (editingPlannedId === id) {
      setPlannedFormOpen(false);
      setEditingPlannedId(null);
    }
    if (target) {
      setFeedback(`Se eliminó "${target.name}" de tu presupuesto de gastos.`);
    }
  };

  const handlePayPlanned = async (ev: PaymentCalendarEvent) => {
    if (!user) return;
    setError(null);
    setFeedback(null);
    setPayingEventId(ev.id);
    try {
      let createdTx;
      let paidAmount = ev.amount;
      if (ev.fixedItem) {
        const res = await payFixedExpenseEvent({
          uid: user.uid,
          item: ev.fixedItem,
          selectedMonth,
          quincena: ev.quincena,
          actualAmount: ev.amount,
          paymentMethod: ev.fixedItem.paymentMethod,
          categories,
          updateFixedExpenses,
        });
        createdTx = res.transaction;
        paidAmount = res.amount;
      } else if (ev.debtItem) {
        const res = await payDebtEvent({
          uid: user.uid,
          debt: ev.debtItem,
          selectedMonth,
          quincena: ev.quincena,
          actualAmount: ev.amount,
          paymentMethod: 'transferencia',
          categories,
          updateDebts,
        });
        createdTx = res.transaction;
        paidAmount = res.amount;
      }

      if (createdTx && onBudgetAlertTriggered) {
        const alerts = computeMonthlyBudgetAlerts({
          monthKey: selectedMonth,
          transactions: [...transactions, createdTx],
          categories,
          globalBudget: profile?.monthlyBudget ?? 0,
          thresholdPct: alertThresholdPct,
        });
        if (alerts.length > 0) onBudgetAlertTriggered(alerts);
      }

      setFeedback(`Pagado "${ev.name}" (${formatCurrency(paidAmount, currency)}) y registrado en Movimientos.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago.');
    } finally {
      setPayingEventId(null);
    }
  };

  // ---------- Category editing / deleting handlers ----------
  const openEditRow = (row: QuincenaBudgetRow) => {
    const cat = categories.find((c) => c.id === row.categoryId);
    setError(null);
    setFeedback(null);
    setConfirmDeleteCatId(null);
    setEditingRowId(row.categoryId);
    setEditName(cat?.name ?? row.name);
    setEditColor(cat?.color ?? row.color ?? CATEGORY_COLOR_SWATCHES[0].hex);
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

    const cleanName = editName.trim().slice(0, VALIDATION_LIMITS.CATEGORY_NAME_MAX);
    if (!cleanName) {
      setError('El nombre de la categoría no puede estar vacío.');
      return;
    }

    const duplicate = categories.find(
      (c) =>
        c.id !== cat.id &&
        c.type === cat.type &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setError(`Ya existe una categoría llamada "${duplicate.name}".`);
      return;
    }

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
        nextOverride =
          q1 + q2 > 0
            ? { q1: Math.round(q1 * 100) / 100, q2: Math.round(q2 * 100) / 100 }
            : null;
      }

      const relatedTxs = transactions.filter((t) => t.categoryId === cat.id);
      await updateCategory(
        user.uid,
        cat.id,
        {
          name: cleanName,
          type: cat.type,
          color: editColor,
          monthlyBudget: nextMonthly,
        },
        relatedTxs
      );

      if (cleanName !== cat.name) {
        updateFixedExpenses((prev) =>
          prev.map((f) =>
            f.categoryId === cat.id
              ? { ...f, categoryName: cleanName, updatedAt: new Date().toISOString() }
              : f
          )
        );
      }

      updateQuincenaBudgets((prev) => {
        const copy = { ...prev };
        if (nextOverride) copy[cat.id] = nextOverride;
        else delete copy[cat.id];
        return copy;
      });

      setEditingRowId(null);
      setFeedback(`Categoría "${cleanName}" actualizada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la categoría.');
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteCategory = async (row: QuincenaBudgetRow) => {
    if (!user) return;
    setError(null);
    setDeletingCatId(row.categoryId);
    try {
      await deleteCategory(user.uid, row.categoryId);
      updateQuincenaBudgets((prev) => {
        const copy = { ...prev };
        delete copy[row.categoryId];
        return copy;
      });
      setConfirmDeleteCatId(null);
      if (editingRowId === row.categoryId) setEditingRowId(null);
      setFeedback(`Categoría "${row.name}" eliminada. Tus movimientos registrados se conservaron.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la categoría.');
    } finally {
      setDeletingCatId(null);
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
    const cleanName = newCatName.trim();
    if (!cleanName) {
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
        name: cleanName,
        type: 'gasto',
        color: newCatColor,
        monthlyBudget: Math.round(monthly * 100) / 100,
      });
      setNewCatName('');
      setNewCatMonthly('');
      setNewCatOpen(false);
      setFeedback(`Categoría "${cleanName}" creada.`);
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
      {/* Apple Hero Summary Card */}
      <section className="mf-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11.5px] font-semibold">
              Presupuesto de gastos
            </span>
            <h2 className="text-2xl sm:text-[28px] font-bold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
              {periodLabel}
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6E73] dark:text-[#98989D]">
              Planea lo que estimas pagar y págalo en 1 clic desde Movimientos
            </p>
          </div>

          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] w-full sm:w-fit shrink-0">
            {[
              { id: 1 as QuincenaFilter, label: '1ª Q' },
              { id: 2 as QuincenaFilter, label: '2ª Q' },
              { id: 'all' as QuincenaFilter, label: 'Mes' },
            ].map((opt) => (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => onChangeQuincena(opt.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                  selectedQuincena === opt.id
                    ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Clean Apple Bento KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="mf-tile p-3.5 sm:p-4 col-span-2 sm:col-span-1 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                {summary.totalPlanned > 0 ? 'Presupuesto total' : 'Tope global ref.'}
              </p>
              <p className="text-xl sm:text-2xl font-bold font-mono text-[#1D1D1F] dark:text-[#F5F5F7] mt-1 truncate">
                {formatCurrency(headlineBudget, currency)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGlobalInput(globalBudgetMonthly > 0 ? String(Math.round(globalBudgetMonthly)) : '');
                setEditingGlobal((prev) => !prev);
              }}
              aria-label="Editar presupuesto mensual global"
              title="Editar tope mensual global"
              className="p-2 rounded-full bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">Ejecutado</p>
            <p className="text-lg sm:text-2xl font-bold font-mono text-[#1D1D1F] dark:text-[#F5F5F7] mt-1 truncate">
              {formatCurrency(summary.totalSpent, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {Math.round(headlinePct)}% del tope
            </p>
          </div>

          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              {headlineRemaining < 0 ? 'Excedido' : 'Disponible'}
            </p>
            <p
              className={`text-lg sm:text-2xl font-bold font-mono mt-1 truncate ${
                headlineRemaining < 0
                  ? 'text-[#D93025] dark:text-[#FF453A]'
                  : 'text-[#137333] dark:text-[#30D158]'
              }`}
            >
              {headlineRemaining < 0
                ? `−${formatCurrency(Math.abs(headlineRemaining), currency)}`
                : formatCurrency(headlineRemaining, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {headlineBudget > 0 ? `${Math.round(Math.max(0, 100 - headlinePct))}% libre` : 'Sin tope'}
            </p>
          </div>

          <div className="mf-tile p-3.5 sm:p-4 col-span-2 sm:col-span-1">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              Por pagar estimado
            </p>
            <p className="text-lg sm:text-2xl font-bold font-mono text-[#0071E3] dark:text-[#64B5FF] mt-1 truncate">
              {formatCurrency(plannedTotals.pending, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {plannedPendingEvents.length} {plannedPendingEvents.length === 1 ? 'pendiente' : 'pendientes'}
            </p>
          </div>
        </div>

        {editingGlobal && (
          <form
            onSubmit={handleSaveGlobal}
            className="mf-tile p-3 flex flex-col sm:flex-row gap-2"
          >
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={globalInput}
              onChange={(e) => setGlobalInput(e.target.value)}
              placeholder="Ej. 4000000"
              aria-label="Presupuesto mensual global"
              className="flex-1 px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
            />
            <button
              type="submit"
              disabled={savingGlobal}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full disabled:opacity-60 whitespace-nowrap"
            >
              {savingGlobal ? 'Guardando...' : 'Guardar tope global'}
            </button>
            <button
              type="button"
              onClick={() => setEditingGlobal(false)}
              className="px-3.5 py-2 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-full"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* Progress Track + Action Pills */}
        <div className="space-y-3">
          <div className="w-full h-2.5 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isGlobalOver
                  ? 'bg-[#FF3B30]'
                  : isGlobalWarn
                    ? 'bg-[#FF9500]'
                    : 'bg-[#34C759]'
              }`}
              style={{ width: `${progressBarPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-[#FCE8E6] dark:bg-[#FF453A]/18 text-[#D93025] dark:text-[#FF453A] font-semibold">
                {summary.overrunCategories.length} pasadas
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#FEF3C7] dark:bg-[#FF9F0A]/18 text-[#B45309] dark:text-[#FF9F0A] font-semibold">
                {summary.warningCategories.length} en alerta
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={autoBusy}
                onClick={() => void handleAutoSuggest()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-[#F5F5F7] dark:bg-[#2C2C2E] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] rounded-full disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                {autoBusy ? 'Calculando...' : 'Auto-sugerir (3 meses)'}
              </button>
              <button
                type="button"
                onClick={() => setNewCatOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-[#F5F5F7] dark:bg-[#2C2C2E] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] rounded-full whitespace-nowrap transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva categoría
              </button>
              <button
                type="button"
                onClick={() => openNewPlanned()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-full shadow-xs whitespace-nowrap transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                Gasto estimado
              </button>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="px-4 py-3 text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-3 text-xs font-semibold text-[#137333] dark:text-[#30D158] bg-[#E6F4EA] dark:bg-[#30D158]/15 border border-[#34C759]/25 rounded-2xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold hover:underline shrink-0">
            Cerrar
          </button>
        </div>
      )}

      {/* NEW SECTION: Gastos presupuestados (lo que estimo pagar) */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-black/[0.05] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.02em]">
                Gastos presupuestados
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11px] font-semibold">
                {plannedEvents.length} {plannedEvents.length === 1 ? 'ítem' : 'ítems'}
              </span>
            </div>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              Agrega energía, agua, tarjetas o gastos del mes. En Movimientos podrás marcarlos pagados en 1 clic sin volver a llenarlos.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onNavigate && plannedPendingEvents.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('movimientos')}
                className="px-3 py-1.5 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/15 hover:bg-[#D6E8FF] dark:hover:bg-[#0A84FF]/25 rounded-full whitespace-nowrap transition-colors"
              >
                Ir a pagar en Movs ›
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewPlanned()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar
            </button>
          </div>
        </div>

        {/* Quick-add suggestion chips when user has fewer than 3 items */}
        {fixedExpenses.length < 3 && !plannedFormOpen && (
          <div className="px-4 sm:px-6 py-3 bg-[#F5F5F7]/70 dark:bg-white/[0.03] border-b border-black/[0.04] dark:border-white/[0.06] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mr-1">
              Rápidos:
            </span>
            {PLANNED_QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => openNewPlanned(chip)}
                className="px-3 py-1 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] hover:border-[#0071E3]/40 hover:text-[#0071E3] dark:hover:text-[#64B5FF] rounded-full transition-colors"
              >
                + {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Inline Planned Expense Create / Edit Form */}
        {plannedFormOpen && (
          <form
            onSubmit={handleSavePlanned}
            className="p-4 sm:p-5 bg-[#F5F5F7] dark:bg-[#2C2C2E]/60 border-b border-black/[0.06] dark:border-white/[0.08] space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {editingPlannedId ? 'Editar gasto estimado' : 'Nuevo gasto estimado'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setPlannedFormOpen(false);
                  setEditingPlannedId(null);
                  setPError(null);
                }}
                className="p-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pError && (
              <p className="text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 px-3 py-2 rounded-xl">
                {pError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Nombre
                </label>
                <input
                  type="text"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Ej. Energía, Agua, Internet, Tarjeta"
                  maxLength={80}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Valor estimado ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={pAmount}
                  onChange={(e) => setPAmount(e.target.value)}
                  placeholder="Ej. 180000"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Categoría
                </label>
                <select
                  value={pCategoryId}
                  onChange={(e) => setPCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                >
                  {expenseCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Quincena
                </label>
                <select
                  value={String(pQuincena)}
                  onChange={(e) => {
                    const v = e.target.value;
                    handleChangePQuincena(v === 'both' ? 'both' : v === '2' ? 2 : 1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                >
                  <option value="1">1ª Quincena</option>
                  <option value="2">2ª Quincena</option>
                  <option value="both">Ambas quincenas</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Frecuencia
                </label>
                <select
                  value={pFrequency}
                  onChange={(e) => {
                    const nextF = e.target.value as FixedExpenseFrequency;
                    setPFrequency(nextF);
                    if (nextF === 'quincenal') setPQuincena('both');
                    else if (pQuincena === 'both') setPQuincena(1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                >
                  {FIXED_FREQUENCY_OPTIONS.filter((o) => o.value !== 'semanal').map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'unico'
                        ? `Solo ${formatMonthLabel(selectedMonth)}`
                        : opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Día estimado de pago
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={pDueDay}
                  onChange={(e) => setPDueDay(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Medio de pago
                </label>
                <select
                  value={pMethod}
                  onChange={(e) => setPMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPlannedFormOpen(false);
                  setEditingPlannedId(null);
                  setPError(null);
                }}
                className="px-4 py-1.5 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-full"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full shadow-xs"
              >
                <Check className="w-3.5 h-3.5" />
                {editingPlannedId ? 'Guardar cambios' : 'Agregar al presupuesto'}
              </button>
            </div>
          </form>
        )}

        {/* List of Planned Expenses + Linked Debt Installments */}
        <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
          {plannedEvents.length === 0 ? (
            <div className="px-4 py-8 text-center space-y-2">
              <CalendarClock className="w-7 h-7 text-[#AEAEB2] mx-auto" />
              <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Aún no tienes gastos presupuestados en {periodLabel}
              </p>
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                Usa los botones rápidos de arriba o pulsa «Agregar» para cargar energía, agua, internet o tarjeta.
              </p>
            </div>
          ) : (
            plannedEvents.map((ev) => {
              const visual = getCategoryVisual(ev.categoryName, 'gasto');
              const Icon = ev.sourceType === 'deuda' ? CreditCard : visual.icon;
              const isConfirmDel = ev.fixedItem && confirmDeletePlannedId === ev.fixedItem.id;
              const isPaying = payingEventId === ev.id;
              const hasDiff =
                ev.paid &&
                typeof ev.paidActualAmount === 'number' &&
                Math.abs(ev.paidActualAmount - ev.amount) >= 1;
              const diff = hasDiff ? (ev.paidActualAmount as number) - ev.amount : 0;

              return (
                <div
                  key={ev.id}
                  className="px-4 sm:px-6 py-3.5 hover:bg-[#F5F5F7]/60 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-10 h-10 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                    >
                      <Icon className="w-4.5 h-4.5" />
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {ev.name}
                        </span>
                        {ev.sourceType === 'deuda' && (
                          <span className="px-2 py-0.5 text-[10.5px] font-semibold rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF]">
                            Cuota deuda
                          </span>
                        )}
                        {ev.fixedItem?.frequency === 'unico' && (
                          <span className="px-2 py-0.5 text-[10.5px] font-semibold rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300">
                            Solo este mes
                          </span>
                        )}
                        {ev.paid && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold rounded-full bg-[#E6F4EA] dark:bg-[#30D158]/18 text-[#137333] dark:text-[#30D158]">
                            <Check className="w-3 h-3" />
                            Pagado
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D] mt-0.5 truncate">
                        {ev.quincena === 1 ? '1ª Q' : '2ª Q'} · Día {ev.dueDay}
                        {ev.fixedItem ? ` · ${getFrequencyLabel(ev.fixedItem.frequency)}` : ''}
                        {' · '}
                        {ev.categoryName}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {formatCurrency(ev.paid ? ev.paidActualAmount ?? ev.amount : ev.amount, currency)}
                        </p>
                        {hasDiff && (
                          <p
                            className={`text-[10.5px] font-mono font-semibold ${
                              diff > 0
                                ? 'text-[#D93025] dark:text-[#FF453A]'
                                : 'text-[#137333] dark:text-[#30D158]'
                            }`}
                          >
                            {diff > 0 ? '+' : '−'}
                            {formatCurrency(Math.abs(diff), currency)} vs. est.
                          </p>
                        )}
                      </div>

                      {!ev.paid && (
                        <button
                          type="button"
                          disabled={isPaying}
                          onClick={() => void handlePayPlanned(ev)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] disabled:opacity-60 rounded-full whitespace-nowrap transition-all"
                        >
                          {isPaying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Pagar'}
                        </button>
                      )}

                      {ev.fixedItem ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditPlanned(ev.fixedItem!)}
                            aria-label={`Editar ${ev.name}`}
                            className="p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeletePlannedId((curr) =>
                                curr === ev.fixedItem!.id ? null : ev.fixedItem!.id
                              )
                            }
                            aria-label={`Eliminar ${ev.name}`}
                            className="p-1.5 rounded-full text-[#86868B] hover:text-[#D93025] dark:hover:text-[#FF453A] hover:bg-[#FCE8E6]/70 dark:hover:bg-[#FF453A]/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        onNavigate && (
                          <button
                            type="button"
                            onClick={() => onNavigate('deudas')}
                            className="text-[11px] font-semibold text-[#0071E3] dark:text-[#64B5FF] hover:underline px-1.5"
                          >
                            Editar
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {isConfirmDel && ev.fixedItem && (
                    <div className="mt-2.5 ml-0 sm:ml-13 px-3.5 py-2.5 rounded-2xl bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#D93025] dark:text-[#FF453A]">
                        ¿Eliminar «{ev.name}» de tu presupuesto de gastos?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePlannedId(null)}
                          className="px-3 py-1 font-semibold text-[#6E6E73] dark:text-[#D1D1D6] hover:bg-white/60 dark:hover:bg-white/10 rounded-full"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePlanned(ev.fixedItem!.id)}
                          className="px-3 py-1 font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full"
                        >
                          Eliminar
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

      {/* Inline New Category Form */}
      {newCatOpen && (
        <form onSubmit={handleCreateCategory} className="mf-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Crear categoría de gasto
            </h3>
            <button
              type="button"
              onClick={() => setNewCatOpen(false)}
              className="p-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white rounded-full"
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
              className="px-3.5 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.1] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
            />
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={newCatMonthly}
              onChange={(e) => setNewCatMonthly(e.target.value)}
              placeholder={`Tope mensual (${currency})`}
              className="px-3.5 py-2 text-sm font-mono bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.1] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
            />
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 flex-wrap flex-1">
                {CATEGORY_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    aria-label={`Color ${sw.name}`}
                    onClick={() => setNewCatColor(sw.hex)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      newCatColor === sw.hex
                        ? 'border-[#1D1D1F] dark:border-white scale-110'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={savingNewCat}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full disabled:opacity-60 whitespace-nowrap"
              >
                {savingNewCat ? 'Creando...' : 'Crear'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* UPGRADED SECTION: Presupuesto por categoría (Edit Name + Color + Topes + Delete) */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-black/[0.05] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.02em]">
              Presupuesto por categoría
            </h3>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              Edita el nombre, color y tope quincenal o elimina las categorías que no uses
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D]">
            <Target className="w-3.5 h-3.5 text-[#34C759]" />
            {summary.rows.length} categorías
          </span>
        </div>

        <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
          {summary.rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#6E6E73] dark:text-[#98989D]">
              Crea tu primera categoría de gasto para armar tu presupuesto de gastos.
            </div>
          ) : (
            summary.rows.map((row) => {
              const visual = getCategoryVisual(row.name, 'gasto');
              const Icon = visual.icon;
              const isEditing = editingRowId === row.categoryId;
              const isConfirmDelete = confirmDeleteCatId === row.categoryId;
              const isDeleting = deletingCatId === row.categoryId;
              const barPct = Math.min(100, Math.max(0, row.pct));
              const barColorClass =
                row.status === 'exceeded'
                  ? 'bg-[#FF3B30]'
                  : row.status === 'warning'
                    ? 'bg-[#FF9500]'
                    : row.status === 'ok'
                      ? 'bg-[#34C759]'
                      : 'bg-[#D1D1D6] dark:bg-[#48484A]';

              return (
                <div
                  key={row.categoryId}
                  className="px-4 sm:px-6 py-3.5 hover:bg-[#F5F5F7]/50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-10 h-10 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                    >
                      <Icon className="w-4.5 h-4.5" />
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.color || '#0071E3' }}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {row.name}
                          </span>
                          {row.planned > 0 && (
                            <span className="hidden sm:inline-block px-2 py-0.5 text-[10.5px] font-semibold rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
                              {row.isCustom ? 'Q1/Q2 propio' : '50/50'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-xs font-mono font-bold tabular-nums mr-1 ${
                              row.status === 'exceeded'
                                ? 'text-[#D93025] dark:text-[#FF453A]'
                                : row.status === 'warning'
                                  ? 'text-[#B45309] dark:text-[#FF9F0A]'
                                  : row.status === 'ok'
                                    ? 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                                    : 'text-[#86868B]'
                            }`}
                          >
                            {row.planned > 0 ? `${Math.round(row.pct)}%` : 'Sin tope'}
                          </span>
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingRowId(null) : openEditRow(row))}
                            aria-label={`Editar categoría y presupuesto de ${row.name}`}
                            className="p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRowId(null);
                              setConfirmDeleteCatId((curr) =>
                                curr === row.categoryId ? null : row.categoryId
                              );
                            }}
                            aria-label={`Eliminar categoría ${row.name}`}
                            className="p-1.5 rounded-full text-[#86868B] hover:text-[#D93025] dark:hover:text-[#FF453A] hover:bg-[#FCE8E6]/70 dark:hover:bg-[#FF453A]/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D] mt-0.5 font-mono tabular-nums">
                        <span>
                          {formatCurrency(row.spent, currency)} /{' '}
                          {row.planned > 0 ? formatCurrency(row.planned, currency) : '—'}
                        </span>
                        {row.planned > 0 && (
                          <span
                            className={
                              row.remaining < 0
                                ? 'text-[#D93025] dark:text-[#FF453A] font-semibold'
                                : 'text-[#137333] dark:text-[#30D158] font-semibold'
                            }
                          >
                            {row.remaining < 0
                              ? `Pasado ${formatCurrency(Math.abs(row.remaining), currency)}`
                              : `Quedan ${formatCurrency(row.remaining, currency)}`}
                          </span>
                        )}
                      </div>

                      <div className="mt-2 w-full h-2 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                          style={{ width: `${row.planned > 0 ? barPct : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Inline Delete Confirmation */}
                  {isConfirmDelete && (
                    <div className="mt-3 ml-0 sm:ml-13 px-3.5 py-2.5 rounded-2xl bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#D93025] dark:text-[#FF453A]">
                        ¿Eliminar «{row.name}»? Tus movimientos ya registrados se conservarán.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(null)}
                          className="px-3 py-1 font-semibold text-[#6E6E73] dark:text-[#D1D1D6] hover:bg-white/60 dark:hover:bg-white/10 rounded-full"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleDeleteCategory(row)}
                          className="px-3.5 py-1 font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] disabled:opacity-60 rounded-full"
                        >
                          {isDeleting ? 'Eliminando...' : 'Eliminar'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Edit Panel (Name + Color + 50/50 or Q1/Q2) */}
                  {isEditing && (
                    <div className="mt-3 ml-0 sm:ml-13 p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#2C2C2E]/70 border border-black/[0.06] dark:border-white/[0.1] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Nombre de la categoría
                          </label>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            maxLength={VALIDATION_LIMITS.CATEGORY_NAME_MAX}
                            placeholder="Ej. Servicios públicos"
                            className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Color identificador
                          </label>
                          <div className="flex items-center gap-2 flex-wrap py-1.5">
                            {CATEGORY_COLOR_SWATCHES.map((sw) => (
                              <button
                                key={sw.hex}
                                type="button"
                                aria-label={`Color ${sw.name}`}
                                onClick={() => setEditColor(sw.hex)}
                                className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                  editColor === sw.hex
                                    ? 'border-[#1D1D1F] dark:border-white scale-110'
                                    : 'border-transparent opacity-80 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: sw.hex }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={splitEvenly}
                          onChange={(e) => setSplitEvenly(e.target.checked)}
                          className="rounded border-slate-300 text-[#0071E3] focus:ring-[#0071E3]"
                        />
                        Dividir presupuesto mensual 50/50 entre 1ª Q y 2ª Q
                      </label>

                      {splitEvenly ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex-1">
                            <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Tope mensual total ({currency})
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editMonthly}
                              onChange={(e) => setEditMonthly(e.target.value)}
                              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
                              placeholder="0"
                            />
                          </div>
                          <p className="text-xs text-[#6E6E73] dark:text-[#98989D] sm:pt-4 font-mono tabular-nums">
                            {formatCurrency((Number(editMonthly.replace(',', '.')) || 0) / 2, currency)} por quincena
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Tope 1ª Q (15–16)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editQ1}
                              onChange={(e) => setEditQ1(e.target.value)}
                              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Tope 2ª Q (30–1)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={editQ2}
                              onChange={(e) => setEditQ2(e.target.value)}
                              className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingRowId(null)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-full"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={savingRow}
                          onClick={() => void handleSaveRow(row)}
                          className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingRow ? 'Guardando...' : 'Guardar cambios'}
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
