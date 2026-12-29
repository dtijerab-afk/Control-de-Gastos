import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  formatCurrency,
  formatMonthLabel,
  getQuincenaRangeLabel,
  getTodayDateStr,
} from '../lib/financeUtils';
import {
  DEFAULT_BUDGET_GROUPS,
  FIXED_FREQUENCY_OPTIONS,
  getFrequencyLabel,
  inferBudgetGroup,
  isAutomaticPaymentItem,
  type FixedExpenseFrequency,
  type FixedExpenseItem,
  type FixedExpensePayQuincena,
} from '../lib/fixedExpensesStore';
import { computePaymentCalendar } from '../lib/paymentCalendar';
import {
  PAYMENT_METHODS,
  VALIDATION_LIMITS,
  type NavSection,
  type PaymentMethod,
  type QuincenaFilter,
  type QuincenaNumber,
} from '../types/finance';

interface QuincenaBudgetViewProps {
  selectedMonth: string;
  selectedQuincena: QuincenaFilter;
  onChangeQuincena: (q: QuincenaFilter) => void;
  onNavigate?: (
    section: NavSection,
    options?: { debtsTab?: 'debts' | 'simulator' | 'statements' }
  ) => void;
}

const PLANNED_QUICK_CHIPS: {
  label: string;
  name: string;
  categoryHint: string;
  frequency: FixedExpenseFrequency;
  dueDay: number;
  payQuincena: FixedExpensePayQuincena;
}[] = [
  { label: 'Energía', name: 'Energía eléctrica', categoryHint: 'servicio', frequency: 'mensual', dueDay: 18, payQuincena: 1 },
  { label: 'Agua', name: 'Agua y alcantarillado', categoryHint: 'servicio', frequency: 'mensual', dueDay: 20, payQuincena: 1 },
  { label: 'Internet', name: 'Internet hogar', categoryHint: 'internet', frequency: 'mensual', dueDay: 22, payQuincena: 1 },
  { label: 'Arriendo', name: 'Arriendo', categoryHint: 'arriendo', frequency: 'mensual', dueDay: 5, payQuincena: 2 },
  { label: 'Mercado', name: 'Mercado base', categoryHint: 'mercado', frequency: 'quincenal', dueDay: 15, payQuincena: 'both' },
  { label: 'Gas', name: 'Gas natural', categoryHint: 'servicio', frequency: 'mensual', dueDay: 24, payQuincena: 1 },
];

