import React from 'react';

export const DragonFrameSvg: React.FC = () => {
  return (
    <div
      className="pointer-events-none absolute -inset-1 z-20 select-none"
      aria-hidden="true"
    >
      {/* Top Split Ice-Blue (Left) & Molten Fire-Gold (Right) Crown Horns */}
      <svg
        viewBox="0 0 280 56"
        className="absolute -top-4 left-1/2 h-11 w-[88%] -translate-x-1/2"
        style={{ filter: 'drop-shadow(0 0 12px var(--theme-left-glow))' }}
        fill="none"
      >
        <defs>
          <linearGradient id="dragonHornLeft" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--theme-left, #38bdf8)' }} />
            <stop offset="55%" style={{ stopColor: 'var(--theme-left-deep, #1d4ed8)' }} />
            <stop offset="100%" stopColor="#05070e" />
          </linearGradient>
          <linearGradient id="dragonHornRight" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--theme-gold, #fbbf24)' }} />
            <stop offset="50%" style={{ stopColor: 'var(--theme-right, #f97316)' }} />
            <stop offset="100%" stopColor="#05070e" />
          </linearGradient>
          <linearGradient id="dragonCrownSplit" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" style={{ stopColor: 'var(--theme-left, #38bdf8)' }} />
            <stop offset="50%" style={{ stopColor: 'var(--theme-gold, #fbbf24)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--theme-right, #f97316)' }} />
          </linearGradient>
        </defs>

        {/* Left Electric Ice Horn & Wing Ridge */}
        <path
          d="M112 34 C94 22, 68 8, 22 4 C46 14, 62 24, 72 34 L34 38 C56 44, 82 44, 108 40 Z"
          fill="url(#dragonHornLeft)"
          style={{ stroke: 'var(--theme-left, #38bdf8)' }}
          strokeWidth="1.25"
        />
        {/* Right Molten Fire Horn & Wing Ridge */}
        <path
          d="M168 34 C186 22, 212 8, 258 4 C234 14, 218 24, 208 34 L246 38 C224 44, 198 44, 172 40 Z"
          fill="url(#dragonHornRight)"
          style={{ stroke: 'var(--theme-right, #f97316)' }}
          strokeWidth="1.25"
        />

        {/* Central Gold Crown Shield */}
        <path
          d="M140 6 L156 26 L149 44 L140 50 L131 44 L124 26 Z"
          fill="url(#dragonCrownSplit)"
          style={{ stroke: 'var(--theme-gold, #fbbf24)' }}
          strokeWidth="1.35"
        />
        <path
          d="M140 12 L147 26 L140 42 L133 26 Z"
          fill="#05070e"
          style={{ stroke: 'var(--theme-gold, #fbbf24)' }}
          strokeWidth="0.9"
        />

        {/* Glowing Split Eyes (Left Ice / Right Fire) */}
        <polygon
          points="116,32 127,35 121,39"
          style={{ fill: 'var(--theme-left, #38bdf8)' }}
          className="dragon-eye-pulse"
        />
        <polygon
          points="164,32 153,35 159,39"
          style={{ fill: 'var(--theme-gold, #fbbf24)' }}
          className="dragon-eye-pulse"
        />
      </svg>

      {/* Left Top Claw */}
      <svg
        viewBox="0 0 36 36"
        className="absolute left-0 top-0 h-7 w-7"
        style={{ filter: 'drop-shadow(0 0 8px var(--theme-left-glow))' }}
        fill="none"
      >
        <path
          d="M3 23 L3 14 L14 3 L23 3 L19 9 L11 9 L9 11 L9 19 Z"
          style={{ fill: 'var(--theme-left-deep, #1d4ed8)', stroke: 'var(--theme-left, #38bdf8)' }}
          strokeWidth="1.25"
        />
        <path d="M5 14 L14 5" style={{ stroke: 'var(--theme-left-soft, #e0f2fe)' }} strokeWidth="1.4" />
      </svg>

      {/* Right Top Claw */}
      <svg
        viewBox="0 0 36 36"
        className="absolute right-0 top-0 h-7 w-7 -scale-x-100"
        style={{ filter: 'drop-shadow(0 0 8px var(--theme-right-glow))' }}
        fill="none"
      >
        <path
          d="M3 23 L3 14 L14 3 L23 3 L19 9 L11 9 L9 11 L9 19 Z"
          style={{ fill: 'var(--theme-right-deep, #dc2626)', stroke: 'var(--theme-gold, #fbbf24)' }}
          strokeWidth="1.25"
        />
        <path d="M5 14 L14 5" style={{ stroke: 'var(--theme-gold-soft, #fef08a)' }} strokeWidth="1.4" />
      </svg>

      {/* Left Bottom Claw */}
      <svg
        viewBox="0 0 36 36"
        className="absolute bottom-0 left-0 h-7 w-7 -scale-y-100"
        style={{ filter: 'drop-shadow(0 0 8px var(--theme-left-glow))' }}
        fill="none"
      >
        <path
          d="M3 23 L3 14 L14 3 L23 3 L19 9 L11 9 L9 11 L9 19 Z"
          style={{ fill: 'var(--theme-left-deep, #1d4ed8)', stroke: 'var(--theme-left, #38bdf8)' }}
          strokeWidth="1.25"
        />
      </svg>

      {/* Right Bottom Claw */}
      <svg
        viewBox="0 0 36 36"
        className="absolute bottom-0 right-0 h-7 w-7 scale-x-[-1] scale-y-[-1]"
        style={{ filter: 'drop-shadow(0 0 8px var(--theme-right-glow))' }}
        fill="none"
      >
        <path
          d="M3 23 L3 14 L14 3 L23 3 L19 9 L11 9 L9 11 L9 19 Z"
          style={{ fill: 'var(--theme-right-deep, #dc2626)', stroke: 'var(--theme-gold, #fbbf24)' }}
          strokeWidth="1.25"
        />
      </svg>

      {/* Bottom Tail Fang Accent (Split Gradient) */}
      <svg
        viewBox="0 0 160 22"
        className="absolute -bottom-2 left-1/2 h-5 w-32 -translate-x-1/2"
        style={{ filter: 'drop-shadow(0 0 10px var(--theme-gold-glow))' }}
        fill="none"
      >
        <defs>
          <linearGradient id="dragonTailSplit" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" style={{ stopColor: 'var(--theme-left-deep, #1d4ed8)' }} />
            <stop offset="50%" style={{ stopColor: 'var(--theme-gold, #fbbf24)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--theme-right-deep, #dc2626)' }} />
          </linearGradient>
        </defs>
        <path
          d="M10 4 L62 4 L80 18 L98 4 L150 4 L132 10 L92 10 L80 20 L68 10 L28 10 Z"
          fill="url(#dragonTailSplit)"
          style={{ stroke: 'var(--theme-gold, #fbbf24)' }}
          strokeWidth="1.05"
        />
      </svg>
    </div>
  );
};
