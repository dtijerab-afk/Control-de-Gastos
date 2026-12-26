import { addMonthsToDateStr } from './savingsPlan';
import {
  buildDueDateForMonth,
  type DebtItem,
} from './debtsStore';
import { getQuincenaFromDate, getTodayDateStr } from './financeUtils';
import {
  buildFixedExpenseDate,
  buildFixedPeriodKey,
  findCategoryForFixedExpense,
  getEssentialityLabel,
  getFrequencyLabel,
  type FixedExpenseItem,
} from './fixedExpensesStore';
import { createTransaction } from '../services/financeService';
import {
  VALIDATION_LIMITS,
  type Category,
  type PaymentMethod,
  type QuincenaNumber,
  type Transaction,
} from '../types/finance';

export function resolvePaymentDateForMonth(
  selectedMonth: string,
  dueDay: number,
  quincena: QuincenaNumber
): string {
  const todayStr = getTodayDateStr();
  if (todayStr.startsWith(selectedMonth)) {
    const todayQ = getQuincenaFromDate(todayStr);
    if (todayQ === quincena) {
      return todayStr;
    }
  }
  return buildFixedExpenseDate(selectedMonth, dueDay, quincena);
}

export function findDebtExpenseCategory(categories: Category[]): Category | undefined {
  const expenseCats = categories.filter((c) => c.type === 'gasto');
  if (expenseCats.length === 0) return undefined;
  return (
    expenseCats.find((c) => /deuda|tarjeta|cr[eé]dito|pr[eé]stamo/i.test(c.name)) ??
    expenseCats[0]
  );
}

export interface PayFixedExpenseParams {
  uid: string;
  item: FixedExpenseItem;
  selectedMonth: string;
  quincena: QuincenaNumber;
  actualAmount: number;
  paymentMethod: PaymentMethod;
  payDate?: string;
  categories: Category[];
  updateFixedExpenses: (updater: (prev: FixedExpenseItem[]) => FixedExpenseItem[]) => void;
}

export interface PayFixedExpenseResult {
  txId: string;
  amount: number;
  categoryName: string;
  periodKey: string;
  transaction: Transaction;
}

