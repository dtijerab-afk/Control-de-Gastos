import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  ChevronRight,
  Gauge,
  PieChart as PieChartIcon,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  formatShortMonthLabel,
  getRecentMonthKeys,
  shiftMonthKey,
} from '../lib/financeUtils';
import {
  computeDebtReductionHistory,
  computeEmergencyFundStatus,
  computeExpensePareto,
} from '../lib/reportsAnalytics';
import type { NavSection } from '../types/finance';

interface AnalyticsViewProps {
  selectedMonth: string;
  alertThresholdPct: number;
  onSelectMonth: (monthKey: string) => void;
  onNavigate?: (section: NavSection) => void;
}

type ReportTab = 'resumen' | 'pareto' | 'deuda' | 'tendencia';

export function AnalyticsView({
  selectedMonth,
  alertThresholdPct,
  onSelectMonth,
  onNavigate,
}: AnalyticsViewProps) {
  const { transactions, categories, debts, fixedExpenses, savingsPlan, currency } = useFinance();
  const { isDark } = useTheme();
  const [monthsSpan, setMonthsSpan] = useState<6 | 12>(6);
  const [activeTab, setActiveTab] = useState<ReportTab>('resumen');

  const categoryMap = useMemo(() => {
    const map = new Map<string, { color: string; monthlyBudget: number; name: string }>();
    for (const c of categories) {
      map.set(c.id, { color: c.color, monthlyBudget: c.monthlyBudget, name: c.name });
    }
    return map;
  }, [categories]);

  const monthlySeries = useMemo(() => {
    const keys = getRecentMonthKeys(selectedMonth, monthsSpan);
    const buckets = new Map<
      string,
      { ingresos: number; gastos: number; q1Gastos: number; q2Gastos: number }
    >();
    for (const k of keys) {
      buckets.set(k, { ingresos: 0, gastos: 0, q1Gastos: 0, q2Gastos: 0 });
    }
    for (const tx of transactions) {
      const b = buckets.get(tx.monthKey);
      if (!b) continue;
      if (tx.type === 'ingreso') {
        b.ingresos += tx.amount;
      } else {
        b.gastos += tx.amount;
        if (tx.quincena === 1) b.q1Gastos += tx.amount;
        else b.q2Gastos += tx.amount;
      }
    }
    return keys.map((monthKey) => {
      const b = buckets.get(monthKey)!;
      const balance = Math.round((b.ingresos - b.gastos) * 100) / 100;
      const savingsRate = b.ingresos > 0 ? Math.round((balance / b.ingresos) * 1000) / 10 : 0;
      return {
        monthKey,
        label: formatShortMonthLabel(monthKey),
        ingresos: Math.round(b.ingresos * 100) / 100,
        gastos: Math.round(b.gastos * 100) / 100,
        balance,
        savingsRate,
        q1Gastos: Math.round(b.q1Gastos * 100) / 100,
        q2Gastos: Math.round(b.q2Gastos * 100) / 100,
      };
    });
  }, [selectedMonth, monthsSpan, transactions]);

  const monthDelta = useMemo(() => {
    const prevKey = shiftMonthKey(selectedMonth, -1);
    const currExpense = transactions
      .filter((t) => t.monthKey === selectedMonth && t.type === 'gasto')
      .reduce((acc, t) => acc + t.amount, 0);
    const prevExpense = transactions
      .filter((t) => t.monthKey === prevKey && t.type === 'gasto')
      .reduce((acc, t) => acc + t.amount, 0);
    const pct = prevExpense > 0 ? ((currExpense - prevExpense) / prevExpense) * 100 : null;
    return { currExpense, prevExpense, pct, prevLabel: formatShortMonthLabel(prevKey) };
  }, [transactions, selectedMonth]);

  const expenseBreakdown = useMemo(() => {
    const monthExpenses = transactions.filter(
      (t) => t.monthKey === selectedMonth && t.type === 'gasto'
    );
    const total = monthExpenses.reduce((acc, t) => acc + t.amount, 0);
    const byCategory = new Map<string, { id: string; name: string; color: string; amount: number }>();

    for (const tx of monthExpenses) {
      const meta = categoryMap.get(tx.categoryId);
      const existing = byCategory.get(tx.categoryId);
      if (existing) {
        existing.amount += tx.amount;
      } else {
        byCategory.set(tx.categoryId, {
          id: tx.categoryId,
          name: meta?.name ?? tx.categoryName,
          color: meta?.color ?? '#334155',
          amount: tx.amount,
        });
      }
    }

    const items = Array.from(byCategory.values())
      .sort((a, b) => b.amount - a.amount)
      .map((item) => ({
        ...item,
        amount: Math.round(item.amount * 100) / 100,
        percent: total > 0 ? (item.amount / total) * 100 : 0,
      }));

    return { items, total };
  }, [transactions, selectedMonth, categoryMap]);

  const pareto = useMemo(
    () =>
      computeExpensePareto({
        transactions,
        categories,
        selectedMonth,
      }),
    [transactions, categories, selectedMonth]
  );

  const debtHistory = useMemo(
    () =>
      computeDebtReductionHistory({
        debts,
        transactions,
        selectedMonth,
        monthsSpan,
      }),
    [debts, transactions, selectedMonth, monthsSpan]
  );

  const emergencyStatus = useMemo(
    () =>
      computeEmergencyFundStatus({
        savingsPlan,
        fixedExpenses,
        transactions,
        selectedMonth,
      }),
    [savingsPlan, fixedExpenses, transactions, selectedMonth]
  );

  const budgetRows = useMemo(() => {
    const gastoCategories = categories.filter((c) => c.type === 'gasto' && c.monthlyBudget > 0);
    const spendByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.monthKey === selectedMonth && tx.type === 'gasto') {
        spendByCat.set(tx.categoryId, (spendByCat.get(tx.categoryId) ?? 0) + tx.amount);
      }
    }
    return gastoCategories
      .map((cat) => {
        const spent = spendByCat.get(cat.id) ?? 0;
        const pct = cat.monthlyBudget > 0 ? (spent / cat.monthlyBudget) * 100 : 0;
        const remaining = cat.monthlyBudget - spent;
        return {
          id: cat.id,
          name: cat.name,
          color: cat.color,
          budget: cat.monthlyBudget,
          spent,
          pct,
          remaining,
        };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [categories, transactions, selectedMonth]);

  const gridStroke = isDark ? '#182C46' : '#E2E8F0';
  const tickFill = isDark ? '#94A3B8' : '#475569';
  const tooltipBg = isDark
    ? 'bg-[#1C1C1E] border-white/15'
    : 'bg-white border-slate-200';

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* Apple Clean Header + Sub-tabs */}
      <section className="mf-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11px] font-semibold">
              Inteligencia financiera
            </span>
            <h2 className="text-2xl sm:text-[26px] font-bold font-display tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
              Reportes · {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6E73] dark:text-[#98989D]">
              Tendencia mensual, Pareto 80/20 y evolución real de tus deudas.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] rounded-full w-full sm:w-fit">
            <button
              type="button"
              onClick={() => setMonthsSpan(6)}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                monthsSpan === 6
                  ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white shadow-xs'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              6 meses
            </button>
            <button
              type="button"
              onClick={() => setMonthsSpan(12)}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                monthsSpan === 12
                  ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white shadow-xs'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              12 meses
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {(
            [
              { id: 'resumen', label: 'Resumen' },
              { id: 'pareto', label: 'Pareto 80/20' },
              { id: 'deuda', label: 'Deuda real' },
              { id: 'tendencia', label: 'Tendencia' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                  : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* TAB 1: Resumen (mockup screen 4) */}
      {activeTab === 'resumen' && (
        <div className="space-y-4">
          {/* Gastos del mes vs mes anterior */}
          <section className="mf-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Gastos de {formatMonthLabel(selectedMonth)}
              </p>
              <p className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-white mt-0.5">
                {formatCurrency(monthDelta.currExpense, currency)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {monthDelta.pct !== null ? (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-full ${
                    monthDelta.pct <= 0
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#34C759] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-400/25'
                      : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-400/25'
                  }`}
                >
                  {monthDelta.pct <= 0 ? (
                    <TrendingDown className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingUp className="w-3.5 h-3.5" />
                  )}
                  {monthDelta.pct > 0 ? '+' : ''}
                  {monthDelta.pct.toFixed(1)}% vs. {monthDelta.prevLabel}
                </span>
              ) : (
                <span className="px-3 py-1.5 text-xs font-semibold rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                  Sin base en {monthDelta.prevLabel}
                </span>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Donut with center total */}
            <section className="lg:col-span-5 mf-card p-4 sm:p-5 flex flex-col">
              <div className="flex items-center gap-2.5 mb-3">
                <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <PieChartIcon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                    Distribución por categoría
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {expenseBreakdown.items.length} categorías con gasto
                  </p>
                </div>
              </div>

              {expenseBreakdown.items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-8 text-center">
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs">
                    No hay gastos registrados en {formatMonthLabel(selectedMonth)}.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 flex-1">
                  <div className="relative h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={expenseBreakdown.items}
                          dataKey="amount"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={2}
                        >
                          {expenseBreakdown.items.map((entry) => (
                            <Cell
                              key={entry.id}
                              fill={entry.color}
                              stroke={isDark ? '#1C1C1E' : '#FFFFFF'}
                              strokeWidth={2}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const item = payload[0].payload as (typeof expenseBreakdown.items)[number];
                            return (
                              <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs`}>
                                <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{item.name}</p>
                                <p className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
                                  {formatCurrency(item.amount, currency)} ({item.percent.toFixed(1)}%)
                                </p>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Gastos
                      </span>
                      <span className="text-sm font-mono font-bold text-[#1D1D1F] dark:text-white tabular-nums">
                        {formatCompactCurrency(expenseBreakdown.total, currency)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {expenseBreakdown.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {item.name}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-[#1D1D1F] dark:text-white tabular-nums shrink-0">
                          {item.percent.toFixed(0)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 6/12-month Evolución de gastos bar chart (Screen 4: active month green, past mint) */}
            <section className="lg:col-span-7 mf-card p-4 sm:p-5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-[#34C759] dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <BarChart3 className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                      Evolución de gastos (últimos {monthsSpan} meses)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Toca cualquier barra para inspeccionar ese mes
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#34C759]" />
                  Mes seleccionado
                </span>
              </div>

              <div className="h-60 sm:h-68 w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={monthlySeries}
                    margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                    onClick={(state) => {
                      const key = (state as { activePayload?: { payload?: { monthKey?: string } }[] })
                        ?.activePayload?.[0]?.payload?.monthKey;
                      if (key) onSelectMonth(key);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 12, fontWeight: 600 }} />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={60}
                      tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif', fontWeight: 600 }}
                      tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                    />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(34, 197, 94, 0.08)' : '#F1F5F9' }}
                      content={({ active, payload, label }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload as (typeof monthlySeries)[number];
                        return (
                          <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs space-y-1`}>
                            <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{label}</p>
                            <p className="font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                              Gastos: {formatCurrency(row.gastos, currency)}
                            </p>
                            <p className="font-mono font-semibold tabular-nums text-[#34C759]">
                              Ingresos: +{formatCurrency(row.ingresos, currency)}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="gastos" radius={[8, 8, 0, 0]} maxBarSize={38}>
                      {monthlySeries.map((entry) => (
                        <Cell
                          key={entry.monthKey}
                          fill={
                            entry.monthKey === selectedMonth
                              ? '#34C759'
                              : isDark
                                ? '#34D399'
                                : '#6EE7B7'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* CTA Card to Ahorros / Fondo de emergencia (mockup screen 4) */}
          <button
            type="button"
            onClick={() => onNavigate?.('ahorro')}
            className="w-full text-left mf-card p-4 sm:p-5 hover:border-[#34C759]/60 transition-all flex items-center justify-between gap-3 group"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-[#34C759] dark:text-emerald-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5.5 h-5.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-[#1D1D1F] dark:text-white leading-tight">
                  Metas financieras
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {emergencyStatus.monthsCovered > 0
                    ? `Fondo de emergencia: ${emergencyStatus.monthsCovered.toFixed(1)} meses cubiertos`
                    : 'Ahorro, fondo de emergencia y más'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#34C759] shrink-0 transition-colors" />
          </button>
        </div>
      )}

      {/* TAB 2: Pareto 80/20 */}
      {activeTab === 'pareto' && (
        <section className="mf-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100">
                Principio de Pareto 80/20 — ¿Dónde se concentra tu gasto?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ordenado de mayor a menor impacto en {formatMonthLabel(selectedMonth)}.
              </p>
            </div>
            {pareto.vitalCount > 0 && (
              <span className="px-3 py-1.5 text-xs font-bold rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-400/30 w-fit">
                {pareto.vitalCount} {pareto.vitalCount === 1 ? 'categoría concentra' : 'categorías concentran'} el{' '}
                {pareto.vitalSharePct.toFixed(1)}% de tu gasto
              </span>
            )}
          </div>

          {pareto.items.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              Aún no hay gastos en {formatMonthLabel(selectedMonth)} para calcular el Pareto.
            </p>
          ) : (
            <>
              <div className="h-72 sm:h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={pareto.items} margin={{ top: 10, right: 12, left: 0, bottom: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                      height={54}
                      tick={{ fill: tickFill, fontSize: 11, fontWeight: 600 }}
                    />
                    <YAxis
                      yAxisId="left"
                      axisLine={false}
                      tickLine={false}
                      width={64}
                      tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif' }}
                      tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                      tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif' }}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload as (typeof pareto.items)[number];
                        return (
                          <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs space-y-1`}>
                            <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{row.name}</p>
                            <p className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                              {formatCurrency(row.amount, currency)} ({row.sharePct.toFixed(1)}%)
                            </p>
                            <p className="font-mono font-bold text-amber-600 dark:text-amber-400">
                              Acumulado: {row.cumulativePct.toFixed(1)}%
                            </p>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine
                      yAxisId="right"
                      y={80}
                      stroke="#F59E0B"
                      strokeDasharray="5 4"
                      label={{ value: '80%', fill: '#D97706', fontSize: 11, position: 'insideTopRight' }}
                    />
                    <Bar yAxisId="left" dataKey="amount" radius={[5, 5, 0, 0]} maxBarSize={42}>
                      {pareto.items.map((item) => (
                        <Cell
                          key={item.categoryId}
                          fill={item.isVitalFew ? '#1D1D1F' : '#94A3B8'}
                        />
                      ))}
                    </Bar>
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativePct"
                      stroke="#34C759"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#34C759' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/8">
                {pareto.items.map((item) => (
                  <div key={item.categoryId} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                      {item.isVitalFew && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-black/[0.06] dark:bg-sky-500/20 text-[#1D1D1F] dark:text-sky-200 shrink-0">
                          Top 80%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.sharePct.toFixed(1)}% · acum {item.cumulativePct.toFixed(0)}%
                      </span>
                      <span className="font-bold text-[#1D1D1F] dark:text-white">
                        {formatCurrency(item.amount, currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: Deuda real */}
      {activeTab === 'deuda' && (
        <section className="mf-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100">
                ¿Realmente está bajando tu deuda? ({monthsSpan} meses)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Reconstrucción con tus abonos registrados y saldo actual total.
              </p>
            </div>
            <span
              className={`px-3 py-1.5 text-xs font-bold rounded-full w-fit ${
                debtHistory.trend === 'bajando'
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#34C759] border border-emerald-200 dark:border-emerald-400/25'
                  : 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              {debtHistory.trend === 'bajando'
                ? `Bajando (−${debtHistory.reductionPct.toFixed(1)}%)`
                : debtHistory.trend === 'estable'
                  ? 'Sin abonos en este periodo'
                  : 'Sin deudas registradas'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#081525] border border-slate-200/70 dark:border-white/10">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Inicio periodo</p>
              <p className="text-sm sm:text-base font-mono font-bold text-[#1D1D1F] dark:text-white mt-0.5 truncate">
                {formatCurrency(debtHistory.startBalance, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Saldo actual</p>
              <p className="text-sm sm:text-base font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5 truncate">
                {formatCurrency(debtHistory.currentBalance, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Reducido</p>
              <p className="text-sm sm:text-base font-mono font-bold text-[#34C759] mt-0.5 truncate">
                {formatCurrency(debtHistory.totalReduced, currency)}
              </p>
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={debtHistory.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="debtBalanceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E11D48" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#E11D48" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 12, fontWeight: 600 }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={66}
                  tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif' }}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0].payload as (typeof debtHistory.points)[number];
                    return (
                      <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs space-y-0.5`}>
                        <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{label}</p>
                        <p className="font-mono font-bold text-rose-600 dark:text-rose-400">
                          Saldo: {formatCurrency(row.balance, currency)}
                        </p>
                        <p className="font-mono text-[#34C759]">
                          Abonado: {formatCurrency(row.paidInMonth, currency)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="balance"
                  stroke="#E11D48"
                  strokeWidth={2.5}
                  fill="url(#debtBalanceFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* TAB 4: Tendencia + Presupuestos */}
      {activeTab === 'tendencia' && (
        <div className="space-y-4">
          <section className="mf-card p-4 sm:p-5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                    Ingresos vs. Gastos ({monthsSpan} meses)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Toca cualquier barra para inspeccionar ese mes
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#34C759]" />
                  Ingresos
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1D1D1F] dark:bg-rose-400" />
                  Gastos
                </span>
              </div>
            </div>
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlySeries}
                  margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                  onClick={(state) => {
                    const key = (state as { activePayload?: { payload?: { monthKey?: string } }[] })
                      ?.activePayload?.[0]?.payload?.monthKey;
                    if (key) onSelectMonth(key);
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 12, fontWeight: 600 }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={64}
                    tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif', fontWeight: 600 }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(34, 197, 94, 0.08)' : '#F1F5F9' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const row = payload[0].payload as (typeof monthlySeries)[number];
                      return (
                        <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs space-y-1`}>
                          <p className="font-bold text-[#1D1D1F] dark:text-slate-100">{label}</p>
                          <p className="font-mono font-semibold tabular-nums text-[#34C759]">
                            Ingresos: +{formatCurrency(row.ingresos, currency)}
                          </p>
                          <p className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                            Gastos: −{formatCurrency(row.gastos, currency)}
                          </p>
                          <p className="font-mono font-bold tabular-nums text-[#1D1D1F] dark:text-slate-100 pt-1 border-t border-slate-100 dark:border-white/10">
                            Balance: {row.balance >= 0 ? '+' : '−'}
                            {formatCurrency(Math.abs(row.balance), currency)} ({row.savingsRate}%)
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="ingresos" fill="#34C759" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="gastos" fill={isDark ? '#FB7185' : '#1D1D1F'} radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="mf-card p-4 sm:p-5">
            <div className="flex items-center gap-2.5 mb-3.5">
              <span className="w-8 h-8 rounded-xl bg-[#34C759]/12 text-[#34C759] flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                  Balance neto mensual ({monthsSpan} meses)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Diferencia entre ingresos y gastos por mes
                </p>
              </div>
            </div>
            <div className="h-60 sm:h-68 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="netBalanceFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34C759" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#34C759" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 12, fontWeight: 600 }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={66}
                    tick={{ fill: tickFill, fontSize: 11, fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif', fontWeight: 600 }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                  />
                  <ReferenceLine y={0} stroke={isDark ? '#475569' : '#94A3B8'} strokeDasharray="4 4" />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const row = payload[0].payload as (typeof monthlySeries)[number];
                      return (
                        <div className={`${tooltipBg} border rounded-lg px-3 py-2 shadow-sm text-xs`}>
                          <p className="font-bold text-[#1D1D1F] dark:text-slate-100 mb-1">{label}</p>
                          <p className={`font-mono font-bold tabular-nums ${row.balance >= 0 ? 'text-[#34C759]' : 'text-rose-600'}`}>
                            {row.balance >= 0 ? '+' : '−'}
                            {formatCurrency(Math.abs(row.balance), currency)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="balance"
                    stroke="#34C759"
                    strokeWidth={2.5}
                    fill="url(#netBalanceFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="mf-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-black/[0.05] dark:bg-emerald-500/15 text-[#1D1D1F] dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Gauge className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#1D1D1F] dark:text-slate-100 leading-tight">
                    Cumplimiento de presupuestos
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {formatMonthLabel(selectedMonth)} frente a límites mensuales
                  </p>
                </div>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('presupuesto')}
                  className="text-xs font-bold text-[#34C759] hover:underline whitespace-nowrap"
                >
                  Editar topes
                </button>
              )}
            </div>

            {budgetRows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-3">
                Aún no has asignado presupuestos. Defínelos en Presupuesto de gastos.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/8">
                {budgetRows.map((row) => {
                  const overBudget = row.remaining < 0;
                  const warning = !overBudget && row.pct >= alertThresholdPct;
                  return (
                    <div key={row.id} className="py-2.5 first:pt-0.5 last:pb-0.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="text-sm font-bold text-[#1D1D1F] dark:text-slate-100 truncate">
                            {row.name}
                          </span>
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          <span className="font-bold text-[#1D1D1F] dark:text-slate-100">
                            {formatCurrency(row.spent, currency)}
                          </span>{' '}
                          / {formatCurrency(row.budget, currency)} ({Math.round(row.pct)}%)
                        </div>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 dark:bg-white/10 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            overBudget
                              ? 'bg-rose-500'
                              : warning
                                ? 'bg-amber-500'
                                : 'bg-[#34C759]'
                          }`}
                          style={{ width: `${Math.min(100, row.pct)}%` }}
                        />
                      </div>
                      <p
                        className={`inline-flex items-center gap-1 text-xs ${
                          overBudget
                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                            : warning
                              ? 'text-amber-600 dark:text-amber-400 font-bold'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {overBudget && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                        {warning && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>
                          {overBudget
                            ? `Excedido por ${formatCurrency(Math.abs(row.remaining), currency)}`
                            : warning
                              ? `Cerca del límite · Restan ${formatCurrency(row.remaining, currency)}`
                              : `Disponible ${formatCurrency(row.remaining, currency)}`}
                        </span>
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
