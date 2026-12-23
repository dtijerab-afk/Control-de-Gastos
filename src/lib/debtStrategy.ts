import { formatShortMonthLabel, shiftMonthKey } from './financeUtils';
import type { DebtItem } from './debtsStore';

export type DebtStrategyMode = 'avalanche' | 'snowball' | 'cashflow' | 'urgency';

export interface DebtPlanConfig {
  strategy: DebtStrategyMode;
  extraMonthlyBudget: number;
}

export const DEFAULT_DEBT_PLAN_CONFIG: DebtPlanConfig = {
  strategy: 'avalanche',
  extraMonthlyBudget: 0,
};

export interface AmortizationEstimate {
  months: number | null; // null if no payment configured; Infinity if insufficient
  insufficientPayment: boolean;
  monthlyInterest: number;
}

export interface DebtPayoffOrderItem {
  rank: number;
  debtId: string;
  name: string;
  institution: string;
  remainingAmount: number;
  interestRate: number; // annual E.A. %
  monthlyPayment: number;
  monthlyInterestCost: number;
  payoffMonthIndex: number | null;
  payoffMonthKey: string | null;
  totalInterestPaid: number;
  cashFlowIndex: number; // saldo / cuota (menor = libera cuota más rápido)
  reason: string;
}

export interface DebtTimelinePoint {
  monthIndex: number;
  monthKey: string;
  label: string;
  conPlan: number;
  soloMinimos: number;
}

export interface StrategySummaryComparison {
  strategy: Exclude<DebtStrategyMode, 'urgency'>;
  label: string;
  totalMonths: number | null;
  debtFreeMonthKey: string | null;
  totalInterestPaid: number;
  firstDebtName: string;
}

export interface DebtPayoffSimulation {
  strategy: DebtStrategyMode;
  extraMonthlyBudget: number;
  orderedPlan: DebtPayoffOrderItem[];
  totalMonths: number | null;
  debtFreeMonthKey: string | null;
  totalInterestPaid: number;
  totalMonthlyMinimums: number;
  monthlyInterestBurn: number;
  baselineMonths: number | null;
  baselineInterest: number;
  monthsSaved: number;
  interestSaved: number;
  hasInsufficientPayments: boolean;
  monthlyTimeline: DebtTimelinePoint[];
  strategyComparison: StrategySummaryComparison[];
  recommendedStrategy: Exclude<DebtStrategyMode, 'urgency'>;
  recommendationReason: string;
}

const MAX_SIMULATION_MONTHS = 360;

/** Convierte tasa Efectiva Anual (E.A. %) a tasa efectiva mensual decimal. */
export function annualEaToMonthlyRate(eaPct: number): number {
  if (!Number.isFinite(eaPct) || eaPct <= 0) return 0;
  return Math.pow(1 + eaPct / 100, 1 / 12) - 1;
}

export function computeMonthlyInterestCost(remaining: number, eaPct: number): number {
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  const r = annualEaToMonthlyRate(eaPct);
  return Math.round(remaining * r * 100) / 100;
}

export function computeAmortizationMonths(
  remaining: number,
  monthlyPayment: number,
  eaPct: number
): AmortizationEstimate {
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return { months: 0, insufficientPayment: false, monthlyInterest: 0 };
  }
  const monthlyInterest = computeMonthlyInterestCost(remaining, eaPct);
  if (!Number.isFinite(monthlyPayment) || monthlyPayment <= 0) {
    return {
      months: null,
      insufficientPayment: monthlyInterest > 0,
      monthlyInterest,
    };
  }

  const r = annualEaToMonthlyRate(eaPct);
  if (r <= 0) {
    return {
      months: Math.ceil(remaining / monthlyPayment),
      insufficientPayment: false,
      monthlyInterest: 0,
    };
  }

  // Si la cuota no supera el interés del primer mes, la deuda nunca baja
  if (monthlyPayment <= remaining * r + 0.001) {
    return {
      months: Infinity,
      insufficientPayment: true,
      monthlyInterest,
    };
  }

  const exactMonths = -Math.log(1 - (r * remaining) / monthlyPayment) / Math.log(1 + r);
  const safeMonths = Number.isFinite(exactMonths) ? Math.ceil(exactMonths) : Infinity;
  return {
    months: safeMonths,
    insufficientPayment: !Number.isFinite(safeMonths),
    monthlyInterest,
  };
}

