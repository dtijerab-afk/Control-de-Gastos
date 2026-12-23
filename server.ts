import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-3.8-flash';
const PORT = Number(process.env.PORT) || 3000;

function safeParseJson<T>(rawText: string, fallback: T): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    return fallback;
  }
}

function verifyFirebaseToken() {
  return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const authorization = req.headers.authorization || '';
      const match = authorization.match(/^Bearer\s+(.+)$/i);
      if (!match) {
        res.status(401).json({ error: 'Tu sesión no está autorizada. Inicia sesión nuevamente.' });
        return;
      }
      const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (!rawServiceAccount) {
        res.status(503).json({ error: 'El servidor aún no tiene configurada la verificación segura de Firebase.' });
        return;
      }
      let adminApp = getApps()[0];
      if (!adminApp) {
        const serviceAccount = JSON.parse(rawServiceAccount);
        serviceAccount.private_key = String(serviceAccount.private_key || '').replace(/\\n/g, '\n');
        adminApp = initializeApp({ credential: cert(serviceAccount) });
      }
      const decoded = await getAdminAuth(adminApp).verifyIdToken(match[1]);
      (req as express.Request & { firebaseUid?: string }).firebaseUid = decoded.uid;
      next();
    } catch {
      res.status(401).json({ error: 'La sesión no es válida o ha vencido. Vuelve a iniciar sesión.' });
    }
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('Falta configurar GEMINI_API_KEY en el servidor (Vercel → Environment Variables).'),
      { statusCode: 500 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|500|UNAVAILABLE|DEADLINE_EXCEEDED|fetch failed/i.test(msg);
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const customStatus =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode)
      : 0;

  if (customStatus >= 400 && customStatus < 600) {
    return { status: customStatus, message: raw };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(raw)) {
    return {
      status: 403,
      message: 'La clave de Gemini API no es válida o no tiene permisos. Verifica GEMINI_API_KEY en Vercel.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return {
      status: 429,
      message: 'Se alcanzó el límite temporal de solicitudes de Gemini. Intenta de nuevo en unos momentos.',
    };
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return {
      status: 404,
      message: 'El modelo de IA configurado no está disponible en este momento.',
    };
  }
  return {
    status: 500,
    message: raw || 'Ocurrió un error al consultar el servicio de IA.',
  };
}

interface ParseStatementRequest {
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  currency?: string;
  defaultMonthKey?: string;
  categories?: { id: string; name: string; type: 'ingreso' | 'gasto' }[];
}

