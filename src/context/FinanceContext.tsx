import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { DEFAULT_DEBT_PLAN_CONFIG, type DebtPlanConfig } from '../lib/debtStrategy';
import { loadDebtsState, type DebtItem } from '../lib/debtsStore';
import { loadFixedExpensesLocal, type FixedExpenseItem } from '../lib/fixedExpensesStore';
import type { QuincenaBudgetMap } from '../lib/quincenaBudget';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  usesSameOriginAuthProxy,
} from '../lib/firebase';
import {
  DEFAULT_SAVINGS_PLAN_STATE,
  loadSavingsPlan,
  type SavingsPlanState,
} from '../lib/savingsPlan';
import { ensureUserProfileAndSeedDefaults } from '../services/financeService';
import {
  EMPTY_ADVISOR_MEMORY,
  loadAdvisorMemoryLocal,
  migratePersonalDataToCloud,
  parseDebtsCloudPayload,
  parseSavingsCloudPayload,
  saveAdvisorMemoryLocal,
  saveDebtsCloudDoc,
  saveSavingsCloudDoc,
  type AdvisorPersistedState,
} from '../services/personalDataSync';
import type { Category, CurrencyCode, Transaction, UserProfile } from '../types/finance';

interface FinanceContextValue {
  user: User | null;
  authReady: boolean;
  profile: UserProfile | null;
  currency: CurrencyCode;
  categories: Category[];
  transactions: Transaction[];
  debts: DebtItem[];
  fixedExpenses: FixedExpenseItem[];
  debtPlanConfig: DebtPlanConfig;
  quincenaBudgets: QuincenaBudgetMap;
  savingsPlan: SavingsPlanState;
  advisorMemory: AdvisorPersistedState;
  syncNotice: string | null;
  clearSyncNotice: () => void;
  updateDebts: (updater: (prev: DebtItem[]) => DebtItem[]) => void;
  updateFixedExpenses: (updater: (prev: FixedExpenseItem[]) => FixedExpenseItem[]) => void;
  updateDebtPlanConfig: (next: DebtPlanConfig) => void;
  updateQuincenaBudgets: (updater: (prev: QuincenaBudgetMap) => QuincenaBudgetMap) => void;
  updateSavingsPlan: (updater: (prev: SavingsPlanState) => SavingsPlanState) => void;
  updateAdvisorMemory: (updater: (prev: AdvisorPersistedState) => AdvisorPersistedState) => void;
  loadingData: boolean;
  authError: string | null;
  authHelpMode: AuthHelpMode;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

export type AuthHelpMode = 'none' | 'popup_blocked' | 'redirect_cookies_blocked';

const REDIRECT_ATTEMPT_KEY = 'mf_google_redirect_at';

function markRedirectAttempt(): void {
  try {
    window.sessionStorage.setItem(REDIRECT_ATTEMPT_KEY, String(Date.now()));
  } catch {
    // Ignore storage access errors in restricted browsers
  }
}

function clearRedirectAttempt(): void {
  try {
    window.sessionStorage.removeItem(REDIRECT_ATTEMPT_KEY);
  } catch {
    // Ignore storage access errors in restricted browsers
  }
}

function consumeRecentRedirectAttempt(maxAgeMs = 180000): boolean {
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_ATTEMPT_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(REDIRECT_ATTEMPT_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts >= 0 && Date.now() - ts <= maxAgeMs;
  } catch {
    return false;
  }
}

function isMobileDevice(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
}

const FinanceContext = createContext<FinanceContextValue | undefined>(undefined);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpenseItem[]>([]);
  const [debtPlanConfig, setDebtPlanConfig] = useState<DebtPlanConfig>({ ...DEFAULT_DEBT_PLAN_CONFIG });
  const [quincenaBudgets, setQuincenaBudgets] = useState<QuincenaBudgetMap>({});
  const [savingsPlan, setSavingsPlan] = useState<SavingsPlanState>({
    ...DEFAULT_SAVINGS_PLAN_STATE,
    monthlyRule: { ...DEFAULT_SAVINGS_PLAN_STATE.monthlyRule },
    goals: [],
  });
  const [advisorMemory, setAdvisorMemory] = useState<AdvisorPersistedState>({
    ...EMPTY_ADVISOR_MEMORY,
    completedSteps: [],
    messages: [],
  });
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authHelpMode, setAuthHelpMode] = useState<AuthHelpMode>('none');
  const [fatalError, setFatalError] = useState<Error | null>(null);

  // Refs avoid race conditions/overwriting sibling fields inside privateData/{debts,savings}
  const debtsRef = useRef<DebtItem[]>([]);
  const fixedRef = useRef<FixedExpenseItem[]>([]);
  const debtConfigRef = useRef<DebtPlanConfig>({ ...DEFAULT_DEBT_PLAN_CONFIG });
  const quincenaBudgetsRef = useRef<QuincenaBudgetMap>({});
  const savingsRef = useRef<SavingsPlanState>({
    ...DEFAULT_SAVINGS_PLAN_STATE,
    monthlyRule: { ...DEFAULT_SAVINGS_PLAN_STATE.monthlyRule },
    goals: [],
  });
  const advisorRef = useRef<AdvisorPersistedState>({
    ...EMPTY_ADVISOR_MEMORY,
    completedSteps: [],
    messages: [],
  });

  useEffect(() => {
    debtsRef.current = debts;
  }, [debts]);
  useEffect(() => {
    fixedRef.current = fixedExpenses;
  }, [fixedExpenses]);
  useEffect(() => {
    debtConfigRef.current = debtPlanConfig;
  }, [debtPlanConfig]);
  useEffect(() => {
    quincenaBudgetsRef.current = quincenaBudgets;
  }, [quincenaBudgets]);
  useEffect(() => {
    savingsRef.current = savingsPlan;
  }, [savingsPlan]);
  useEffect(() => {
    advisorRef.current = advisorMemory;
  }, [advisorMemory]);

  useEffect(() => {
    let cancelled = false;

    async function handleRedirect() {
      try {
        const result = await getRedirectResult(auth);
        if (cancelled) return;
        if (result?.user) {
          clearRedirectAttempt();
          setAuthError(null);
          setAuthHelpMode('none');
          return;
        }
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        if (!cancelled && !auth.currentUser && consumeRecentRedirectAttempt()) {
          if (usesSameOriginAuthProxy) {
            setAuthHelpMode('none');
            setAuthError(
              'No se completó el inicio de sesión al regresar de Google. Si cancelaste el acceso o estás en modo privado estricto, intenta nuevamente.'
            );
          } else {
            setAuthHelpMode('redirect_cookies_blocked');
            setAuthError(
              'Google te devolvió a MoneyFlow, pero tu navegador bloqueó las cookies de terceros necesarias para entrar en la misma pestaña. Permite las ventanas emergentes en este sitio y usa «Reintentar con Google (ventana emergente)» aquí abajo.'
            );
          }
        }
      } catch (error: unknown) {
        if (cancelled) return;
        clearRedirectAttempt();
        const code = (error as { code?: string })?.code ?? '';
        if (code === 'auth/unauthorized-domain') {
          setAuthError(
            `El dominio "${window.location.hostname}" no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`
          );
        } else if (code === 'auth/operation-not-supported-in-this-environment') {
          setAuthHelpMode('redirect_cookies_blocked');
          setAuthError(
            'Este entorno no admite el inicio de sesión directo aquí. Abre https://moneyflow-co.vercel.app directamente en Chrome o Safari.'
          );
        } else {
          setAuthError('No fue posible completar el inicio de sesión con Google. Intenta nuevamente.');
        }
      }
    }

    void handleRedirect();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfile(null);
        setCategories([]);
        setTransactions([]);
        setDebts([]);
        setFixedExpenses([]);
        setDebtPlanConfig({ ...DEFAULT_DEBT_PLAN_CONFIG });
        setQuincenaBudgets({});
        setSavingsPlan({
          ...DEFAULT_SAVINGS_PLAN_STATE,
          monthlyRule: { ...DEFAULT_SAVINGS_PLAN_STATE.monthlyRule },
          goals: [],
        });
        setAdvisorMemory({ ...EMPTY_ADVISOR_MEMORY, completedSteps: [], messages: [] });
        setLoadingData(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      return;
    }

    let cancelled = false;
    let unsubProfile: (() => void) | null = null;
    let unsubCategories: (() => void) | null = null;
    let unsubTransactions: (() => void) | null = null;
    let unsubDebts: (() => void) | null = null;
    let unsubSavings: (() => void) | null = null;

    setLoadingData(true);

    // Seed immediate local cache so UI has zero flash while Firestore connects
    const localDebts = loadDebtsState(user.uid);
    const localFixed = localDebts.fixedExpenses ?? loadFixedExpensesLocal(user.uid);
    const localConfig = localDebts.debtPlanConfig ?? { ...DEFAULT_DEBT_PLAN_CONFIG };
    const localSavings = loadSavingsPlan(user.uid);
    const localAdvisor = loadAdvisorMemoryLocal(user.uid);

    debtsRef.current = localDebts.debts;
    fixedRef.current = localFixed;
    debtConfigRef.current = localConfig;
    savingsRef.current = localSavings;
    advisorRef.current = localAdvisor;

    setDebts(localDebts.debts);
    setFixedExpenses(localFixed);
    setDebtPlanConfig(localConfig);
    setSavingsPlan(localSavings);
    setAdvisorMemory(localAdvisor);

    async function initAndSubscribe(activeUser: User) {
      try {
        const ensuredProfile = await ensureUserProfileAndSeedDefaults(activeUser);
        if (cancelled) return;
        setProfile(ensuredProfile);

        // Migrate legacy browser-only data once without overwriting existing cloud data
        try {
          await migratePersonalDataToCloud(activeUser.uid);
        } catch (migErr) {
          console.error('Migration notice:', migErr);
        }
        if (cancelled) return;

        let gotCats = false;
        let gotTxs = false;
        const checkDone = () => {
          if (gotCats && gotTxs && !cancelled) {
            setLoadingData(false);
          }
        };

        const profilePath = `users/${activeUser.uid}`;
        unsubProfile = onSnapshot(
          doc(db, 'users', activeUser.uid),
          (snap) => {
            if (snap.exists() && !cancelled) {
              setProfile(snap.data() as UserProfile);
            }
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, profilePath);
            } catch (wrapped) {
              if (!cancelled) setFatalError(wrapped as Error);
            }
          }
        );

        const categoriesPath = `users/${activeUser.uid}/categories`;
        const categoriesQuery = query(
          collection(db, 'users', activeUser.uid, 'categories'),
          where('ownerId', '==', activeUser.uid)
        );
        unsubCategories = onSnapshot(
          categoriesQuery,
          (snapshot) => {
            if (cancelled) return;
            const list: Category[] = snapshot.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<Category, 'id'>),
              }))
              .sort((a, b) => a.name.localeCompare(b.name, 'es'));
            setCategories(list);
            gotCats = true;
            checkDone();
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.LIST, categoriesPath);
            } catch (wrapped) {
              if (!cancelled) setFatalError(wrapped as Error);
            }
          }
        );

        const transactionsPath = `users/${activeUser.uid}/transactions`;
        const transactionsQuery = query(
          collection(db, 'users', activeUser.uid, 'transactions'),
          where('ownerId', '==', activeUser.uid)
        );
        unsubTransactions = onSnapshot(
          transactionsQuery,
          (snapshot) => {
            if (cancelled) return;
            const list: Transaction[] = snapshot.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<Transaction, 'id'>),
              }))
              .sort((a, b) => {
                if (a.date !== b.date) return b.date.localeCompare(a.date);
                const aSec = a.createdAt?.seconds ?? 0;
                const bSec = b.createdAt?.seconds ?? 0;
                return bSec - aSec;
              });
            setTransactions(list);
            gotTxs = true;
            checkDone();
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.LIST, transactionsPath);
            } catch (wrapped) {
              if (!cancelled) setFatalError(wrapped as Error);
            }
          }
        );

        // Real-time privateData/debts (debts + fixedExpenses + debtPlanConfig)
        unsubDebts = onSnapshot(
          doc(db, 'users', activeUser.uid, 'privateData', 'debts'),
          (snap) => {
            if (cancelled || !snap.exists()) return;
            const envelope = snap.data() as { ownerId?: string; payload?: unknown };
            if (envelope.ownerId && envelope.ownerId !== activeUser.uid) return;
            const parsed = parseDebtsCloudPayload(envelope.payload);
            debtsRef.current = parsed.debts;
            fixedRef.current = parsed.fixedExpenses;
            debtConfigRef.current = parsed.debtPlanConfig;
            quincenaBudgetsRef.current = parsed.quincenaBudgets ?? {};
            setDebts(parsed.debts);
            setFixedExpenses(parsed.fixedExpenses);
            setDebtPlanConfig(parsed.debtPlanConfig);
            setQuincenaBudgets(parsed.quincenaBudgets ?? {});
          },
          (error) => {
            console.error('No se pudo escuchar deudas/gastos fijos:', error);
          }
        );

        // Real-time privateData/savings (savingsPlan + advisorMemory)
        unsubSavings = onSnapshot(
          doc(db, 'users', activeUser.uid, 'privateData', 'savings'),
          (snap) => {
            if (cancelled || !snap.exists()) return;
            const envelope = snap.data() as { ownerId?: string; payload?: unknown };
            if (envelope.ownerId && envelope.ownerId !== activeUser.uid) return;
            const parsed = parseSavingsCloudPayload(envelope.payload);
            const cleanSavings: SavingsPlanState = {
              monthlyRule: parsed.monthlyRule,
              goals: parsed.goals,
              updatedAt: parsed.updatedAt,
            };
            savingsRef.current = cleanSavings;
            advisorRef.current = parsed.advisorMemory;
            setSavingsPlan(cleanSavings);
            setAdvisorMemory(parsed.advisorMemory);
          },
          (error) => {
            console.error('No se pudo escuchar ahorro/asesor:', error);
          }
        );
      } catch (err) {
        if (!cancelled) {
          setLoadingData(false);
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    }

    void initAndSubscribe(user);

    return () => {
      cancelled = true;
      unsubProfile?.();
      unsubCategories?.();
      unsubTransactions?.();
      unsubDebts?.();
      unsubSavings?.();
    };
  }, [authReady, user]);

  const updateDebts = useCallback(
    (updater: (prev: DebtItem[]) => DebtItem[]) => {
      const nextDebts = updater(debtsRef.current);
      debtsRef.current = nextDebts;
      setDebts(nextDebts);
      if (user) {
        void saveDebtsCloudDoc(user.uid, {
          debts: nextDebts,
          fixedExpenses: fixedRef.current,
          debtPlanConfig: debtConfigRef.current,
          quincenaBudgets: quincenaBudgetsRef.current,
          updatedAt: new Date().toISOString(),
        }).catch((err) => {
          console.error('Error guardando deudas en Firestore:', err);
          setSyncNotice('No se pudo sincronizar las deudas con la nube. La copia local se conservó.');
        });
      }
    },
    [user]
  );

  const updateFixedExpenses = useCallback(
    (updater: (prev: FixedExpenseItem[]) => FixedExpenseItem[]) => {
      const nextFixed = updater(fixedRef.current);
      fixedRef.current = nextFixed;
      setFixedExpenses(nextFixed);
      if (user) {
        void saveDebtsCloudDoc(user.uid, {
          debts: debtsRef.current,
          fixedExpenses: nextFixed,
          debtPlanConfig: debtConfigRef.current,
          quincenaBudgets: quincenaBudgetsRef.current,
          updatedAt: new Date().toISOString(),
        }).catch((err) => {
          console.error('Error guardando gastos fijos en Firestore:', err);
          setSyncNotice('No se pudo sincronizar los gastos fijos con la nube. La copia local se conservó.');
        });
      }
    },
    [user]
  );

  const updateDebtPlanConfig = useCallback(
    (nextConfig: DebtPlanConfig) => {
      debtConfigRef.current = nextConfig;
      setDebtPlanConfig(nextConfig);
      if (user) {
        void saveDebtsCloudDoc(user.uid, {
          debts: debtsRef.current,
          fixedExpenses: fixedRef.current,
          debtPlanConfig: nextConfig,
          quincenaBudgets: quincenaBudgetsRef.current,
          updatedAt: new Date().toISOString(),
        }).catch((err) => {
          console.error('Error guardando estrategia de deudas:', err);
        });
      }
    },
    [user]
  );

  const updateQuincenaBudgets = useCallback(
    (updater: (prev: QuincenaBudgetMap) => QuincenaBudgetMap) => {
      const nextMap = updater(quincenaBudgetsRef.current);
      quincenaBudgetsRef.current = nextMap;
      setQuincenaBudgets(nextMap);
      if (user) {
        void saveDebtsCloudDoc(user.uid, {
          debts: debtsRef.current,
          fixedExpenses: fixedRef.current,
          debtPlanConfig: debtConfigRef.current,
          quincenaBudgets: nextMap,
          updatedAt: new Date().toISOString(),
        }).catch((err) => {
          console.error('Error guardando presupuesto quincenal:', err);
          setSyncNotice('No se pudo sincronizar el presupuesto quincenal. La copia local se conservó.');
        });
      }
    },
    [user]
  );

  const updateSavingsPlan = useCallback(
    (updater: (prev: SavingsPlanState) => SavingsPlanState) => {
      const nextSavings = updater(savingsRef.current);
      savingsRef.current = nextSavings;
      setSavingsPlan(nextSavings);
      if (user) {
        void saveSavingsCloudDoc(user.uid, {
          ...nextSavings,
          advisorMemory: advisorRef.current,
        }).catch((err) => {
          console.error('Error guardando plan de ahorro:', err);
          setSyncNotice('No se pudo sincronizar el plan de ahorro con la nube. La copia local se conservó.');
        });
      }
    },
    [user]
  );

  const updateAdvisorMemory = useCallback(
    (updater: (prev: AdvisorPersistedState) => AdvisorPersistedState) => {
      const nextMemory = updater(advisorRef.current);
      advisorRef.current = nextMemory;
      setAdvisorMemory(nextMemory);
      if (user) {
        saveAdvisorMemoryLocal(user.uid, nextMemory);
        void saveSavingsCloudDoc(user.uid, {
          ...savingsRef.current,
          advisorMemory: nextMemory,
        }).catch((err) => {
          console.error('Error guardando memoria del asesor:', err);
        });
      }
    },
    [user]
  );

  const clearSyncNotice = useCallback(() => setSyncNotice(null), []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthHelpMode('none');
    setSigningIn(true);
    let redirecting = false;
    try {
      if (usesSameOriginAuthProxy && isMobileDevice()) {
        redirecting = true;
        markRedirectAttempt();
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
      clearRedirectAttempt();
    } catch (error: unknown) {
      if (redirecting) {
        clearRedirectAttempt();
        redirecting = false;
      }
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-blocked' && usesSameOriginAuthProxy) {
        redirecting = true;
        markRedirectAttempt();
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError: unknown) {
          clearRedirectAttempt();
          redirecting = false;
          const rCode = (redirectError as { code?: string })?.code ?? '';
          if (rCode === 'auth/unauthorized-domain') {
            setAuthError(
              `El dominio "${window.location.hostname}" no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`
            );
          } else if (rCode === 'auth/operation-not-supported-in-this-environment') {
            setAuthHelpMode('redirect_cookies_blocked');
            setAuthError(
              'Este navegador no admite redirección de Google aquí. Abre https://moneyflow-co.vercel.app directamente en Chrome o Safari.'
            );
          } else {
            setAuthError('No fue posible iniciar sesión con Google. Intenta nuevamente.');
          }
          return;
        }
      }
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Se cerró la ventana de inicio de sesión antes de completar el acceso.');
      } else if (code === 'auth/cancelled-popup-request') {
        setAuthError('Ya hay una ventana de inicio de sesión abierta. Ciérrala o intenta de nuevo.');
      } else if (code === 'auth/popup-blocked') {
        setAuthHelpMode('popup_blocked');
        setAuthError(
          'Tu navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes para moneyflow-co.vercel.app y vuelve a pulsar el botón verde.'
        );
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        setAuthHelpMode('redirect_cookies_blocked');
        setAuthError(
          'Este entorno no admite el inicio de sesión directo aquí. Abre https://moneyflow-co.vercel.app directamente en Chrome o Safari.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `El dominio "${window.location.hostname}" no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setAuthError('No fue posible iniciar sesión con Google. Intenta nuevamente.');
      }
    } finally {
      if (!redirecting) {
        setSigningIn(false);
      }
    }
  }, []);

  const signInWithGoogleRedirect = useCallback(async () => {
    setAuthError(null);
    setAuthHelpMode('none');
    setSigningIn(true);
    markRedirectAttempt();
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (error: unknown) {
      clearRedirectAttempt();
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `El dominio "${window.location.hostname}" no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        setAuthHelpMode('redirect_cookies_blocked');
        setAuthError(
          'Este navegador no admite redirección de Google aquí. Abre https://moneyflow-co.vercel.app directamente en Chrome o Safari.'
        );
      } else {
        setAuthError('No fue posible redirigir a Google. Intenta nuevamente.');
      }
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  if (fatalError) {
    throw fatalError;
  }

  return (
    <FinanceContext.Provider
      value={{
        user,
        authReady,
        profile,
        currency: profile?.currency ?? 'COP',
        categories,
        transactions,
        debts,
        fixedExpenses,
        debtPlanConfig,
        quincenaBudgets,
        savingsPlan,
        advisorMemory,
        syncNotice,
        clearSyncNotice,
        updateDebts,
        updateFixedExpenses,
        updateDebtPlanConfig,
        updateQuincenaBudgets,
        updateSavingsPlan,
        updateAdvisorMemory,
        loadingData,
        authError,
        authHelpMode,
        signingIn,
        signInWithGoogle,
        signInWithGoogleRedirect,
        signOutUser,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance must be used within FinanceProvider');
  }
  return ctx;
}