export function sanitizeDebtPlanConfig(raw: unknown): DebtPlanConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_DEBT_PLAN_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const validStrategies: DebtStrategyMode[] = ['avalanche', 'snowball', 'cashflow', 'urgency'];
  const strategy: DebtStrategyMode = validStrategies.includes(obj.strategy as DebtStrategyMode)
    ? (obj.strategy as DebtStrategyMode)
    : 'avalanche';
  const extraRaw = Number(obj.extraMonthlyBudget ?? 0);
  const extraMonthlyBudget =
    Number.isFinite(extraRaw) && extraRaw >= 0 && extraRaw <= 1_000_000_000
      ? Math.round(extraRaw * 100) / 100
      : 0;
  return { strategy, extraMonthlyBudget };
}

function getStrategyLabel(strategy: DebtStrategyMode): string {
  switch (strategy) {
    case 'avalanche':
      return 'Avalancha (menos intereses)';
    case 'snowball':
      return 'Bola de Nieve (victorias rápidas)';
    case 'cashflow':
      return 'Alivio de Flujo (liberar cuota)';
    case 'urgency':
      return 'Urgencia (próximo vencimiento)';
  }
}

function compareByStrategy(a: DebtItem, b: DebtItem, strategy: DebtStrategyMode): number {
  if (strategy === 'avalanche') {
    if (b.interestRate !== a.interestRate) return b.interestRate - a.interestRate;
    return a.remainingAmount - b.remainingAmount;
  }
  if (strategy === 'snowball') {
    if (a.remainingAmount !== b.remainingAmount) return a.remainingAmount - b.remainingAmount;
    return b.interestRate - a.interestRate;
  }
  if (strategy === 'cashflow') {
    // Cash Flow Index = saldo / cuota mensual (menor libera más cuota por cada peso pagado)
    const cfiA = a.monthlyPayment > 0 ? a.remainingAmount / a.monthlyPayment : Infinity;
    const cfiB = b.monthlyPayment > 0 ? b.remainingAmount / b.monthlyPayment : Infinity;
    if (cfiA !== cfiB) return cfiA - cfiB;
    return b.interestRate - a.interestRate;
  }
  // urgency: fecha límite más cercana, luego mayor tasa
  const dateDiff = (a.nextDueDate || '9999-12-31').localeCompare(b.nextDueDate || '9999-12-31');
  if (dateDiff !== 0) return dateDiff;
  return b.interestRate - a.interestRate;
}

function getPriorityReason(debt: DebtItem, rank: number, strategy: DebtStrategyMode): string {
  const cfi = debt.monthlyPayment > 0 ? debt.remainingAmount / debt.monthlyPayment : Infinity;
  if (rank === 1) {
    if (strategy === 'avalanche') {
      return debt.interestRate > 0
        ? `Prioridad #1: tiene la tasa más alta (${debt.interestRate.toFixed(1)}% E.A.). Atacarla primero minimiza el total de intereses.`
        : 'Prioridad #1: es tu saldo más pequeño entre las deudas sin interés.';
    }
    if (strategy === 'snowball') {
      return 'Prioridad #1: tiene el menor saldo pendiente. Liquidarla primero te da una victoria rápida y libera su cuota.';
    }
    if (strategy === 'cashflow') {
      return Number.isFinite(cfi)
        ? `Prioridad #1: libera flujo mensual rápido (índice ${cfi.toFixed(1)} meses de cuota para extinguirla).`
        : 'Prioridad #1: asigna un abono regular para frenar intereses y reducir riesgo.';
    }
    return `Prioridad #1: tiene la fecha de pago más próxima (${debt.nextDueDate || `día ${debt.dueDay}`}).`;
  }
  if (strategy === 'avalanche') {
    return debt.interestRate > 0
      ? `Recibirá el efecto cascada al cerrar la #${rank - 1} (${debt.interestRate.toFixed(1)}% E.A.).`
      : `Sin interés reportado: se ataca después de las deudas más costosas.`;
  }
  if (strategy === 'snowball') {
    return `Siguiente menor saldo: al liberar la #${rank - 1}, su cuota completa pasa aquí.`;
  }
  if (strategy === 'cashflow') {
    return Number.isFinite(cfi)
      ? `Índice flujo ${cfi.toFixed(1)}: siguiente mejor relación para liberar caja mensual.`
      : 'Configura una cuota mensual para calcular su impacto en flujo.';
  }
  return `Próximo vencimiento: ${debt.nextDueDate || `día ${debt.dueDay}`}.`;
}

