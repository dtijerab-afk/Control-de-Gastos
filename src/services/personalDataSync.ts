import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { FinancialInsightsResult, ShockPlanResult } from '../lib/aiClient';
import {
  DEFAULT_DEBT_PLAN_CONFIG,
  sanitizeDebtPlanConfig,
  type DebtPlanConfig,
} from '../lib/debtStrategy';
import {
  loadDebtsState,
  sanitizeDebtItem,
  saveDebtsState,
  type DebtItem,
  type DebtsState,
} from '../lib/debtsStore';
import {
  loadFixedExpensesLocal,
  sanitizeFixedExpensesList,
  saveFixedExpensesLocal,
  type FixedExpenseItem,
} from '../lib/fixedExpensesStore';
import {
  loadQuincenaBudgetsLocal,
  sanitizeQuincenaBudgets,
  saveQuincenaBudgetsLocal,
  type QuincenaBudgetMap,
} from '../lib/quincenaBudget';
import { db } from '../lib/firebase';
import {
  DEFAULT_SAVINGS_PLAN_STATE,
  loadSavingsPlan,
  sanitizeSavingsPlanState,
  saveSavingsPlan,
  type SavingsPlanState,
} from '../lib/savingsPlan';

export interface AdvisorQaMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt?: string;
}

export interface AdvisorPersistedState {
  insights: FinancialInsightsResult | null;
  insightsMonthKey: string;
  insightsUpdatedAt: string;
  shockPlan: ShockPlanResult | null;
  shockPlanUpdatedAt: string;
  completedSteps: string[];
  messages: AdvisorQaMessage[];
}

export const EMPTY_ADVISOR_MEMORY: AdvisorPersistedState = {
  insights: null,
  insightsMonthKey: '',
  insightsUpdatedAt: '',
  shockPlan: null,
  shockPlanUpdatedAt: '',
  completedSteps: [],
  messages: [],
};

export interface DebtsCloudDocument {
  debts: DebtItem[];
  fixedExpenses: FixedExpenseItem[];
  debtPlanConfig: DebtPlanConfig;
  quincenaBudgets?: QuincenaBudgetMap;
  updatedAt: string;
}

export interface SavingsCloudDocument extends SavingsPlanState {
  advisorMemory: AdvisorPersistedState;
}

type CloudEnvelope<T> = {
  ownerId: string;
  payload: T;
  updatedAt: unknown;
  migrationVersion?: number;
};

export interface PersonalDataSyncResult {
  debts: 'migrated' | 'cloud_exists' | 'empty';
  savings: 'migrated' | 'cloud_exists' | 'empty';
}

const ADVISOR_STORAGE_PREFIX = 'moneyflow_advisor_v1:';

/** Eliminates any `undefined` properties recursively so Firestore accepts the payload cleanly. */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((v) => v !== undefined)
      .map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function sanitizeAdvisorMemory(raw: unknown): AdvisorPersistedState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_ADVISOR_MEMORY, completedSteps: [], messages: [] };
  }
  const obj = raw as Record<string, unknown>;
  const messages: AdvisorQaMessage[] = Array.isArray(obj.messages)
    ? obj.messages
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m, idx) => ({
          id: typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 64) : `msg_${idx}`,
          role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
          text: String(m.text ?? '').slice(0, 2000),
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
        }))
        .filter((m) => m.text.trim().length > 0)
        .slice(-24)
    : [];

  const completedSteps = Array.isArray(obj.completedSteps)
    ? obj.completedSteps
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 60)
    : [];

  return {
    insights:
      obj.insights && typeof obj.insights === 'object'
        ? (stripUndefinedDeep(obj.insights) as FinancialInsightsResult)
        : null,
    insightsMonthKey: typeof obj.insightsMonthKey === 'string' ? obj.insightsMonthKey.slice(0, 7) : '',
    insightsUpdatedAt: typeof obj.insightsUpdatedAt === 'string' ? obj.insightsUpdatedAt : '',
    shockPlan:
      obj.shockPlan && typeof obj.shockPlan === 'object'
        ? (stripUndefinedDeep(obj.shockPlan) as ShockPlanResult)
        : null,
    shockPlanUpdatedAt: typeof obj.shockPlanUpdatedAt === 'string' ? obj.shockPlanUpdatedAt : '',
    completedSteps,
    messages,
  };
}

export function loadAdvisorMemoryLocal(uid: string): AdvisorPersistedState {
  if (!uid || typeof window === 'undefined') {
    return { ...EMPTY_ADVISOR_MEMORY, completedSteps: [], messages: [] };
  }
  try {
    const raw = window.localStorage.getItem(`${ADVISOR_STORAGE_PREFIX}${uid}`);
    if (!raw) return { ...EMPTY_ADVISOR_MEMORY, completedSteps: [], messages: [] };
    return sanitizeAdvisorMemory(JSON.parse(raw));
  } catch {
    return { ...EMPTY_ADVISOR_MEMORY, completedSteps: [], messages: [] };
  }
}

