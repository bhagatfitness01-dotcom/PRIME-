import React from 'react';

export const DragonFrameSvg: React.FC = () => {
  return (
    <div
      className="pointer-events-none absolute -inset-1.5 z-20 select-none"
      aria-hidden="true"
    >
      {/* Top Sapphire Crown Horns & Glowing Ice-Gold Eyes */}
      <svg
        viewBox="0 0 280 56"
        className="absolute -top-4 left-1/2 -translate-x-1/2 w-[90%] h-11 drop-shadow-[0_0_12px_rgba(56,189,248,0.7)]"
        fill="none"
      >
        <defs>
          <linearGradient id="dragonHornGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="45%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#040b24" />
          </linearGradient>
          <linearGradient id="dragonScaleGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0f2557" />
          </linearGradient>
        </defs>

        {/* Left Swept Horn & Wing Ridge */}
        <path
          d="M112 34 C94 22, 68 8, 22 4 C46 14, 62 24, 72 34 L34 38 C56 44, 82 44, 108 40 Z"
          fill="url(#dragonHornGrad)"
          stroke="#38bdf8"
          strokeWidth="1.2"
        />
        {/* Right Swept Horn & Wing Ridge */}
        <path
          d="M168 34 C186 22, 212 8, 258 4 C234 14, 218 24, 208 34 L246 38 C224 44, 198 44, 172 40 Z"
          fill="url(#dragonHornGrad)"
          stroke="#38bdf8"
          strokeWidth="1.2"
        />

        {/* Central Crown Shield */}
        <path
          d="M140 6 L156 26 L149 44 L140 50 L131 44 L124 26 Z"
          fill="url(#dragonScaleGrad)"
          stroke="#fde68a"
          strokeWidth="1.3"
        />
        <path
          d="M140 12 L147 26 L140 42 L133 26 Z"
          fill="#06122e"
          stroke="#38bdf8"
          strokeWidth="0.9"
        />

        {/* Glowing Eyes */}
        <polygon
          points="116,32 127,35 121,39"
          fill="#fde68a"
          className="dragon-eye-pulse"
        />
        <polygon
          points="164,32 153,35 159,39"
          fill="#fde68a"
          className="dragon-eye-pulse"
        />
      </svg>

      {/* Corner Sculpted Sapphire Claws */}
      <svg
        viewBox="0 0 36 36"
        className="absolute top-0 left-0 w-7 h-7 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]"
        fill="none"
      >
        <path
          d="M2 24 L2 4 L24 4 L18 10 L10 10 L10 18 Z"
          fill="#1d4ed8"
          stroke="#fde68a"
          strokeWidth="1.2"
        />
        <path d="M5 12 L13 4" stroke="#38bdf8" strokeWidth="1.4" />
      </svg>

      <svg
        viewBox="0 0 36 36"
        className="absolute top-0 right-0 w-7 h-7 -scale-x-100 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]"
        fill="none"
      >
        <path
          d="M2 24 L2 4 L24 4 L18 10 L10 10 L10 18 Z"
          fill="#1d4ed8"
          stroke="#fde68a"
          strokeWidth="1.2"
        />
        <path d="M5 12 L13 4" stroke="#38bdf8" strokeWidth="1.4" />
      </svg>

      <svg
        viewBox="0 0 36 36"
        className="absolute bottom-0 left-0 w-7 h-7 -scale-y-100 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]"
        fill="none"
      >
        <path
          d="M2 24 L2 4 L24 4 L18 10 L10 10 L10 18 Z"
          fill="#1d4ed8"
          stroke="#fde68a"
          strokeWidth="1.2"
        />
      </svg>

      <svg
        viewBox="0 0 36 36"
        className="absolute bottom-0 right-0 w-7 h-7 scale-x-[-1] scale-y-[-1] drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]"
        fill="none"
      >
        <path
          d="M2 24 L2 4 L24 4 L18 10 L10 10 L10 18 Z"
          fill="#1d4ed8"
          stroke="#fde68a"
          strokeWidth="1.2"
        />
      </svg>

      {/* Bottom Tail Fang Accent */}
      <svg
        viewBox="0 0 160 22"
        className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-32 h-5 drop-shadow-[0_0_10px_rgba(56,189,248,0.75)]"
        fill="none"
      >
        <path
          d="M10 4 L62 4 L80 18 L98 4 L150 4 L132 10 L92 10 L80 20 L68 10 L28 10 Z"
          fill="#1e3a8a"
          stroke="#38bdf8"
          strokeWidth="1.1"
        />
      </svg>
    </div>
  );
};