interface SimRunResult {
  totalMonths: number | null;
  totalInterestPaid: number;
  timelineBalances: number[];
  perDebtPayoffMonth: Map<string, number | null>;
  perDebtInterest: Map<string, number>;
  anyUnresolved: boolean;
}

function runPayoffSimulation(params: {
  activeDebts: DebtItem[];
  extraMonthlyBudget: number;
  strategy: DebtStrategyMode;
  cascade: boolean;
}): SimRunResult {
  const { activeDebts, extraMonthlyBudget, strategy, cascade } = params;
  const ordered = [...activeDebts].sort((a, b) => compareByStrategy(a, b, strategy));

  const state = ordered.map((debt) => ({
    debt,
    balance: debt.remainingAmount,
    rate: annualEaToMonthlyRate(debt.interestRate),
    interestPaid: 0,
    payoffMonth: null as number | null,
  }));

  const timelineBalances: number[] = [
    Math.round(state.reduce((acc, s) => acc + s.balance, 0) * 100) / 100,
  ];
  let totalInterestPaid = 0;

  // Sin pagos configurados ni extra -> imposible amortizar
  const totalMinimums = state.reduce((acc, s) => acc + Math.max(0, s.debt.monthlyPayment), 0);
  if (state.length === 0) {
    return {
      totalMonths: 0,
      totalInterestPaid: 0,
      timelineBalances: [0],
      perDebtPayoffMonth: new Map(),
      perDebtInterest: new Map(),
      anyUnresolved: false,
    };
  }
  if (totalMinimums + extraMonthlyBudget <= 0) {
    return {
      totalMonths: null,
      totalInterestPaid: 0,
      timelineBalances,
      perDebtPayoffMonth: new Map(state.map((s) => [s.debt.id, null])),
      perDebtInterest: new Map(state.map((s) => [s.debt.id, 0])),
      anyUnresolved: true,
    };
  }

  let freedMinimumsPool = 0;
  let month = 0;

  while (month < MAX_SIMULATION_MONTHS) {
    const remainingActive = state.filter((s) => s.balance > 0.01);
    if (remainingActive.length === 0) break;
    month += 1;

    // 1. Aplicar interés mensual
    for (const item of remainingActive) {
      if (item.rate > 0) {
        const interest = item.balance * item.rate;
        item.balance += interest;
        item.interestPaid += interest;
        totalInterestPaid += interest;
      }
    }

    // 2. Pagar mínimos de cada deuda activa
    let extraPool = Math.max(0, extraMonthlyBudget) + (cascade ? freedMinimumsPool : 0);

    for (const item of remainingActive) {
      const minPay = Math.max(0, item.debt.monthlyPayment);
      if (minPay <= 0) continue;
      const payment = Math.min(item.balance, minPay);
      item.balance -= payment;
      // En modo cascada, el sobrante de una cuota mínima en el mes de cierre también acelera la siguiente
      if (cascade && minPay > payment) {
        extraPool += minPay - payment;
      }
      if (item.balance <= 0.01) {
        item.balance = 0;
        if (item.payoffMonth === null) {
          item.payoffMonth = month;
          if (cascade) {
            freedMinimumsPool += minPay;
          }
        }
      }
    }

    // 3. Dirigir todo el abono extra + cuotas liberadas a la deuda prioritaria activa
    if (extraPool > 0.01) {
      for (const item of state) {
        if (item.balance <= 0.01 || extraPool <= 0.01) continue;
        const apply = Math.min(item.balance, extraPool);
        item.balance -= apply;
        extraPool -= apply;
        if (item.balance <= 0.01) {
          item.balance = 0;
          if (item.payoffMonth === null) {
            item.payoffMonth = month;
            if (cascade) {
              freedMinimumsPool += Math.max(0, item.debt.monthlyPayment);
            }
          }
        }
      }
    }

    const totalRemaining = state.reduce((acc, s) => acc + s.balance, 0);
    timelineBalances.push(Math.round(totalRemaining * 100) / 100);
  }

  const anyUnresolved = state.some((s) => s.balance > 0.01);
  return {
    totalMonths: anyUnresolved ? null : month,
    totalInterestPaid: Math.round(totalInterestPaid * 100) / 100,
    timelineBalances,
    perDebtPayoffMonth: new Map(state.map((s) => [s.debt.id, s.payoffMonth])),
    perDebtInterest: new Map(state.map((s) => [s.debt.id, Math.round(s.interestPaid * 100) / 100])),
    anyUnresolved,
  };
}

