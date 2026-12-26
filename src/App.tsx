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
  { id: 'presupuesto', label: 'Presupuesto de gastos', icon: SlidersHorizontal },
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
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-black flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size="md" tone={isDark ? 'light' : 'dark'} />
          <p className="text-sm font-medium text-[#6E6E73] dark:text-[#98989D]">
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
    <div className="flex flex-col h-full bg-white/95 dark:bg-[#141416] text-[#1D1D1F] dark:text-[#F5F5F7] border-r border-black/[0.06] dark:border-white/[0.08] shadow-xl lg:shadow-none">
      <div className="safe-top-pad border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
        <div className="h-14 sm:h-16 px-4 sm:px-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleSelectNav('resumen')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded-lg"
          >
            <BrandLogo size="sm" tone={isDark ? 'light' : 'dark'} />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Cerrar menú"
            className="lg:hidden p-2 text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-xl transition-colors"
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
              className={`w-full flex items-center gap-3 px-2.5 py-2.5 lg:py-2 text-[15px] lg:text-[13.5px] font-semibold rounded-2xl transition-all whitespace-nowrap ${
                active
                  ? 'bg-[#E8F2FF] dark:bg-[#0A84FF]/20 text-[#0071E3] dark:text-[#64B5FF]'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <span
                className={`w-8 h-8 lg:w-7 lg:h-7 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                    : 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="safe-bottom-pad border-t border-black/[0.06] dark:border-white/[0.08] bg-[#F5F5F7]/70 dark:bg-black/30">
        <div className="p-3.5 space-y-2">
          <div className="flex items-center gap-2.5 px-1.5 pb-1">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/20 text-[#0071E3] dark:text-[#64B5FF] font-display font-bold text-sm flex items-center justify-center shrink-0"
            >
              {userInitial}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate leading-tight">
                {userDisplayName}
              </p>
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D] truncate mt-0.5">{user.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav('categorias')}
            className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
              activeNav === 'categorias'
                ? 'bg-[#E8F2FF] dark:bg-[#0A84FF]/20 text-[#0071E3] dark:text-[#64B5FF] border-[#0071E3]/25 dark:border-[#0A84FF]/35'
                : 'text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#1C1C1E] hover:bg-black/[0.03] dark:hover:bg-[#2C2C2E] border-black/[0.06] dark:border-white/[0.08]'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
            <span>Ajustes y respaldo</span>
          </button>

          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl">
            <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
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
              className="bg-transparent text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none cursor-pointer"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {c.code}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-white dark:bg-[#1C1C1E] hover:bg-black/[0.03] dark:hover:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl transition-colors whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2">
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-[#FF9F0A] shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
              )}
              <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>
            </span>
            <span
              aria-hidden="true"
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                isDark ? 'bg-[#30D158] justify-end' : 'bg-[#D1D1D6] justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <button
            type="button"
            onClick={signOutUser}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white bg-white dark:bg-[#1C1C1E] hover:bg-black/[0.03] dark:hover:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F5F7] dark:bg-black">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-black/45 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[84vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Frosted Apple Top Bar (preserving safe-top-strip on mobile) */}
        <header className="sticky top-0 z-30 bg-white/85 dark:bg-[#161617]/85 backdrop-blur-xl text-[#1D1D1F] dark:text-[#F5F5F7] border-b border-black/[0.06] dark:border-white/[0.08] shadow-[0_1px_6px_rgba(0,0,0,0.03)]">
          <div aria-hidden="true" className="safe-top-strip bg-white/85 dark:bg-[#161617]/85" />
          <div className="min-h-[3.75rem] pt-1.5 pb-1 sm:h-16 sm:py-0 px-2.5 sm:px-6 lg:px-8 flex items-center justify-between gap-1.5 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 shrink-0 sm:min-w-0 sm:shrink">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú de navegación"
                className="lg:hidden w-9 h-9 flex items-center justify-center text-[#1D1D1F] dark:text-[#F5F5F7] rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] transition-colors shrink-0"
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
                <span className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.02em] font-display whitespace-nowrap shrink-0">
                  MoneyFlow
                </span>
                <span className="text-sm text-[#AEAEB2] dark:text-[#636366]" aria-hidden="true">
                  /
                </span>
                <h1 className="text-sm font-medium text-[#6E6E73] dark:text-[#98989D] truncate">
                  {activeNavLabel}
                </h1>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 flex-1 sm:flex-none min-w-0">
              {/* Month Switcher */}
              <div className="flex items-center justify-between gap-0.5 sm:gap-1 border border-black/[0.06] dark:border-white/[0.08] rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] p-0.5 flex-1 sm:flex-none max-w-[164px] sm:max-w-none min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                  aria-label="Mes anterior"
                  className="p-1.5 text-[#6E6E73] dark:text-[#98989D] hover:bg-white dark:hover:bg-[#3A3A3C] hover:text-[#1D1D1F] dark:hover:text-white rounded-full transition-all shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-1 sm:px-3 text-[13px] sm:text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap sm:min-w-[132px] text-center truncate">
                  <span className="sm:hidden">{formatShortMonthLabel(selectedMonth)}</span>
                  <span className="hidden sm:inline">{formatMonthLabel(selectedMonth)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                  aria-label="Mes siguiente"
                  className="p-1.5 text-[#6E6E73] dark:text-[#98989D] hover:bg-white dark:hover:bg-[#3A3A3C] hover:text-[#1D1D1F] dark:hover:text-white rounded-full transition-all shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {selectedMonth !== currentMonthKey && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth(currentMonthKey)}
                  className="hidden md:inline-flex text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline whitespace-nowrap shrink-0"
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
                  className="relative w-9 h-9 flex items-center justify-center rounded-full border border-black/[0.06] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {totalBellCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#161617]">
                      {totalBellCount > 9 ? '9+' : totalBellCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed sm:absolute right-3 sm:right-0 top-[4.5rem] sm:top-11 w-[calc(100vw-1.5rem)] sm:w-80 max-w-sm rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-xl border border-black/[0.08] dark:border-white/[0.12] shadow-2xl text-[#1D1D1F] dark:text-[#F5F5F7] overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                        Alertas y vencimientos ({totalBellCount})
                      </p>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="p-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white rounded-full"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {totalBellCount === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-[#6E6E73] dark:text-[#98989D]">
                        Todo bajo control. Sin vencimientos urgentes ni topes excedidos.
                      </p>
                    ) : (
                      <div className="max-h-80 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                        {paymentAlerts.slice(0, 5).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleSelectNav(ev.sourceType === 'deuda' ? 'deudas' : 'movimientos')}
                            className="w-full px-4 py-2.5 text-left hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                                {ev.name}
                              </p>
                              <p
                                className={`text-[11px] font-medium ${
                                  ev.status === 'overdue' ? 'text-[#D93025] dark:text-[#FF453A]' : 'text-[#C26D00] dark:text-[#FF9F0A]'
                                }`}
                              >
                                {ev.daysUntilDue < 0
                                  ? `Vencido hace ${Math.abs(ev.daysUntilDue)} días`
                                  : ev.daysUntilDue === 0
                                    ? 'Vence hoy'
                                    : `Vence en ${ev.daysUntilDue} días`}
                              </p>
                            </div>
                            <span className="text-xs font-mono font-semibold shrink-0">
                              {formatCurrency(ev.amount, currency)}
                            </span>
                          </button>
                        ))}
                        {monthBudgetAlerts.slice(0, 4).map((al) => (
                          <button
                            key={al.id}
                            type="button"
                            onClick={() => handleSelectNav('presupuesto')}
                            className="w-full px-4 py-2.5 text-left hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                                {al.label}
                              </p>
                              <p
                                className={`text-[11px] font-medium ${
                                  al.severity === 'exceeded' ? 'text-[#D93025] dark:text-[#FF453A]' : 'text-[#C26D00] dark:text-[#FF9F0A]'
                                }`}
                              >
                                {al.severity === 'exceeded'
                                  ? `Tope superado (${Math.round(al.pct)}%)`
                                  : `Cerca del límite (${Math.round(al.pct)}%)`}
                              </p>
                            </div>
                            <span className="text-xs font-mono font-semibold shrink-0">
                              {formatCurrency(al.spent, currency)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Theme Toggle — always visible on mobile and desktop */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                className="w-9 h-9 flex items-center justify-center rounded-full border border-black/[0.06] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#FF9F0A] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] transition-all shrink-0"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleOpenNew}
                className="hidden sm:inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] active:scale-[0.98] rounded-full shadow-[0_2px_10px_rgba(0,113,227,0.28)] transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Nuevo movimiento</span>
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
              <h1 className="text-[16px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] font-display truncate">
                {activeNavLabel}
              </h1>
            </div>
            {selectedMonth !== currentMonthKey && (
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonthKey)}
                className="text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline whitespace-nowrap shrink-0"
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
              onNavigate={handleSelectNav}
              onBudgetAlertTriggered={handleBudgetAlertTriggered}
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

      {/* Fixed Frosted Apple Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegación rápida móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/90 dark:bg-[#161617]/90 backdrop-blur-xl border-t border-black/[0.06] dark:border-white/[0.08] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]"
      >
        <div className="grid grid-cols-5 items-center h-16 px-1 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => handleSelectNav('resumen')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'resumen'
                ? 'text-[#0071E3] dark:text-[#0A84FF] font-semibold'
                : 'text-[#86868B] dark:text-[#8E8E93] font-medium'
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
                ? 'text-[#0071E3] dark:text-[#0A84FF] font-semibold'
                : 'text-[#86868B] dark:text-[#8E8E93] font-medium'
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
              className="-mt-6 w-14 h-14 rounded-full bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] text-white shadow-[0_6px_20px_rgba(0,113,227,0.38)] border-4 border-[#F5F5F7] dark:border-black flex items-center justify-center active:scale-95 transition-transform"
            >
              <Plus className="w-7 h-7 stroke-[2.5]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav('deudas')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
              activeNav === 'deudas'
                ? 'text-[#0071E3] dark:text-[#0A84FF] font-semibold'
                : 'text-[#86868B] dark:text-[#8E8E93] font-medium'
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
                ? 'text-[#0071E3] dark:text-[#0A84FF] font-semibold'
                : 'text-[#86868B] dark:text-[#8E8E93] font-medium'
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
