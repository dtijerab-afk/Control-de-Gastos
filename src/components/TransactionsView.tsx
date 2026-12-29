import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  Download,
  FileUp,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { computeMonthlyBudgetAlerts, type BudgetAlertItem } from '../lib/budgetAlerts';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  exportTransactionsToCsv,
  formatCurrency,
  formatMonthLabel,
  formatShortDate,
  getPaymentMethodLabel,
  getQuincenaRangeLabel,
  getTodayDateStr,
  mapDateToTargetQuincena,
} from '../lib/financeUtils';
import {
  computePaymentCalendar,
  isConfirmedPaidEvent,
  type PaymentCalendarEvent,
} from '../lib/paymentCalendar';
import { payDebtEvent, payFixedExpenseEvent } from '../lib/plannedPayments';
import { createTransaction, deleteTransaction } from '../services/financeService';
import {
  PAYMENT_METHODS,
  type NavSection,
  type PaymentMethod,
  type QuincenaFilter,
  type QuincenaNumber,
  type Transaction,
  type TransactionType,
} from '../types/finance';

interface TransactionsViewProps {
  selectedMonth: string;
  selectedQuincena: QuincenaFilter;
  alertThresholdPct?: number;
  onChangeQuincena: (q: QuincenaFilter) => void;
  onOpenNewTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onBudgetAlertTriggered?: (alerts: BudgetAlertItem[]) => void;
  onNavigate?: (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => void;
}

export function TransactionsView({
  selectedMonth,
  selectedQuincena,
  alertThresholdPct = 80,
  onChangeQuincena,
  onOpenNewTransaction,
  onEditTransaction,
  onBudgetAlertTriggered,
  onNavigate,
}: TransactionsViewProps) {
  const {
    user,
    profile,
    transactions,
    categories,
    fixedExpenses,
    debts,
    currency,
    loadingData,
    updateFixedExpenses,
    updateDebts,
  } = useFinance();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedActionId, setExpandedActionId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 1-click payment tray state
  const [trayTab, setTrayTab] = useState<'pending' | 'paid'>('pending');
  const [collapsedQuincenas, setCollapsedQuincenas] = useState<Record<number, boolean>>({});
  const [payingEventId, setPayingEventId] = useState<string | null>(null);
  const [adjustingEventId, setAdjustingEventId] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustMethod, setAdjustMethod] = useState<PaymentMethod>('transferencia');

  const todayStr = getTodayDateStr();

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

  const quincenasToShow: readonly QuincenaNumber[] =
    selectedQuincena === 'all' ? [1, 2] : [selectedQuincena];

  const quincenaTrayBlocks = useMemo(() => {
    const sortPending = (a: PaymentCalendarEvent, b: PaymentCalendarEvent) => {
      const aOver = a.status === 'overdue';
      const bOver = b.status === 'overdue';
      if (aOver !== bOver) return aOver ? -1 : 1;
      if (aOver && bOver && a.daysUntilDue !== b.daysUntilDue) {
        return a.daysUntilDue - b.daysUntilDue;
      }
      if (a.dueDay !== b.dueDay) return a.dueDay - b.dueDay;
      return b.amount - a.amount;
    };

    return quincenasToShow.map((q) => {
      const pending = calendar.events
        .filter((e) => !e.paid && e.quincena === q)
        .sort(sortPending);
      const paid = calendar.events
        .filter((e) => e.quincena === q && isConfirmedPaidEvent(e, selectedMonth, todayStr))
        .sort((a, b) => a.dueDay - b.dueDay);
      const pendingSum = Math.round(pending.reduce((acc, ev) => acc + ev.amount, 0) * 100) / 100;
      const paidSum =
        Math.round(paid.reduce((acc, ev) => acc + (ev.paidActualAmount ?? ev.amount), 0) * 100) /
        100;

      return {
        q,
        pending,
        paid,
        pendingSum,
        paidSum,
      };
    });
  }, [quincenasToShow, calendar.events, selectedMonth, todayStr]);

  const pendingCount = useMemo(
    () => quincenaTrayBlocks.reduce((acc, blk) => acc + blk.pending.length, 0),
    [quincenaTrayBlocks]
  );