export function simulateDebtPayoff(params: {
  debts: DebtItem[];
  extraMonthlyBudget: number;
  strategy: DebtStrategyMode;
  startMonthKey: string;
}): DebtPayoffSimulation {
  const { debts, strategy, startMonthKey } = params;
  const extraMonthlyBudget = Math.max(0, Math.round((params.extraMonthlyBudget || 0) * 100) / 100);
  const activeDebts = debts.filter((d) => d.remainingAmount > 0);

  const totalMonthlyMinimums =
    Math.round(activeDebts.reduce((acc, d) => acc + Math.max(0, d.monthlyPayment), 0) * 100) / 100;
  const monthlyInterestBurn =
    Math.round(
      activeDebts.reduce(
        (acc, d) => acc + computeMonthlyInterestCost(d.remainingAmount, d.interestRate),
        0
      ) * 100
    ) / 100;

  const hasInsufficientPayments = activeDebts.some((d) => {
    const est = computeAmortizationMonths(d.remainingAmount, d.monthlyPayment, d.interestRate);
    return est.insufficientPayment;
  });

  if (activeDebts.length === 0) {
    return {
      strategy,
      extraMonthlyBudget,
      orderedPlan: [],
      totalMonths: 0,
      debtFreeMonthKey: startMonthKey,
      totalInterestPaid: 0,
      totalMonthlyMinimums: 0,
      monthlyInterestBurn: 0,
      baselineMonths: 0,
      baselineInterest: 0,
      monthsSaved: 0,
      interestSaved: 0,
      hasInsufficientPayments: false,
      monthlyTimeline: [
        {
          monthIndex: 0,
          monthKey: startMonthKey,
          label: 'Hoy',
          conPlan: 0,
          soloMinimos: 0,
        },
      ],
      strategyComparison: [],
      recommendedStrategy: 'avalanche',
      recommendationReason: '¡No tienes deudas activas registradas!',
    };
  }

  // Baseline: solo pagos mínimos, sin cascada ni abono extra
  const baselineRun = runPayoffSimulation({
    activeDebts,
    extraMonthlyBudget: 0,
    strategy,
    cascade: false,
  });

  // Plan elegido: con efecto cascada + abono extra
  const planRun = runPayoffSimulation({
    activeDebts,
    extraMonthlyBudget,
    strategy,
    cascade: true,
  });

  const ordered = [...activeDebts].sort((a, b) => compareByStrategy(a, b, strategy));
  const orderedPlan: DebtPayoffOrderItem[] = ordered.map((debt, idx) => {
    const rank = idx + 1;
    const payoffMonthIndex = planRun.perDebtPayoffMonth.get(debt.id) ?? null;
    const cashFlowIndex =
      debt.monthlyPayment > 0
        ? Math.round((debt.remainingAmount / debt.monthlyPayment) * 10) / 10
        : 999;

    return {
      rank,
      debtId: debt.id,
      name: debt.name,
      institution: debt.institution,
      remainingAmount: debt.remainingAmount,
      interestRate: debt.interestRate,
      monthlyPayment: debt.monthlyPayment,
      monthlyInterestCost: computeMonthlyInterestCost(debt.remainingAmount, debt.interestRate),
      payoffMonthIndex,
      payoffMonthKey:
        payoffMonthIndex !== null ? shiftMonthKey(startMonthKey, payoffMonthIndex) : null,
      totalInterestPaid: planRun.perDebtInterest.get(debt.id) ?? 0,
      cashFlowIndex,
      reason: getPriorityReason(debt, rank, strategy),
    };
  });

  // Timeline (muestreada si es muy larga para mantener la gráfica legible)
  const rawMaxLen = Math.max(
    planRun.timelineBalances.length,
    Math.min(baselineRun.timelineBalances.length, 61)
  );
  const cappedLen = Math.min(rawMaxLen, 61);
  const stride = cappedLen > 24 ? Math.ceil(cappedLen / 24) : 1;
  const monthlyTimeline: DebtTimelinePoint[] = [];

  for (let i = 0; i < cappedLen; i++) {
    const isLast = i === cappedLen - 1;
    if (i !== 0 && !isLast && i % stride !== 0) continue;
    const mk = shiftMonthKey(startMonthKey, i);
    const planVal =
      i < planRun.timelineBalances.length ? planRun.timelineBalances[i] : 0;
    const baseVal =
      i < baselineRun.timelineBalances.length
        ? baselineRun.timelineBalances[i]
        : 0;
    monthlyTimeline.push({
      monthIndex: i,
      monthKey: mk,
      label: i === 0 ? 'Hoy' : formatShortMonthLabel(mk),
      conPlan: planVal,
      soloMinimos: baseVal,
    });
  }

  // Comparativa entre las 3 estrategias principales
  const modes: Exclude<DebtStrategyMode, 'urgency'>[] = ['avalanche', 'snowball', 'cashflow'];
  const strategyComparison: StrategySummaryComparison[] = modes.map((mode) => {
    const sim = runPayoffSimulation({
      activeDebts,
      extraMonthlyBudget,
      strategy: mode,
      cascade: true,
    });
    const sortedMode = [...activeDebts].sort((a, b) => compareByStrategy(a, b, mode));
    return {
      strategy: mode,
      label: getStrategyLabel(mode),
      totalMonths: sim.totalMonths,
      debtFreeMonthKey:
        sim.totalMonths !== null ? shiftMonthKey(startMonthKey, sim.totalMonths) : null,
      totalInterestPaid: sim.totalInterestPaid,
      firstDebtName: sortedMode[0]?.name ?? '',
    };
  });

  // Recomendación automática basada en tasas e impacto en intereses
  const avalancheComp = strategyComparison.find((c) => c.strategy === 'avalanche')!;
  const snowballComp = strategyComparison.find((c) => c.strategy === 'snowball')!;
  const maxInterestDiff = snowballComp.totalInterestPaid - avalancheComp.totalInterestPaid;
  const hasRates = activeDebts.some((d) => d.interestRate > 0);
  const recommendedStrategy: Exclude<DebtStrategyMode, 'urgency'> = !hasRates
    ? 'snowball'
    : maxInterestDiff > 0
      ? 'avalanche'
      : 'snowball';

  const recommendationReason = !hasRates
    ? 'Registra la tasa E.A. % en tus deudas para calcular intereses exactos. Mientras tanto, Bola de Nieve libera cuotas más rápido.'
    : maxInterestDiff > 0
      ? `Avalancha te ahorra aproximadamente ${Math.round(maxInterestDiff).toLocaleString('es-CO')} en intereses frente a Bola de Nieve.`
      : 'Ambas estrategias generan un interés similar; Bola de Nieve te dará victorias rápidas psicológicas.';

  const monthsSaved =
    baselineRun.totalMonths !== null && planRun.totalMonths !== null
      ? Math.max(0, baselineRun.totalMonths - planRun.totalMonths)
      : 0;
  const interestSaved =
    !baselineRun.anyUnresolved && !planRun.anyUnresolved
      ? Math.max(0, Math.round((baselineRun.totalInterestPaid - planRun.totalInterestPaid) * 100) / 100)
      : 0;

  return {
    strategy,
    extraMonthlyBudget,
    orderedPlan,
    totalMonths: planRun.totalMonths,
    debtFreeMonthKey:
      planRun.totalMonths !== null ? shiftMonthKey(startMonthKey, planRun.totalMonths) : null,
    totalInterestPaid: planRun.totalInterestPaid,
    totalMonthlyMinimums,
    monthlyInterestBurn,
    baselineMonths: baselineRun.totalMonths,
    baselineInterest: baselineRun.totalInterestPaid,
    monthsSaved,
    interestSaved,
    hasInsufficientPayments,
    monthlyTimeline,
    strategyComparison,
    recommendedStrategy,
    recommendationReason,
  };
}
