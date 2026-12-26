import { computeDebtStatus, diffDaysFromToday, type DebtItem } from './debtsStore';
import { getDaysInMonth } from './financeUtils';
import {
  buildFixedPeriodKey,
  getMonthlyEquivalent,
  isFixedExpenseApplicableToMonth,
  isFixedExpensePaidForPeriod,
  type FixedExpenseItem,
} from './fixedExpensesStore';
import type { QuincenaNumber } from '../types/finance';

export type PaymentCalendarSourceType = 'fijo' | 'impuesto' | 'deuda';
export type PaymentCalendarEventStatus = 'paid' | 'overdue' | 'due_soon' | 'upcoming';

export interface PaymentCalendarEvent {
  id: string;
  sourceId: string;
  sourceType: PaymentCalendarSourceType;
  periodKey: string;
  name: string;
  subtitle: string;
  categoryName: string;
  amount: number;
  paidActualAmount?: number;
  dueDay: number;
  dueDate: string; // YYYY-MM-DD
  quincena: QuincenaNumber;
  daysUntilDue: number;
  status: PaymentCalendarEventStatus;
  paid: boolean;
  essentiality?: FixedExpenseItem['essentiality'];
  interestRate?: number;
  fixedItem?: FixedExpenseItem;
  debtItem?: DebtItem;
}

