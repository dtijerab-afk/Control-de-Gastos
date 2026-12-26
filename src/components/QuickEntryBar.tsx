import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { parseQuickEntryWithAi } from '../lib/aiClient';
import {
  computeProjectedExpenseImpact,
  type BudgetAlertItem,
} from '../lib/budgetAlerts';
import {
  formatCurrency,
  getQuincenaFromDate,
  getTodayDateStr,
} from '../lib/financeUtils';
import {
  isValidIsoDate,
  matchCategoryByHint,
  parseQuickEntryLocal,
  type QuickEntryDraft,
} from '../lib/quickEntryParser';
import { createTransaction } from '../services/financeService';
import {
  PAYMENT_METHODS,
  type PaymentMethod,
  type TransactionType,
} from '../types/finance';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: {
    0: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface QuickEntryBarProps {
  selectedMonth: string;
  alertThresholdPct: number;
  onBudgetAlertTriggered?: (alerts: BudgetAlertItem[]) => void;
  compact?: boolean;
  quickPresets?: { label: string; text: string }[];
}

export function QuickEntryBar({
  selectedMonth,
  alertThresholdPct,
  onBudgetAlertTriggered,
  compact = false,
  quickPresets,
}: QuickEntryBarProps) {
  const { user, profile, categories, transactions, currency } = useFinance();

  const [rawInput, setRawInput] = useState('');
  const [draft, setDraft] = useState<QuickEntryDraft | null>(null);
  const [parsingAi, setParsingAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const draftCategories = useMemo(
    () => (draft ? categories.filter((c) => c.type === draft.type) : []),
    [categories, draft?.type]
  );

  const parseText = async (inputText: string, forceAi = false) => {
    const clean = inputText.trim();
    if (!clean) return;
    setError(null);
    setSavedFeedback(null);

    const todayStr = getTodayDateStr();

    if (!forceAi) {
      const localDraft = parseQuickEntryLocal(clean, categories, todayStr);
      if (localDraft) {
        setDraft(localDraft);
        return;
      }
    }

    setParsingAi(true);
    try {
      const aiRes = await parseQuickEntryWithAi({
        text: clean,
        currency,
        todayDate: todayStr,
        categories,
      });
      const matched = matchCategoryByHint(
        categories,
        aiRes.type,
        `${aiRes.suggestedCategoryName} ${aiRes.description}`
      );
      setDraft({
        type: aiRes.type,
        amount: aiRes.amount,
        description: aiRes.description,
        categoryId: matched?.id ?? '',
        suggestedCategoryName: matched?.name ?? aiRes.suggestedCategoryName,
        date: aiRes.date,
        paymentMethod: aiRes.paymentMethod,
        notes: aiRes.notes || 'Registro rápido IA',
        source: 'ai',
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos interpretar el texto. Incluye el monto, ej. "Almuerzo 22000 nequi".'
      );
    } finally {
      setParsingAi(false);
    }
  };

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    void parseText(rawInput, false);
  };

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setSavedFeedback(null);
    setParsingAi(true);
    const todayStr = getTodayDateStr();

    try {
      const aiRes = await parseQuickEntryWithAi({
        imageBlob: file,
        mimeType: file.type,
        currency,
        todayDate: todayStr,
        categories,
      });
      const matched = matchCategoryByHint(
        categories,
        aiRes.type,
        `${aiRes.suggestedCategoryName} ${aiRes.description}`
      );
      setDraft({
        type: aiRes.type,
        amount: aiRes.amount,
        description: aiRes.description,
        categoryId: matched?.id ?? '',
        suggestedCategoryName: matched?.name ?? aiRes.suggestedCategoryName,
        date: aiRes.date,
        paymentMethod: aiRes.paymentMethod,
        notes: aiRes.notes || `Factura: ${file.name.slice(0, 60)}`,
        source: 'ai',
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo leer la foto de la factura. Intenta con una imagen más nítida.'
      );
    } finally {
      setParsingAi(false);
    }
  };

  const handleToggleVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError(null);
    setSavedFeedback(null);
    const recognition = new Ctor();
    recognition.lang = 'es-CO';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        setRawInput(transcript);
        void parseText(transcript, false);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        setError('Permite el uso del micrófono en tu navegador para dictar gastos.');
      } else {
        setError('No se pudo escuchar con claridad. Intenta dictar de nuevo o escribe el gasto.');
      }
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!user || !draft) return;
    setError(null);

    if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
      setError('El monto debe ser mayor a cero.');
      return;
    }
    const cleanDate = isValidIsoDate(draft.date) ? draft.date : getTodayDateStr();
    const catPool = categories.filter((c) => c.type === draft.type);
    const selectedCat =
      catPool.find((c) => c.id === draft.categoryId) ?? catPool[0];
    if (!selectedCat) {
      setError('Crea al menos una categoría de este tipo antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const targetMonthKey = cleanDate.slice(0, 7) || selectedMonth;
      const projectedAlerts =
        draft.type === 'gasto'
          ? computeProjectedExpenseImpact({
              monthKey: targetMonthKey,
              transactions,
              categories,
              globalBudget: profile?.monthlyBudget ?? 0,
              thresholdPct: alertThresholdPct,
              draftAmount: draft.amount,
              draftCategoryId: selectedCat.id,
            })
          : [];

      await createTransaction(user.uid, {
        type: draft.type,
        amount: Math.round(draft.amount * 100) / 100,
        description: draft.description.trim() || selectedCat.name,
        categoryId: selectedCat.id,
        categoryName: selectedCat.name,
        date: cleanDate,
        quincena: getQuincenaFromDate(cleanDate),
        paymentMethod: draft.paymentMethod,
        notes: draft.notes.trim().slice(0, 300),
      });

      if (projectedAlerts.length > 0 && onBudgetAlertTriggered) {
        onBudgetAlertTriggered(projectedAlerts);
      }

      setSavedFeedback(
        `${draft.type === 'ingreso' ? 'Ingreso' : 'Gasto'} guardado: ${draft.description} (${formatCurrency(draft.amount, currency)}).`
      );
      setDraft(null);
      setRawInput('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el movimiento rápido.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Registro ultrarrápido de gastos e ingresos"
      className={`mf-card overflow-hidden ${compact ? 'p-2.5 sm:p-3' : 'p-3 sm:p-4'}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoSelected}
        className="hidden"
      />

      <form onSubmit={handleSubmitText} className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0 bg-[#F2F6FA] dark:bg-[#09182D] border border-slate-200 dark:border-white/15 rounded-xl px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-[#16B357]/30">
          <Zap className="w-4 h-4 text-[#16B357] dark:text-[#22C55E] shrink-0" />
          <input
            type="text"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Registro rápido: Ej. Almuerzo 22000 nequi · Uber 18k · D1 85 mil"
            aria-label="Escribir gasto o ingreso en lenguaje natural"
            className="w-full bg-transparent text-sm text-[#0B1F3A] dark:text-slate-100 placeholder:text-slate-500/85 dark:placeholder:text-slate-400/75 focus:outline-none min-w-0"
          />
          {rawInput && (
            <button
              type="button"
              onClick={() => {
                setRawInput('');
                setDraft(null);
                setError(null);
              }}
              aria-label="Limpiar texto"
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {speechSupported && (
            <button
              type="button"
              onClick={handleToggleVoice}
              title={listening ? 'Detener dictado' : 'Dictar por voz'}
              aria-label={listening ? 'Detener dictado por voz' : 'Dictar gasto por voz'}
              className={`h-9 w-9 rounded-xl border flex items-center justify-center transition-all shrink-0 ${
                listening
                  ? 'bg-rose-600 border-rose-600 text-white animate-pulse'
                  : 'bg-white dark:bg-[#09182D] border-slate-200 dark:border-white/15 text-[#0B1F3A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={parsingAi}
            title="Escanear foto de tirilla o factura"
            aria-label="Subir foto de factura o tirilla"
            className="h-9 w-9 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#09182D] text-[#0B1F3A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10 flex items-center justify-center disabled:opacity-60 transition-colors shrink-0"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="submit"
            disabled={parsingAi || !rawInput.trim()}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-gradient-to-b from-[#1CC460] to-[#139E4C] hover:from-[#16B357] hover:to-[#0F8A41] dark:from-[#22C55E] dark:to-[#16A34A] dark:text-[#052E16] disabled:opacity-50 rounded-xl shadow-xs whitespace-nowrap shrink-0"
          >
            {parsingAi ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Leyendo...
              </>
            ) : (
              'Interpretar'
            )}
          </button>
        </div>
      </form>

      {quickPresets && quickPresets.length > 0 && !draft && (
        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="text-[11px] font-semibold text-slate-400 shrink-0 mr-0.5">
            Rápidos:
          </span>
          {quickPresets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setRawInput(preset.text);
                void parseText(preset.text, false);
              }}
              className="px-2.5 py-1 text-[11px] font-semibold rounded-full bg-[#F2F6FA] dark:bg-[#09182D] text-[#0B1F3A] dark:text-slate-200 border border-slate-200 dark:border-white/15 hover:border-[#16B357] hover:text-[#16B357] dark:hover:text-[#22C55E] whitespace-nowrap shrink-0 transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {listening && (
        <p className="mt-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
          Escuchando... di por ejemplo: «Almuerzo veintidós mil por Nequi».
        </p>
      )}

      {error && (
        <div className="mt-2.5 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {savedFeedback && (
        <div className="mt-2.5 px-3 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-400/25 rounded-xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            {savedFeedback}
          </span>
          <button
            type="button"
            onClick={() => setSavedFeedback(null)}
            className="font-bold hover:underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Editable Instant Confirmation Strip */}
      {draft && (
        <div className="mt-3 p-3 rounded-xl bg-[#F4F9F5] dark:bg-[#0C2017] border border-emerald-900/15 dark:border-emerald-400/25 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-[#0B3B24] dark:text-emerald-200">
                {draft.source === 'ai' ? (
                  <>
                    <Sparkles className="w-3 h-3" /> Detectado con IA
                  </>
                ) : (
                  <>
                    <Zap className="w-3 h-3" /> Detectado al instante
                  </>
                )}
              </span>
              {draft.source === 'local' && rawInput.trim() && (
                <button
                  type="button"
                  disabled={parsingAi}
                  onClick={() => void parseText(rawInput, true)}
                  className="text-[11px] font-bold text-[#12663F] dark:text-emerald-400 hover:underline disabled:opacity-50"
                >
                  Afinar con IA
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setDraft(null)}
              aria-label="Cancelar borrador"
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <select
              value={draft.type}
              onChange={(e) => {
                const nextType = e.target.value as TransactionType;
                const matched = matchCategoryByHint(categories, nextType, draft.description);
                setDraft({
                  ...draft,
                  type: nextType,
                  categoryId: matched?.id ?? '',
                  suggestedCategoryName: matched?.name ?? '',
                });
              }}
              aria-label="Tipo de movimiento"
              className="px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
            >
              <option value="gasto">Gasto</option>
              <option value="ingreso">Ingreso</option>
            </select>

            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={draft.amount}
              onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) || 0 })}
              aria-label={`Monto en ${currency}`}
              className="px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
            />

            <input
              type="text"
              maxLength={140}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              aria-label="Descripción"
              placeholder="Descripción"
              className="col-span-2 sm:col-span-2 px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
            />

            <select
              value={draft.categoryId}
              onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}
              aria-label="Categoría"
              className="col-span-2 sm:col-span-2 px-2.5 py-1.5 text-xs bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {draftCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={draft.paymentMethod}
                onChange={(e) =>
                  setDraft({ ...draft, paymentMethod: e.target.value as PaymentMethod })
                }
                aria-label="Método de pago"
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                aria-label="Fecha del movimiento"
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#091811] border border-emerald-900/15 dark:border-emerald-400/20 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-gradient-to-b from-[#157548] to-[#0F5A36] hover:from-[#12663F] hover:to-[#0B472A] dark:from-emerald-500 dark:to-emerald-600 dark:text-[#041A10] disabled:opacity-60 rounded-xl shadow-xs whitespace-nowrap"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Guardar ya ({formatCurrency(draft.amount, currency)})
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
