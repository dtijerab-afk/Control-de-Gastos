interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md';
  tone?: 'light' | 'dark';
  showWordmark?: boolean;
}

export function BrandLogo({
  size = 'sm',
  tone = 'light',
  showWordmark = true,
}: BrandLogoProps) {
  const iconDims =
    size === 'md'
      ? 'w-10 h-10 rounded-xl'
      : size === 'xs'
        ? 'w-7 h-7 rounded-lg'
        : 'w-8 h-8 rounded-lg';
  const textClass =
    size === 'md'
      ? 'text-2xl font-semibold tracking-[-0.03em] font-display whitespace-nowrap shrink-0'
      : size === 'xs'
        ? 'text-base font-semibold tracking-[-0.03em] font-display whitespace-nowrap shrink-0'
        : 'text-lg font-semibold tracking-[-0.03em] font-display whitespace-nowrap shrink-0';
  const colorClass = tone === 'light' ? 'text-white' : 'text-[#1D1D1F] dark:text-[#F5F5F7]';

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      <span
        className={`${iconDims} overflow-hidden bg-gradient-to-b from-[#0071E3] to-[#0058B8] ring-1 ${
          tone === 'light' ? 'ring-white/20' : 'ring-black/10 dark:ring-white/15'
        } shadow-xs inline-flex items-center justify-center shrink-0`}
      >
        <svg
          viewBox="0 0 64 64"
          fill="none"
          className="w-full h-full"
          role="img"
          aria-label="Logo de MoneyFlow"
        >
          <defs>
            <linearGradient id="mf-apple-blue" x1="0" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0071E3" />
              <stop offset="100%" stopColor="#0055B3" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="16" fill="url(#mf-apple-blue)" />
          <path
            d="M14 39C20 39 22 25 30 25C38 25 39 39 47 39C49.5 39 51 37.5 52.5 35.5"
            stroke="#FFFFFF"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M14 27C20 27 23 19 31 19C39 19 41 31 50 31"
            stroke="#30D158"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <circle cx="50" cy="31" r="3.5" fill="#30D158" />
        </svg>
      </span>
      {showWordmark && <span className={`${textClass} ${colorClass}`}>MoneyFlow</span>}
    </span>
  );
}
