import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  BRAND_LOGO_URL,
  DEFAULT_UI_CONFIG,
  hexToRgba,
  resolveThemePalette,
  type AppUiConfig,
} from '../utils/adminConfig';
import {
  SECRET_ADMIN_TAP_TARGET,
  SECRET_OWNER_PAUSE_MS,
  SECRET_OWNER_TAP_TARGET,
  SECRET_OWNER_TAP_WINDOW_MS,
} from '../utils/hudState';
import { preloadWinGoBallImages } from '../utils/wingoAssets';

interface SplashScreenProps {
  onComplete: () => void;
  onSecretOwnerUnlock?: () => void;
  onSecretAdminUnlock?: () => void;
  uiConfig?: AppUiConfig;
}

const BOOT_STAGES: Array<{ pct: number; msg: string; done?: boolean }> = [
  { pct: 0, msg: 'booting AZ X CORE AI kernel' },
  { pct: 18, msg: 'mounting Ice & Fire titanium HUD' },
  { pct: 36, msg: 'linking WinGo 1m live feed' },
  { pct: 55, msg: 'loading last-500 API matrix engine' },
  { pct: 74, msg: 'enabling register & deposit portal' },
  { pct: 90, msg: 'syncing live game bridge' },
  { pct: 100, msg: '𝐀𝐙 𝐗 𝐂𝐎𝐑𝐄 𝐀𝐈 ready', done: true },
];