function isOriginAllowed(origin: string, req: express.Request): boolean {
  try {
    const parsedOrigin = new URL(origin);
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();

    // Permitir automáticamente same-origin (ej. dominio principal y previews de Vercel)
    if (requestHost && parsedOrigin.host.toLowerCase() === requestHost) {
      return true;
    }

    const configuredOrigins = (process.env.FRONTEND_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const allowList = new Set<string>([
      'https://dtijerab-afk.github.io',
      ...configuredOrigins,
      ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    ]);
    if (allowList.has(origin)) {
      return true;
    }

    // Permitir localhost en desarrollo local
    if (
      process.env.NODE_ENV !== 'production' &&
      (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, req)) {
      res.status(403).json({ error: 'Origen no autorizado.' });
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  // Las rutas de IA requieren token Firebase válido y límite básico por usuario.
  const requestWindows = new Map<string, { count: number; resetAt: number }>();
  app.use('/api/ai', verifyFirebaseToken(), (req, res, next) => {
    const uid = (req as express.Request & { firebaseUid?: string }).firebaseUid || req.ip || 'unknown';
    const now = Date.now();
    const windowState = requestWindows.get(uid);
    if (!windowState || now >= windowState.resetAt) {
      requestWindows.set(uid, { count: 1, resetAt: now + 15 * 60 * 1000 });
      next();
      return;
    }
    if (windowState.count >= 40) {
      res.status(429).json({ error: 'Alcanzaste el límite temporal de consultas de IA. Intenta más tarde.' });
      return;
    }
    windowState.count += 1;
    next();
  });

  // 1. Parse Bank Statement (PDF or Image) into structured transactions & optional debt details
  app.post('/api/ai/parse-statement', async (req, res) => {
    try {
      const body = (req.body ?? {}) as ParseStatementRequest;
      const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const currency = typeof body.currency === 'string' ? body.currency : 'COP';
      const defaultMonthKey =
        typeof body.defaultMonthKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.defaultMonthKey)
          ? body.defaultMonthKey
          : new Date().toISOString().slice(0, 7);
      const categories = Array.isArray(body.categories) ? body.categories.slice(0, 60) : [];

      if (!fileBase64) {
        res.status(400).json({ error: 'No se recibió el archivo para analizar.' });
        return;
      }

      const allowedMime = mimeType === 'application/pdf' || mimeType.startsWith('image/');
      if (!allowedMime) {
        res.status(400).json({
          error: 'Formato no compatible. Sube un PDF, CSV o una foto (JPG, PNG, WEBP).',
        });
        return;
      }

      const ai = getGeminiClient();
      const catListText =
        categories.length > 0
          ? categories.map((c) => `- ${c.name} (${c.type})`).join('\n')
          : '- Salario / Nómina quincenal (ingreso)\n- Mercado y despensa (gasto)\n- Servicios públicos e internet (gasto)\n- Pago de deudas y tarjetas (gasto)\n- Restaurantes, domicilios y ocio (gasto)';

      const prompt = [
        `Analiza este extracto bancario, estado de cuenta o comprobante (archivo: "${body.fileName || 'extracto'}").`,
        `Moneda principal del usuario: ${currency} (en Colombia usa formato de miles con punto y decimales con coma; devuelve siempre números planos sin separadores de miles).`,
        `Mes de referencia si no aparece año/mes explícito: ${defaultMonthKey}.`,
        'Categorías disponibles del usuario (asigna exactamente uno de estos nombres cuando encaje mejor):',
        catListText,
        '',
        'Instrucciones estrictas:',
        '1. Extrae TODOS los movimientos reales visibles (máximo 120 movimientos). No inventes movimientos.',
        '2. Cada monto debe ser un número positivo (sin signo negativo). Usa type="ingreso" para abonos/depósitos/pagos recibidos/nómina y type="gasto" para compras/cargos/retiros/cuotas/intereses/cuota de manejo.',
        '3. Formato de fecha obligatorio YYYY-MM-DD. Si solo aparece día y mes, usa el año de referencia.',
        '4. Marca isInternalTransfer=true si el movimiento parece ser un pago de tarjeta de crédito desde la misma cuenta bancaria, abono a tarjeta o traslado entre cuentas propias (para evitar doble conteo).',
        '5. Marca isRecurringCandidate=true si parece un gasto fijo/suscripción mensual (arriendo, EPM, Enel, Vanti, Claro, Tigo, Movistar, Netflix, Spotify, gimnasio, seguro, cuota de manejo).',
        '6. Si el documento corresponde a una tarjeta de crédito, préstamo o deuda y muestra saldo total/deuda total, pago mínimo o cuota mensual, fecha límite de pago, día de corte o tasa de interés E.A. % (o M.V. convertida a E.A.), llena detectedDebt con hasDebtInfo=true.',
        '7. Responde en español claro y conciso.',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: fileBase64,
                },
              },
              { text: prompt },
            ],
          },
          config: {
            systemInstruction:
              'Eres un extractor contable experto en extractos bancarios de Colombia (Bancolombia, Davivienda, BBVA, Nu, Nequi, Daviplata, Scotiabank, Banco de Bogotá, etc.) y Latinoamérica. Extrae únicamente datos visibles sin inventar cifras.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                bankName: { type: Type.STRING, description: 'Nombre del banco o entidad detectada.' },
                statementPeriod: { type: Type.STRING, description: 'Periodo del extracto si aparece.' },
                summary: { type: Type.STRING, description: 'Resumen breve en 1-2 frases.' },
                detectedDebt: {
                  type: Type.OBJECT,
                  properties: {
                    hasDebtInfo: { type: Type.BOOLEAN },
                    name: { type: Type.STRING },
                    institution: { type: Type.STRING },
                    totalBalance: { type: Type.NUMBER },
                    minimumPayment: { type: Type.NUMBER },
                    dueDate: { type: Type.STRING, description: 'Fecha límite YYYY-MM-DD o vacío.' },
                    cutoffDay: { type: Type.INTEGER, description: 'Día de corte (1-31) o 0.' },
                    interestRate: { type: Type.NUMBER, description: 'Tasa anual E.A. en % o 0.' },
                  },
                },
                transactions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      date: { type: Type.STRING },
                      description: { type: Type.STRING },
                      amount: { type: Type.NUMBER },
                      type: { type: Type.STRING, description: 'ingreso o gasto' },
                      suggestedCategoryName: { type: Type.STRING },
                      paymentMethod: {
                        type: Type.STRING,
                        description: 'transferencia, debito, credito, efectivo u otro',
                      },
                      isInternalTransfer: { type: Type.BOOLEAN },
                      isRecurringCandidate: { type: Type.BOOLEAN },
                    },
                  },
                },
              },
            },
          },
        })
      );

      const parsed = safeParseJson(response.text ?? '{}', {
        bankName: '',
        statementPeriod: '',
        summary: '',
        transactions: [],
      });
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[MoneyFlow Gemini parse-statement error]', detail);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Structured Financial Insights (with 6-month history, fixed expenses, leaks, and debt payoff math)
  app.post('/api/ai/financial-insights', async (req, res) => {
    try {
      const snapshot = (req.body?.snapshot ?? null) as Record<string, unknown> | null;
      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Faltan los datos financieros para generar el análisis.' });
        return;
      }

      const ai = getGeminiClient();

      const prompt = [
        'Analiza la situación financiera real de este usuario (en su moneda, principalmente pesos colombianos COP) y entrega un diagnóstico directo, práctico y enfocado en BAJAR GASTOS RÁPIDO y SALIR DE DEUDAS.',
        'Calendario quincenal del usuario: 1ª Quincena es el pago del 15–16; 2ª Quincena es el pago del 30 al 1.',
        'Usa las cifras exactas de cashFlow, antExpenses, recurringMerchants, categorySpikes, fixedExpensesSummary, debtPlanSummary y sixMonthHistory.',
        '',
        'Radiografía financiera real (JSON):',
        JSON.stringify(snapshot, null, 2),
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'Eres un asesor financiero personal colombiano directo, táctico y empático. Priorizas detener fugas de dinero, reducir intereses E.A. y equilibrar la caja quincenal. Basa cada cifra estrictamente en el JSON recibido; nunca inventes números.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: {
                  type: Type.STRING,
                  description: 'Titular ejecutivo corto de 1 oración.',
                },
                healthSummary: {
                  type: Type.STRING,
                  description: 'Diagnóstico en 2 a 3 oraciones usando cifras concretas.',
                },
                quickWins: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      monthlySavings: { type: Type.NUMBER },
                    },
                  },
                },
                priorityActions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      impactLabel: { type: Type.STRING },
                      area: { type: Type.STRING, description: 'deudas, gastos, ahorro o quincenas' },
                    },
                  },
                },
                debtStrategy: {
                  type: Type.STRING,
                  description: 'Orden exacto #1, #2, #3 de pago de deudas usando los intereses y estrategia calculada.',
                },
                quincenaTip: {
                  type: Type.STRING,
                  description: 'Recomendación práctica para equilibrar la 1ª Q (15–16) y 2ª Q (30–1).',
                },
              },
            },
          },
        })
      );

      const parsed = safeParseJson(response.text ?? '{}', {
        headline: 'Diagnóstico generado',
        healthSummary: '',
        quickWins: [],
        priorityActions: [],
        debtStrategy: '',
        quincenaTip: '',
      });
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[MoneyFlow Gemini financial-insights error]', detail);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Shock Plan (Plan de Choque 30/90 días para bajar gastos rápido y atacar deudas)
  app.post('/api/ai/shock-plan', async (req, res) => {
    try {
      const snapshot = (req.body?.snapshot ?? null) as Record<string, unknown> | null;
      const goalType = String(req.body?.goalType || 'debt_freedom');
      const targetMonthlyCut = Number(req.body?.targetMonthlyCut || 0);
      const customGoal = typeof req.body?.customGoal === 'string' ? req.body.customGoal.trim().slice(0, 240) : '';

      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Faltan los datos financieros para diseñar el plan de choque.' });
        return;
      }

      const ai = getGeminiClient();
      const goalDescription =
        goalType === 'reduce_fast'
          ? 'Reducir gastos variables y suscripciones al máximo durante los próximos 30 días para recuperar flujo de caja.'
          : goalType === 'custom' && customGoal
            ? `Meta específica del usuario: ${customGoal}${targetMonthlyCut > 0 ? ` (recorte objetivo mensual: ${targetMonthlyCut})` : ''}`
            : `Liberar la mayor cantidad de efectivo posible cada mes para pagar deudas rápido${targetMonthlyCut > 0 ? ` (meta de recorte: ${targetMonthlyCut}/mes)` : ''}.`;

      const prompt = [
        'Construye un PLAN DE CHOQUE financiero concreto de 30 días (con impacto proyectado a 90 días) en español.',
        `Objetivo principal: ${goalDescription}`,
        'Reglas:',
        '- Usa los nombres EXACTOS de categorías, gastos fijos y deudas presentes en el JSON.',
        '- En cutTargets incluye 3 a 6 recortes concretos y realistas (prioriza recortables, gastos hormiga, comercios repetidos y categorías con alza). `matchedCategoryName` debe coincidir con una categoría existente de topExpenseCategories cuando aplique.',
        '- En debtAttackSteps indica el orden exacto #1, #2, #3 de ataque de deudas y a dónde va cada peso liberado.',
        '- En thirtyDayChecklist incluye 6 a 8 tareas accionables repartidas entre las semanas 1, 2, 3 y 4.',
        '- No inventes cifras que contradigan el JSON; calcula estimatedMonthlyFreedom sumando los monthlySavings de cutTargets.',
        '',
        'Radiografía financiera real (JSON):',
        JSON.stringify(snapshot, null, 2),
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'Eres un coach financiero colombiano de intervención rápida. Tu misión es dar un plan de choque ejecutable hoy mismo para frenar gastos, reducir intereses y salir de deudas.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
                estimatedMonthlyFreedom: { type: Type.NUMBER },
                weeklyVariableCap: { type: Type.NUMBER },
                projectedMonthsSaved: { type: Type.INTEGER },
                cutTargets: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      categoryOrItem: { type: Type.STRING },
                      currentMonthly: { type: Type.NUMBER },
                      targetMonthly: { type: Type.NUMBER },
                      monthlySavings: { type: Type.NUMBER },
                      concreteAction: { type: Type.STRING },
                      difficulty: { type: Type.STRING, description: 'rapido, medio o fuerte' },
                      matchedCategoryName: { type: Type.STRING },
                    },
                  },
                },
                debtAttackSteps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      rank: { type: Type.INTEGER },
                      debtName: { type: Type.STRING },
                      action: { type: Type.STRING },
                      monthlyTarget: { type: Type.NUMBER },
                    },
                  },
                },
                thirtyDayChecklist: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      week: { type: Type.INTEGER, description: '1, 2, 3 o 4' },
                      title: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      impactCop: { type: Type.NUMBER },
                    },
                  },
                },
              },
            },
          },
        })
      );

      const parsed = safeParseJson(response.text ?? '{}', {
        title: 'Plan de Choque 30 días',
        summary: '',
        estimatedMonthlyFreedom: 0,
        weeklyVariableCap: 0,
        projectedMonthsSaved: 0,
        cutTargets: [],
        debtAttackSteps: [],
        thirtyDayChecklist: [],
      });
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[MoneyFlow Gemini shock-plan error]', detail);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Contextual Financial Q&A (rich context, shock plan memory, up to ~380 words)
  app.post('/api/ai/ask', async (req, res) => {
    try {
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      const snapshot = (req.body?.snapshot ?? null) as Record<string, unknown> | null;
      const activeShockPlan = (req.body?.activeShockPlan ?? null) as Record<string, unknown> | null;
      const history = Array.isArray(req.body?.history)
        ? (req.body.history as { role: string; text: string }[]).slice(-12)
        : [];

      if (!question) {
        res.status(400).json({ error: 'Escribe una pregunta para consultar.' });
        return;
      }

      const ai = getGeminiClient();
      const historyText =
        history.length > 0
          ? history
              .map((h) => `${h.role === 'user' ? 'Usuario' : 'Asesor'}: ${String(h.text || '').slice(0, 900)}`)
              .join('\n')
          : 'Sin mensajes previos.';

      const planSection = activeShockPlan
        ? `\nPlan de choque activo:\n${JSON.stringify(activeShockPlan, null, 2)}\n`
        : '';

      const prompt = [
        'Radiografía financiera completa del usuario (JSON):',
        JSON.stringify(snapshot ?? {}, null, 2),
        planSection,
        'Conversación reciente:',
        historyText,
        '',
        `Pregunta actual del usuario: ${question.slice(0, 800)}`,
        '',
        'Responde en español de forma clara, directa y práctica (máximo ~380 palabras). Usa viñetas limpias cuando ayuden, haz cuentas concretas en la moneda del usuario (COP por defecto), y termina con 1 acción concreta que pueda ejecutar hoy.',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'Eres el asesor financiero personal integrado en MoneyFlow para un usuario en Colombia. Conoces sus ingresos quincenales (1ª Q pago 15–16, 2ª Q pago 30–1), gastos fijos esenciales y recortables, deudas con tasa E.A., fugas hormiga, comercios repetidos, ahorro y plan de choque. Ayúdalo a bajar gastos rápido y pagar deudas en el orden óptimo.',
          },
        })
      );

      res.json({ answer: (response.text ?? '').trim() });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[MoneyFlow Gemini ask error]', detail);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Quick Entry Parser (natural-language text/voice transcript or receipt photo)
  app.post('/api/ai/quick-parse', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 500) : '';
      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const currency = typeof req.body?.currency === 'string' ? req.body.currency : 'COP';
      const todayDate =
        typeof req.body?.todayDate === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(req.body.todayDate)
          ? req.body.todayDate
          : new Date().toISOString().slice(0, 10);
      const categories = Array.isArray(req.body?.categories)
        ? (req.body.categories as { id: string; name: string; type: 'ingreso' | 'gasto' }[])
        : [];

      const allowedImageMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
      if (!text && !imageBase64) {
        res.status(400).json({ error: 'Escribe un gasto o sube la foto de una tirilla/factura.' });
        return;
      }
      if (imageBase64 && (!allowedImageMimes.has(mimeType) || imageBase64.length > 6_000_000)) {
        res.status(400).json({ error: 'Formato o tamaño de imagen no válido (usa JPG, PNG o WEBP).' });
        return;
      }

      const ai = getGeminiClient();
      const catListText = categories
        .map((c) => `- ${c.name} (${c.type})`)
        .join('\n');

      const promptLines = [
        `Convierte esta entrada rápida (texto o foto de tirilla/factura) en un único movimiento financiero estructurado.`,
        `Moneda: ${currency}. Fecha de hoy: ${todayDate}.`,
        'Categorías disponibles del usuario:',
        catListText || '- Otros gastos (gasto)\n- Otros ingresos (ingreso)',
        '',
        'Reglas clave para Colombia:',
        '- "22 mil" = 22000, "18.5k" = 18500, "2 palos" o "2 millones" = 2000000, "$45.000" = 45000.',
        '- "Nequi", "Daviplata", "PSE", "Bre-B" o transferencia => paymentMethod: "transferencia".',
        '- "TC", "tarjeta crédito", "Nu", "RappiCard", "Visa", "Mastercard" => paymentMethod: "credito".',
        '- "débito" => "debito", "efectivo" => "efectivo", otro => "otro".',
        '- Si dice "ayer" resta 1 día a la fecha de hoy; si dice "antier/anteayer" resta 2 días; si es foto usa la fecha del recibo si es legible o la fecha de hoy.',
        '- Si es foto de tirilla/factura, extrae el TOTAL pagado y el comercio principal.',
        text ? `\nTexto del usuario: "${text}"` : '',
      ].join('\n');

      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
        { text: promptLines },
      ];
      if (imageBase64) {
        parts.push({
          inlineData: {
            data: imageBase64,
            mimeType,
          },
        });
      }

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction:
              'Eres un extractor financiero rápido y preciso para Colombia dentro de MoneyFlow. Responde únicamente JSON válido siguiendo el esquema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, enum: ['gasto', 'ingreso'] },
                amount: { type: Type.NUMBER },
                description: { type: Type.STRING },
                suggestedCategoryName: { type: Type.STRING },
                date: { type: Type.STRING },
                paymentMethod: {
                  type: Type.STRING,
                  enum: ['transferencia', 'debito', 'credito', 'efectivo', 'otro'],
                },
                notes: { type: Type.STRING },
              },
              required: [
                'type',
                'amount',
                'description',
                'suggestedCategoryName',
                'date',
                'paymentMethod',
              ],
            },
          },
        })
      );

      const parsed = safeParseJson(response.text ?? '{}', {
        type: 'gasto',
        amount: 0,
        description: text || 'Compra',
        suggestedCategoryName: '',
        date: todayDate,
        paymentMethod: 'debito',
        notes: '',
      });
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[MoneyFlow Gemini quick-parse error]', detail);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MoneyFlow server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VERCEL !== '1') {
  void startServer();
}
