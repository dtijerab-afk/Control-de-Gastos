import { Coins } from 'lucide-react';

interface BudgetGaugeArcProps {
  pct: number;
  label: string;
  sublabel?: string;
  thresholdPct?: number;
}

export function BudgetGaugeArc({
  pct,
  label,
  sublabel,
  thresholdPct = 80,
}: BudgetGaugeArcProps) {
  const safePct = Number.isFinite(pct) ? Math.max(0, pct) : 0;
  const visualPct = Math.min(100, safePct);

  // Semicircle path math: radius 88 centered at (110, 108)
  const r = 88;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - visualPct / 100);

  const strokeColor =
    safePct >= 100
      ? '#FB7185'
      : safePct >= thresholdPct
        ? '#FBBF24'
        : '#22C55E';

  const glowColor =
    safePct >= 100
      ? 'rgba(251, 113, 133, 0.35)'
      : safePct >= thresholdPct
        ? 'rgba(251, 191, 36, 0.35)'
        : 'rgba(34, 197, 94, 0.35)';

  return (
    <div className="relative w-full max-w-[248px] mx-auto flex flex-col items-center">
      <svg
        viewBox="0 0 220 124"
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={`${Math.round(safePct)}% ${label}`}
      >
        <defs>
          <filter id="mf-gauge-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {/* Background track */}
        <path
          d="M 22 108 A 88 88 0 0 1 198 108"
          fill="none"
          stroke="rgba(255, 255, 255, 0.14)"
          strokeWidth="15"
          strokeLinecap="round"
        />
        {/* Active progress arc */}
        {visualPct > 0 && (
          <path
            d="M 22 108 A 88 88 0 0 1 198 108"
            fill="none"
            stroke={strokeColor}
            strokeWidth="15"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition: 'stroke-dashoffset 450ms ease, stroke 250ms ease',
              filter: `drop-shadow(0 0 6px ${glowColor})`,
            }}
          />
        )}
      </svg>

      <div className="absolute inset-x-0 bottom-1.5 flex flex-col items-center text-center pointer-events-none">
        <span
          className="mb-0.5 inline-flex items-center justify-center"
          style={{ color: strokeColor }}
          aria-hidden="true"
        >
          <Coins className="w-5 h-5" />
        </span>
        <span className="text-3xl sm:text-4xl font-mono font-bold text-white tabular-nums leading-none tracking-tight">
          {Math.round(safePct)}%
        </span>
        <span className="text-xs font-semibold text-slate-300 mt-1 leading-tight">
          {label}
        </span>
        {sublabel && (
          <span className="text-[11px] text-slate-400 mt-0.5 leading-tight">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}