const SPLASH_DURATION_MS = 4000;

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onComplete,
  onSecretOwnerUnlock,
  onSecretAdminUnlock,
  uiConfig = DEFAULT_UI_CONFIG,
}) => {
  const [progress, setProgress] = useState(0);
  const [logoError, setLogoError] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const secretTapRef = useRef({ count: 0, lastTapAtMs: 0 });
  const ownerPauseTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  const onSecretUnlockRef = useRef(onSecretOwnerUnlock);
  const onSecretAdminRef = useRef(onSecretAdminUnlock);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onSecretUnlockRef.current = onSecretOwnerUnlock;
    onSecretAdminRef.current = onSecretAdminUnlock;
  }, [onComplete, onSecretOwnerUnlock, onSecretAdminUnlock]);

  useEffect(() => {
    preloadWinGoBallImages();
    return () => {
      if (ownerPauseTimerRef.current !== null) {
        window.clearTimeout(ownerPauseTimerRef.current);
        ownerPauseTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      if (completedRef.current) return;
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / SPLASH_DURATION_MS) * 100));
      setProgress(pct);
      const tapGraceActive =
        secretTapRef.current.count >= 1 &&
        Date.now() - secretTapRef.current.lastTapAtMs < 3200;
      if (elapsed >= SPLASH_DURATION_MS && !tapGraceActive) {
        completedRef.current = true;
        onCompleteRef.current();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleDpSecretTap = () => {
    if (completedRef.current) return;
    const now = Date.now();
    const withinWindow =
      secretTapRef.current.lastTapAtMs > 0 &&
      now - secretTapRef.current.lastTapAtMs <= SECRET_OWNER_TAP_WINDOW_MS;
    const nextCount = (withinWindow ? secretTapRef.current.count : 0) + 1;
    secretTapRef.current = { count: nextCount, lastTapAtMs: now };

    if (ownerPauseTimerRef.current !== null) {
      window.clearTimeout(ownerPauseTimerRef.current);
      ownerPauseTimerRef.current = null;
    }

    // 20 rapid clicks immediately opens the secret Admin Panel Login
    if (nextCount >= SECRET_ADMIN_TAP_TARGET) {
      secretTapRef.current = { count: 0, lastTapAtMs: 0 };
      completedRef.current = true;
      if (onSecretAdminRef.current) {
        onSecretAdminRef.current();
      } else {
        onCompleteRef.current();
      }
      return;
    }

    // Pausing after 10–19 clicks preserves the secret Owner VIP Member Verification page
    if (nextCount >= SECRET_OWNER_TAP_TARGET) {
      ownerPauseTimerRef.current = window.setTimeout(() => {
        ownerPauseTimerRef.current = null;
        if (completedRef.current) return;
        secretTapRef.current = { count: 0, lastTapAtMs: 0 };
        completedRef.current = true;
        if (onSecretUnlockRef.current) {
          onSecretUnlockRef.current();
        } else {
          onCompleteRef.current();
        }
      }, SECRET_OWNER_PAUSE_MS);
    }
  };

  // Split theme matrix rain background (adapts live to active theme preset & custom colors)
  const themeKey = `${uiConfig.themePreset}|${uiConfig.customLeftHex}|${uiConfig.customRightHex}|${uiConfig.customAccentHex}|${uiConfig.customSurfaceHex}`;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const palette = resolveThemePalette(uiConfig);
    const fadeFill = hexToRgba(palette.surface, 0.22);

    const chars = '0123456789AZXCOREAIKHELV500MATRIX<>/{}#*';
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    ctx.fillStyle = palette.surface;
    ctx.fillRect(0, 0, width, height);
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
        ctx.fillStyle = fadeFill;
        ctx.fillRect(0, 0, width, height);
        ctx.font = `${fs}px "JetBrains Mono", monospace`;
        const halfCols = cols / 2;
        for (let i = 0; i < cols; i++) {
          const y = drops[i] * fs;
          const r = Math.random();
          if (i < halfCols) {
            ctx.fillStyle = r < 0.08 ? palette.leftSoft : i % 3 === 0 ? palette.left : palette.leftDeep;
          } else {
            ctx.fillStyle =
              r < 0.08 ? palette.accentSoft : i % 3 === 0 ? palette.right : palette.rightDeep;
          }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey]);

  const visibleLogs = BOOT_STAGES.filter((s) => progress >= s.pct).slice(-3);
  const circumference = 2 * Math.PI * 88;
  const dashOffset = circumference * (1 - progress / 100);

  return (
    <div
      data-testid="splash-screen"
      className="azx-surface-deep fixed inset-0 z-50 flex flex-col items-center justify-between overflow-hidden px-4 py-6 sm:px-5 sm:py-7"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 28% 42%, color-mix(in srgb, var(--theme-left) 20%, transparent) 0%, transparent 48%), radial-gradient(circle at 72% 42%, color-mix(in srgb, var(--theme-right) 20%, transparent) 0%, transparent 48%), radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--theme-surface) 45%, transparent) 0%, color-mix(in srgb, var(--theme-surface) 95%, #000000) 80%)',
        }}
      />

      {/* Top Brand Plate */}
      <header className="relative z-10 flex w-full max-w-md items-center justify-center">
        <div
          className="dragon-chamfer-sm dragon-glass-card azx-border-left flex items-center gap-2 border px-3.5 py-1.5"
          style={{ boxShadow: '0 0 20px color-mix(in srgb, var(--theme-left) 30%, transparent)' }}
        >
          <ShieldCheck className="azx-text-left h-3.5 w-3.5" />
          <span className="font-display azx-text-gradient text-[10px] font-bold tracking-[0.18em] whitespace-nowrap sm:text-[11px]">
            AZ X MATRIX ENGINE
          </span>
        </div>
      </header>

      {/* Center Reactor & Logo (Hidden 10-click VIP / 20-click Admin) */}
      <section className="relative z-10 flex flex-col items-center justify-center">
        <div className="dragon-float-anim relative flex h-56 w-56 items-center justify-center sm:h-60 sm:w-60">
          <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 h-full w-full">
            <defs>
              <linearGradient id="splashArcSplit" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" style={{ stopColor: 'var(--theme-left)' }} />
                <stop offset="50%" style={{ stopColor: 'var(--theme-gold)' }} />
                <stop offset="100%" style={{ stopColor: 'var(--theme-right)' }} />
              </linearGradient>
            </defs>
            <circle cx="100" cy="100" r="88" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2.5" />
            <circle
              cx="100"
              cy="100"
              r="88"
              fill="none"
              stroke="url(#splashArcSplit)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 100 100)"
            />
          </svg>

          <div
            className="reactor-spin-cw pointer-events-none absolute inset-3 rounded-full border-2 border-dashed"
            style={{ borderColor: 'color-mix(in srgb, var(--theme-left) 58%, transparent)' }}
          />
          <div
            className="reactor-spin-ccw pointer-events-none absolute inset-6 rounded-full border-2 border-transparent"
            style={{
              borderLeftColor: 'var(--theme-left)',
              borderRightColor: 'var(--theme-right)',
            }}
          />

          <div
            data-testid="splash-dp-orb"
            onClick={handleDpSecretTap}
            className="azx-split-ring orb-breath relative z-20 flex h-32 w-32 cursor-pointer select-none items-center justify-center rounded-full p-[3px] active:scale-[0.97] sm:h-36 sm:w-36"
          >
            <div className="azx-surface-deep flex h-full w-full items-center justify-center overflow-hidden rounded-full">
              {uiConfig.showSplashLogo && !logoError ? (
                <img
                  src={BRAND_LOGO_URL}
                  alt="AZ X CORE AI"
                  draggable={false}
                  onError={() => setLogoError(true)}
                  className="pointer-events-none h-full w-full rounded-full object-cover"
                />
              ) : (
                <span className="font-display text-4xl font-bold text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                  ₹
                </span>
              )}
            </div>
          </div>
        </div>

        <p className="font-display azx-text-accent mt-2 text-center text-[11px] font-bold tracking-[0.22em] sm:text-xs">
          WELCOME TO
        </p>
        <h1 className="font-display azx-text-gradient azx-glow-text mt-0.5 text-center text-2xl font-bold tracking-[0.12em] sm:text-3xl">
          {uiConfig.brandTitle}
        </h1>
        <p className="mt-1 text-center text-[10.5px] font-semibold tracking-[0.16em] text-slate-300/85">
          {uiConfig.brandSubtitle}
        </p>
      </section>

      {/* Bottom Chamfered Progress Panel */}
      <section className="relative z-10 w-full max-w-md">
        <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel p-[2.5px]">
          <div className="dragon-chamfer-inner dragon-glass-panel relative overflow-hidden p-4">
            <div className="scan-sweep-line azx-scanline pointer-events-none absolute left-0 right-0 top-0 h-1" />

            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-display text-xs font-bold tracking-[0.16em] text-slate-100">
                SYSTEM INITIALIZING
              </span>
              <span className="font-mono-tabular azx-text-accent text-xl font-extrabold">
                {progress}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              className="azx-surface-deep relative h-4 w-full overflow-hidden rounded border border-white/25 shadow-[inset_0_2px_5px_rgba(0,0,0,0.88)]"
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
                      ? 'truncate text-slate-100'
                      : 'truncate text-slate-400/65'
                  }
                >
                  &gt; {log.msg}{' '}
                  <span className="azx-text-accent-strong font-bold">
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
