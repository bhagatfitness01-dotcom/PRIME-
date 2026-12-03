import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { preloadWinGoBallImages } from '../utils/wingoAssets';

interface SplashScreenProps {
  onComplete: () => void;
}

const BOOT_STAGES: Array<{ pct: number; msg: string; done?: boolean }> = [
  { pct: 0, msg: 'booting AZ X CORE AI kernel' },
  { pct: 18, msg: 'mounting brushed titanium HUD' },
  { pct: 36, msg: 'linking WinGo 1m live feed' },
  { pct: 55, msg: 'loading last-500 API matrix modal' },
  { pct: 74, msg: 'enabling register & deposit portal' },
  { pct: 90, msg: 'syncing KhelV live bridge' },
  { pct: 100, msg: '𝐀𝐙 𝐗 𝐂𝐎𝐑𝐄 𝐀𝐈 ready', done: true },
];

const SPLASH_DURATION_MS = 4000;

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const [progress, setProgress] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    preloadWinGoBallImages();
  }, []);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / SPLASH_DURATION_MS) * 100));
      setProgress(pct);
      if (elapsed >= SPLASH_DURATION_MS) {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete();
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onComplete]);

  // Royal Sapphire & Ice-Cyan cyber matrix rain background
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const chars = '0123456789AZXCOREAIKHELV500MATRIX<>/{}#*';
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    const fs = width < 480 ? 14 : 16;
    let cols = Math.ceil(width / fs);
    let drops = Array.from({ length: cols }, () => Math.floor(Math.random() * (height / fs)));

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      cols = Math.ceil(width / fs);
      drops = Array.from({ length: cols }, () => Math.floor(Math.random() * (height / fs)));
    };
    window.addEventListener('resize', onResize);

    let lastStep = 0;
    let raf = 0;
    const draw = (now: number) => {
      if (now - lastStep > 48) {
        lastStep = now;
        ctx.fillStyle = 'rgba(2, 6, 20, 0.18)';
        ctx.fillRect(0, 0, width, height);
        ctx.font = `${fs}px "JetBrains Mono", monospace`;
        for (let i = 0; i < cols; i++) {
          const y = drops[i] * fs;
          const r = Math.random();
          ctx.fillStyle = r < 0.08 ? '#fde68a' : i % 3 === 0 ? '#38bdf8' : '#1d4ed8';
          ctx.fillText(chars.charAt(Math.floor(Math.random() * chars.length)), i * fs, y);
          if (y > height && Math.random() > 0.96) {
            drops[i] = 0;
          } else {
            drops[i]++;
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const visibleLogs = BOOT_STAGES.filter((s) => progress >= s.pct).slice(-3);
  const circumference = 2 * Math.PI * 86;
  const dashOffset = circumference * (1 - progress / 100);

  return (
    <div
      data-testid="splash-screen"
      className="fixed inset-0 z-50 flex flex-col items-center justify-between overflow-hidden bg-[#020614] px-4 py-6 sm:px-5 sm:py-7"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(37,99,235,0.24) 0%, rgba(2,6,20,0.74) 55%, rgba(2,6,20,0.96) 100%)',
        }}
      />

      {/* Top Brand Plate (No Skip Button) */}
      <header className="relative z-10 flex w-full max-w-md items-center justify-center">
        <div className="dragon-chamfer-sm dragon-glass-card flex items-center gap-2 border border-sky-400/55 px-3.5 py-1.5 shadow-[0_0_20px_rgba(56,189,248,0.38)]">
          <ShieldCheck className="h-3.5 w-3.5 text-sky-300" />
          <span className="font-display text-[10px] font-bold tracking-[0.18em] whitespace-nowrap text-sky-100 sm:text-[11px]">
            AZ X MATRIX ENGINE
          </span>
        </div>
      </header>

      {/* Center Sapphire Reactor & Branding */}
      <section className="relative z-10 flex flex-col items-center justify-center">
        <div className="dragon-float-anim relative flex h-52 w-52 items-center justify-center sm:h-56 sm:w-56">
          <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full">
            <defs>
              <linearGradient id="splashArc" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="45%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#2563eb" />
              </linearGradient>
            </defs>
            <circle cx="100" cy="100" r="86" fill="none" stroke="rgba(56,189,248,0.24)" strokeWidth="2.5" />
            <circle
              cx="100"
              cy="100"
              r="86"
              fill="none"
              stroke="url(#splashArc)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 100 100)"
            />
          </svg>

          <div className="reactor-spin-cw absolute inset-4 rounded-full border-2 border-dashed border-sky-400/70" />
          <div className="reactor-spin-ccw absolute inset-8 rounded-full border-2 border-transparent border-l-blue-500 border-r-amber-300" />
          <div className="sub-orbit-a pointer-events-none absolute inset-5 rounded-full border border-cyan-300/45" />
          <div className="sub-orbit-b pointer-events-none absolute inset-5 rounded-full border border-amber-300/45" />

          <div className="orb-breath relative flex h-28 w-28 flex-col items-center justify-center rounded-full border-2 border-sky-200/90 bg-[radial-gradient(circle_at_32%_24%,#e0f2fe_0%,#38bdf8_24%,#1d4ed8_62%,#040b24_100%)] shadow-[0_0_44px_rgba(56,189,248,0.68)]">
            <span className="font-display text-4xl font-bold text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
              ₹
            </span>
          </div>
        </div>

        <p className="font-display mt-2 text-center text-[11px] font-bold tracking-[0.22em] text-amber-200 sm:text-xs">
          WELCOME TO
        </p>
        <h1 className="font-display mt-0.5 text-center text-2xl font-bold tracking-[0.12em] text-white drop-shadow-[0_0_20px_rgba(56,189,248,0.75)] sm:text-3xl">
          𝐀𝐙 𝐗 𝐂𝐎𝐑𝐄 𝐀𝐈
        </h1>
        <p className="mt-1 text-[10.5px] font-semibold tracking-[0.16em] text-sky-300/80">
          LAST-500 AI BRAIN MATRIX · KHELV SYNC
        </p>
      </section>

      {/* Bottom Chamfered Progress Panel */}
      <section className="relative z-10 w-full max-w-md">
        <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel p-[2.5px]">
          <div className="dragon-chamfer-inner dragon-glass-panel relative overflow-hidden p-4">
            <div className="scan-sweep-line pointer-events-none absolute left-0 right-0 top-0 h-1 bg-gradient-to-r from-transparent via-sky-300 to-transparent" />

            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-display text-xs font-bold tracking-[0.16em] text-sky-100">
                SYSTEM INITIALIZING
              </span>
              <span className="font-mono-tabular text-xl font-extrabold text-amber-200">
                {progress}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              className="relative h-4 w-full overflow-hidden rounded border border-sky-400/60 bg-[#03091c] shadow-[inset_0_2px_5px_rgba(0,0,0,0.88)]"
            >
              <div
                className="plasma-flow-strip h-full transition-[width] duration-75"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="font-mono-tabular mt-3 space-y-1 text-[11px]">
              {visibleLogs.map((log, i) => (
                <div
                  key={log.msg}
                  className={
                    i === visibleLogs.length - 1
                      ? 'truncate text-sky-100'
                      : 'truncate text-sky-300/50'
                  }
                >
                  &gt; {log.msg}{' '}
                  <span className="font-bold text-amber-300">
                    {log.done || i < visibleLogs.length - 1 ? 'OK' : '…'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
