import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  BrainCircuit,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Plus,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { AiAdvisorView } from './components/AiAdvisorView';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthScreen } from './components/AuthScreen';
import { BrandLogo } from './components/BrandLogo';
import { BudgetAlertBanner } from './components/BudgetAlertBanner';
import { CategoriesView } from './components/CategoriesView';
import { DebtsView } from './components/DebtsView';
import { FixedExpensesView } from './components/FixedExpensesView';
import { OverviewView } from './components/OverviewView';
import { QuincenaBudgetView } from './components/QuincenaBudgetView';
import { SavingsPlanView } from './components/SavingsPlanView';
import { TransactionModal } from './components/TransactionModal';
import { TransactionsView } from './components/TransactionsView';
import { useFinance } from './context/FinanceContext';
import { useTheme } from './context/ThemeContext';
import {
  computeMonthlyBudgetAlerts,
  loadBudgetAlertThreshold,
  saveBudgetAlertThreshold,
  type BudgetAlertItem,
} from './lib/budgetAlerts';
import {
  formatCurrency,
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getTodayDateStr,
  shiftMonthKey,
} from './lib/financeUtils';
import { computePaymentCalendar } from './lib/paymentCalendar';
import { updateUserPreferences } from './services/financeService';
import {
  CURRENCIES,
  type CurrencyCode,
  type NavSection,
  type QuincenaFilter,
  type Transaction,
} from './types/finance';

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'resumen', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'movimientos', label: 'Movimientos', icon: ListOrdered },
  { id: 'presupuesto', label: 'Presupuesto quincenal', icon: SlidersHorizontal },
  { id: 'fijos', label: 'Calendario de pagos', icon: CalendarClock },
  { id: 'deudas', label: 'Deudas', icon: CreditCard },
  { id: 'ahorro', label: 'Ahorros', icon: PiggyBank },
  { id: 'graficas', label: 'Reportes', icon: BarChart3 },
  { id: 'ia', label: 'Asesor IA', icon: BrainCircuit },
];

