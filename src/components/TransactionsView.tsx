import { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileUp,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  exportTransactionsToCsv,
  formatCurrency,
  formatMonthLabel,
  formatShortDate,
  getPaymentMethodLabel,
  getQuincenaRangeLabel,
  mapDateToTargetQuincena,
} from '../lib/financeUtils';
import { createTransaction, deleteTransaction } from '../services/financeService';
import type { BudgetAlertItem } from '../lib/budgetAlerts';
import type {
  NavSection,
  QuincenaFilter,
  QuincenaNumber,
  Transaction,
  TransactionType,
} from '../types/finance';
import { QuickEntryBar } from './QuickEntryBar';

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
  const { user, transactions, categories, currency, loadingData } = useFinance();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedActionId, setExpandedActionId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const quickPresets = useMemo(() => {
    const counts = new Map<string, { label: string; amount: number; method: string; count: number }>();
    for (const tx of transactions) {
      if (tx.type !== 'gasto') continue;
      if (/^(gasto fijo:|pago deuda:)/i.test((tx.description || '').trim())) continue;
      const key = tx.description.trim().toLowerCase();
      if (!key || key.length > 26) continue;
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
        prev.amount = tx.amount;
      } else {
        counts.set(key, {
          label: tx.description.trim(),
          amount: tx.amount,
          method: tx.paymentMethod === 'credito' ? 'tc' : tx.paymentMethod === 'efectivo' ? 'efectivo' : 'debito',
          count: 1,
        });
      }
    }
    const top = Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((item) => ({
        label: `${item.label} ${Math.round(item.amount).toLocaleString('es-CO')}`,
        text: `${item.label} ${Math.round(item.amount)} ${item.method}`,
      }));

    if (top.length > 0) return top;
    return [
      { label: 'Almuerzo 22k', text: 'Almuerzo 22000 nequi' },
      { label: 'Uber 18k', text: 'Uber 18000 tc' },
      { label: 'Café 8k', text: 'Café 8000 efectivo' },
      { label: 'Mercado D1 85k', text: 'Mercado D1 85000 debito' },
      { label: 'Gasolina 60k', text: 'Gasolina 60000 tc' },
    ];
  }, [transactions]);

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
    <div className="space-y-3 sm:space-y-4">
      <QuickEntryBar
        selectedMonth={selectedMonth}
        alertThresholdPct={alertThresholdPct}
        onBudgetAlertTriggered={onBudgetAlertTriggered}
        quickPresets={quickPresets}
        compact
      />

      {/* Filter & Search Bar */}
      <div className="mf-card p-2.5 sm:p-4 space-y-2 sm:space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          {/* Quincena Segmented Filter */}
          <div className="grid grid-cols-3 sm:inline-flex items-center gap-0.5 sm:gap-1 p-1 bg-slate-100/90 dark:bg-[#0D1E35] border border-slate-200/80 dark:border-white/10 rounded-xl w-full sm:w-fit">
            <button
              type="button"
              onClick={() => onChangeQuincena('all')}
              className={`px-1.5 sm:px-3 py-1.5 text-[12px] sm:text-xs font-bold sm:font-semibold rounded-lg transition-all whitespace-nowrap text-center ${
                selectedQuincena === 'all'
                  ? 'bg-[#0B1F3A] dark:bg-[#16B357] text-white shadow-xs'
                  : 'text-slate-700 sm:text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/10'
              }`}
            >
              Todo el mes
            </button>
            <button
              type="button"
              onClick={() => onChangeQuincena(1)}
              className={`px-1.5 sm:px-3 py-1.5 text-[12px] sm:text-xs font-bold sm:font-semibold rounded-lg transition-all whitespace-nowrap text-center ${
                selectedQuincena === 1
                  ? 'bg-[#0B1F3A] dark:bg-[#16B357] text-white shadow-xs'
                  : 'text-slate-700 sm:text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/10'
              }`}
            >
              <span className="sm:hidden">1ª Q (15–16)</span>
              <span className="hidden sm:inline">
                1ª Q ({getQuincenaRangeLabel(selectedMonth, 1)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeQuincena(2)}
              className={`px-1.5 sm:px-3 py-1.5 text-[12px] sm:text-xs font-bold sm:font-semibold rounded-lg transition-all whitespace-nowrap text-center ${
                selectedQuincena === 2
                  ? 'bg-[#0B1F3A] dark:bg-[#16B357] text-white shadow-xs'
                  : 'text-slate-700 sm:text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/10'
              }`}
            >
              <span className="sm:hidden">2ª Q (30–1)</span>
              <span className="hidden sm:inline">
                2ª Q ({getQuincenaRangeLabel(selectedMonth, 2)})
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-1.5 sm:gap-2">
            {/* Type Filter — vibrant emerald pills */}
            <div className="inline-flex items-center gap-0.5 sm:gap-1 p-1 bg-slate-100/90 dark:bg-[#0D1E35] border border-slate-200/80 dark:border-white/10 rounded-xl">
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
                  className={`px-2.5 py-1 sm:py-1.5 text-[13px] sm:text-xs font-bold sm:font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    typeFilter === tab.id
                      ? 'bg-[#16B357] text-white shadow-xs'
                      : 'text-slate-700 sm:text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1.5">
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('deudas', { debtsTab: 'statements' })}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[12.5px] sm:text-xs font-bold sm:font-semibold text-[#0B1F3A] dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/90 dark:border-emerald-400/25 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 rounded-xl transition-all whitespace-nowrap shrink-0"
                >
                  <FileUp className="w-3.5 h-3.5 text-[#16B357] dark:text-emerald-400" />
                  <span className="hidden xs:inline">Importar extracto</span>
                  <span className="xs:hidden">Extracto</span>
                </button>
              )}

              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[12.5px] sm:text-xs font-bold sm:font-semibold text-[#0B1F3A] dark:text-slate-200 bg-slate-50 dark:bg-[#0D1E35] border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 rounded-xl transition-all whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#0B1F3A] dark:text-emerald-400" />
                CSV
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-1.5 sm:gap-2.5">
          <div className="col-span-7 md:col-span-8 relative">
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-900/50 dark:text-emerald-300/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              placeholder="Buscar movimiento..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8.5 sm:pl-9 pr-2.5 sm:pr-3 py-1.5 sm:py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-[#F5F9F6] dark:bg-[#0D2118] border border-emerald-950/12 dark:border-emerald-400/20 rounded-xl focus:bg-white dark:focus:bg-[#10291E] focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-[#12663F] dark:focus:border-emerald-400 transition-colors"
            />
          </div>

          <div className="col-span-5 md:col-span-4">
            <select
              aria-label="Filtrar por categoría"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 text-sm font-medium text-slate-900 dark:text-slate-100 bg-[#F5F9F6] dark:bg-[#0D2118] border border-emerald-950/12 dark:border-emerald-400/20 rounded-xl focus:bg-white dark:focus:bg-[#10291E] focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-[#12663F] dark:focus:border-emerald-400 transition-colors truncate"
            >
              <option value="all">Todas las categorías</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name} ({cat.type === 'ingreso' ? 'Ingreso' : 'Gasto'})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary Metadata Line (Zero-Pill discipline) */}
        <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-0.5 pt-2 border-t border-emerald-950/[0.08] dark:border-emerald-400/12 text-[13px] sm:text-xs font-bold sm:font-medium text-slate-700 sm:text-slate-600 dark:text-slate-300 leading-tight">
          <span>
            {filtered.length} mov. · {formatMonthLabel(selectedMonth)}
          </span>
          <span aria-hidden="true" className="text-emerald-900/25 dark:text-emerald-400/30">
            ·
          </span>
          <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            +{formatCurrency(totals.income, currency)}
          </span>
          <span aria-hidden="true" className="text-emerald-900/25 dark:text-emerald-400/30">
            ·
          </span>
          <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
            −{formatCurrency(totals.expense, currency)}
          </span>
          <span aria-hidden="true" className="text-emerald-900/25 dark:text-emerald-400/30">
            ·
          </span>
          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
            Neto {totals.net >= 0 ? '+' : '−'}
            {formatCurrency(Math.abs(totals.net), currency)}
          </span>
        </div>
      </div>

      {feedback && (
        <div className="px-3.5 py-2 text-[13px] sm:text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-400/25 rounded-xl shadow-xs flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:underline ml-3 shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* High-Density Ledger (Ultra-Compact Mobile List + Dense Desktop Table) */}
      <section className="mf-card overflow-hidden">
        {loadingData ? (
          <div className="divide-y divide-slate-100 dark:divide-emerald-400/10">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="px-3 sm:px-4 py-2 flex items-center justify-between">
                <div className="h-3.5 w-48 bg-emerald-950/[0.06] dark:bg-emerald-950/60 rounded animate-pulse" />
                <div className="h-3.5 w-20 bg-emerald-950/[0.06] dark:bg-emerald-950/60 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-8 sm:py-10 text-center">
            <p className="text-base sm:text-sm font-bold text-slate-900 dark:text-slate-100">
              No se encontraron movimientos con estos filtros
            </p>
            <p className="text-sm sm:text-xs font-medium sm:font-normal text-slate-600 sm:text-slate-500 dark:text-slate-400 mt-1 mb-3.5">
              Ajusta los criterios de búsqueda o registra un nuevo ingreso o gasto.
            </p>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm sm:text-xs font-bold text-white bg-gradient-to-b from-[#167A4B] to-[#0E5534] hover:from-[#12663F] hover:to-[#0A4127] shadow-xs shadow-emerald-950/20 rounded-xl transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              Nuevo movimiento
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Ultra-Compact Bold Ledger List */}
            <ul className="sm:hidden divide-y divide-emerald-950/[0.06] dark:divide-emerald-400/10">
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
                    className={`px-2.5 py-2 transition-colors ${
                      isExpanded
                        ? 'bg-slate-50 dark:bg-[#0D1E35]'
                        : 'active:bg-emerald-50/40 dark:active:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {/* Circular category icon badge */}
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${visual.bgLight} ${visual.bgDark} ${visual.iconColor}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-4 h-4" />
                      </span>

                      {/* Primary tappable row body (opens edit) */}
                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        className="flex-1 min-w-0 text-left py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16B357]/30 rounded"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-[14.5px] font-bold text-[#0B1F3A] dark:text-slate-100 truncate leading-tight">
                            {tx.description}
                          </p>
                          <span
                            className={`text-[14.5px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 leading-tight ${
                              tx.type === 'ingreso'
                                ? 'text-[#16B357] dark:text-emerald-400'
                                : 'text-[#0B1F3A] dark:text-slate-100'
                            }`}
                          >
                            {tx.type === 'ingreso' ? '+' : '−'}
                            {formatCurrency(tx.amount, currency)}
                          </span>
                        </div>
                        <p className="text-[12px] font-medium text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5 flex items-center gap-1.5">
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

                      {/* Compact action menu toggle (keeps row height tight, prevents mis-taps) */}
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
                        className={`shrink-0 flex items-center justify-center w-8 h-9 -mr-1 rounded-lg transition-colors ${
                          isExpanded
                            ? 'text-[#0B3B24] dark:text-emerald-200 bg-emerald-900/10 dark:bg-emerald-500/20'
                            : 'text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white active:bg-slate-100 dark:active:bg-emerald-400/10'
                        }`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Expandable inline action bar */}
                    {isExpanded && (
                      <div className="mt-1.5 pt-1.5 border-t border-emerald-950/10 dark:border-emerald-400/15 flex items-center justify-between gap-1.5">
                        {isConfirming ? (
                          <>
                            <span className="text-[13px] font-bold text-rose-800 dark:text-rose-300 truncate">
                              ¿Eliminar movimiento?
                            </span>
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(tx.id)}
                                className="px-2.5 py-1 text-xs font-bold text-white bg-rose-700 active:bg-rose-800 disabled:opacity-60 rounded-lg whitespace-nowrap"
                              >
                                {isBusy ? 'Borrando...' : 'Sí, eliminar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D2118] border border-slate-200 dark:border-emerald-400/20 rounded-lg whitespace-nowrap"
                              >
                                Cancelar
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedActionId(null);
                                  onEditTransaction(tx);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 bg-white dark:bg-[#0D2118] border border-slate-200/90 dark:border-emerald-400/20 active:bg-slate-100 dark:active:bg-emerald-400/15 rounded-lg whitespace-nowrap"
                              >
                                <Pencil className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                                Editar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDuplicateOtherQuincena(tx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-[#0B3B24] dark:text-emerald-200 bg-white dark:bg-[#0D2118] border border-emerald-900/15 dark:border-emerald-400/20 active:bg-emerald-50 dark:active:bg-emerald-500/15 disabled:opacity-60 rounded-lg whitespace-nowrap"
                              >
                                <Copy className="w-3.5 h-3.5 text-[#12663F] dark:text-emerald-400" />
                                {isBusy ? 'Copiando...' : `Duplicar ${tx.quincena === 1 ? '2ª' : '1ª'} Q`}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tx.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 active:bg-rose-100 rounded-lg whitespace-nowrap shrink-0"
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
                  <tr className="border-b border-emerald-950/[0.08] dark:border-emerald-400/15 bg-[#F4F8F5] dark:bg-[#0F261B] text-xs font-semibold text-emerald-950/70 dark:text-emerald-200/80">
                    <th className="py-2 pl-5 pr-2">Fecha</th>
                    <th className="py-2 px-2">Concepto</th>
                    <th className="py-2 px-2">Categoría</th>
                    <th className="py-2 px-2">Quincena</th>
                    <th className="py-2 px-2 text-right">Monto</th>
                    <th className="py-2 pl-2 pr-5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-emerald-400/10 text-sm">
                  {filtered.map((tx) => {
                    const isConfirming = confirmDeleteId === tx.id;
                    const isBusy = busyId === tx.id;
                    const catColor = categoryColorMap.get(tx.categoryId);
                    const visual = getCategoryVisual(tx.categoryName, tx.type);
                    const Icon = visual.icon;

                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/90 dark:hover:bg-white/[0.04] transition-colors">
                        <td className="py-2.5 pl-5 pr-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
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
                              <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 leading-tight">{tx.description}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                                {getPaymentMethodLabel(tx.paymentMethod)}
                                {tx.notes ? ` · ${tx.notes}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full ring-1 ring-black/10 dark:ring-white/20 shrink-0"
                              style={{ backgroundColor: catColor ?? '#64748B' }}
                              aria-hidden="true"
                            />
                            {tx.categoryName}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {tx.quincena === 1 ? '1ª Quincena' : '2ª Quincena'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            tx.type === 'ingreso'
                              ? 'text-[#16B357] dark:text-emerald-400'
                              : 'text-[#0B1F3A] dark:text-slate-100'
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
                                className="px-2.5 py-1 font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md"
                              >
                                {isBusy ? 'Borrando...' : 'Eliminar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-emerald-400/10 rounded-md transition-colors"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditTransaction(tx)}
                                title="Editar movimiento"
                                aria-label="Editar movimiento"
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-emerald-400/10 rounded-md transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(tx.id)}
                                title="Eliminar movimiento"
                                aria-label="Eliminar movimiento"
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors"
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