export async function payFixedExpenseEvent(
  params: PayFixedExpenseParams
): Promise<PayFixedExpenseResult> {
  const {
    uid,
    item,
    selectedMonth,
    quincena,
    actualAmount,
    paymentMethod,
    payDate,
    categories,
    updateFixedExpenses,
  } = params;

  const roundedActual = Math.round(actualAmount * 100) / 100;
  if (
    !Number.isFinite(roundedActual) ||
    roundedActual <= 0 ||
    roundedActual > VALIDATION_LIMITS.AMOUNT_MAX
  ) {
    throw new Error('Ingresa un valor pagado válido mayor que cero.');
  }

  const cat = findCategoryForFixedExpense(item, categories);
  if (!cat) {
    throw new Error('Crea primero al menos una categoría de gasto para registrar el pago.');
  }

  const isSplit =
    item.frequency === 'quincenal' || item.frequency === 'semanal' || item.payQuincena === 'both';
  const periodKey = isSplit ? buildFixedPeriodKey(selectedMonth, quincena) : selectedMonth;
  const date =
    payDate && VALIDATION_LIMITS.DATE_PATTERN.test(payDate)
      ? payDate
      : resolvePaymentDateForMonth(selectedMonth, item.dueDay, quincena);

  const description = `Gasto fijo: ${item.name}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const notes =
    item.frequency === 'unico'
      ? `Presupuestado (este mes)${item.notes ? ` · ${item.notes}` : ''}`.slice(0, 200)
      : `${getEssentialityLabel(item.essentiality)} · ${getFrequencyLabel(item.frequency)}`;

  const txId = await createTransaction(uid, {
    type: 'gasto',
    amount: roundedActual,
    description,
    categoryId: cat.id,
    categoryName: cat.name,
    date,
    quincena,
    paymentMethod,
    notes,
  });

  updateFixedExpenses((prev) =>
    prev.map((f) => {
      if (f.id !== item.id) return f;
      const nextPaid = new Set(f.paidPeriods);
      nextPaid.add(periodKey);
      const nextPaidAmounts: Record<string, number> = {
        ...(f.paidAmounts ?? {}),
        [periodKey]: roundedActual,
      };
      return {
        ...f,
        paidPeriods: Array.from(nextPaid).slice(-120),
        paidAmounts: nextPaidAmounts,
        updatedAt: new Date().toISOString(),
      };
    })
  );

  return {
    txId,
    amount: roundedActual,
    categoryName: cat.name,
    periodKey,
    transaction: {
      id: txId,
      ownerId: uid,
      type: 'gasto',
      amount: roundedActual,
      description,
      categoryId: cat.id,
      categoryName: cat.name,
      date,
      monthKey: date.slice(0, 7),
      quincena,
      paymentMethod,
      notes,
    },
  };
}

export interface PayDebtEventParams {
  uid: string;
  debt: DebtItem;
  selectedMonth: string;
  quincena: QuincenaNumber;
  actualAmount: number;
  paymentMethod: PaymentMethod;
  payDate?: string;
  categories: Category[];
  updateDebts: (updater: (prev: DebtItem[]) => DebtItem[]) => void;
}

export interface PayDebtEventResult {
  txId: string;
  amount: number;
  remainingAmount: number;
  transaction: Transaction;
}

export async function payDebtEvent(params: PayDebtEventParams): Promise<PayDebtEventResult> {
  const {
    uid,
    debt,
    selectedMonth,
    quincena,
    actualAmount,
    paymentMethod,
    payDate,
    categories,
    updateDebts,
  } = params;

  const roundedActual = Math.round(actualAmount * 100) / 100;
  if (
    !Number.isFinite(roundedActual) ||
    roundedActual <= 0 ||
    roundedActual > VALIDATION_LIMITS.AMOUNT_MAX
  ) {
    throw new Error('Ingresa un valor de cuota válido mayor que cero.');
  }

  const chosenCat = findDebtExpenseCategory(categories);
  if (!chosenCat) {
    throw new Error('Crea primero al menos una categoría de gasto para registrar el pago.');
  }

  const date =
    payDate && VALIDATION_LIMITS.DATE_PATTERN.test(payDate)
      ? payDate
      : resolvePaymentDateForMonth(selectedMonth, debt.dueDay, quincena);
  const payMonthKey = date.slice(0, 7);

  const description = `Pago deuda: ${debt.name}`.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const notes = `Abono a ${debt.institution ? `${debt.name} (${debt.institution})` : debt.name}`;

  const txId = await createTransaction(uid, {
    type: 'gasto',
    amount: roundedActual,
    description,
    categoryId: chosenCat.id,
    categoryName: chosenCat.name,
    date,
    quincena,
    paymentMethod,
    notes,
  });

  const nextRemaining = Math.max(0, Math.round((debt.remainingAmount - roundedActual) * 100) / 100);
  const nextDueBase =
    debt.nextDueDate && VALIDATION_LIMITS.DATE_PATTERN.test(debt.nextDueDate)
      ? debt.nextDueDate
      : buildDueDateForMonth(payMonthKey, debt.dueDay);
  const advancedDue = addMonthsToDateStr(nextDueBase, 1);

  const newPayment = {
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date,
    amount: roundedActual,
    note: notes.slice(0, 160),
    recordedAsTx: true,
  };

  updateDebts((prev) =>
    prev.map((d) => {
      if (d.id !== debt.id) return d;
      const paidMonthsSet = new Set(d.paidMonths);
      paidMonthsSet.add(payMonthKey);
      paidMonthsSet.add(selectedMonth);
      return {
        ...d,
        remainingAmount: nextRemaining,
        ...(d.remainingInstallments !== undefined && d.remainingInstallments > 0
          ? { remainingInstallments: nextRemaining === 0 ? 0 : Math.max(0, d.remainingInstallments - 1) }
          : {}),
        nextDueDate: nextRemaining > 0 ? advancedDue : d.nextDueDate,
        paidMonths: Array.from(paidMonthsSet),
        payments: [newPayment, ...d.payments].slice(0, 200),
        updatedAt: new Date().toISOString(),
      };
    })
  );

  return {
    txId,
    amount: roundedActual,
    remainingAmount: nextRemaining,
    transaction: {
      id: txId,
      ownerId: uid,
      type: 'gasto',
      amount: roundedActual,
      description,
      categoryId: chosenCat.id,
      categoryName: chosenCat.name,
      date,
      monthKey: payMonthKey,
      quincena,
      paymentMethod,
      notes,
    },
  };
}
