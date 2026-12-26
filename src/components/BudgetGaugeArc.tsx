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
      ? '#FF3B30'
      : safePct >= thresholdPct
        ? '#FF9500'
        : '#34C759';

  return (
    <div className="relative w-full max-w-[248px] mx-auto flex flex-col items-center">
      <svg
        viewBox="0 0 220 124"
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={`${Math.round(safePct)}% ${label}`}
      >
        {/* Background track adapted for Apple Light & Obsidian Dark */}
        <path
          d="M 22 108 A 88 88 0 0 1 198 108"
          fill="none"
          className="stroke-black/[0.08] dark:stroke-white/[0.12]"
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
        <span className="text-3xl sm:text-4xl font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums leading-none tracking-[-0.03em]">
          {Math.round(safePct)}%
        </span>
        <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] mt-1 leading-tight">
          {label}
        </span>
        {sublabel && (
          <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93] mt-0.5 leading-tight">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}