export default function App() {
  const {
    user,
    authReady,
    profile,
    transactions,
    categories,
    debts,
    fixedExpenses,
    currency,
    syncNotice,
    clearSyncNotice,
    signOutUser,
  } = useFinance();
  const { isDark, toggleTheme } = useTheme();

  const [activeNav, setActiveNav] = useState<NavSection>('resumen');
  const [debtsInitialTab, setDebtsInitialTab] = useState<'debts' | 'simulator' | 'statements'>('debts');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [selectedQuincena, setSelectedQuincena] = useState<QuincenaFilter>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [alertThresholdPct, setAlertThresholdPct] = useState<number>(() =>
    loadBudgetAlertThreshold()
  );
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [budgetToast, setBudgetToast] = useState<BudgetAlertItem[] | null>(null);

  const monthBudgetAlerts = useMemo(
    () =>
      computeMonthlyBudgetAlerts({
        monthKey: selectedMonth,
        transactions,
        categories,
        globalBudget: profile?.monthlyBudget ?? 0,
        thresholdPct: alertThresholdPct,
      }),
    [selectedMonth, transactions, categories, profile?.monthlyBudget, alertThresholdPct]
  );

  const paymentAlerts = useMemo(() => {
    const cal = computePaymentCalendar({
      selectedMonth,
      todayStr: getTodayDateStr(),
      fixedExpenses,
      debts,
    });
    return cal.events.filter((ev) => ev.status === 'overdue' || ev.status === 'due_soon');
  }, [selectedMonth, fixedExpenses, debts]);

  const totalBellCount = paymentAlerts.length + monthBudgetAlerts.length;

  const visibleBudgetAlerts = useMemo(
    () => monthBudgetAlerts.filter((a) => !dismissedAlertIds.includes(a.id)),
    [monthBudgetAlerts, dismissedAlertIds]
  );

  const hiddenAlertCount = monthBudgetAlerts.length - visibleBudgetAlerts.length;

  useEffect(() => {
    if (!budgetToast) return;
    const timer = window.setTimeout(() => setBudgetToast(null), 7000);
    return () => window.clearTimeout(timer);
  }, [budgetToast]);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [notifOpen]);

  const handleChangeAlertThreshold = (nextPct: number) => {
    setAlertThresholdPct(nextPct);
    saveBudgetAlertThreshold(nextPct);
    setDismissedAlertIds([]);
  };

  const handleDismissCurrentAlerts = () => {
    setDismissedAlertIds((prev) => {
      const next = new Set(prev);
      for (const item of monthBudgetAlerts) {
        next.add(item.id);
      }
      return Array.from(next);
    });
  };

  const handleBudgetAlertTriggered = (triggered: BudgetAlertItem[]) => {
    setBudgetToast(triggered);
    setDismissedAlertIds([]);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F2F6FA] dark:bg-[#061120] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size="md" tone={isDark ? 'light' : 'dark'} />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Cargando tu espacio financiero...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const currentMonthKey = getCurrentMonthKey();
  const activeNavLabel =
    activeNav === 'categorias'
      ? 'Ajustes y respaldo'
      : (NAV_ITEMS.find((i) => i.id === activeNav) ?? NAV_ITEMS[0]).label;

  const handleOpenNew = () => {
    setEditingTx(null);
    setModalOpen(true);
  };

  const handleEditTx = (tx: Transaction) => {
    setEditingTx(tx);
    setModalOpen(true);
  };

  const handleSelectNav = (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => {
    if (options?.debtsTab) {
      setDebtsInitialTab(options.debtsTab);
    } else if (section === 'deudas') {
      setDebtsInitialTab('debts');
    }
    setActiveNav(section);
    setMobileMenuOpen(false);
    setNotifOpen(false);
  };

  const userDisplayName = profile?.displayName || user.displayName || 'Mi cuenta';
  const userInitial = userDisplayName.trim().charAt(0).toUpperCase() || 'M';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#09182D] via-[#0D2342] to-[#08172B] text-slate-100 border-r border-white/10 shadow-xl lg:shadow-none">
      <div className="safe-top-pad border-b border-white/10 shrink-0">
        <div className="h-14 sm:h-16 px-4 sm:px-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleSelectNav('resumen')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/60 rounded-lg"
          >
            <BrandLogo size="sm" tone="light" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Cerrar menú"
            className="lg:hidden p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <nav aria-label="Navegación principal" className="flex-1 px-3 py-3.5 sm:py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              className={`w-full flex items-center gap-3 px-2.5 py-2.5 lg:py-2 text-base lg:text-sm font-bold lg:font-semibold rounded-xl transition-all whitespace-nowrap ${
                active
                  ? 'bg-[#22C55E]/15 text-white ring-1 ring-[#22C55E]/40 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <span
                className={`w-8 h-8 lg:w-7 lg:h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  active
                    ? 'bg-[#22C55E] text-[#052012]'
                    : 'bg-white/[0.06] text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="safe-bottom-pad border-t border-white/10 bg-black/20">
        <div className="p-3.5 space-y-2">
          <div className="flex items-center gap-2.5 px-1.5 pb-1">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-xl bg-[#22C55E]/20 ring-1 ring-[#22C55E]/35 text-[#86EFAC] font-display font-bold text-sm flex items-center justify-center shrink-0"
            >
              {userInitial}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate leading-tight">
                {userDisplayName}
              </p>
              <p className="text-xs text-slate-400 truncate mt-0.5">{user.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav('categorias')}
            className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl border transition-colors whitespace-nowrap ${
              activeNav === 'categorias'
                ? 'bg-[#22C55E]/20 text-white border-[#22C55E]/40'
                : 'text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border-white/10'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
            <span>Ajustes y respaldo</span>
          </button>

          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white/[0.06] border border-white/10 rounded-xl">
            <span className="text-[11px] font-semibold text-slate-300 whitespace-nowrap">
              Moneda
            </span>
            <select
              aria-label="Cambiar moneda principal"
              value={currency}
              onChange={(e) => {
                if (!user) return;
                void updateUserPreferences(user.uid, {
                  currency: e.target.value as CurrencyCode,
                });
              }}
              className="bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-[#0B1F3A] text-white">
                  {c.code}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 rounded-xl transition-colors whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2">
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              )}
              <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>
            </span>
            <span
              aria-hidden="true"
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                isDark ? 'bg-[#22C55E]/40 justify-end' : 'bg-white/20 justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <button
            type="button"
            onClick={signOutUser}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 rounded-xl transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F2F6FA] dark:bg-[#061120]">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-950/55 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[84vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar: Midnight Navy on mobile (preserving safe-top-strip), clean white/dark on desktop */}
        <header className="sticky top-0 z-30 bg-[#0B1F3A] text-white sm:bg-white/95 sm:dark:bg-[#0B1B30]/95 sm:text-slate-900 sm:dark:text-slate-100 sm:backdrop-blur-md border-b border-white/10 sm:border-slate-200/80 sm:dark:border-white/10 shadow-[0_2px_10px_rgba(9,24,45,0.18)] sm:shadow-[0_1px_4px_rgba(9,24,45,0.05)]">
          <div aria-hidden="true" className="safe-top-strip bg-[#0B1F3A]" />
          <div className="min-h-[3.75rem] pt-1.5 pb-1 sm:h-16 sm:py-0 px-2.5 sm:px-6 lg:px-8 flex items-center justify-between gap-1.5 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 shrink-0 sm:min-w-0 sm:shrink">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú de navegación"
                className="lg:hidden w-9 h-9 flex items-center justify-center text-white sm:text-[#0B1F3A] sm:dark:text-white rounded-xl bg-white/10 sm:bg-slate-100 sm:dark:bg-[#0D2342] border border-white/15 sm:border-slate-200 sm:dark:border-white/15 transition-colors shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => handleSelectNav('resumen')}
                aria-label="Ir al inicio de MoneyFlow"
                className="hidden sm:inline-flex lg:hidden items-center shrink-0 rounded-lg"
              >
                <BrandLogo size="xs" tone={isDark ? 'light' : 'dark'} showWordmark={false} />
              </button>
              <div className="hidden sm:flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="text-sm font-bold text-[#0B1F3A] dark:text-[#4ADE80] font-display whitespace-nowrap shrink-0">
                  MoneyFlow
                </span>
                <span className="text-sm text-slate-300 dark:text-slate-600" aria-hidden="true">
                  /
                </span>
                <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeNavLabel}
                </h1>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 flex-1 sm:flex-none min-w-0">
              {/* Month Switcher */}
              <div className="flex items-center justify-between gap-0.5 sm:gap-1 border border-white/15 sm:border-slate-200 sm:dark:border-white/15 rounded-xl bg-white/10 sm:bg-slate-100/90 sm:dark:bg-[#0D2342] p-0.5 flex-1 sm:flex-none max-w-[162px] sm:max-w-none min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                  aria-label="Mes anterior"
                  className="p-1.5 text-slate-200 sm:text-slate-600 sm:dark:text-slate-300 hover:bg-white/15 sm:hover:bg-white sm:dark:hover:bg-white/10 rounded-lg transition-all shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-1 sm:px-3 text-[13px] sm:text-sm font-bold sm:font-semibold text-white sm:text-[#0B1F3A] sm:dark:text-slate-100 whitespace-nowrap sm:min-w-[132px] text-center truncate">
                  <span className="sm:hidden">{formatShortMonthLabel(selectedMonth)}</span>
                  <span className="hidden sm:inline">{formatMonthLabel(selectedMonth)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                  aria-label="Mes siguiente"
                  className="p-1.5 text-slate-200 sm:text-slate-600 sm:dark:text-slate-300 hover:bg-white/15 sm:hover:bg-white sm:dark:hover:bg-white/10 rounded-lg transition-all shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {selectedMonth !== currentMonthKey && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth(currentMonthKey)}
                  className="hidden md:inline-flex text-xs font-bold text-[#16B357] hover:underline whitespace-nowrap shrink-0"
                >
                  Mes actual
                </button>
              )}

              {/* Notification Bell */}
              <div className="relative shrink-0" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label={`Notificaciones (${totalBellCount})`}
                  className="relative w-9 h-9 flex items-center justify-center rounded-xl border border-white/15 sm:border-slate-200 sm:dark:border-white/15 bg-white/10 sm:bg-slate-100/90 sm:dark:bg-[#0D2342] text-white sm:text-[#0B1F3A] sm:dark:text-slate-200 hover:bg-white/20 sm:hover:bg-slate-200/70 transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {totalBellCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#0B1F3A] sm:ring-white sm:dark:ring-[#0B1B30]">
                      {totalBellCount > 9 ? '9+' : totalBellCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed sm:absolute right-3 sm:right-0 top-[4.5rem] sm:top-11 w-[calc(100vw-1.5rem)] sm:w-80 max-w-sm rounded-2xl bg-white dark:bg-[#0C1C31] border border-slate-200 dark:border-white/15 shadow-2xl text-slate-900 dark:text-slate-100 overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-white/10 flex items-center justify-between">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Alertas y vencimientos ({totalBellCount})
                      </p>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {totalBellCount === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Todo bajo control. Sin vencimientos urgentes ni topes excedidos.
                      </p>
                    ) : (
                      <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-white/8">
                        {paymentAlerts.slice(0, 5).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleSelectNav(ev.sourceType === 'deuda' ? 'deudas' : 'fijos')}
                            className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0B1F3A] dark:text-white truncate">
                                {ev.name}
                              </p>
                              <p
                                className={`text-[11px] font-semibold ${
                                  ev.status === 'overdue' ? 'text-rose-600' : 'text-amber-600'
                                }`}
                              >
                                {ev.daysUntilDue < 0
                                  ? `Vencido hace ${Math.abs(ev.daysUntilDue)} días`
                                  : ev.daysUntilDue === 0
                                    ? 'Vence hoy'
                                    : `Vence en ${ev.daysUntilDue} días`}
                              </p>
                            </div>
                            <span className="text-xs font-mono font-bold shrink-0">
                              {formatCurrency(ev.amount, currency)}
                            </span>
                          </button>
                        ))}
                        {monthBudgetAlerts.slice(0, 4).map((al) => (
                          <button
                            key={al.id}
                            type="button"
                            onClick={() => handleSelectNav('presupuesto')}
                            className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0B1F3A] dark:text-white truncate">
                                {al.label}
                              </p>
                              <p
                                className={`text-[11px] font-semibold ${
                                  al.severity === 'exceeded' ? 'text-rose-600' : 'text-amber-600'
                                }`}
                              >
                                {al.severity === 'exceeded'
                                  ? `Tope superado (${Math.round(al.pct)}%)`
                                  : `Cerca del límite (${Math.round(al.pct)}%)`}
                              </p>
                            </div>
                            <span className="text-xs font-mono font-bold shrink-0">
                              {formatCurrency(al.spent, currency)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Theme Toggle (desktop & tablet; mobile users also have it in drawer) */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                title={isDark ? 'Modo claro' : 'Modo oscuro'}
                className="hidden sm:flex w-9 h-9 items-center justify-center rounded-xl border border-slate-200 dark:border-white/15 bg-slate-100/90 dark:bg-[#0D2342] text-[#0B1F3A] dark:text-amber-300 hover:bg-slate-200/70 transition-all shrink-0"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleOpenNew}
                className="inline-flex items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-4 h-9 sm:h-auto sm:py-2 text-[13px] sm:text-sm font-bold sm:font-semibold text-white bg-gradient-to-b from-[#22C55E] to-[#16A34A] hover:from-[#1EB354] hover:to-[#138F41] active:scale-[0.98] rounded-xl shadow-[0_2px_8px_rgba(22,179,87,0.3)] transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Nuevo movimiento</span>
                <span className="sm:hidden">Nuevo</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-2.5 sm:px-6 lg:px-8 py-2.5 sm:py-5 lg:py-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-6">
          {/* Compact Mobile Context Row */}
          <div className="sm:hidden flex items-center justify-between gap-2 mb-2.5 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <BrandLogo size="xs" tone={isDark ? 'light' : 'dark'} showWordmark={false} />
              <h1 className="text-[15px] font-bold text-[#0B1F3A] dark:text-white font-display truncate">
                {activeNavLabel}
              </h1>
            </div>
            {selectedMonth !== currentMonthKey && (
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonthKey)}
                className="text-xs font-bold text-[#16B357] hover:underline whitespace-nowrap shrink-0"
              >
                Mes actual
              </button>
            )}
          </div>

          {syncNotice && (
            <div className="mb-3 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-500/30 rounded-xl flex items-center justify-between gap-3">
              <span>{syncNotice}</span>
              <button type="button" onClick={clearSyncNotice} className="font-bold hover:underline shrink-0">
                Cerrar
              </button>
            </div>
          )}

          <BudgetAlertBanner
            alerts={visibleBudgetAlerts}
            selectedMonth={selectedMonth}
            currency={currency}
            thresholdPct={alertThresholdPct}
            onChangeThreshold={handleChangeAlertThreshold}
            onDismissAll={handleDismissCurrentAlerts}
            onNavigate={setActiveNav}
          />

          {visibleBudgetAlerts.length === 0 && hiddenAlertCount > 0 && (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setDismissedAlertIds([])}
                className="inline-flex items-center gap-1.5 text-[13px] sm:text-xs font-bold text-amber-800 dark:text-amber-300 hover:underline"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Mostrar {hiddenAlertCount}{' '}
                {hiddenAlertCount === 1 ? 'alerta de presupuesto' : 'alertas de presupuesto'}
              </button>
            </div>
          )}

          {activeNav === 'resumen' && (
            <OverviewView
              selectedMonth={selectedMonth}
              selectedQuincena={selectedQuincena}
              alertThresholdPct={alertThresholdPct}
              onChangeQuincena={setSelectedQuincena}
              onSelectMonth={setSelectedMonth}
              onNavigate={handleSelectNav}
              onOpenNewTransaction={handleOpenNew}
              onEditTransaction={handleEditTx}
              onBudgetAlertTriggered={handleBudgetAlertTriggered}
            />
          )}

          {activeNav === 'movimientos' && (
            <TransactionsView
              selectedMonth={selectedMonth}
              selectedQuincena={selectedQuincena}
              alertThresholdPct={alertThresholdPct}
              onChangeQuincena={setSelectedQuincena}
              onOpenNewTransaction={handleOpenNew}
              onEditTransaction={handleEditTx}
              onBudgetAlertTriggered={handleBudgetAlertTriggered}
              onNavigate={handleSelectNav}
            />
          )}

          {activeNav === 'presupuesto' && (
            <QuincenaBudgetView
              selectedMonth={selectedMonth}
              selectedQuincena={selectedQuincena}
              alertThresholdPct={alertThresholdPct}
              onChangeQuincena={setSelectedQuincena}
            />
          )}

          {activeNav === 'fijos' && (
            <FixedExpensesView selectedMonth={selectedMonth} onNavigate={handleSelectNav} />
          )}

          {activeNav === 'deudas' && (
            <DebtsView selectedMonth={selectedMonth} initialTab={debtsInitialTab} />
          )}

          {activeNav === 'ahorro' && (
            <SavingsPlanView selectedMonth={selectedMonth} />
          )}

          {activeNav === 'graficas' && (
            <AnalyticsView
              selectedMonth={selectedMonth}
              alertThresholdPct={alertThresholdPct}
              onSelectMonth={setSelectedMonth}
              onNavigate={handleSelectNav}
            />
          )}

          {activeNav === 'ia' && (
            <AiAdvisorView selectedMonth={selectedMonth} onNavigate={handleSelectNav} />
          )}

          {activeNav === 'categorias' && (
            <CategoriesView
              selectedMonth={selectedMonth}
              alertThresholdPct={alertThresholdPct}
            />
          )}
        </main>
      </div>

      {/* Fixed Midnight Navy Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegación rápida móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0B1F3A] border-t border-white/10 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(6,17,32,0.38)]"
      >
        <div className="grid grid-cols-5 items-center h-16 px-1 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => handleSelectNav('resumen')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'resumen'
                ? 'text-[#4ADE80] font-bold'
                : 'text-slate-400 font-medium'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span className="text-[10px] leading-none">Inicio</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNav('movimientos')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'movimientos'
                ? 'text-[#4ADE80] font-bold'
                : 'text-slate-400 font-medium'
            }`}
          >
            <ListOrdered className="w-5 h-5" />
            <span className="text-[10px] leading-none">Movs</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={handleOpenNew}
              aria-label="Registrar nuevo movimiento"
              className="-mt-6 w-14 h-14 rounded-full bg-gradient-to-b from-[#22C55E] to-[#16A34A] text-white shadow-[0_6px_20px_rgba(22,179,87,0.45)] border-4 border-[#F2F6FA] dark:border-[#061120] flex items-center justify-center active:scale-95 transition-transform"
            >
              <Plus className="w-7 h-7 stroke-[2.5]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav('deudas')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'deudas'
                ? 'text-[#4ADE80] font-bold'
                : 'text-slate-400 font-medium'
            }`}
          >
            <CreditCard className="w-5 h-5" />
            <span className="text-[10px] leading-none">Deudas</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNav('ia')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'ia'
                ? 'text-[#4ADE80] font-bold'
                : 'text-slate-400 font-medium'
            }`}
          >
            <BrainCircuit className="w-5 h-5" />
            <span className="text-[10px] leading-none">Asesor IA</span>
          </button>
        </div>
      </nav>

      {/* Transient Budget Alert Toast after Saving an Expense */}
      {budgetToast && budgetToast.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-3 right-3 sm:left-auto sm:right-6 lg:bottom-6 sm:max-w-md z-50 rounded-2xl border px-4 py-3 shadow-xl flex items-start justify-between gap-3 ${
            budgetToast.some((a) => a.severity === 'exceeded')
              ? 'bg-rose-50 dark:bg-rose-950/90 border-rose-300 dark:border-rose-500/40 text-rose-950 dark:text-rose-100'
              : 'bg-amber-50 dark:bg-amber-950/90 border-amber-300 dark:border-amber-500/40 text-amber-950 dark:text-amber-100'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {budgetToast.some((a) => a.severity === 'exceeded') ? (
              <AlertCircle className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-bold leading-snug">
                {budgetToast[0].severity === 'exceeded'
                  ? `Aviso: presupuesto superado (${Math.round(budgetToast[0].pct)}%)`
                  : `Aviso: cerca del límite (${Math.round(budgetToast[0].pct)}%)`}
              </p>
              <p className="text-[13px] sm:text-xs font-semibold font-mono tabular-nums">
                {budgetToast[0].label}: {formatCurrency(budgetToast[0].spent, currency)} /{' '}
                {formatCurrency(budgetToast[0].budget, currency)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBudgetToast(null)}
            aria-label="Cerrar notificación"
            className="p-1 text-current/75 hover:text-current rounded-md shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <TransactionModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingTx(null);
        }}
        editingTransaction={editingTx}
        defaultMonthKey={selectedMonth}
        defaultQuincena={selectedQuincena}
        alertThresholdPct={alertThresholdPct}
        onBudgetAlertTriggered={handleBudgetAlertTriggered}
      />
    </div>
  );
}
