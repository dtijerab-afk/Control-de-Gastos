import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  ReceiptText,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  computeProjectedExpenseImpact,
  type BudgetAlertItem,
} from '../lib/budgetAlerts';
import {
  formatCurrency,
  getDefaultDateForPeriod,
  getQuincenaFromDate,
  getQuincenaRangeLabel,
  getMonthKeyFromDate,
} from '../lib/financeUtils';
import { createCategory, createTransaction, updateTransaction } from '../services/financeService';
import {
  CATEGORY_COLOR_SWATCHES,
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  type PaymentMethod,
  type QuincenaFilter,
  type QuincenaNumber,
  type Transaction,
  type TransactionType,
} from '../types/finance';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  editingTransaction: Transaction | null;
  defaultMonthKey: string;
  defaultQuincena: QuincenaFilter;
  alertThresholdPct: number;
  onBudgetAlertTriggered?: (alerts: BudgetAlertItem[]) => void;
}

export function TransactionModal({
  open,
  onClose,
  editingTransaction,
  defaultMonthKey,
  defaultQuincena,
  alertThresholdPct,
  onBudgetAlertTriggered,
}: TransactionModalProps) {
  const { user, profile, categories, transactions, currency } = useFinance();

  const [type, setType] = useState<TransactionType>('gasto');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState('');
  const [quincena, setQuincena] = useState<QuincenaNumber>(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('debito');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline quick custom category creation
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0].hex);
  const [savingCategory, setSavingCategory] = useState(false);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCreatingCategory(false);
    setNewCatName('');

    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmount(String(editingTransaction.amount));
      setDescription(editingTransaction.description);
      setCategoryId(editingTransaction.categoryId);
      setDate(editingTransaction.date);
      setQuincena(editingTransaction.quincena);
      setPaymentMethod(editingTransaction.paymentMethod);
      setNotes(editingTransaction.notes || '');
    } else {
      const initialDate = getDefaultDateForPeriod(defaultMonthKey, defaultQuincena);
      const initialQ: QuincenaNumber =
        defaultQuincena === 'all' ? getQuincenaFromDate(initialDate) : defaultQuincena;
      setType('gasto');
      setAmount('');
      setDescription('');
      setDate(initialDate);
      setQuincena(initialQ);
      setPaymentMethod('debito');
      setNotes('');
      const firstGasto = categories.find((c) => c.type === 'gasto');
      setCategoryId(firstGasto?.id ?? '');
    }
  }, [open, editingTransaction, defaultMonthKey, defaultQuincena, categories]);

  // Keep categoryId valid when switching between ingreso and gasto
  useEffect(() => {
    if (!open) return;
    if (filteredCategories.length === 0) {
      setCategoryId('');
      return;
    }
    const exists = filteredCategories.some((c) => c.id === categoryId);
    if (!exists) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [open, filteredCategories, categoryId]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const activeMonthKey = date.length >= 7 ? getMonthKeyFromDate(date) : defaultMonthKey;

  const projectedAlerts = useMemo(() => {
    if (!open || type !== 'gasto') return [];
    const parsedAmount = Number(amount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return [];
    return computeProjectedExpenseImpact({
      monthKey: activeMonthKey,
      transactions,
      categories,
      globalBudget: profile?.monthlyBudget ?? 0,
      thresholdPct: alertThresholdPct,
      draftAmount: parsedAmount,
      draftCategoryId: categoryId,
      editingTransactionId: editingTransaction?.id ?? null,
    });
  }, [
    open,
    type,
    amount,
    activeMonthKey,
    transactions,
    categories,
    profile?.monthlyBudget,
    alertThresholdPct,
    categoryId,
    editingTransaction?.id,
  ]);

  if (!open || !user) return null;

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (VALIDATION_LIMITS.DATE_PATTERN.test(nextDate)) {
      setQuincena(getQuincenaFromDate(nextDate));
    }
  };

  const handleQuickCreateCategory = async () => {
    if (!newCatName.trim()) {
      setError('Escribe un nombre para la nueva categoría.');
      return;
    }
    setSavingCategory(true);
    setError(null);
    try {
      const createdId = await createCategory(user.uid, {
        name: newCatName.trim(),
        type,
        color: newCatColor,
        monthlyBudget: 0,
      });
      setCategoryId(createdId);
      setNewCatName('');
      setCreatingCategory(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la categoría.');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number(amount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Ingresa un monto mayor a cero.');
      return;
    }
    if (!description.trim()) {
      setError('Ingresa una descripción para este movimiento.');
      return;
    }
    const selectedCategory = filteredCategories.find((c) => c.id === categoryId);
    if (!selectedCategory) {
      setError('Selecciona o crea una categoría antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        type,
        amount: parsedAmount,
        description: description.trim(),
        categoryId: selectedCategory.id,
        categoryName: selectedCategory.name,
        date,
        quincena,
        paymentMethod,
        notes: notes.trim(),
      };

      if (editingTransaction) {
        await updateTransaction(user.uid, editingTransaction.id, payload);
      } else {
        await createTransaction(user.uid, payload);
      }

      if (type === 'gasto' && projectedAlerts.length > 0) {
        onBudgetAlertTriggered?.(projectedAlerts);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el movimiento.');
    } finally {
      setSaving(false);
    }
  };

  const hasProjectedExceeded = projectedAlerts.some((a) => a.severity === 'exceeded');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#061D12]/60 dark:bg-black/70 backdrop-blur-xs px-3 sm:px-4 safe-modal-pad"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-[#0B1D15] border border-emerald-950/15 dark:border-emerald-400/20 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-emerald-950/[0.08] dark:border-emerald-400/15 bg-gradient-to-r from-[#F6FAF7] to-white dark:from-[#10291D] dark:to-[#0B1D15]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-white dark:bg-[#143324] border border-emerald-900/12 dark:border-emerald-400/20 shadow-2xs text-[#0F5A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ReceiptText className="w-4 h-4" />
            </span>
            <h2 id="tx-modal-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
              {editingTransaction ? 'Editar movimiento' : 'Registrar movimiento'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-emerald-950/[0.05] dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {/* Type Segmented Control */}
          <div>
            <label className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Tipo de movimiento
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFF5F1] dark:bg-[#0F261B] border border-emerald-950/[0.08] dark:border-emerald-400/15 rounded-xl">
              <button
                type="button"
                onClick={() => setType('gasto')}
                className={`py-2 px-3 text-sm font-bold rounded-lg transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  type === 'gasto'
                    ? 'bg-white dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 shadow-xs ring-1 ring-rose-200/80 dark:ring-rose-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ArrowDownRight className="w-4 h-4" />
                Gasto
              </button>
              <button
                type="button"
                onClick={() => setType('ingreso')}
                className={`py-2 px-3 text-sm font-bold rounded-lg transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  type === 'ingreso'
                    ? 'bg-white dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shadow-xs ring-1 ring-emerald-200/80 dark:ring-emerald-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                Ingreso
              </button>
            </div>
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="tx-amount" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
                Monto ({currency})
              </label>
              <input
                id="tx-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={VALIDATION_LIMITS.AMOUNT_MAX}
                required
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
              />
            </div>

            <div>
              <label htmlFor="tx-date" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
                Fecha
              </label>
              <input
                id="tx-date"
                type="date"
                required
                value={date}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
              />
            </div>
          </div>

          {/* Quincena Selector */}
          <div>
            <label className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
              Quincena asignada
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQuincena(1)}
                className={`px-3.5 py-2.5 text-left rounded-xl border transition-all ${
                  quincena === 1
                    ? 'border-[#12663F] dark:border-emerald-400/60 bg-emerald-50/70 dark:bg-emerald-500/15 text-[#0B3B24] dark:text-emerald-200 shadow-2xs ring-1 ring-[#12663F]/20 dark:ring-emerald-400/25'
                    : 'border-emerald-950/12 dark:border-emerald-400/15 text-slate-600 dark:text-slate-300 hover:border-emerald-900/25 dark:hover:border-emerald-400/30 hover:bg-slate-50/60 dark:hover:bg-white/[0.04]'
                }`}
              >
                <span className="block text-sm sm:text-xs font-bold">1ª Quincena</span>
                <span className="block text-xs font-semibold sm:font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                  Pago {getQuincenaRangeLabel(activeMonthKey, 1)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setQuincena(2)}
                className={`px-3.5 py-2.5 text-left rounded-xl border transition-all ${
                  quincena === 2
                    ? 'border-[#12663F] dark:border-emerald-400/60 bg-emerald-50/70 dark:bg-emerald-500/15 text-[#0B3B24] dark:text-emerald-200 shadow-2xs ring-1 ring-[#12663F]/20 dark:ring-emerald-400/25'
                    : 'border-emerald-950/12 dark:border-emerald-400/15 text-slate-600 dark:text-slate-300 hover:border-emerald-900/25 dark:hover:border-emerald-400/30 hover:bg-slate-50/60 dark:hover:bg-white/[0.04]'
                }`}
              >
                <span className="block text-sm sm:text-xs font-bold">2ª Quincena</span>
                <span className="block text-xs font-semibold sm:font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                  Pago {getQuincenaRangeLabel(activeMonthKey, 2)}
                </span>
              </button>
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="tx-desc" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
              Concepto o descripción
            </label>
            <input
              id="tx-desc"
              type="text"
              required
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              placeholder={type === 'ingreso' ? 'Ej. Pago de nómina quincenal' : 'Ej. Despensa semanal'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
            />
          </div>

          {/* Category + Inline Quick Create */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="tx-category" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300">
                Categoría
              </label>
              <button
                type="button"
                onClick={() => setCreatingCategory((prev) => !prev)}
                className="inline-flex items-center gap-1 text-sm sm:text-xs font-bold sm:font-medium text-[#12663F] dark:text-emerald-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingCategory ? 'Cancelar nueva' : 'Nueva categoría'}
              </button>
            </div>

            {creatingCategory ? (
              <div className="p-3 bg-[#F4F8F5] dark:bg-[#0F261B] border border-emerald-950/12 dark:border-emerald-400/18 rounded-xl space-y-3">
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.CATEGORY_NAME_MAX}
                  placeholder={`Nombre de categoría de ${type}`}
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0B1D15] border border-slate-300 dark:border-emerald-400/20 rounded-lg focus:outline-none focus:border-[#0F5132] dark:focus:border-emerald-400"
                />
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {CATEGORY_COLOR_SWATCHES.slice(0, 8).map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => setNewCatColor(swatch.hex)}
                        aria-label={`Color ${swatch.name}`}
                        className={`w-6 h-6 rounded-full transition-transform ${
                          newCatColor === swatch.hex
                            ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-[#0F261B] scale-105'
                            : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={savingCategory}
                    onClick={handleQuickCreateCategory}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-[#0F5132] hover:bg-[#0B3D26] dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-[#041A10] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {savingCategory ? 'Creando...' : 'Crear y elegir'}
                  </button>
                </div>
              </div>
            ) : (
              <select
                id="tx-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
              >
                {filteredCategories.length === 0 ? (
                  <option value="">Sin categorías disponibles — crea una nueva</option>
                ) : (
                  filteredCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))
                )}
              </select>
            )}
          </div>

          {/* Payment Method & Optional Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="tx-method" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
                Método de pago
              </label>
              <select
                id="tx-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-notes" className="block text-sm sm:text-xs font-bold sm:font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nota breve (opcional)
              </label>
              <input
                id="tx-notes"
                type="text"
                maxLength={VALIDATION_LIMITS.NOTES_MAX}
                placeholder="Referencia o detalle"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0F261B] border border-slate-300 dark:border-emerald-400/20 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5132]/25 dark:focus:ring-emerald-400/30 focus:border-[#0F5132] dark:focus:border-emerald-400"
              />
            </div>
          </div>

          {/* Live Projected Budget Alert Preview */}
          {projectedAlerts.length > 0 && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-xl border space-y-1 ${
                hasProjectedExceeded
                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-500/35 text-rose-950 dark:text-rose-100'
                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-500/35 text-amber-950 dark:text-amber-100'
              }`}
            >
              {projectedAlerts.map((item) => {
                const over = item.severity === 'exceeded';
                return (
                  <div key={item.id} className="flex items-start gap-2">
                    {over ? (
                      <AlertCircle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <p className="text-[13px] sm:text-xs font-bold leading-snug">
                      Con este gasto, {item.label.toLowerCase()} llegará al{' '}
                      <span className="font-mono tabular-nums">{Math.round(item.pct)}%</span> (
                      <span className="font-mono tabular-nums">
                        {formatCurrency(item.spent, currency)} / {formatCurrency(item.budget, currency)}
                      </span>
                      ){' '}
                      {over
                        ? `· Excedido por ${formatCurrency(Math.abs(item.remaining), currency)}`
                        : `· Restan ${formatCurrency(item.remaining, currency)}`}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 text-sm font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/35 rounded-xl"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-emerald-950/[0.08] dark:border-emerald-400/15">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold sm:font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 rounded-xl transition-colors whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-bold text-white bg-gradient-to-b from-[#167A4B] to-[#0E5534] hover:from-[#12663F] hover:to-[#0A4127] dark:from-emerald-500 dark:to-emerald-600 dark:hover:from-emerald-400 dark:hover:to-emerald-500 dark:text-[#041A10] shadow-xs shadow-emerald-950/20 disabled:opacity-60 rounded-xl transition-all whitespace-nowrap"
            >
              {saving
                ? 'Guardando...'
                : editingTransaction
                  ? 'Guardar cambios'
                  : 'Guardar movimiento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
