import type { CurrencyCode } from '../types/finance';
import { formatCurrency, getDaysInMonth } from './financeUtils';
import type { DebtItem } from './debtsStore';
import {
  getMonthlyEquivalent,
  type FixedExpenseItem,
} from './fixedExpensesStore';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsDate(year: number, month: number, day: number): string {
  return `${year}${pad2(month)}${pad2(day)}`;
}

function addDaysIcs(year: number, month: number, day: number, delta: number): string {
  const dt = new Date(year, month - 1, day + delta);
  return formatIcsDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

export function buildPaymentRemindersIcs(params: {
  debts: DebtItem[];
  fixedExpenses: FixedExpenseItem[];
  selectedMonth: string; // YYYY-MM
  currency: CurrencyCode;
}): string {
  const { debts, fixedExpenses, selectedMonth, currency } = params;
  const match = selectedMonth.match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const year = match ? Number(match[1]) : now.getFullYear();
  const month = match ? Number(match[2]) : now.getMonth() + 1;
  const maxDay = getDaysInMonth(year, month);

  const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MoneyFlow//Pagos COP//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:MoneyFlow · Vencimientos y Pagos',
  ];

  const pushEvent = (event: {
    uid: string;
    summary: string;
    description: string;
    day: number;
    rrule: string;
  }) => {
    const safeDay = Math.max(1, Math.min(maxDay, Math.round(event.day)));
    const dtStart = formatIcsDate(year, month, safeDay);
    const dtEnd = addDaysIcs(year, month, safeDay, 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(event.uid)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `RRULE:${event.rrule}`,
      `SUMMARY:${escapeIcsText(event.summary)}`,
      `DESCRIPTION:${escapeIcsText(event.description)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`Recordatorio MoneyFlow: ${event.summary}`)}`,
      'TRIGGER:-P2D',
      'END:VALARM',
      'END:VEVENT'
    );
  };

  for (const debt of debts) {
    if (debt.remainingAmount <= 0) continue;
    const dueDay = debt.dueDay >= 1 && debt.dueDay <= 31 ? debt.dueDay : 15;
    const parts = [
      debt.institution ? `Entidad: ${debt.institution}` : '',
      `Cuota mensual: ${formatCurrency(debt.monthlyPayment, currency)}`,
      `Saldo pendiente: ${formatCurrency(debt.remainingAmount, currency)}`,
      debt.interestRate > 0 ? `Tasa: ${debt.interestRate}% E.A.` : '',
      debt.cutoffDay ? `Día de corte: ${debt.cutoffDay}` : '',
    ].filter(Boolean);

    pushEvent({
      uid: `moneyflow-debt-${debt.id}@moneyflow-co.vercel.app`,
      summary: `Pago deuda: ${debt.name} (${formatCurrency(debt.monthlyPayment, currency)})`,
      description: parts.join('\n'),
      day: dueDay,
      rrule: 'FREQ=MONTHLY',
    });
  }

  for (const fixed of fixedExpenses) {
    if (!fixed.active) continue;
    const monthlyEq = getMonthlyEquivalent(fixed);
    const dueDay = fixed.dueDay >= 1 && fixed.dueDay <= 31 ? fixed.dueDay : 15;
    const rrule =
      fixed.frequency === 'semanal'
        ? 'FREQ=WEEKLY'
        : fixed.frequency === 'quincenal'
          ? 'FREQ=MONTHLY;BYMONTHDAY=15,30'
          : fixed.frequency === 'bimestral'
            ? 'FREQ=MONTHLY;INTERVAL=2'
            : fixed.frequency === 'anual'
              ? 'FREQ=YEARLY'
              : 'FREQ=MONTHLY';

    pushEvent({
      uid: `moneyflow-fixed-${fixed.id}@moneyflow-co.vercel.app`,
      summary: `Gasto fijo: ${fixed.name} (${formatCurrency(fixed.amount, currency)})`,
      description: [
        `Categoría: ${fixed.categoryName}`,
        `Monto por periodo: ${formatCurrency(fixed.amount, currency)}`,
        `Equivalente mensual: ${formatCurrency(monthlyEq, currency)}`,
        `Prioridad: ${fixed.essentiality}`,
      ].join('\n'),
      day: dueDay,
      rrule,
    });
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadPaymentRemindersIcs(params: {
  debts: DebtItem[];
  fixedExpenses: FixedExpenseItem[];
  selectedMonth: string;
  currency: CurrencyCode;
}): { count: number; fileName: string } {
  const activeDebts = params.debts.filter((d) => d.remainingAmount > 0).length;
  const activeFixed = params.fixedExpenses.filter((f) => f.active).length;
  const content = buildPaymentRemindersIcs(params);
  const fileName = `moneyflow_recordatorios_${params.selectedMonth}.ics`;

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { count: activeDebts + activeFixed, fileName };
}