export function QuincenaBudgetView({
  selectedMonth,
  selectedQuincena,
  onChangeQuincena,
  onNavigate,
}: QuincenaBudgetViewProps) {
  const {
    categories,
    fixedExpenses,
    debts,
    currency,
    updateFixedExpenses,
    updateDebts,
  } = useFinance();

  const formRef = useRef<HTMLFormElement | null>(null);

  // Editable sub-group blocks state
  const [customGroups, setCustomGroups] = useState<string[]>([]);
  const [hiddenGroups, setHiddenGroups] = useState<string[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  const [renameGroupInput, setRenameGroupInput] = useState('');
  const [confirmDeleteGroupKey, setConfirmDeleteGroupKey] = useState<string | null>(null);

  // Planned expense form state
  const [plannedFormOpen, setPlannedFormOpen] = useState(false);
  const [editingPlannedId, setEditingPlannedId] = useState<string | null>(null);
  const [pName, setPName] = useState('');
  const [pAmount, setPAmount] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pGroup, setPGroup] = useState<string>(DEFAULT_BUDGET_GROUPS[0]);
  const [pIsAutomatic, setPIsAutomatic] = useState(false);
  const [pQuincena, setPQuincena] = useState<FixedExpensePayQuincena>(1);
  const [pFrequency, setPFrequency] = useState<FixedExpenseFrequency>('mensual');
  const [pDueDay, setPDueDay] = useState('15');
  const [pMethod, setPMethod] = useState<PaymentMethod>('transferencia');
  const [pError, setPError] = useState<string | null>(null);
  const [confirmDeletePlannedKey, setConfirmDeletePlannedKey] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'gasto'),
    [categories]
  );

  const calendar = useMemo(
    () =>
      computePaymentCalendar({
        selectedMonth,
        todayStr: getTodayDateStr(),
        fixedExpenses,
        debts,
      }),
    [selectedMonth, fixedExpenses, debts]
  );

  const monthFixedCount = useMemo(
    () => calendar.events.filter((ev) => ev.sourceType !== 'deuda').length,
    [calendar.events]
  );

  const monthDebtCount = useMemo(
    () => calendar.events.filter((ev) => ev.sourceType === 'deuda').length,
    [calendar.events]
  );

  const allGroupNames = useMemo(() => {
    const seen = new Set<string>();
    const hiddenSet = new Set(hiddenGroups.map((g) => g.toLowerCase()));
    const result: string[] = [];
    const addName = (raw: string, allowHidden = false) => {
      const clean = raw.trim().slice(0, 40);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!allowHidden && hiddenSet.has(key)) return;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(clean);
    };

    for (const g of DEFAULT_BUDGET_GROUPS) addName(g);
    for (const item of fixedExpenses) addName(inferBudgetGroup(item), true);
    for (const ev of calendar.events) addName(ev.budgetGroup, true);
    for (const g of customGroups) addName(g, true);
    return result;
  }, [fixedExpenses, calendar.events, customGroups, hiddenGroups]);

  const quincenasToShow: readonly QuincenaNumber[] =
    selectedQuincena === 'all' ? [1, 2] : [selectedQuincena];

  const quincenaBlocks = useMemo(() => {
    const customLower = new Set(customGroups.map((g) => g.toLowerCase()));
    return quincenasToShow.map((q) => {
      const qEvents = calendar.events.filter((ev) => ev.quincena === q);
      const qTotal = Math.round(qEvents.reduce((acc, ev) => acc + ev.amount, 0) * 100) / 100;
      const fixedCount = qEvents.filter((ev) => ev.sourceType !== 'deuda').length;
      const debtCount = qEvents.filter((ev) => ev.sourceType === 'deuda').length;

      const sections = allGroupNames
        .map((group) => {
          const key = group.toLowerCase();
          const events = qEvents.filter((ev) => ev.budgetGroup.toLowerCase() === key);
          const matchingFixedCount = fixedExpenses.filter(
            (item) => inferBudgetGroup(item).toLowerCase() === key
          ).length;
          const estimated = Math.round(events.reduce((acc, ev) => acc + ev.amount, 0) * 100) / 100;
          const hasDebts = events.some((ev) => ev.sourceType === 'deuda');
          const isDebtOnly =
            key === 'bancos y deudas' &&
            matchingFixedCount === 0 &&
            events.length > 0 &&
            events.every((ev) => ev.sourceType === 'deuda');
          return {
            group,
            events,
            estimated,
            hasDebts,
            isDebtOnly,
            isCustom: customLower.has(key),
          };
        })
        .filter((sec) => sec.events.length > 0 || (sec.isCustom && q === quincenasToShow[0]));

      return {
        q,
        events: qEvents,
        total: qTotal,
        fixedCount,
        debtCount,
        sections,
      };
    });
  }, [quincenasToShow, calendar.events, allGroupNames, fixedExpenses, customGroups]);

  const scrollToForm = () => {
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  // ---------- Block handlers ----------
  const toggleGroupCollapsed = (scopeKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [scopeKey]: !prev[scopeKey] }));
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const clean = newGroupName.trim().slice(0, 40);
    if (!clean) {
      setError('Escribe un nombre para el bloque (ej. Salud, Mascotas, Educación).');
      return;
    }
    const key = clean.toLowerCase();
    setHiddenGroups((prev) => prev.filter((g) => g.toLowerCase() !== key));
    if (!allGroupNames.some((g) => g.toLowerCase() === key)) {
      setCustomGroups((prev) => [...prev, clean]);
    }
    setCollapsedGroups((prev) => ({ ...prev, [`1:${clean}`]: false, [`2:${clean}`]: false }));
    setNewGroupName('');
    setNewGroupOpen(false);
    setFeedback(`Bloque «${clean}» creado. Usa el botón + del bloque para agregar gastos.`);
  };

  const handleRenameGroup = (oldName: string) => {
    setError(null);
    const clean = renameGroupInput.trim().slice(0, 40);
    if (!clean) {
      setError('El nombre del bloque no puede estar vacío.');
      return;
    }
    const oldKey = oldName.toLowerCase();
    const newKey = clean.toLowerCase();
    if (newKey !== oldKey && allGroupNames.some((g) => g.toLowerCase() === newKey)) {
      setError(`Ya existe un bloque llamado «${clean}».`);
      return;
    }
    const nowIso = new Date().toISOString();
    updateFixedExpenses((prev) =>
      prev.map((item) =>
        inferBudgetGroup(item).toLowerCase() === oldKey
          ? { ...item, budgetGroup: clean, updatedAt: nowIso }
          : item
      )
    );
    setCustomGroups((prev) => {
      const next = prev.map((g) => (g.toLowerCase() === oldKey ? clean : g));
      if (!next.some((g) => g.toLowerCase() === newKey)) {
        next.push(clean);
      }
      return next;
    });
    if (newKey !== oldKey && DEFAULT_BUDGET_GROUPS.some((g) => g.toLowerCase() === oldKey)) {
      setHiddenGroups((prev) =>
        prev.some((g) => g.toLowerCase() === oldKey) ? prev : [...prev, oldName]
      );
    }
    setHiddenGroups((prev) => prev.filter((g) => g.toLowerCase() !== newKey));
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      for (const q of [1, 2] as const) {
        const oldScope = `${q}:${oldName}`;
        if (oldScope in next) {
          next[`${q}:${clean}`] = next[oldScope];
          delete next[oldScope];
        }
      }
      return next;
    });
    setEditingGroupKey(null);
    setRenameGroupInput('');
    setFeedback(`Bloque renombrado a «${clean}».`);
  };

  const handleDeleteGroup = (groupName: string) => {
    setError(null);
    const key = groupName.toLowerCase();
    const fallbackGroup = key === 'personales' ? 'Otros' : 'Personales';
    const matchingCount = fixedExpenses.filter(
      (item) => inferBudgetGroup(item).toLowerCase() === key
    ).length;
    const nowIso = new Date().toISOString();

    if (matchingCount > 0) {
      updateFixedExpenses((prev) =>
        prev.map((item) =>
          inferBudgetGroup(item).toLowerCase() === key
            ? { ...item, budgetGroup: fallbackGroup, updatedAt: nowIso }
            : item
        )
      );
      setHiddenGroups((prev) => prev.filter((g) => g.toLowerCase() !== fallbackGroup.toLowerCase()));
    }
    setCustomGroups((prev) => prev.filter((g) => g.toLowerCase() !== key));
    if (DEFAULT_BUDGET_GROUPS.some((g) => g.toLowerCase() === key)) {
      setHiddenGroups((prev) =>
        prev.some((g) => g.toLowerCase() === key) ? prev : [...prev, groupName]
      );
    }
    setConfirmDeleteGroupKey(null);
    setFeedback(
      matchingCount > 0
        ? `Bloque «${groupName}» eliminado. Sus ${matchingCount} ${matchingCount === 1 ? 'gasto se movió' : 'gastos se movieron'} a «${fallbackGroup}».`
        : `Bloque «${groupName}» eliminado.`
    );
  };

  // ---------- Move debt between quincenas ----------
  const handleMoveDebtQuincena = (debtId: string, debtName: string, targetQ: QuincenaNumber) => {
    setError(null);
    const nowIso = new Date().toISOString();
    updateDebts((prev) =>
      prev.map((d) =>
        d.id === debtId
          ? {
              ...d,
              payQuincena: targetQ,
              updatedAt: nowIso,
            }
          : d
      )
    );
    setFeedback(`«${debtName}» movida a la ${targetQ}ª Quincena.`);
  };

  // ---------- Planned expenses handlers ----------
  const findDefaultCategoryId = (hint?: string) => {
    if (expenseCategories.length === 0) return '';
    if (hint) {
      const h = hint.toLowerCase();
      const found = expenseCategories.find((c) => c.name.toLowerCase().includes(h));
      if (found) return found.id;
    }
    return expenseCategories[0].id;
  };

  const openNewPlanned = (
    chip?: (typeof PLANNED_QUICK_CHIPS)[number],
    presetGroup?: string,
    presetQuincena?: QuincenaNumber
  ) => {
    setError(null);
    setFeedback(null);
    setPError(null);
    setEditingPlannedId(null);
    setPName(chip?.name ?? '');
    setPAmount('');
    const catId = findDefaultCategoryId(chip?.categoryHint);
    setPCategoryId(catId);
    const catObj = expenseCategories.find((c) => c.id === catId);
    const resolvedGroup =
      presetGroup ??
      (chip
        ? inferBudgetGroup({
            name: chip.name,
            categoryName: catObj?.name ?? chip.categoryHint,
          })
        : allGroupNames[0] ?? DEFAULT_BUDGET_GROUPS[0]);
    setPGroup(resolvedGroup);
    setPIsAutomatic(resolvedGroup.toLowerCase() === 'suscripciones y apps');
    const defaultQ: FixedExpensePayQuincena =
      presetQuincena ??
      (chip ? chip.payQuincena : selectedQuincena === 2 ? 2 : 1);
    setPQuincena(defaultQ);
    setPFrequency(chip?.frequency ?? 'mensual');
    setPDueDay(String(chip?.dueDay ?? (defaultQ === 2 ? 30 : 15)));
    setPMethod('transferencia');
    setPlannedFormOpen(true);
    scrollToForm();
  };

  const openNewPlannedForScope = (q: QuincenaNumber, group?: string) => {
    if (group) {
      setCollapsedGroups((prev) => ({ ...prev, [`${q}:${group}`]: false }));
    }
    openNewPlanned(undefined, group, q);
  };

  const openEditPlanned = (item: FixedExpenseItem) => {
    setError(null);
    setFeedback(null);
    setPError(null);
    setEditingPlannedId(item.id);
    setPName(item.name);
    setPAmount(String(Math.round(item.amount)));
    setPCategoryId(item.categoryId || findDefaultCategoryId(item.categoryName));
    setPGroup(inferBudgetGroup(item));
    setPIsAutomatic(isAutomaticPaymentItem(item));
    setPQuincena(item.payQuincena);
    setPFrequency(item.frequency);
    setPDueDay(String(item.dueDay));
    setPMethod(item.paymentMethod);
    setPlannedFormOpen(true);
    scrollToForm();
  };

  const handleChangePQuincena = (nextQ: FixedExpensePayQuincena) => {
    setPQuincena(nextQ);
    if (nextQ === 'both') {
      setPFrequency('quincenal');
      setPDueDay('15');
    } else if (nextQ === 1) {
      setPDueDay('15');
    } else {
      setPDueDay('30');
    }
  };

  const handleSavePlanned = (e: React.FormEvent) => {
    e.preventDefault();
    setPError(null);
    const cleanName = pName.trim().slice(0, 80);
    if (!cleanName) {
      setPError('Escribe el nombre del gasto estimado (ej. Energía, Agua, Tarjeta).');
      return;
    }
    const parsedAmount = Number(pAmount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > VALIDATION_LIMITS.AMOUNT_MAX) {
      setPError('Ingresa un valor estimado mayor que cero.');
      return;
    }
    const parsedDue = Number(pDueDay);
    if (!Number.isFinite(parsedDue) || parsedDue < 1 || parsedDue > 31) {
      setPError('El día estimado de pago debe estar entre 1 y 31.');
      return;
    }

    const catObj = expenseCategories.find((c) => c.id === pCategoryId) ?? expenseCategories[0];
    const resolvedGroup = pGroup.trim().slice(0, 40) || 'Personales';
    const resolvedQ: FixedExpensePayQuincena =
      pFrequency === 'quincenal' ? 'both' : pQuincena;
    const nowIso = new Date().toISOString();

    if (editingPlannedId) {
      updateFixedExpenses((prev) =>
        prev.map((item) => {
          if (item.id !== editingPlannedId) return item;
          const next: FixedExpenseItem = {
            ...item,
            name: cleanName,
            budgetGroup: resolvedGroup,
            isAutomatic: pIsAutomatic,
            amount: Math.round(parsedAmount * 100) / 100,
            categoryId: catObj?.id ?? item.categoryId,
            categoryName: catObj?.name ?? item.categoryName,
            frequency: pFrequency,
            dueDay: Math.round(parsedDue),
            payQuincena: resolvedQ,
            paymentMethod: pMethod,
            updatedAt: nowIso,
          };
          if (pFrequency === 'unico') {
            next.targetMonth = item.targetMonth || selectedMonth;
          } else {
            delete next.targetMonth;
          }
          return next;
        })
      );
      setFeedback(`Gasto estimado «${cleanName}» actualizado en «${resolvedGroup}».`);
    } else {
      const nextItem: FixedExpenseItem = {
        id: `fix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        kind: 'fijo',
        budgetGroup: resolvedGroup,
        isAutomatic: pIsAutomatic,
        categoryId: catObj?.id ?? '',
        categoryName: catObj?.name ?? 'Servicios públicos e internet',
        amount: Math.round(parsedAmount * 100) / 100,
        frequency: pFrequency,
        ...(pFrequency === 'unico' ? { targetMonth: selectedMonth } : {}),
        essentiality: 'esencial',
        dueDay: Math.round(parsedDue),
        payQuincena: resolvedQ,
        paymentMethod: pMethod,
        active: true,
        paidPeriods: [],
        notes: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      updateFixedExpenses((prev) => [nextItem, ...prev]);
      const qTxt =
        resolvedQ === 'both'
          ? '1ª y 2ª Quincena'
          : resolvedQ === 1
            ? '1ª Quincena'
            : '2ª Quincena';
      setFeedback(
        `«${cleanName}» agregado en ${qTxt} (${formatCurrency(nextItem.amount, currency)}). Listo en Movimientos.`
      );
    }

    setPlannedFormOpen(false);
    setEditingPlannedId(null);
  };

  const handleDeletePlanned = (id: string) => {
    const target = fixedExpenses.find((f) => f.id === id);
    updateFixedExpenses((prev) => prev.filter((f) => f.id !== id));
    setConfirmDeletePlannedKey(null);
    if (editingPlannedId === id) {
      setPlannedFormOpen(false);
      setEditingPlannedId(null);
    }
    if (target) {
      setFeedback(`Se eliminó «${target.name}» de tu presupuesto de gastos.`);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Apple Hero Summary Card (Pure Budget Planning) */}
      <section className="mf-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-[11.5px] font-semibold">
              Presupuesto de gastos
            </span>
            <h2 className="text-2xl sm:text-[28px] font-bold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
              {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6E73] dark:text-[#98989D]">
              Organiza tus gastos y cuotas de deudas en dos bloques (1ª y 2ª Quincena). Al llenar aquí, quedan listos en Movimientos.
            </p>
          </div>

          <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.07] w-full sm:w-fit shrink-0">
            {[
              { id: 'all' as QuincenaFilter, label: 'Mes' },
              { id: 1 as QuincenaFilter, label: '1ª Q' },
              { id: 2 as QuincenaFilter, label: '2ª Q' },
            ].map((opt) => (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => onChangeQuincena(opt.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                  selectedQuincena === opt.id
                    ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white shadow-xs'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 3-KPI Row: Total del mes | 1ª Quincena | 2ª Quincena */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="mf-tile p-3.5 sm:p-4">
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              Total del mes
            </p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#1D1D1F] dark:text-[#F5F5F7] mt-1 truncate">
              {formatCurrency(calendar.monthTotal, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {monthFixedCount} {monthFixedCount === 1 ? 'gasto' : 'gastos'} · {monthDebtCount}{' '}
              {monthDebtCount === 1 ? 'deuda' : 'deudas'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onChangeQuincena(selectedQuincena === 1 ? 'all' : 1)}
            className={`mf-tile p-3.5 sm:p-4 text-left transition-all ${
              selectedQuincena === 1
                ? 'ring-2 ring-[#0071E3] dark:ring-[#0A84FF]'
                : 'hover:bg-[#EBEBF0]/60 dark:hover:bg-white/[0.06]'
            }`}
          >
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">1ª Quincena</p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#0071E3] dark:text-[#64B5FF] mt-1 truncate">
              {formatCurrency(calendar.q1Total, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {calendar.q1Count} {calendar.q1Count === 1 ? 'ítem' : 'ítems'} ·{' '}
              {getQuincenaRangeLabel(selectedMonth, 1)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onChangeQuincena(selectedQuincena === 2 ? 'all' : 2)}
            className={`mf-tile p-3.5 sm:p-4 text-left transition-all ${
              selectedQuincena === 2
                ? 'ring-2 ring-[#5856D6] dark:ring-[#5E5CE6]'
                : 'hover:bg-[#EBEBF0]/60 dark:hover:bg-white/[0.06]'
            }`}
          >
            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">2ª Quincena</p>
            <p className="text-xl sm:text-2xl font-bold font-mono text-[#5856D6] dark:text-[#9B99FF] mt-1 truncate">
              {formatCurrency(calendar.q2Total, currency)}
            </p>
            <p className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              {calendar.q2Count} {calendar.q2Count === 1 ? 'ítem' : 'ítems'} ·{' '}
              {getQuincenaRangeLabel(selectedMonth, 2)}
            </p>
          </button>
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setNewGroupOpen((v) => !v);
                setNewGroupName('');
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-[#F5F5F7] dark:bg-[#2C2C2E] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] rounded-full whitespace-nowrap transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#64B5FF]" />
              Nuevo bloque
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('deudas')}
                className="px-3.5 py-2 text-xs font-semibold text-[#5856D6] dark:text-[#9B99FF] bg-[#5856D6]/10 dark:bg-[#5E5CE6]/18 hover:bg-[#5856D6]/18 dark:hover:bg-[#5E5CE6]/25 rounded-full whitespace-nowrap transition-colors"
              >
                Ver Deudas ›
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('movimientos')}
                className="px-3.5 py-2 text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] bg-[#E8F2FF] dark:bg-[#0A84FF]/15 hover:bg-[#D6E8FF] dark:hover:bg-[#0A84FF]/25 rounded-full whitespace-nowrap transition-colors"
              >
                Ir a pagar en Movimientos ›
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewPlanned()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] rounded-full shadow-xs whitespace-nowrap transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              Gasto estimado
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="px-4 py-3 text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-3 text-xs font-semibold text-[#137333] dark:text-[#30D158] bg-[#E6F4EA] dark:bg-[#30D158]/15 border border-[#34C759]/25 rounded-2xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Inline New Block Creator */}
      {newGroupOpen && (
        <form
          onSubmit={handleCreateGroup}
          className="mf-card px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Nombre del bloque (ej. Salud, Mascotas, Educación)"
            maxLength={40}
            autoFocus
            className="flex-1 min-w-[200px] px-3.5 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            Crear bloque
          </button>
          <button
            type="button"
            onClick={() => {
              setNewGroupOpen(false);
              setNewGroupName('');
            }}
            className="px-3 py-2 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-full"
          >
            Cancelar
          </button>
        </form>
      )}

      {/* Quick-add suggestion chips when user has fewer than 3 items */}
      {fixedExpenses.length < 3 && !plannedFormOpen && (
        <div className="mf-card px-4 sm:px-5 py-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mr-1">
            Rápidos:
          </span>
          {PLANNED_QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => openNewPlanned(chip)}
              className="px-3 py-1 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] hover:border-[#0071E3]/40 hover:text-[#0071E3] dark:hover:text-[#64B5FF] rounded-full transition-colors"
            >
              + {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Inline Planned Expense Create / Edit Form */}
      {plannedFormOpen && (
        <form
          ref={formRef}
          onSubmit={handleSavePlanned}
          className="mf-card p-4 sm:p-5 space-y-3 border border-[#0071E3]/25 dark:border-[#0A84FF]/30"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {editingPlannedId ? 'Editar gasto estimado' : 'Nuevo gasto estimado'}
            </p>
            <button
              type="button"
              onClick={() => {
                setPlannedFormOpen(false);
                setEditingPlannedId(null);
                setPError(null);
              }}
              className="p-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white rounded-full"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {pError && (
            <p className="text-xs font-semibold text-[#D93025] dark:text-[#FF453A] bg-[#FCE8E6] dark:bg-[#FF453A]/15 px-3 py-2 rounded-xl">
              {pError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Nombre
              </label>
              <input
                type="text"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Ej. Energía, Agua, Internet, Mercado"
                maxLength={80}
                className="w-full px-3.5 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Valor estimado ({currency})
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={pAmount}
                onChange={(e) => setPAmount(e.target.value)}
                placeholder="Ej. 180000"
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Bloque
              </label>
              <select
                value={pGroup}
                onChange={(e) => {
                  const nextG = e.target.value;
                  setPGroup(nextG);
                  if (nextG.toLowerCase() === 'suscripciones y apps') {
                    setPIsAutomatic(true);
                  }
                }}
                className="w-full px-3 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              >
                {allGroupNames.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
                {!allGroupNames.some((g) => g.toLowerCase() === pGroup.toLowerCase()) && (
                  <option value={pGroup}>{pGroup}</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Categoría
              </label>
              <select
                value={pCategoryId}
                onChange={(e) => setPCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              >
                {expenseCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Quincena
              </label>
              <select
                value={String(pQuincena)}
                onChange={(e) => {
                  const v = e.target.value;
                  handleChangePQuincena(v === 'both' ? 'both' : v === '2' ? 2 : 1);
                }}
                className="w-full px-3 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              >
                <option value="1">1ª Quincena</option>
                <option value="2">2ª Quincena</option>
                <option value="both">Ambas quincenas</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Frecuencia
              </label>
              <select
                value={pFrequency}
                onChange={(e) => {
                  const nextF = e.target.value as FixedExpenseFrequency;
                  setPFrequency(nextF);
                  if (nextF === 'quincenal') setPQuincena('both');
                  else if (pQuincena === 'both') setPQuincena(1);
                }}
                className="w-full px-3 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              >
                {FIXED_FREQUENCY_OPTIONS.filter((o) => o.value !== 'semanal').map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value === 'unico'
                      ? `Solo ${formatMonthLabel(selectedMonth)}`
                      : opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Día estimado de pago
              </label>
              <input
                type="number"
                min="1"
                max="31"
                value={pDueDay}
                onChange={(e) => setPDueDay(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                Medio de pago
              </label>
              <select
                value={pMethod}
                onChange={(e) => {
                  const nextM = e.target.value as PaymentMethod;
                  setPMethod(nextM);
                  if (nextM === 'credito') setPIsAutomatic(true);
                }}
                className="w-full px-3 py-2 text-sm bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pIsAutomatic}
                  onChange={(e) => setPIsAutomatic(e.target.checked)}
                  className="w-4 h-4 rounded border-black/20 text-[#0071E3] focus:ring-[#0071E3]/30"
                />
                <span>Débito automático / suscripción</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPlannedFormOpen(false);
                setEditingPlannedId(null);
                setPError(null);
              }}
              className="px-4 py-1.5 text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] rounded-full"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full shadow-xs"
            >
              <Check className="w-3.5 h-3.5" />
              {editingPlannedId ? 'Guardar cambios' : 'Agregar al presupuesto'}
            </button>
          </div>
        </form>
      )}

      {/* TWO CLEAR QUINCENA BLOCK CARDS */}
      <div
        className={
          selectedQuincena === 'all'
            ? 'grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5 items-start'
            : 'space-y-4'
        }
      >
        {quincenaBlocks.map(({ q, events: qEvents, total, fixedCount, debtCount, sections }) => {
          const isQ1 = q === 1;
          const accentBadgeClass = isQ1
            ? 'bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF]'
            : 'bg-[#5856D6]/12 dark:bg-[#5E5CE6]/22 text-[#5856D6] dark:text-[#9B99FF]';
          const accentBtnClass = isQ1
            ? 'bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF]'
            : 'bg-[#5856D6] hover:bg-[#4E4CC7] dark:bg-[#5E5CE6] dark:hover:bg-[#7A78F0]';
          const accentTextClass = isQ1
            ? 'text-[#0071E3] dark:text-[#64B5FF]'
            : 'text-[#5856D6] dark:text-[#9B99FF]';

          return (
            <section key={q} className="mf-card overflow-hidden">
              {/* Quincena Block Header */}
              <div className="px-4 sm:px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${accentBadgeClass}`}
                    >
                      {q}ª Quincena
                    </span>
                    <span className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                      {getQuincenaRangeLabel(selectedMonth, q)}
                    </span>
                  </div>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                    {fixedCount} {fixedCount === 1 ? 'gasto' : 'gastos'} · {debtCount}{' '}
                    {debtCount === 1 ? 'deuda' : 'deudas'}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <p
                    className={`text-xl sm:text-[22px] font-bold font-mono tabular-nums leading-none ${accentTextClass}`}
                  >
                    {formatCurrency(total, currency)}
                  </p>
                  <button
                    type="button"
                    onClick={() => openNewPlannedForScope(q)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-semibold text-white rounded-full shadow-xs whitespace-nowrap transition-all ${accentBtnClass}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Gasto {q}ª Q
                  </button>
                </div>
              </div>

              {/* Sub-groups inside Quincena Block */}
              {qEvents.length === 0 && sections.length === 0 ? (
                <div className="px-4 sm:px-5 py-8 text-center space-y-3">
                  <CalendarClock className="w-7 h-7 text-[#AEAEB2] mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Sin gastos asignados a la {q}ª Quincena
                    </p>
                    <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                      Agrega gastos estimados o asigna cuotas desde Deudas.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewPlannedForScope(q)}
                      className={`inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white rounded-full ${accentBtnClass}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar gasto en {q}ª Q
                    </button>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('deudas')}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#5856D6] dark:text-[#9B99FF] bg-[#5856D6]/10 dark:bg-[#5E5CE6]/18 rounded-full hover:opacity-90"
                      >
                        Agregar deuda ›
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  {sections.map((sec) => {
                    const scopeKey = `${q}:${sec.group}`;
                    const isCollapsed = Boolean(collapsedGroups[scopeKey]);
                    const isRenaming = editingGroupKey === scopeKey;
                    const isConfirmDelGroup = confirmDeleteGroupKey === scopeKey;

                    return (
                      <div key={scopeKey}>
                        {/* Sub-group Header */}
                        <div className="px-4 sm:px-5 py-2.5 bg-[#F5F5F7]/75 dark:bg-white/[0.03] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => toggleGroupCollapsed(scopeKey)}
                            className="flex items-center gap-1.5 min-w-0 text-left flex-1"
                          >
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[#86868B] shrink-0 transition-transform ${
                                isCollapsed ? '-rotate-90' : ''
                              }`}
                            />
                            <span className="text-[12.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                              {sec.group}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full bg-white dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.08] text-[10px] font-semibold text-[#6E6E73] dark:text-[#98989D] shrink-0">
                              {sec.events.length}
                            </span>
                            {sec.hasDebts && (
                              <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-full bg-[#5856D6]/12 dark:bg-[#5E5CE6]/22 text-[10px] font-semibold text-[#5856D6] dark:text-[#9B99FF] shrink-0">
                                Desde Deudas
                              </span>
                            )}
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-mono tabular-nums font-semibold text-[#6E6E73] dark:text-[#98989D]">
                              {formatCurrency(sec.estimated, currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => openNewPlannedForScope(q, sec.group)}
                              title={`Agregar gasto en ${sec.group} (${q}ª Q)`}
                              aria-label={`Agregar gasto en ${sec.group} (${q}ª Q)`}
                              className={`p-1 rounded-full hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors ${accentTextClass}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            {!sec.isDebtOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingGroupKey(scopeKey);
                                    setRenameGroupInput(sec.group);
                                    setConfirmDeleteGroupKey(null);
                                  }}
                                  title={`Renombrar bloque ${sec.group}`}
                                  aria-label={`Renombrar bloque ${sec.group}`}
                                  className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteGroupKey((curr) =>
                                      curr === scopeKey ? null : scopeKey
                                    );
                                    setEditingGroupKey(null);
                                  }}
                                  title={`Eliminar bloque ${sec.group}`}
                                  aria-label={`Eliminar bloque ${sec.group}`}
                                  className="p-1 rounded-full text-[#86868B] hover:text-[#D93025] dark:hover:text-[#FF453A] hover:bg-[#FCE8E6]/70 dark:hover:bg-[#FF453A]/15 transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Inline Rename Bar */}
                        {isRenaming && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleRenameGroup(sec.group);
                            }}
                            className="px-4 sm:px-5 py-2.5 bg-[#E8F2FF]/70 dark:bg-[#0A84FF]/10 border-t border-[#0071E3]/15 flex flex-wrap items-center gap-2"
                          >
                            <input
                              type="text"
                              value={renameGroupInput}
                              onChange={(e) => setRenameGroupInput(e.target.value)}
                              maxLength={40}
                              autoFocus
                              aria-label={`Nuevo nombre para ${sec.group}`}
                              className="flex-1 min-w-[160px] px-3 py-1.5 text-sm bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                            />
                            <button
                              type="submit"
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] rounded-full"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupKey(null);
                                setRenameGroupInput('');
                              }}
                              className="px-3 py-1.5 text-xs font-semibold text-[#6E6E73] dark:text-[#D1D1D6] hover:bg-black/[0.05] dark:hover:bg-white/[0.1] rounded-full"
                            >
                              Cancelar
                            </button>
                          </form>
                        )}

                        {/* Inline Delete Block Confirmation */}
                        {isConfirmDelGroup && (
                          <div className="px-4 sm:px-5 py-2.5 bg-[#FCE8E6] dark:bg-[#FF453A]/15 border-t border-[#FF3B30]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#D93025] dark:text-[#FF453A]">
                              ¿Eliminar «{sec.group}»?{' '}
                              {fixedExpenses.some(
                                (item) =>
                                  inferBudgetGroup(item).toLowerCase() === sec.group.toLowerCase()
                              )
                                ? `Sus gastos pasarán a «${sec.group.toLowerCase() === 'personales' ? 'Otros' : 'Personales'}».`
                                : 'Las cuotas seguirán en Deudas.'}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteGroupKey(null)}
                                className="px-3 py-1 font-semibold text-[#6E6E73] dark:text-[#D1D1D6] hover:bg-white/60 dark:hover:bg-white/10 rounded-full"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteGroup(sec.group)}
                                className="px-3 py-1 font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full"
                              >
                                Eliminar
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Sub-group Items */}
                        {!isCollapsed && (
                          <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06] border-t border-black/[0.04] dark:border-white/[0.06]">
                            {sec.events.length === 0 ? (
                              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                                <span>Sin gastos en este bloque todavía.</span>
                                <button
                                  type="button"
                                  onClick={() => openNewPlannedForScope(q, sec.group)}
                                  className={`font-semibold hover:underline ${accentTextClass}`}
                                >
                                  + Agregar gasto
                                </button>
                              </div>
                            ) : (
                              sec.events.map((ev) => {
                                const visual = getCategoryVisual(ev.categoryName, 'gasto');
                                const Icon = ev.sourceType === 'deuda' ? CreditCard : visual.icon;
                                const deleteKey = `${q}:${ev.id}`;
                                const isConfirmDel =
                                  ev.fixedItem && confirmDeletePlannedKey === deleteKey;
                                const otherQ: QuincenaNumber = q === 1 ? 2 : 1;

                                return (
                                  <div
                                    key={ev.id}
                                    className="px-4 sm:px-5 py-3 hover:bg-[#F5F5F7]/60 dark:hover:bg-white/[0.02] transition-colors"
                                  >
                                    <div className="flex items-center gap-2.5 sm:gap-3">
                                      <span
                                        className={`w-8 h-8 rounded-full ${visual.bgLight} ${visual.bgDark} ${visual.iconColor} flex items-center justify-center shrink-0`}
                                      >
                                        <Icon className="w-4 h-4" />
                                      </span>

                                      <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="text-[13px] sm:text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                                            {ev.name}
                                          </span>
                                          {ev.sourceType === 'deuda' && (
                                            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#5856D6]/12 dark:bg-[#5E5CE6]/22 text-[#5856D6] dark:text-[#9B99FF]">
                                              Cuota deuda
                                            </span>
                                          )}
                                          {ev.isAutomatic && ev.sourceType !== 'deuda' && (
                                            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 dark:bg-white/10 text-[#6E6E73] dark:text-[#D1D1D6]">
                                              Automático
                                            </span>
                                          )}
                                          {ev.fixedItem?.frequency === 'unico' && (
                                            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300">
                                              Solo este mes
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-0.5 truncate">
                                          Día {ev.dueDay}
                                          {ev.debtItem ? (
                                            <>
                                              {ev.cutoffDay ? ` · Corte día ${ev.cutoffDay}` : ''}
                                              {ev.debtItem.institution
                                                ? ` · ${ev.debtItem.institution}`
                                                : ''}
                                            </>
                                          ) : ev.fixedItem ? (
                                            ` · ${getFrequencyLabel(ev.fixedItem.frequency)}`
                                          ) : (
                                            ''
                                          )}
                                        </p>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <p className="text-[13px] sm:text-sm font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                                          {formatCurrency(ev.amount, currency)}
                                        </p>

                                        {ev.fixedItem ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => openEditPlanned(ev.fixedItem!)}
                                              aria-label={`Editar ${ev.name}`}
                                              className="p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                                            >
                                              <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setConfirmDeletePlannedKey((curr) =>
                                                  curr === deleteKey ? null : deleteKey
                                                )
                                              }
                                              aria-label={`Eliminar ${ev.name}`}
                                              className="p-1.5 rounded-full text-[#86868B] hover:text-[#D93025] dark:hover:text-[#FF453A] hover:bg-[#FCE8E6]/70 dark:hover:bg-[#FF453A]/15"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        ) : (
                                          ev.debtItem && (
                                            <div className="flex items-center gap-1">
                                              {ev.debtItem.payQuincena !== 'both' && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleMoveDebtQuincena(
                                                      ev.debtItem!.id,
                                                      ev.debtItem!.name,
                                                      otherQ
                                                    )
                                                  }
                                                  title={`Mover cuota a la ${otherQ}ª Quincena`}
                                                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[10.5px] font-semibold text-[#5856D6] dark:text-[#9B99FF] bg-[#5856D6]/10 dark:bg-[#5E5CE6]/18 hover:bg-[#5856D6]/20 rounded-full whitespace-nowrap transition-colors"
                                                >
                                                  <ArrowRight className="w-3 h-3" />
                                                  {otherQ}ª Q
                                                </button>
                                              )}
                                              {onNavigate && (
                                                <button
                                                  type="button"
                                                  onClick={() => onNavigate('deudas')}
                                                  className="text-[11px] font-semibold text-[#0071E3] dark:text-[#64B5FF] hover:underline px-1 whitespace-nowrap"
                                                >
                                                  Deudas ›
                                                </button>
                                              )}
                                            </div>
                                          )
                                        )}
                                      </div>
                                    </div>

                                    {isConfirmDel && ev.fixedItem && (
                                      <div className="mt-2.5 ml-0 sm:ml-11 px-3.5 py-2 rounded-2xl bg-[#FCE8E6] dark:bg-[#FF453A]/15 border border-[#FF3B30]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="font-medium text-[#D93025] dark:text-[#FF453A]">
                                          ¿Eliminar «{ev.name}» de tu presupuesto?
                                        </span>
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeletePlannedKey(null)}
                                            className="px-3 py-1 font-semibold text-[#6E6E73] dark:text-[#D1D1D6] hover:bg-white/60 dark:hover:bg-white/10 rounded-full"
                                          >
                                            Cancelar
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeletePlanned(ev.fixedItem!.id)}
                                            className="px-3 py-1 font-semibold text-white bg-[#FF3B30] hover:bg-[#E0352B] rounded-full"
                                          >
                                            Eliminar
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Subtle footer hint when this quincena has no debt cuotas yet */}
              {debtCount === 0 && qEvents.length > 0 && onNavigate && (
                <div className="px-4 sm:px-5 py-2.5 border-t border-black/[0.05] dark:border-white/[0.08] bg-[#F5F5F7]/50 dark:bg-white/[0.015] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                  <span>Las cuotas de tus deudas asignadas a la {q}ª Q aparecen aquí automáticamente.</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('deudas')}
                    className="font-semibold text-[#5856D6] dark:text-[#9B99FF] hover:underline whitespace-nowrap"
                  >
                    Ir a Deudas ›
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