export function saveAdvisorMemoryLocal(uid: string, memory: AdvisorPersistedState): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${ADVISOR_STORAGE_PREFIX}${uid}`,
      JSON.stringify(sanitizeAdvisorMemory(memory))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function parseDebtsCloudPayload(raw: unknown): DebtsCloudDocument {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      debts: [],
      fixedExpenses: [],
      debtPlanConfig: { ...DEFAULT_DEBT_PLAN_CONFIG },
      quincenaBudgets: {},
      updatedAt: '',
    };
  }
  const obj = raw as Record<string, unknown>;
  const debts = Array.isArray(obj.debts)
    ? obj.debts.map(sanitizeDebtItem).filter((d): d is DebtItem => d !== null)
    : [];
  const fixedExpenses = sanitizeFixedExpensesList(obj.fixedExpenses);
  const debtPlanConfig = sanitizeDebtPlanConfig(obj.debtPlanConfig);
  const quincenaBudgets = sanitizeQuincenaBudgets(obj.quincenaBudgets);
  return {
    debts,
    fixedExpenses,
    debtPlanConfig,
    quincenaBudgets,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

export function parseSavingsCloudPayload(raw: unknown): SavingsCloudDocument {
  const base = sanitizeSavingsPlanState(raw);
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const advisorMemory = sanitizeAdvisorMemory(obj.advisorMemory);
  return {
    ...base,
    advisorMemory,
  };
}

/**
 * Copies existing browser data to the signed-in user's private Firestore area.
 * Local data is never deleted. Existing cloud documents are never overwritten.
 */
export async function migratePersonalDataToCloud(uid: string): Promise<PersonalDataSyncResult> {
  if (!uid) throw new Error('No hay un usuario autenticado para sincronizar.');

  const debtsLocal = loadDebtsState(uid);
  const fixedLocal = debtsLocal.fixedExpenses ?? loadFixedExpensesLocal(uid);
  const qBudgetsLocal = loadQuincenaBudgetsLocal(uid);
  const savingsLocal = loadSavingsPlan(uid);
  const advisorLocal = loadAdvisorMemoryLocal(uid);

  const debtsPayload: DebtsCloudDocument = {
    debts: debtsLocal.debts,
    fixedExpenses: fixedLocal,
    debtPlanConfig: debtsLocal.debtPlanConfig ?? { ...DEFAULT_DEBT_PLAN_CONFIG },
    quincenaBudgets: qBudgetsLocal,
    updatedAt: new Date().toISOString(),
  };

  const savingsPayload: SavingsCloudDocument = {
    ...savingsLocal,
    advisorMemory: advisorLocal,
  };

  const hasDebtsData =
    debtsLocal.debts.length > 0 ||
    fixedLocal.length > 0 ||
    Object.keys(qBudgetsLocal).length > 0;
  const hasSavingsData =
    savingsLocal.goals.length > 0 ||
    savingsLocal.monthlyRule.mode !== DEFAULT_SAVINGS_PLAN_STATE.monthlyRule.mode ||
    savingsLocal.monthlyRule.targetPercentage !== DEFAULT_SAVINGS_PLAN_STATE.monthlyRule.targetPercentage ||
    savingsLocal.monthlyRule.targetFixedAmount !== DEFAULT_SAVINGS_PLAN_STATE.monthlyRule.targetFixedAmount ||
    advisorLocal.messages.length > 0 ||
    Boolean(advisorLocal.insights) ||
    Boolean(advisorLocal.shockPlan);

  const [debtsResult, savingsResult] = await Promise.all([
    migrateOne(uid, 'debts', debtsPayload, hasDebtsData),
    migrateOne(uid, 'savings', savingsPayload, hasSavingsData),
  ]);

  return { debts: debtsResult, savings: savingsResult };
}

async function migrateOne<T>(
  uid: string,
  key: 'debts' | 'savings',
  localPayload: T,
  hasLocalData: boolean
): Promise<'migrated' | 'cloud_exists' | 'empty'> {
  const ref = doc(db, 'users', uid, 'privateData', key);
  const existing = await getDoc(ref);
  if (existing.exists()) return 'cloud_exists';
  if (!hasLocalData) return 'empty';

  await setDoc(ref, {
    ownerId: uid,
    payload: stripUndefinedDeep(localPayload),
    updatedAt: serverTimestamp(),
    migrationVersion: 1,
  });
  return 'migrated';
}

export async function loadDebtsCloudDoc(uid: string): Promise<DebtsCloudDocument> {
  const ref = doc(db, 'users', uid, 'privateData', 'debts');
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const local = loadDebtsState(uid);
    return {
      debts: local.debts,
      fixedExpenses: local.fixedExpenses ?? loadFixedExpensesLocal(uid),
      debtPlanConfig: local.debtPlanConfig ?? { ...DEFAULT_DEBT_PLAN_CONFIG },
      quincenaBudgets: loadQuincenaBudgetsLocal(uid),
      updatedAt: local.updatedAt,
    };
  }
  const data = snap.data() as CloudEnvelope<unknown>;
  if (data.ownerId !== uid) {
    throw new Error('Los datos de deudas en la nube no superaron la validación.');
  }
  const parsed = parseDebtsCloudPayload(data.payload);
  saveDebtsState(uid, parsed);
  saveFixedExpensesLocal(uid, parsed.fixedExpenses);
  saveQuincenaBudgetsLocal(uid, parsed.quincenaBudgets ?? {});
  return parsed;
}

export async function saveDebtsCloudDoc(uid: string, payload: DebtsCloudDocument): Promise<void> {
  if (!uid) throw new Error('No hay un usuario autenticado.');
  const clean = stripUndefinedDeep<DebtsCloudDocument>({
    debts: payload.debts,
    fixedExpenses: payload.fixedExpenses,
    debtPlanConfig: sanitizeDebtPlanConfig(payload.debtPlanConfig),
    quincenaBudgets: sanitizeQuincenaBudgets(payload.quincenaBudgets),
    updatedAt: new Date().toISOString(),
  });
  saveDebtsState(uid, clean);
  saveFixedExpensesLocal(uid, clean.fixedExpenses);
  saveQuincenaBudgetsLocal(uid, clean.quincenaBudgets ?? {});
  await setDoc(doc(db, 'users', uid, 'privateData', 'debts'), {
    ownerId: uid,
    payload: clean,
    updatedAt: serverTimestamp(),
    migrationVersion: 1,
  });
}

export async function loadSavingsCloudDoc(uid: string): Promise<SavingsCloudDocument> {
  const ref = doc(db, 'users', uid, 'privateData', 'savings');
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const localSavings = loadSavingsPlan(uid);
    return {
      ...localSavings,
      advisorMemory: loadAdvisorMemoryLocal(uid),
    };
  }
  const data = snap.data() as CloudEnvelope<unknown>;
  if (data.ownerId !== uid) {
    throw new Error('El plan de ahorro en la nube no superó la validación.');
  }
  const parsed = parseSavingsCloudPayload(data.payload);
  saveSavingsPlan(uid, {
    monthlyRule: parsed.monthlyRule,
    goals: parsed.goals,
    updatedAt: parsed.updatedAt,
  });
  saveAdvisorMemoryLocal(uid, parsed.advisorMemory);
  return parsed;
}

export async function saveSavingsCloudDoc(uid: string, payload: SavingsCloudDocument): Promise<void> {
  if (!uid) throw new Error('No hay un usuario autenticado.');
  const cleanSavings = sanitizeSavingsPlanState(payload);
  const cleanMemory = sanitizeAdvisorMemory(payload.advisorMemory);
  const cleanDoc = stripUndefinedDeep<SavingsCloudDocument>({
    ...cleanSavings,
    updatedAt: new Date().toISOString(),
    advisorMemory: cleanMemory,
  });
  saveSavingsPlan(uid, {
    monthlyRule: cleanDoc.monthlyRule,
    goals: cleanDoc.goals,
    updatedAt: cleanDoc.updatedAt,
  });
  saveAdvisorMemoryLocal(uid, cleanDoc.advisorMemory);
  await setDoc(doc(db, 'users', uid, 'privateData', 'savings'), {
    ownerId: uid,
    payload: cleanDoc,
    updatedAt: serverTimestamp(),
    migrationVersion: 1,
  });
}

// Backward-compatible wrappers
export async function loadDebtsFromCloud(uid: string): Promise<DebtsState> {
  return loadDebtsCloudDoc(uid);
}

export async function saveDebtsToCloud(uid: string, state: DebtsState): Promise<void> {
  const existingFixed = state.fixedExpenses ?? loadFixedExpensesLocal(uid);
  const existingConfig = state.debtPlanConfig ?? { ...DEFAULT_DEBT_PLAN_CONFIG };
  const existingQBudgets = loadQuincenaBudgetsLocal(uid);
  await saveDebtsCloudDoc(uid, {
    debts: state.debts,
    fixedExpenses: existingFixed,
    debtPlanConfig: existingConfig,
    quincenaBudgets: existingQBudgets,
    updatedAt: state.updatedAt || new Date().toISOString(),
  });
}

export async function loadSavingsFromCloud(uid: string): Promise<SavingsPlanState> {
  const docData = await loadSavingsCloudDoc(uid);
  return {
    monthlyRule: docData.monthlyRule,
    goals: docData.goals,
    updatedAt: docData.updatedAt,
  };
}

export async function saveSavingsToCloud(uid: string, state: SavingsPlanState): Promise<void> {
  const existingMemory = loadAdvisorMemoryLocal(uid);
  await saveSavingsCloudDoc(uid, {
    ...state,
    advisorMemory: existingMemory,
  });
}