export interface PaymentCalendarSummary {
  events: PaymentCalendarEvent[];
  upcoming7Days: PaymentCalendarEvent[];
  overdueCount: number;
  dueSoonCount: number;
  q1Total: number;
  q2Total: number;
  q1Paid: number;
  q2Paid: number;
  q1Pending: number;
  q2Pending: number;
  q1Count: number;
  q2Count: number;
  monthTotal: number;
  monthPending: number;
  overloadSide: 'balanced' | 'q1' | 'q2';
  overloadSharePct: number;
  overloadDiff: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function safeDateForMonth(monthKey: string, day: number): { safeDay: number; dateStr: string } {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;
  const maxDay = getDaysInMonth(y, m);
  const safeDay = Math.max(1, Math.min(maxDay, Math.round(day || 15)));
  return {
    safeDay,
    dateStr: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`,
  };
}

function resolveStatus(paid: boolean, daysUntilDue: number): PaymentCalendarEventStatus {
  if (paid) return 'paid';
  if (daysUntilDue < 0) return 'overdue';
  if (daysUntilDue <= 7) return 'due_soon';
  return 'upcoming';
}

export function computePaymentCalendar(params: {
  selectedMonth: string;
  todayStr: string;
  fixedExpenses: FixedExpenseItem[];
  debts: DebtItem[];
}): PaymentCalendarSummary {
  const { selectedMonth, todayStr, fixedExpenses, debts } = params;
  const events: PaymentCalendarEvent[] = [];

  for (const item of fixedExpenses) {
    if (!isFixedExpenseApplicableToMonth(item, selectedMonth)) continue;
    const sourceType: PaymentCalendarSourceType = item.kind === 'impuesto' ? 'impuesto' : 'fijo';
    const isSplit =
      item.frequency === 'quincenal' || item.frequency === 'semanal' || item.payQuincena === 'both';

    if (isSplit) {
      const monthly = getMonthlyEquivalent(item);
      const q1Amount = round2(monthly / 2);
      const q2Amount = round2(monthly - q1Amount);
      const q1Day = item.dueDay >= 15 && item.dueDay < 30 ? item.dueDay : 15;
      const q2Day = item.dueDay >= 30 || item.dueDay <= 14 ? item.dueDay : 30;

      for (const q of [1, 2] as QuincenaNumber[]) {
        const { safeDay, dateStr } = safeDateForMonth(selectedMonth, q === 1 ? q1Day : q2Day);
        const periodKey = buildFixedPeriodKey(selectedMonth, q);
        const paid = isFixedExpensePaidForPeriod(item, selectedMonth, q);
        const paidActualAmount = item.paidAmounts?.[periodKey];
        const daysUntilDue = diffDaysFromToday(dateStr, todayStr);
        events.push({
          id: `${sourceType}_${item.id}_q${q}`,
          sourceId: item.id,
          sourceType,
          periodKey,
          name: item.name,
          subtitle: `${sourceType === 'impuesto' ? 'Impuesto' : 'Gasto fijo'} · ${q === 1 ? '1ª Q' : '2ª Q'}`,
          categoryName: item.categoryName,
          amount: q === 1 ? q1Amount : q2Amount,
          paidActualAmount,
          dueDay: safeDay,
          dueDate: dateStr,
          quincena: q,
          daysUntilDue,
          status: resolveStatus(paid, daysUntilDue),
          paid,
          essentiality: item.essentiality,
          fixedItem: item,
        });
      }
    } else {
      const q: QuincenaNumber = item.payQuincena === 2 ? 2 : 1;
      const monthly = getMonthlyEquivalent(item);
      const { safeDay, dateStr } = safeDateForMonth(selectedMonth, item.dueDay);
      const periodKey = selectedMonth;
      const paid = isFixedExpensePaidForPeriod(item, selectedMonth, q);
      const paidActualAmount =
        item.paidAmounts?.[periodKey] ?? item.paidAmounts?.[buildFixedPeriodKey(selectedMonth, q)];
      const daysUntilDue = diffDaysFromToday(dateStr, todayStr);
      const subtitle =
        item.frequency === 'unico'
          ? `Presupuestado (este mes) · ${q === 1 ? '1ª Q' : '2ª Q'}`
          : item.frequency === 'anual' || item.frequency === 'bimestral'
            ? `${sourceType === 'impuesto' ? 'Impuesto' : 'Gasto fijo'} (${item.frequency}) · eq. mensual`
            : `${sourceType === 'impuesto' ? 'Impuesto' : 'Gasto fijo'} · ${q === 1 ? '1ª Q' : '2ª Q'}`;
      events.push({
        id: `${sourceType}_${item.id}`,
        sourceId: item.id,
        sourceType,
        periodKey,
        name: item.name,
        subtitle,
        categoryName: item.categoryName,
        amount: monthly,
        paidActualAmount,
        dueDay: safeDay,
        dueDate: dateStr,
        quincena: q,
        daysUntilDue,
        status: resolveStatus(paid, daysUntilDue),
        paid,
        essentiality: item.essentiality,
        fixedItem: item,
      });
    }
  }

  for (const debt of debts) {
    if (debt.remainingAmount <= 0) continue;
    const statusInfo = computeDebtStatus(debt, selectedMonth);
    const paid = debt.paidMonths.includes(selectedMonth);
    const matchingDebtPayment = paid
      ? debt.payments.find((p) => p.date.startsWith(selectedMonth))
      : undefined;

    if (debt.payQuincena === 'both') {
      const q1Amount = round2(debt.monthlyPayment / 2);
      const q2Amount = round2(debt.monthlyPayment - q1Amount);
      for (const q of [1, 2] as QuincenaNumber[]) {
        const targetDay = q === 1 ? (debt.dueDay >= 15 && debt.dueDay < 30 ? debt.dueDay : 15) : debt.dueDay >= 30 || debt.dueDay <= 14 ? debt.dueDay : 30;
        const { safeDay, dateStr } = safeDateForMonth(selectedMonth, targetDay);
        const daysUntilDue = diffDaysFromToday(dateStr, todayStr);
        events.push({
          id: `deuda_${debt.id}_q${q}`,
          sourceId: debt.id,
          sourceType: 'deuda',
          periodKey: selectedMonth,
          name: debt.name,
          subtitle: debt.institution ? `Cuota · ${debt.institution}` : 'Cuota de deuda',
          categoryName: 'Pago de deudas y tarjetas',
          amount: q === 1 ? q1Amount : q2Amount,
          paidActualAmount: matchingDebtPayment?.amount,
          dueDay: safeDay,
          dueDate: dateStr,
          quincena: q,
          daysUntilDue,
          status: resolveStatus(paid, daysUntilDue),
          paid,
          interestRate: debt.interestRate,
          debtItem: debt,
        });
      }
    } else {
      const q: QuincenaNumber = debt.payQuincena === 2 ? 2 : 1;
      const { safeDay, dateStr } = safeDateForMonth(selectedMonth, debt.dueDay);
      const refDate = statusInfo.dueDateForMonth.startsWith(selectedMonth)
        ? statusInfo.dueDateForMonth
        : dateStr;
      const daysUntilDue = diffDaysFromToday(refDate, todayStr);
      events.push({
        id: `deuda_${debt.id}`,
        sourceId: debt.id,
        sourceType: 'deuda',
        periodKey: selectedMonth,
        name: debt.name,
        subtitle: debt.institution ? `Cuota · ${debt.institution}` : 'Cuota de deuda',
        categoryName: 'Pago de deudas y tarjetas',
        amount: round2(debt.monthlyPayment),
        paidActualAmount: matchingDebtPayment?.amount,
        dueDay: safeDay,
        dueDate: refDate,
        quincena: q,
        daysUntilDue,
        status: resolveStatus(paid, daysUntilDue),
        paid,
        interestRate: debt.interestRate,
        debtItem: debt,
      });
    }
  }

  events.sort((a, b) => {
    if (a.dueDay !== b.dueDay) return a.dueDay - b.dueDay;
    if (a.paid !== b.paid) return a.paid ? 1 : -1;
    return b.amount - a.amount;
  });

  let q1Total = 0;
  let q2Total = 0;
  let q1Paid = 0;
  let q2Paid = 0;
  let q1Count = 0;
  let q2Count = 0;

  for (const ev of events) {
    if (ev.quincena === 1) {
      q1Total += ev.amount;
      q1Count += 1;
      if (ev.paid) q1Paid += ev.amount;
    } else {
      q2Total += ev.amount;
      q2Count += 1;
      if (ev.paid) q2Paid += ev.amount;
    }
  }

  q1Total = round2(q1Total);
  q2Total = round2(q2Total);
  q1Paid = round2(q1Paid);
  q2Paid = round2(q2Paid);
  const q1Pending = round2(Math.max(0, q1Total - q1Paid));
  const q2Pending = round2(Math.max(0, q2Total - q2Paid));
  const monthTotal = round2(q1Total + q2Total);
  const monthPending = round2(q1Pending + q2Pending);

  const q1Share = monthTotal > 0 ? (q1Total / monthTotal) * 100 : 50;
  const q2Share = monthTotal > 0 ? (q2Total / monthTotal) * 100 : 50;
  let overloadSide: 'balanced' | 'q1' | 'q2' = 'balanced';
  let overloadSharePct = 50;
  if (monthTotal > 0 && q1Share >= 60 && q1Total > q2Total) {
    overloadSide = 'q1';
    overloadSharePct = Math.round(q1Share);
  } else if (monthTotal > 0 && q2Share >= 60 && q2Total > q1Total) {
    overloadSide = 'q2';
    overloadSharePct = Math.round(q2Share);
  }

  const upcoming7Days = events
    .filter((ev) => !ev.paid && ev.daysUntilDue <= 7)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  return {
    events,
    upcoming7Days,
    overdueCount: events.filter((e) => e.status === 'overdue').length,
    dueSoonCount: events.filter((e) => e.status === 'due_soon').length,
    q1Total,
    q2Total,
    q1Paid,
    q2Paid,
    q1Pending,
    q2Pending,
    q1Count,
    q2Count,
    monthTotal,
    monthPending,
    overloadSide,
    overloadSharePct,
    overloadDiff: round2(Math.abs(q1Total - q2Total)),
  };
}
