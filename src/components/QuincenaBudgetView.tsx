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
    updateFixedExpenses,
    updateDebts,
  } = useFinance();

  // Planned expense form state
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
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

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'gasto'),
    [categories]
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

  const paidPlannedCount = plannedEvents.length - plannedPendingEvents.length;
  const paidProgressPct =
    plannedTotals.estimated > 0
      ? Math.min(100, Math.max(0, (plannedTotals.paid / plannedTotals.estimated) * 100))
      : 0;
  const visiblePlannedEvents = useMemo(() => {
    if (statusFilter === 'pending') return plannedEvents.filter((ev) => !ev.paid);
    if (statusFilter === 'paid') return plannedEvents.filter((ev) => ev.paid);
    return plannedEvents;
  }, [plannedEvents, statusFilter]);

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

        {/* Minimalist Apple 3-KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              Total estimado
            </p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#1D1D1F] dark:text-[#F5F5F7] mt-1 truncate">
              {formatCurrency(plannedTotals.estimated, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {plannedEvents.length} {plannedEvents.length === 1 ? 'pago planeado' : 'pagos planeados'}
            </p>
          </div>

          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">Pagado</p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#137333] dark:text-[#30D158] mt-1 truncate">
              {formatCurrency(plannedTotals.paid, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {paidPlannedCount} {paidPlannedCount === 1 ? 'pagado' : 'pagados'} ({Math.round(paidProgressPct)}%)
            </p>
          </div>

          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              Por pagar
            </p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#0071E3] dark:text-[#64B5FF] mt-1 truncate">
              {formatCurrency(plannedTotals.pending, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {plannedPendingEvents.length} {plannedPendingEvents.length === 1 ? 'pendiente' : 'pendientes'}
            </p>
          </div>
        </div>

        {/* Progress Track + Action Pills */}
        <div className="space-y-3">
          <div className="w-full h-2.5 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                plannedEvents.length > 0 && paidProgressPct >= 100
                  ? 'bg-[#34C759]'
                  : 'bg-[#0071E3] dark:bg-[#0A84FF]'
              }`}
              style={{ width: `${paidProgressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                plannedEvents.length > 0 && plannedPendingEvents.length === 0
                  ? 'bg-[#E6F4EA] dark:bg-[#30D158]/18 text-[#137333] dark:text-[#30D158]'
                  : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D]'
              }`}
            >
              {plannedEvents.length > 0 && plannedPendingEvents.length === 0
                ? 'Todo al día'
                : `${paidPlannedCount} de ${plannedEvents.length} pagados`}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && plannedPendingEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('movimientos')}
                  className="px-3.5 py-2 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/15 hover:bg-[#D6E8FF] dark:hover:bg-[#0A84FF]/25 rounded-full whitespace-nowrap transition-colors"
                >
                  Ir a pagar en Movimientos ›
                </button>
              )}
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

        {/* Compact Status Filter Pills */}
        {plannedEvents.length > 0 && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-black/[0.05] dark:border-white/[0.08] flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all' as const, label: `Todos (${plannedEvents.length})` },
                { id: 'pending' as const, label: `Pendientes (${plannedPendingEvents.length})` },
                { id: 'paid' as const, label: `Pagados (${paidPlannedCount})` },
              ]
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap shrink-0 ${
                  statusFilter === pill.id
                    ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                    : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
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
          ) : visiblePlannedEvents.length === 0 ? (
            <div className="px-4 py-8 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {statusFilter === 'pending'
                  ? 'No tienes pagos pendientes en este filtro'
                  : 'Aún no hay pagos marcados como pagados en este período'}
              </p>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] hover:underline"
              >
                Ver todos ({plannedEvents.length})
              </button>
            </div>
          ) : (
            visiblePlannedEvents.map((ev) => {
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

    </div>
  );
}
