import { formatShortMonthLabel, shiftMonthKey } from './financeUtils';
import type { DebtItem } from './debtsStore';

export type DebtStrategyMode = 'avalanche' | 'snowball' | 'cashflow' | 'urgency';

export interface DebtOneTimeInjection {
  id: string;
  label: string;
  monthKey: string; // YYYY-MM
  amount: number;
}

export interface DebtPlanConfig {
  strategy: DebtStrategyMode;
  extraMonthlyBudget: number;
  oneTimeInjections?: DebtOneTimeInjection[];
}

export const DEFAULT_DEBT_PLAN_CONFIG: DebtPlanConfig = {
  strategy: 'avalanche',
  extraMonthlyBudget: 0,
  oneTimeInjections: [],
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
  totalInjectionsAmount: number;
  injectionMonthsSaved: number;
  injectionInterestSaved: number;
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

export interface ConsolidationInput {
  selectedDebts: DebtItem[];
  newAnnualEaPct: number;
  termMonths: number;
  monthlyInsuranceOrFee?: number;
}

export interface ConsolidationComparison {
  selectedCount: number;
  totalPrincipal: number;
  currentWeightedEaPct: number;
  currentMonthlyPayment: number;
  currentMonths: number | null;
  currentTotalInterest: number;
  newAnnualEaPct: number;
  newMonthlyRatePct: number;
  termMonths: number;
  monthlyInsuranceOrFee: number;
  newBaseMonthlyPayment: number;
  newMonthlyPayment: number;
  newTotalInterest: number;
  newTotalFees: number;
  monthlyCashFlowSavings: number; // positive = menor cuota mensual
  totalInterestSavings: number; // positive = ahorra intereses+seguros vs actual
  verdict: 'conviene' | 'alivia_flujo_mas_interes' | 'no_conviene';
  verdictSummary: string;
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
    return { ...DEFAULT_DEBT_PLAN_CONFIG, oneTimeInjections: [] };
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

  const oneTimeInjections: DebtOneTimeInjection[] = Array.isArray(obj.oneTimeInjections)
    ? obj.oneTimeInjections
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx) => {
          const amt = Number(item.amount ?? 0);
          const mk = typeof item.monthKey === 'string' ? item.monthKey.trim() : '';
          return {
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim().slice(0, 64)
                : `inj_${idx}`,
            label:
              typeof item.label === 'string' && item.label.trim()
                ? item.label.trim().slice(0, 60)
                : 'Abono extra',
            monthKey: mk,
            amount: Number.isFinite(amt) && amt > 0 && amt <= 1_000_000_000 ? Math.round(amt * 100) / 100 : 0,
          };
        })
        .filter((item) => /^[0-9]{4}-[0-9]{2}$/.test(item.monthKey) && item.amount > 0)
        .slice(0, 6)
    : [];

  return { strategy, extraMonthlyBudget, oneTimeInjections };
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
  startMonthKey?: string;
  oneTimeInjections?: DebtOneTimeInjection[];
}): SimRunResult {
  const { activeDebts, extraMonthlyBudget, strategy, cascade, startMonthKey, oneTimeInjections } = params;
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

  const validInjections =
    cascade && Array.isArray(oneTimeInjections)
      ? oneTimeInjections.filter(
          (inj) =>
            inj &&
            Number.isFinite(inj.amount) &&
            inj.amount > 0 &&
            /^[0-9]{4}-[0-9]{2}$/.test(inj.monthKey)
        )
      : [];

  // Sin pagos configurados ni extra ni inyecciones -> imposible amortizar
  const totalMinimums = state.reduce((acc, s) => acc + Math.max(0, s.debt.monthlyPayment), 0);
  const totalInjections = validInjections.reduce((acc, i) => acc + i.amount, 0);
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
  if (totalMinimums + extraMonthlyBudget + totalInjections <= 0) {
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

    const currentMonthKey = startMonthKey ? shiftMonthKey(startMonthKey, month) : '';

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

    // 2b. Sumar abonos extraordinarios (prima junio/diciembre, bonos) que caen en este mes
    if (validInjections.length > 0 && currentMonthKey) {
      for (const inj of validInjections) {
        if (
          inj.monthKey === currentMonthKey ||
          (month === 1 && startMonthKey && inj.monthKey <= startMonthKey)
        ) {
          extraPool += inj.amount;
        }
      }
    }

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

    // 3. Dirigir todo el abono extra + cuotas liberadas + abonos extraordinarios a la deuda prioritaria activa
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
  oneTimeInjections?: DebtOneTimeInjection[];
}): DebtPayoffSimulation {
  const { debts, strategy, startMonthKey } = params;
  const extraMonthlyBudget = Math.max(0, Math.round((params.extraMonthlyBudget || 0) * 100) / 100);
  const oneTimeInjections = Array.isArray(params.oneTimeInjections)
    ? params.oneTimeInjections.filter(
        (i) => i && Number.isFinite(i.amount) && i.amount > 0 && /^[0-9]{4}-[0-9]{2}$/.test(i.monthKey)
      )
    : [];
  const totalInjectionsAmount = Math.round(
    oneTimeInjections.reduce((acc, i) => acc + i.amount, 0) * 100
  ) / 100;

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
      totalInjectionsAmount: 0,
      injectionMonthsSaved: 0,
      injectionInterestSaved: 0,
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

  // Baseline: solo pagos mínimos, sin cascada ni abono extra ni inyecciones
  const baselineRun = runPayoffSimulation({
    activeDebts,
    extraMonthlyBudget: 0,
    strategy,
    cascade: false,
  });

  // Plan elegido sin inyecciones (para medir impacto exacto de prima/bonos)
  const planWithoutInjections =
    oneTimeInjections.length > 0
      ? runPayoffSimulation({
          activeDebts,
          extraMonthlyBudget,
          strategy,
          cascade: true,
        })
      : null;

  // Plan elegido: con efecto cascada + abono extra + inyecciones
  const planRun = runPayoffSimulation({
    activeDebts,
    extraMonthlyBudget,
    strategy,
    cascade: true,
    startMonthKey,
    oneTimeInjections,
  });

  const injectionMonthsSaved =
    planWithoutInjections &&
    planWithoutInjections.totalMonths !== null &&
    planRun.totalMonths !== null
      ? Math.max(0, planWithoutInjections.totalMonths - planRun.totalMonths)
      : 0;

  const injectionInterestSaved =
    planWithoutInjections && !planWithoutInjections.anyUnresolved && !planRun.anyUnresolved
      ? Math.max(
          0,
          Math.round((planWithoutInjections.totalInterestPaid - planRun.totalInterestPaid) * 100) /
            100
        )
      : 0;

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
      startMonthKey,
      oneTimeInjections,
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
    totalInjectionsAmount,
    injectionMonthsSaved,
    injectionInterestSaved,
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

/** Compara mantener las deudas seleccionadas vs. consolidarlas en un crédito de Compra de Cartera. */
export function simulateDebtConsolidation(input: ConsolidationInput): ConsolidationComparison | null {
  const selectedDebts = input.selectedDebts.filter((d) => d.remainingAmount > 0);
  if (selectedDebts.length === 0) return null;

  const totalPrincipal =
    Math.round(selectedDebts.reduce((acc, d) => acc + d.remainingAmount, 0) * 100) / 100;
  const currentMonthlyPayment =
    Math.round(selectedDebts.reduce((acc, d) => acc + Math.max(0, d.monthlyPayment), 0) * 100) / 100;
  const currentWeightedEaPct =
    totalPrincipal > 0
      ? Math.round(
          (selectedDebts.reduce((acc, d) => acc + d.remainingAmount * Math.max(0, d.interestRate), 0) /
            totalPrincipal) *
            100
        ) / 100
      : 0;

  const currentRun = runPayoffSimulation({
    activeDebts: selectedDebts,
    extraMonthlyBudget: 0,
    strategy: 'avalanche',
    cascade: false,
  });

  const newAnnualEaPct = Math.max(0, Math.min(150, Number(input.newAnnualEaPct) || 0));
  const termMonths = Math.max(1, Math.min(240, Math.round(Number(input.termMonths) || 24)));
  const monthlyInsuranceOrFee = Math.max(0, Math.round((Number(input.monthlyInsuranceOrFee) || 0) * 100) / 100);

  const r = annualEaToMonthlyRate(newAnnualEaPct);
  const newBaseMonthlyPayment =
    r > 0
      ? Math.round(((totalPrincipal * r) / (1 - Math.pow(1 + r, -termMonths))) * 100) / 100
      : Math.round((totalPrincipal / termMonths) * 100) / 100;

  const newMonthlyPayment = Math.round((newBaseMonthlyPayment + monthlyInsuranceOrFee) * 100) / 100;
  const newTotalInterest = Math.max(
    0,
    Math.round((newBaseMonthlyPayment * termMonths - totalPrincipal) * 100) / 100
  );
  const newTotalFees = Math.round(monthlyInsuranceOrFee * termMonths * 100) / 100;
  const newTotalCostOverPrincipal = newTotalInterest + newTotalFees;

  const monthlyCashFlowSavings =
    Math.round((currentMonthlyPayment - newMonthlyPayment) * 100) / 100;
  const totalInterestSavings =
    !currentRun.anyUnresolved
      ? Math.round((currentRun.totalInterestPaid - newTotalCostOverPrincipal) * 100) / 100
      : 0;

  let verdict: ConsolidationComparison['verdict'];
  let verdictSummary: string;

  if (currentRun.anyUnresolved && newAnnualEaPct < currentWeightedEaPct) {
    verdict = 'conviene';
    verdictSummary =
      'Conviene claramente: hoy alguna cuota no alcanza a cubrir intereses y la compra de cartera te pone una fecha fija de salida con menor tasa.';
  } else if (totalInterestSavings > 0 && monthlyCashFlowSavings >= 0) {
    verdict = 'conviene';
    verdictSummary =
      'Conviene mucho: bajas tu cuota mensual y ahorras intereses totales (incluyendo seguros/cuota).';
  } else if (totalInterestSavings > 0) {
    verdict = 'conviene';
    verdictSummary =
      'Conviene en costo total: pagas menos intereses en total, aunque la cuota mensual queda un poco más alta.';
  } else if (monthlyCashFlowSavings > 0 && totalInterestSavings <= 0) {
    verdict = 'alivia_flujo_mas_interes';
    verdictSummary =
      'Alivia tu quincena, pero cuesta más en total por el plazo o los seguros. Úsalo solo si necesitas respiro mensual y haz abonos extra.';
  } else {
    verdict = 'no_conviene';
    verdictSummary =
      'No conviene con esas condiciones: subiría tu cuota y/o el costo total frente a mantener tu plan actual.';
  }

  return {
    selectedCount: selectedDebts.length,
    totalPrincipal,
    currentWeightedEaPct,
    currentMonthlyPayment,
    currentMonths: currentRun.totalMonths,
    currentTotalInterest: currentRun.totalInterestPaid,
    newAnnualEaPct,
    newMonthlyRatePct: Math.round(r * 10000) / 100,
    termMonths,
    monthlyInsuranceOrFee,
    newBaseMonthlyPayment,
    newMonthlyPayment,
    newTotalInterest,
    newTotalFees,
    monthlyCashFlowSavings,
    totalInterestSavings,
    verdict,
    verdictSummary,
  };
}