  const pendingTotal = useMemo(
    () =>
      Math.round(quincenaTrayBlocks.reduce((acc, blk) => acc + blk.pendingSum, 0) * 100) / 100,
    [quincenaTrayBlocks]
  );

  const paidVisibleEvents = useMemo(
    () => quincenaTrayBlocks.flatMap((blk) => blk.paid),
    [quincenaTrayBlocks]
  );

  const paidTotal = useMemo(
    () =>
      Math.round(quincenaTrayBlocks.reduce((acc, blk) => acc + blk.paidSum, 0) * 100) / 100,
    [quincenaTrayBlocks]
  );

  const periodTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      if (tx.monthKey !== selectedMonth) continue;
      if (selectedQuincena !== 'all' && tx.quincena !== selectedQuincena) continue;
      if (tx.type === 'ingreso') income += tx.amount;
      else expense += tx.amount;
    }
    return { income, expense, net: income - expense };
  }, [transactions, selectedMonth, selectedQuincena]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (tx.monthKey !== selectedMonth) return false;
      if (selectedQuincena !== 'all' && tx.quincena !== selectedQuincena) return false;
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false;
      if (q) {
        const haystack = `${tx.description} ${tx.categoryName} ${tx.notes}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, selectedMonth, selectedQuincena, typeFilter, categoryFilter, search]);

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.color);
    }
    return map;
  }, [categories]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'ingreso') income += tx.amount;
      else expense += tx.amount;
    }
    return { income, expense, net: income - expense };
  }, [filtered]);

  const handleQuickPayEvent = async (
    ev: PaymentCalendarEvent,
    customAmount?: number,
    customMethod?: PaymentMethod
  ) => {
    if (!user) return;
    setError(null);
    setFeedback(null);
    const amountToPay = customAmount ?? ev.amount;
    const methodToUse: PaymentMethod =
      customMethod ?? ev.fixedItem?.paymentMethod ?? 'transferencia';

    setPayingEventId(ev.id);
    try {
      let createdTx: Transaction | undefined;
      let paidAmt = amountToPay;

      if (ev.fixedItem) {
        const res = await payFixedExpenseEvent({
          uid: user.uid,
          item: ev.fixedItem,
          selectedMonth,
          quincena: ev.quincena,
          actualAmount: amountToPay,
          paymentMethod: methodToUse,
          categories,
          updateFixedExpenses,
        });
        createdTx = res.transaction;
        paidAmt = res.amount;
      } else if (ev.debtItem) {
        const res = await payDebtEvent({
          uid: user.uid,
          debt: ev.debtItem,
          selectedMonth,
          quincena: ev.quincena,
          actualAmount: amountToPay,
          paymentMethod: methodToUse,
          categories,
          updateDebts,
        });
        createdTx = res.transaction;
        paidAmt = res.amount;
      }

      if (createdTx && onBudgetAlertTriggered) {
        const alerts = computeMonthlyBudgetAlerts({
          monthKey: selectedMonth,
          transactions: [...transactions, createdTx],
          categories,
          globalBudget: profile?.monthlyBudget ?? 0,
          thresholdPct: alertThresholdPct,
        });
        if (alerts.length > 0) {
          onBudgetAlertTriggered(alerts);
        }
      }

      setAdjustingEventId(null);
      setFeedback(`Pagado: ${ev.name} (${formatCurrency(paidAmt, currency)}) registrado en Movimientos.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago.');
    } finally {
      setPayingEventId(null);
    }
  };

  const handleOpenAdjust = (ev: PaymentCalendarEvent) => {
    if (adjustingEventId === ev.id) {
      setAdjustingEventId(null);
      return;
    }
    setError(null);
    setAdjustingEventId(ev.id);
    setAdjustAmount(String(Math.round(ev.amount)));
    setAdjustMethod(ev.fixedItem?.paymentMethod ?? 'transferencia');
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setBusyId(id);
    setFeedback(null);
    try {
      await deleteTransaction(user.uid, id);
      setConfirmDeleteId(null);
      setExpandedActionId((curr) => (curr === id ? null : curr));
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicateOtherQuincena = async (tx: Transaction) => {
    if (!user) return;
    const existsCat = categories.some((c) => c.id === tx.categoryId);
    if (!existsCat) {
      setFeedback('La categoría original ya no existe; edita el movimiento para reasignarla.');
      return;
    }
    const targetQ: QuincenaNumber = tx.quincena === 1 ? 2 : 1;
    const targetDate = mapDateToTargetQuincena(tx.date, tx.monthKey, targetQ);

    setBusyId(tx.id);
    setFeedback(null);
    try {
      await createTransaction(user.uid, {
        type: tx.type,
        amount: tx.amount,
        description: tx.description,
        categoryId: tx.categoryId,
        categoryName: tx.categoryName,
        date: targetDate,
        quincena: targetQ,
        paymentMethod: tx.paymentMethod,
        notes: tx.notes,
      });
      setExpandedActionId(null);
      setFeedback(
        `Se duplicó "${tx.description}" en la ${targetQ === 1 ? '1ª' : '2ª'} Quincena.`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = () => {
    const suffix =
      selectedQuincena === 'all' ? selectedMonth : `${selectedMonth}_Q${selectedQuincena}`;
    exportTransactionsToCsv(filtered, currency, `quincena_${suffix}`);
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* 0. Top Quincena Switcher Bar + Live Summary */}
      <section className="mf-card px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.02em] leading-tight">
            Movimientos · {formatMonthLabel(selectedMonth)}
            {selectedQuincena !== 'all' ? ` · ${selectedQuincena}ª Quincena` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] font-medium text-[#6E6E73] dark:text-[#98989D]">
            <span>
              Ingresos:{' '}
              <strong className="font-mono font-semibold text-[#137333] dark:text-[#30D158] tabular-nums">
                +{formatCurrency(periodTotals.income, currency)}
              </strong>
            </span>
            <span>
              Gastos:{' '}
              <strong className="font-mono font-semibold text-[#D93025] dark:text-[#FF453A] tabular-nums">
                −{formatCurrency(periodTotals.expense, currency)}
              </strong>
            </span>
            <span>
              Disponible:{' '}
              <strong
                className={`font-mono font-bold tabular-nums ${
                  periodTotals.net >= 0
                    ? 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                    : 'text-[#D93025] dark:text-[#FF453A]'
                }`}
              >
                {periodTotals.net >= 0 ? '+' : '−'}
                {formatCurrency(Math.abs(periodTotals.net), currency)}
              </strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] w-full sm:w-fit shrink-0">
          <button
            type="button"
            onClick={() => onChangeQuincena('all')}
            className={`px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap text-center ${
              selectedQuincena === 'all'
                ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            Mes
          </button>
          <button
            type="button"
            onClick={() => onChangeQuincena(1)}
            className={`px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap text-center ${
              selectedQuincena === 1
                ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            1ª Quincena
          </button>
          <button
            type="button"
            onClick={() => onChangeQuincena(2)}
            className={`px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap text-center ${
              selectedQuincena === 2
                ? 'bg-[#5856D6] dark:bg-[#5E5CE6] text-white shadow-xs'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            2ª Quincena
          </button>
        </div>
      </section>

      {/* 1. Pagos listos desde Presupuesto (TWO QUINCENA BLOCKS) */}
      {(() => {
        const renderPendingRow = (ev: PaymentCalendarEvent) => {
          const visual = getCategoryVisual(ev.categoryName, 'gasto');
          const Icon = ev.sourceType === 'deuda' ? CreditCard : visual.icon;
          const isPaying = payingEventId === ev.id;
          const isAdjusting = adjustingEventId === ev.id;

          return (
            <li key={ev.id} className="px-3.5 sm:px-4 py-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <span
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-4 h-4" />
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] sm:text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {ev.name}
                    </span>
                    {ev.status === 'overdue' && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#FCE8E6] dark:bg-[#FF453A]/20 text-[#D93025] dark:text-[#FF453A]">
                        No pagado · Vencido
                      </span>
                    )}
                    {ev.status === 'due_soon' && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#FEF3C7] dark:bg-[#FF9F0A]/20 text-[#B45309] dark:text-[#FF9F0A]">
                        Vence pronto
                      </span>
                    )}
                    {ev.sourceType === 'deuda' && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#5856D6]/12 dark:bg-[#5E5CE6]/22 text-[#5856D6] dark:text-[#9B99FF]">
                        Cuota deuda
                      </span>
                    )}
                    {ev.isAutomatic && ev.sourceType !== 'deuda' && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 dark:bg-white/10 text-[#6E6E73] dark:text-[#D1D1D6]">
                        Automático
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate mt-0.5">
                    Día {ev.dueDay} · {ev.budgetGroup}
                    {ev.cutoffDay ? ` · Corte día ${ev.cutoffDay}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[13px] sm:text-sm font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums hidden min-[390px]:inline">
                    {formatCurrency(ev.amount, currency)}
                  </span>
                  <button
                    type="button"
                    disabled={isPaying}
                    onClick={() => void handleQuickPayEvent(ev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] disabled:opacity-60 rounded-full shadow-xs transition-all whitespace-nowrap"
                  >
                    {isPaying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Pagar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAdjust(ev)}
                    title="Ajustar valor real o medio de pago"
                    aria-label={`Ajustar valor real de ${ev.name}`}
                    className={`p-1.5 rounded-full transition-colors ${
                      isAdjusting
                        ? 'bg-[#E8F2FF] dark:bg-[#0A84FF]/20 text-[#0071E3] dark:text-[#64B5FF]'
                        : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E]'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Mobile small-screen amount hint if hidden above */}
              <p className="min-[390px]:hidden text-xs font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-1 pl-10.5">
                Estimado: {formatCurrency(ev.amount, currency)}
              </p>

              {/* 1-row Inline Adjust Actual Amount & Method */}
              {isAdjusting && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(adjustAmount.replace(',', '.'));
                    if (!Number.isFinite(parsed) || parsed <= 0) {
                      setError('Ingresa un valor real mayor que cero.');
                      return;
                    }
                    void handleQuickPayEvent(ev, parsed, adjustMethod);
                  }}
                  className="mt-2.5 ml-0 sm:ml-11 p-2.5 rounded-2xl bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.1] flex flex-wrap items-center gap-2"
                >
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    aria-label={`Valor real pagado de ${ev.name}`}
                    className="w-36 flex-1 min-w-[120px] px-3 py-1.5 text-sm font-mono bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
                    placeholder="Valor real"
                  />
                  <select
                    value={adjustMethod}
                    onChange={(e) => setAdjustMethod(e.target.value as PaymentMethod)}
                    aria-label="Medio de pago"
                    className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm.value} value={pm.value}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={isPaying}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#34C759] hover:bg-[#2DB84D] disabled:opacity-60 rounded-full whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Confirmar pago
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustingEventId(null)}
                    aria-label="Cancelar ajuste"
                    className="p-1.5 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white rounded-full"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </li>
          );
        };

        const renderPaidRow = (ev: PaymentCalendarEvent) => {
          const visual = getCategoryVisual(ev.categoryName, 'gasto');
          const Icon = ev.sourceType === 'deuda' ? CreditCard : visual.icon;
          const actual = ev.paidActualAmount ?? ev.amount;
          const hasDiff =
            typeof ev.paidActualAmount === 'number' && Math.abs(ev.paidActualAmount - ev.amount) >= 1;
          const diff = hasDiff ? (ev.paidActualAmount as number) - ev.amount : 0;

          return (
            <li key={ev.id} className="px-3.5 sm:px-4 py-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <span
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-4 h-4" />
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] sm:text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {ev.name}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#E6F4EA] dark:bg-[#30D158]/18 text-[#137333] dark:text-[#30D158]">
                      <Check className="w-3 h-3" />
                      Pagado
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate mt-0.5">
                    Día {ev.dueDay} · {ev.budgetGroup}
                    {ev.cutoffDay ? ` · Corte día ${ev.cutoffDay}` : ''}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-[13px] sm:text-sm font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    {formatCurrency(actual, currency)}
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
              </div>
            </li>
          );
        };

        if (calendar.events.length === 0) {
          return (
            <div className="mf-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                <CalendarClock className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
                Carga gastos o deudas en{' '}
                <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">Presupuesto de gastos</strong> para pagarlos aquí en 1 clic.
              </span>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('presupuesto')}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/16 hover:bg-[#D6E8FF] rounded-full whitespace-nowrap transition-colors"
                >
                  Ir a Presupuesto de gastos
                </button>
              )}
            </div>
          );
        }

        const paidSubtitle = `Pagados en ${
          selectedQuincena === 'all' ? formatMonthLabel(selectedMonth) : `${selectedQuincena}ª Quincena`
        }${paidVisibleEvents.length > 0 ? ` · ${formatCurrency(paidTotal, currency)}` : ''}`;

        return (
          <section className="mf-card overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-black/[0.05] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.02em]">
                    Pagos listos desde Presupuesto
                  </h3>
                  {trayTab === 'pending' && pendingCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11px] font-semibold font-mono tabular-nums">
                      {formatCurrency(pendingTotal, currency)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                  {trayTab === 'pending'
                    ? 'Alimentado desde Presupuesto y Deudas. Pulsa «Pagar» para registrar el movimiento real.'
                    : paidSubtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setTrayTab('pending')}
                    className={`px-3 py-1 text-[11.5px] font-semibold rounded-full transition-all whitespace-nowrap ${
                      trayTab === 'pending'
                        ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    Por pagar ({pendingCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrayTab('paid')}
                    className={`px-3 py-1 text-[11.5px] font-semibold rounded-full transition-all whitespace-nowrap ${
                      trayTab === 'paid'
                        ? 'bg-[#34C759] text-white shadow-xs'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    Pagados ({paidVisibleEvents.length})
                  </button>
                </div>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('presupuesto')}
                    className="text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] hover:underline whitespace-nowrap"
                  >
                    Editar presupuesto ›
                  </button>
                )}
              </div>
            </div>

            {trayTab === 'pending' ? (
              <div
                className={
                  selectedQuincena === 'all'
                    ? 'grid grid-cols-1 xl:grid-cols-2 gap-3.5 p-3.5 sm:p-4 items-start bg-[#F5F5F7]/50 dark:bg-white/[0.015]'
                    : 'p-3.5 sm:p-4 bg-[#F5F5F7]/50 dark:bg-white/[0.015]'
                }
              >
                {quincenaTrayBlocks.map(({ q, pending, paid, pendingSum }) => {
                  const isCollapsed = Boolean(collapsedQuincenas[q]);
                  const isQ1 = q === 1;
                  const accentBadgeClass = isQ1
                    ? 'bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF]'
                    : 'bg-[#5856D6]/12 dark:bg-[#5E5CE6]/22 text-[#5856D6] dark:text-[#9B99FF]';
                  const accentTextClass = isQ1
                    ? 'text-[#0071E3] dark:text-[#64B5FF]'
                    : 'text-[#5856D6] dark:text-[#9B99FF]';

                  return (
                    <div
                      key={q}
                      className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedQuincenas((prev) => ({ ...prev, [q]: !prev[q] }))
                        }
                        className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 text-left bg-[#F5F5F7]/70 dark:bg-white/[0.03] hover:bg-[#EBEBF0]/70 dark:hover:bg-white/[0.05] transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ChevronDown
                            className={`w-4 h-4 text-[#86868B] shrink-0 transition-transform ${
                              isCollapsed ? '-rotate-90' : ''
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold ${accentBadgeClass}`}
                              >
                                {q}ª Quincena
                              </span>
                              <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                                {getQuincenaRangeLabel(selectedMonth, q)}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                              {pending.length} por pagar
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-sm sm:text-base font-mono font-bold tabular-nums shrink-0 ${accentTextClass}`}
                        >
                          {formatCurrency(pendingSum, currency)}
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="border-t border-black/[0.05] dark:border-white/[0.07]">
                          {pending.length === 0 ? (
                            paid.length > 0 ? (
                              <div className="px-4 py-3.5 flex items-center gap-2 text-xs font-semibold text-[#137333] dark:text-[#30D158] bg-[#E6F4EA]/60 dark:bg-[#30D158]/10">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>Todos los pagos de esta quincena registrados</span>
                              </div>
                            ) : (
                              <div className="px-4 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                                <span>Sin gastos presupuestados en esta quincena</span>
                                {onNavigate && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigate('presupuesto')}
                                    className={`font-semibold hover:underline whitespace-nowrap ${accentTextClass}`}
                                  >
                                    Ir a Presupuesto ›
                                  </button>
                                )}
                              </div>
                            )
                          ) : (
                            <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                              {pending.map(renderPendingRow)}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : paidVisibleEvents.length === 0 ? (
              <div className="px-4 sm:px-5 py-6 text-center space-y-1">
                <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Aún no hay pagos registrados en este período.
                </p>
                <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                  Los pagos confirmados aparecen aquí y en el historial de movimientos abajo.
                </p>
              </div>
            ) : (
              <div
                className={
                  selectedQuincena === 'all'
                    ? 'grid grid-cols-1 xl:grid-cols-2 gap-3.5 p-3.5 sm:p-4 items-start bg-[#F5F5F7]/50 dark:bg-white/[0.015]'
                    : 'p-3.5 sm:p-4 bg-[#F5F5F7]/50 dark:bg-white/[0.015]'
                }
              >
                {quincenaTrayBlocks.map(({ q, paid, paidSum }) => (
                  <div
                    key={q}
                    className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden shadow-xs"
                  >
                    <div className="px-3.5 sm:px-4 py-2.5 bg-[#E6F4EA]/55 dark:bg-[#30D158]/10 border-b border-black/[0.05] dark:border-white/[0.07] flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#137333] dark:text-[#30D158]">
                        {q}ª Quincena · {paid.length}{' '}
                        {paid.length === 1 ? 'pagado' : 'pagados'}
                      </span>
                      <span className="text-xs font-mono font-bold text-[#137333] dark:text-[#30D158] tabular-nums">
                        {formatCurrency(paidSum, currency)}
                      </span>
                    </div>
                    {paid.length === 0 ? (
                      <p className="px-4 py-4 text-xs text-[#6E6E73] dark:text-[#98989D]">
                        Sin pagos confirmados en esta quincena.
                      </p>
                    ) : (
                      <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                        {paid.map(renderPaidRow)}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {error && (
        <div className="px-4 py-2.5 text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 rounded-2xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="font-bold hover:underline shrink-0">
            Cerrar
          </button>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-2.5 text-[13px] sm:text-xs font-semibold text-[#137333] dark:text-[#30D158] bg-[#E6F4EA] dark:bg-[#30D158]/15 border border-[#34C759]/25 rounded-2xl flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:underline ml-3 shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* 2. Unified Movimientos registrados Card (Header + Filters + Ledger) */}
      <section className="mf-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-black/[0.05] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
              Movimientos registrados · {formatMonthLabel(selectedMonth)}
              {selectedQuincena !== 'all' ? ` · ${selectedQuincena}ª Q` : ''}
            </p>
            <p className="text-[11.5px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {filtered.length} {filtered.length === 1 ? 'movimiento' : 'movimientos'} · Ingresos{' '}
              <span className="font-mono font-semibold text-[#137333] dark:text-[#30D158]">
                +{formatCurrency(totals.income, currency)}
              </span>
              {' · '}Neto{' '}
              <span className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {totals.net >= 0 ? '+' : '−'}
                {formatCurrency(Math.abs(totals.net), currency)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-base sm:text-lg font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] mr-1">
              {formatCurrency(typeFilter === 'ingreso' ? totals.income : totals.expense, currency)}
            </span>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full shadow-xs whitespace-nowrap transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('deudas', { debtsTab: 'statements' })}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/16 hover:bg-[#D6E8FF] dark:hover:bg-[#0A84FF]/25 rounded-full whitespace-nowrap transition-all"
              >
                <FileUp className="w-3.5 h-3.5" />
                Extracto
              </button>
            )}
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handleExport}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-[#F5F5F7] dark:bg-[#2C2C2E] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] disabled:opacity-40 rounded-full whitespace-nowrap transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        </div>

        {/* Integrated Compact Filters */}
        <div className="px-4 sm:px-5 py-3 border-b border-black/[0.05] dark:border-white/[0.08] bg-[#F5F5F7]/50 dark:bg-white/[0.015] space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] w-fit">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'gasto', label: 'Gastos' },
                  { id: 'ingreso', label: 'Ingresos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`px-3.5 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap shrink-0 ${
                    typeFilter === tab.id
                      ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-7 md:col-span-8 relative">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#86868B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                placeholder="Buscar movimiento..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8.5 sm:pl-9 pr-3 py-1.5 text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 transition-colors"
              />
            </div>

            <div className="col-span-5 md:col-span-4">
              <select
                aria-label="Filtrar por categoría"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 sm:px-3 py-1.5 text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 transition-colors truncate"
              >
                <option value="all" className="bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Todas las categorías
                </option>
                {categories.map((cat) => (
                  <option
                    key={cat.id}
                    value={cat.id}
                    className="bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    {cat.name} ({cat.type === 'ingreso' ? 'Ingreso' : 'Gasto'})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {loadingData ? (
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="px-4 py-3 flex items-center justify-between">
                <div className="h-3.5 w-48 bg-[#F5F5F7] dark:bg-[#2C2C2E] rounded animate-pulse" />
                <div className="h-3.5 w-20 bg-[#F5F5F7] dark:bg-[#2C2C2E] rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-8 sm:py-10 text-center">
            <p className="text-base sm:text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Sin movimientos registrados en este período
            </p>
            <p className="text-sm sm:text-xs font-medium sm:font-normal text-[#6E6E73] dark:text-[#98989D] mt-1 mb-3.5">
              Paga desde tu presupuesto arriba o registra un ingreso o gasto manual.
            </p>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm sm:text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] shadow-xs rounded-full transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              Nuevo movimiento
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Ultra-Compact Bold Ledger List */}
            <ul className="sm:hidden divide-y divide-black/[0.05] dark:divide-white/[0.07]">
              {filtered.map((tx) => {
                const isConfirming = confirmDeleteId === tx.id;
                const isExpanded = expandedActionId === tx.id || isConfirming;
                const isBusy = busyId === tx.id;
                const catColor = categoryColorMap.get(tx.categoryId);
                const visual = getCategoryVisual(tx.categoryName, tx.type);
                const Icon = visual.icon;

                return (
                  <li
                    key={tx.id}
                    className={`px-3 py-2.5 transition-colors ${
                      isExpanded ? 'bg-[#F5F5F7] dark:bg-[#2C2C2E]/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-4 h-4" />
                      </span>

                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        className="flex-1 min-w-0 text-left py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/30 rounded"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-[14.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate leading-tight">
                            {tx.description}
                          </p>
                          <span
                            className={`text-[14.5px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 leading-tight ${
                              tx.type === 'ingreso'
                                ? 'text-[#137333] dark:text-[#30D158]'
                                : 'text-[#D93025] dark:text-[#FF453A]'
                            }`}
                          >
                            {tx.type === 'ingreso' ? '+' : '−'}
                            {formatCurrency(tx.amount, currency)}
                          </span>
                        </div>
                        <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D] truncate leading-tight mt-0.5 flex items-center gap-1.5">
                          {catColor && (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: catColor }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">
                            {formatShortDate(tx.date)} · {tx.categoryName} ·{' '}
                            {tx.quincena === 1 ? '1ª Q' : '2ª Q'}
                            {tx.notes ? ` · ${tx.notes}` : ''}
                          </span>
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isExpanded) {
                            setExpandedActionId(null);
                            setConfirmDeleteId((curr) => (curr === tx.id ? null : curr));
                          } else {
                            setExpandedActionId(tx.id);
                            setConfirmDeleteId(null);
                          }
                        }}
                        aria-expanded={isExpanded}
                        aria-label={`Acciones para ${tx.description}`}
                        className={`p-1.5 rounded-full shrink-0 transition-colors ${
                          isExpanded
                            ? 'text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/20'
                            : 'text-[#86868B]'
                        }`}
                      >
                        <MoreHorizontal className="w-4.5 h-4.5" />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 flex-wrap">
                        {isConfirming ? (
                          <>
                            <span className="text-xs font-semibold text-[#D93025] dark:text-[#FF453A]">
                              ¿Eliminar este movimiento?
                            </span>
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(tx.id)}
                                className="px-3 py-1 text-xs font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full"
                              >
                                {isBusy ? 'Borrando...' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 text-xs font-semibold text-[#6E6E73] dark:text-[#D1D1D6]"
                              >
                                Cancelar
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="inline-flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedActionId(null);
                                  onEditTransaction(tx);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#1C1C1E] border border-black/[0.07] dark:border-white/[0.1] rounded-full whitespace-nowrap"
                              >
                                <Pencil className="w-3.5 h-3.5 text-[#6E6E73]" />
                                Editar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDuplicateOtherQuincena(tx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-white dark:bg-[#1C1C1E] border border-black/[0.07] dark:border-white/[0.1] disabled:opacity-60 rounded-full whitespace-nowrap"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                {isBusy ? 'Copiando...' : `Duplicar ${tx.quincena === 1 ? '2ª' : '1ª'} Q`}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tx.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 rounded-full whitespace-nowrap shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Eliminar
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Desktop High-Density Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/[0.06] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-xs font-semibold text-[#6E6E73] dark:text-[#98989D]">
                    <th className="py-2.5 pl-5 pr-2">Fecha</th>
                    <th className="py-2.5 px-2">Concepto</th>
                    <th className="py-2.5 px-2">Categoría</th>
                    <th className="py-2.5 px-2">Quincena</th>
                    <th className="py-2.5 px-2 text-right">Monto</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.07] text-sm">
                  {filtered.map((tx) => {
                    const isConfirming = confirmDeleteId === tx.id;
                    const isBusy = busyId === tx.id;
                    const catColor = categoryColorMap.get(tx.categoryId);
                    const visual = getCategoryVisual(tx.categoryName, tx.type);
                    const Icon = visual.icon;

                    return (
                      <tr key={tx.id} className="hover:bg-[#F5F5F7]/65 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-2.5 pl-5 pr-2 text-xs font-mono tabular-nums text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
                          {formatShortDate(tx.date)}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                              aria-hidden="true"
                            >
                              <Icon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
                                {tx.description}
                              </p>
                              <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] leading-tight mt-0.5">
                                {getPaymentMethodLabel(tx.paymentMethod)}
                                {tx.notes ? ` · ${tx.notes}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-xs font-medium text-[#1D1D1F] dark:text-[#D1D1D6] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full ring-1 ring-black/10 dark:ring-white/20 shrink-0"
                              style={{ backgroundColor: catColor ?? '#6E6E73' }}
                              aria-hidden="true"
                            />
                            {tx.categoryName}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-xs text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
                          {tx.quincena === 1 ? '1ª Quincena' : '2ª Quincena'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            tx.type === 'ingreso'
                              ? 'text-[#137333] dark:text-[#30D158]'
                              : 'text-[#D93025] dark:text-[#FF453A]'
                          }`}
                        >
                          {tx.type === 'ingreso' ? '+' : '−'}
                          {formatCurrency(tx.amount, currency)}
                        </td>
                        <td className="py-2 pl-2 pr-5 text-right whitespace-nowrap">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(tx.id)}
                                className="px-2.5 py-1 font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full"
                              >
                                {isBusy ? 'Borrando...' : 'Eliminar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[#6E6E73] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDuplicateOtherQuincena(tx)}
                                title={`Duplicar en ${tx.quincena === 1 ? '2ª' : '1ª'} quincena`}
                                aria-label={`Duplicar en ${tx.quincena === 1 ? '2ª' : '1ª'} quincena`}
                                className="p-1.5 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] rounded-full transition-colors"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditTransaction(tx)}
                                title="Editar movimiento"
                                aria-label="Editar movimiento"
                                className="p-1.5 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] rounded-full transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(tx.id)}
                                title="Eliminar movimiento"
                                aria-label="Eliminar movimiento"
                                className="p-1.5 text-[#86868B] hover:text-[#D93025] dark:hover:text-[#FF453A] hover:bg-[#FCE8E6] dark:hover:bg-[#FF453A]/15 rounded-full transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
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
    </div>
  );
}
