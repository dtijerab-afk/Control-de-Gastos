import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  FolderKanban,
  Moon,
  Sun,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { usesSameOriginAuthProxy } from '../lib/firebase';
import { BrandLogo } from './BrandLogo';

export function AuthScreen() {
  const { signInWithGoogle, signInWithGoogleRedirect, signingIn, authError, authHelpMode } =
    useFinance();
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col">
      <header className="safe-top-pad border-b border-black/[0.06] dark:border-white/[0.08] bg-white/85 dark:bg-[#161617]/85 backdrop-blur-xl text-[#1D1D1F] dark:text-[#F5F5F7]">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4 sm:gap-8">
          <BrandLogo size="sm" tone={isDark ? 'light' : 'dark'} />
          <div className="hidden md:flex items-center gap-6 text-sm text-[#6E6E73] dark:text-[#98989D] font-medium">
            <span className="whitespace-nowrap shrink-0">Presupuesto de gastos</span>
            <span className="whitespace-nowrap shrink-0">Calendario de pagos</span>
            <span className="whitespace-nowrap shrink-0">Asesor IA</span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={isDark ? 'Modo claro' : 'Modo oscuro'}
              className="p-2 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] hover:bg-[#EBEBF0] dark:hover:bg-[#3A3A3C] border border-black/[0.06] dark:border-white/[0.08] text-[#1D1D1F] dark:text-[#FF9F0A] transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={signingIn}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] disabled:opacity-60 rounded-full shadow-xs transition-all whitespace-nowrap shrink-0"
            >
              {signingIn ? 'Conectando...' : 'Iniciar sesión'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="max-w-6xl w-full mx-auto px-6 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <span className="inline-flex items-center self-start px-3 py-1 rounded-full bg-[#E8F2FF] dark:bg-[#0A84FF]/18 text-[#0071E3] dark:text-[#64B5FF] text-xs font-semibold mb-4">
              Asesor personal de finanzas en pesos colombianos (COP)
            </span>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-[-0.035em] text-[#1D1D1F] dark:text-[#F5F5F7] leading-[1.08] [text-wrap:balance] mb-5">
              Ordena tus quincenas, controla tus pagos y sal de deudas
            </h1>
            <p className="text-base text-[#6E6E73] dark:text-[#98989D] leading-relaxed max-w-xl mb-8">
              Decide en 5 segundos si puedes hacer un gasto, organiza tu presupuesto de gastos por
              quincena (15–16 y 30–1), paga tus servicios en 1 clic, importa extractos bancarios y
              recibe guía con IA para saber qué pagar primero.
            </p>

            <div className="flex flex-col gap-3 mb-10">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  disabled={signingIn}
                  className="inline-flex items-center justify-center gap-3 px-6 py-3 text-sm font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] shadow-[0_4px_14px_rgba(0,113,227,0.3)] disabled:opacity-60 rounded-full transition-all whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.71 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.78 4.18 14.68 3.25 12.17 3.25 7.21 3.25 3.2 7.26 3.2 12.22s4.01 8.97 8.97 8.97c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.14-1.32Z"
                    />
                  </svg>
                  {signingIn ? 'Iniciando sesión...' : 'Continuar con Google'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <span className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                  Tus registros se guardan de forma privada en tu cuenta.
                </span>
              </div>
              {usesSameOriginAuthProxy && (
                <button
                  type="button"
                  onClick={signInWithGoogleRedirect}
                  disabled={signingIn}
                  className="hidden sm:inline-block self-start text-xs font-semibold text-[#0071E3] dark:text-[#64B5FF] hover:underline disabled:opacity-60 text-left"
                >
                  ¿Prefieres entrar en esta misma pestaña?
                </button>
              )}
            </div>

            {authError && (
              <div
                role="alert"
                className="mb-8 px-4 py-3.5 text-sm text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/35 rounded-xl max-w-xl space-y-3"
              >
                <p>{authError}</p>
                {authHelpMode === 'redirect_cookies_blocked' && (
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      disabled={signingIn}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-b from-[#0071E3] to-[#0066CC] hover:from-[#0077ED] hover:to-[#0071E3] disabled:opacity-60 rounded-xl shadow-xs transition-all"
                    >
                      Reintentar con Google (ventana emergente)
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                    <p className="text-xs text-rose-700/90 dark:text-rose-200/85 leading-relaxed">
                      En Chrome/Edge: toca el ícono de ventana bloqueada a la derecha de la barra de
                      direcciones → Permitir siempre ventanas emergentes y redirecciones → Listo. En
                      iPhone Safari: Ajustes → Safari → desactiva «Bloquear ventanas emergentes» (y
                      abre moneyflow-co.vercel.app directamente en Chrome o Safari, no dentro de otra
                      app).
                    </p>
                  </div>
                )}
                {authHelpMode === 'popup_blocked' && (
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      disabled={signingIn}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-gradient-to-b from-[#0071E3] to-[#0066CC] hover:from-[#0077ED] hover:to-[#0071E3] disabled:opacity-60 rounded-xl shadow-xs transition-all"
                    >
                      Ya permití ventanas emergentes → Reintentar
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                    <p className="text-xs text-rose-700/90 dark:text-rose-200/85 leading-relaxed">
                      En Chrome/Edge: toca el ícono de ventana bloqueada a la derecha de la barra de
                      direcciones → Permitir siempre ventanas emergentes y redirecciones → Listo. En
                      iPhone Safari: Ajustes → Safari → desactiva «Bloquear ventanas emergentes» (y
                      abre moneyflow-co.vercel.app directamente en Chrome o Safari, no dentro de otra
                      app).
                    </p>
                    <button
                      type="button"
                      onClick={signInWithGoogleRedirect}
                      disabled={signingIn}
                      className="block text-xs font-semibold text-rose-700 dark:text-rose-300 underline hover:opacity-80 disabled:opacity-60 text-left"
                    >
                      Probar en esta misma pestaña (solo funciona si tu navegador permite cookies de
                      terceros)
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-slate-200/80 dark:border-white/10">
              <div>
                <span className="w-8 h-8 rounded-xl bg-white dark:bg-[#2C2C2E] border border-slate-200/80 dark:border-white/12 shadow-2xs text-[#1D1D1F] dark:text-emerald-400 flex items-center justify-center mb-2.5">
                  <CalendarRange className="w-4 h-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
                  Ciclo quincenal
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Separa 1ª quincena (pago 15–16) y 2ª quincena (pago 30–1).
                </p>
              </div>
              <div>
                <span className="w-8 h-8 rounded-xl bg-white dark:bg-[#2C2C2E] border border-slate-200/80 dark:border-white/12 shadow-2xs text-[#1D1D1F] dark:text-emerald-400 flex items-center justify-center mb-2.5">
                  <FolderKanban className="w-4 h-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
                  Categorías propias
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Define tus categorías de ingreso y gasto con límites mensuales.
                </p>
              </div>
              <div>
                <span className="w-8 h-8 rounded-xl bg-white dark:bg-[#2C2C2E] border border-slate-200/80 dark:border-white/12 shadow-2xs text-[#1D1D1F] dark:text-emerald-400 flex items-center justify-center mb-2.5">
                  <BarChart3 className="w-4 h-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
                  Gráficas mensuales
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Visualiza ingresos vs. gastos mes a mes y distribución por categoría.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full mf-card p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-200/80 dark:border-white/10">
                  <div>
                    <p className="text-xs text-emerald-800/75 dark:text-emerald-400/80">
                      Vista previa del libro mensual
                    </p>
                    <p className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      Estructura por quincenas
                    </p>
                  </div>
                  <span className="text-xs font-mono text-emerald-800/80 dark:text-emerald-300 tabular-nums">
                    Q1 · Q2
                  </span>
                </div>

                <div className="grid grid-cols-2 divide-x divide-emerald-950/10 dark:divide-emerald-400/15 border-b border-slate-200/80 dark:border-white/10 py-5">
                  <div className="pr-3 sm:pr-5 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      1ª Quincena · pago 15–16
                    </p>
                    <p className="text-base sm:text-xl font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
                      +$2.500.000
                    </p>
                    <p className="text-[11px] sm:text-xs font-mono text-rose-700 dark:text-rose-400 tabular-nums mt-1 whitespace-nowrap">
                      −$1.450.000 en gastos
                    </p>
                  </div>
                  <div className="pl-3 sm:pl-5 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      2ª Quincena · pago 30–1
                    </p>
                    <p className="text-base sm:text-xl font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
                      +$2.500.000
                    </p>
                    <p className="text-[11px] sm:text-xs font-mono text-rose-700 dark:text-rose-400 tabular-nums mt-1 whitespace-nowrap">
                      −$1.100.000 en gastos
                    </p>
                  </div>
                </div>

                <div className="py-5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-3">
                    <span>Flujo comparativo mensual</span>
                    <span>Ingresos / Gastos</span>
                  </div>
                  <div className="grid grid-cols-6 gap-3 items-end h-32 pt-2">
                    {[
                      { m: 'Jun', inc: 78, exp: 58 },
                      { m: 'Jul', inc: 82, exp: 64 },
                      { m: 'Ago', inc: 80, exp: 55 },
                      { m: 'Sep', inc: 86, exp: 62 },
                      { m: 'Oct', inc: 84, exp: 59 },
                      { m: 'Nov', inc: 92, exp: 54 },
                    ].map((bar) => (
                      <div key={bar.m} className="flex flex-col items-center gap-2 h-full justify-end">
                        <div className="w-full flex items-end justify-center gap-1 h-24">
                          <div
                            className="w-2.5 bg-[#34C759] dark:bg-emerald-400 rounded-t-sm"
                            style={{ height: `${bar.inc}%` }}
                          />
                          <div
                            className="w-2.5 bg-emerald-200 dark:bg-emerald-900 rounded-t-sm"
                            style={{ height: `${bar.exp}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {bar.m}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200/80 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                  <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium min-w-0 truncate">
                    <span className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-white/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">Salario 1ª quincena · 1ª Q</span>
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                    +$2.500.000
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                  <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium min-w-0 truncate">
                    <span className="w-6 h-6 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200/70 dark:border-rose-400/25 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">Arriendo y admin. · 1ª Q</span>
                  </span>
                  <span className="font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap shrink-0">
                    −$1.100.000
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                  <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium min-w-0 truncate">
                    <span className="w-6 h-6 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200/70 dark:border-rose-400/25 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">Mercado y despensa · 2ª Q</span>
                  </span>
                  <span className="font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap shrink-0">
                    −$420.000
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
