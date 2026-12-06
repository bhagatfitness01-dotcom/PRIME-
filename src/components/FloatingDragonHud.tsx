import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  CreditCard,
  Flame,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Wallet,
  Zap,
} from 'lucide-react';
import { DragonFrameSvg } from './DragonFrameSvg';
import { SignalWaveVisualizer } from './SignalWaveVisualizer';
import {
  MIN_BIG_SMALL_UNLOCK,
  MIN_NUMBER_UNLOCK,
  computeRemainingDeposit,
  formatCountdownMmSs,
  formatDisplayPeriod,
  formatWalletInr,
  hasFundedLiveWallet,
  hasFundedNumberWallet,
  type HudStage,
} from '../utils/hudState';
import { BRAND_LOGO_URL, DEFAULT_UI_CONFIG, type AppUiConfig } from '../utils/adminConfig';
import { getWinGoBallImage, preloadWinGoBallImages } from '../utils/wingoAssets';
import {
  getWinGoPeriodSeconds,
  type WinGoInterval,
  type WinGoPredictionResult,
} from '../utils/wingoEngine';

interface FloatingDragonHudProps {
  stage: HudStage;
  interval: WinGoInterval;
  countdown: number;
  latestPeriod: string;
  prediction: WinGoPredictionResult | null;
  liveSource?: 'live' | 'sync-buffer';
  sourceProvider?: 'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer';
  isFetching: boolean;
  walletBalance: number | null;
  walletCheckStatus: 'idle' | 'checking' | 'verified' | 'empty';
  hasGeneratedPrediction: boolean;
  numberUnlocked: boolean;
  signalPulseKey?: number;
  winStreak?: number;
  winStreakTotalWins?: number;
  winStreakLastOutcome?: 'WIN' | 'LOSS' | null;
  accountId?: string;
  vipNoDeposit?: boolean;
  stealthHidden?: boolean;
  uiConfig?: AppUiConfig;
  panelContainerRef: React.RefObject<HTMLDivElement | null>;
  onActionRegister: () => void;
  onActionLogin?: () => void;
  onActionDeposit: () => void;
  onActionWinGo?: () => void;
  onCheckWallet: () => void;
  onActionRefreshPrediction: () => void;
  onToggleStealthHide?: () => void;
}

export const FloatingDragonHud: React.FC<FloatingDragonHudProps> = ({
  stage,
  interval,
  countdown,
  latestPeriod,
  prediction,
  liveSource = 'sync-buffer',
  sourceProvider = 'sync-buffer',
  isFetching,
  walletBalance,
  walletCheckStatus,
  hasGeneratedPrediction,
  numberUnlocked,
  signalPulseKey = 0,
  winStreak = 0,
  vipNoDeposit = false,
  stealthHidden = false,
  uiConfig = DEFAULT_UI_CONFIG,
  panelContainerRef,
  onActionRegister,
  onActionLogin,
  onActionDeposit,
  onCheckWallet,
  onActionRefreshPrediction,
  onToggleStealthHide,
}) => {
  const [isClosed, setIsClosed] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [ballImgError, setBallImgError] = useState(false);
  const [logoImgError, setLogoImgError] = useState(false);
  const prevStageRef = useRef<HudStage>(stage);

  useEffect(() => {
    setBallImgError(false);
  }, [prediction?.predictedDigit, signalPulseKey]);

  useEffect(() => {
    preloadWinGoBallImages();
  }, []);

  // Auto-expand when moving to Deposit or Prediction stage so unlocked controls are front-and-center
  useEffect(() => {
    if (prevStageRef.current !== stage) {
      prevStageRef.current = stage;
      if (stage !== 'register') {
        setIsMinimized(false);
        setIsClosed(false);
      }
    }
  }, [stage]);

  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 20, y: 80 };
    if (window.innerWidth >= 768) {
      // Side-docked on desktop so center KhelV registration/captcha column stays 100% uncovered
      return { x: 24, y: 84 };
    }
    const hudTotalW = Math.min(342, window.innerWidth - 16);
    if (stage === 'register') {
      // Top-docked compact registration panel on mobile so phone/password/register inputs stay uncovered below
      return {
        x: Math.max(8, Math.round((window.innerWidth - hudTotalW) / 2)),
        y: 6,
      };
    }
    const panelH = 420;
    return {
      x: Math.max(8, Math.round((window.innerWidth - hudTotalW) / 2)),
      y: Math.max(16, Math.round((window.innerHeight - panelH) / 2)),
    };
  });

  const dragState = useRef({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const clampPosition = useCallback(
    (nx: number, ny: number) => {
      const el = panelContainerRef.current;
      const w = el ? el.getBoundingClientRect().width : 316;
      const h = el ? el.getBoundingClientRect().height : 380;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(16, window.innerHeight - h - 8);
      return {
        x: Math.min(Math.max(8, nx), maxX),
        y: Math.min(Math.max(16, ny), maxY),
      };
    },
    [panelContainerRef]
  );

  useEffect(() => {
    const onResize = () => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPosition]);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    });
    return () => window.cancelAnimationFrame(id);
  }, [stage, isMinimized, clampPosition]);

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    const next = clampPosition(
      dragState.current.origX + (e.clientX - dragState.current.startX),
      dragState.current.origY + (e.clientY - dragState.current.startY)
    );
    setPos(next);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    dragState.current.active = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Reopen Orb position state + effortless drag & wheel scroll helpers
  const clampOrbPos = useCallback((nx: number, ny: number) => {
    if (typeof window === 'undefined') return { x: nx, y: ny };
    const maxX = Math.max(8, window.innerWidth - 88);
    const maxY = Math.max(8, window.innerHeight - 88);
    return {
      x: Math.min(Math.max(8, nx), maxX),
      y: Math.min(Math.max(8, ny), maxY),
    };
  }, []);

  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 96 };
    if (window.innerWidth >= 768) {
      return { x: 28, y: 96 };
    }
    return {
      x: 14,
      y: Math.max(12, window.innerHeight - 112),
    };
  });
  const [isOrbDragging, setIsOrbDragging] = useState(false);
  const orbBtnRef = useRef<HTMLButtonElement | null>(null);
  const orbDragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    const onOrbResize = () => {
      setOrbPos((prev) => clampOrbPos(prev.x, prev.y));
    };
    window.addEventListener('resize', onOrbResize);
    return () => window.removeEventListener('resize', onOrbResize);
  }, [clampOrbPos]);

  useEffect(() => {
    if (!isClosed) return;
    const el = orbBtnRef.current;
    if (!el) return;
    const handleOrbWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setOrbPos((prev) =>
        clampOrbPos(prev.x + e.deltaX * 0.85, prev.y + e.deltaY * 0.85)
      );
    };
    el.addEventListener('wheel', handleOrbWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleOrbWheel);
  }, [isClosed, clampOrbPos]);

  if (stealthHidden) {
    return (
      <button
        type="button"
        data-testid="stealth-restore-trigger"
        onClick={onToggleStealthHide}
        aria-label="Restore AZ X CORE AI HUD"
        title="Restore HUD (Shift+H)"
        className="fixed bottom-2.5 right-2.5 z-30 h-8 w-8 rounded-full opacity-0"
      />
    );
  }

  if (isClosed) {
    return (
      <button
        ref={orbBtnRef}
        type="button"
        aria-label="Reopen AZ X CORE AI panel"
        data-testid="reopen-dragon-orb"
        style={{ transform: `translate3d(${orbPos.x}px, ${orbPos.y}px, 0)` }}
        onPointerDown={(e) => {
          orbDragRef.current = {
            active: true,
            moved: false,
            startX: e.clientX,
            startY: e.clientY,
            origX: orbPos.x,
            origY: orbPos.y,
          };
          setIsOrbDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerMove={(e) => {
          if (!orbDragRef.current.active) return;
          const dx = e.clientX - orbDragRef.current.startX;
          const dy = e.clientY - orbDragRef.current.startY;
          if (Math.abs(dx) + Math.abs(dy) > 5) orbDragRef.current.moved = true;
          setOrbPos(
            clampOrbPos(orbDragRef.current.origX + dx, orbDragRef.current.origY + dy)
          );
        }}
        onPointerUp={(e) => {
          const wasMoved = orbDragRef.current.moved;
          orbDragRef.current.active = false;
          setIsOrbDragging(false);
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          if (!wasMoved) setIsClosed(false);
        }}
        onPointerCancel={(e) => {
          orbDragRef.current.active = false;
          setIsOrbDragging(false);
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        className={`azx-split-ring fixed left-0 top-0 z-40 flex h-[78px] w-[78px] touch-none select-none will-change-transform items-center justify-center rounded-full p-[3px] text-white ${
          isOrbDragging ? 'cursor-grabbing scale-[1.05]' : 'cursor-grab'
        }`}
      >
        <span
          className={`pointer-events-none relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#05070e] ${
            isOrbDragging ? '' : 'fab-float'
          }`}
        >
          {uiConfig.showDrawerLogo && !logoImgError ? (
            <img
              src={BRAND_LOGO_URL}
              alt="AZ X CORE AI"
              draggable={false}
              onError={() => setLogoImgError(true)}
              className="h-full w-full rounded-full object-cover"
            />
          ) : (
            <span className="flex flex-col items-center">
              <ShieldCheck className="h-6 w-6 text-amber-200 drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]" />
              <span className="font-display mt-0.5 text-[9px] font-bold tracking-widest text-sky-100">
                AZ X
              </span>
            </span>
          )}
        </span>
      </button>
    );
  }

  const activePeriodCandidate =
    stage === 'result' &&
    prediction?.interval === interval &&
    prediction?.nextIssue &&
    (!latestPeriod || prediction.nextIssue === latestPeriod)
      ? prediction.nextIssue
      : latestPeriod || (prediction?.interval === interval ? prediction.nextIssue : '');
  const displayPeriod = formatDisplayPeriod(activePeriodCandidate, stage);

  const formattedWallet = formatWalletInr(walletBalance);
  const walletFunded = hasFundedLiveWallet(walletBalance);
  const numberWalletFunded = numberUnlocked || hasFundedNumberWallet(walletBalance);
  const remainingDeposit500 = computeRemainingDeposit(walletBalance, MIN_BIG_SMALL_UNLOCK);
  const remainingDeposit1000 = computeRemainingDeposit(walletBalance, MIN_NUMBER_UNLOCK);
  const walletProgressPct =
    walletBalance !== null && Number.isFinite(walletBalance)
      ? walletFunded
        ? 100
        : Math.max(4, Math.min(99, Math.round((walletBalance / MIN_BIG_SMALL_UNLOCK) * 100)))
      : 0;

  const totalCycleSeconds = getWinGoPeriodSeconds(interval);
  const cycleProgressPct = Math.min(
    100,
    Math.max(4, Math.round((countdown / totalCycleSeconds) * 100))
  );
  const gaugeRadius = 32;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const signalStrengthValue =
    hasGeneratedPrediction && prediction ? prediction.signalStrength : 0;
  const gaugeDashOffset =
    gaugeCircumference * (1 - Math.min(1, Math.max(0, signalStrengthValue / 100)));
  const gaugeStrokeColor = 'var(--theme-left, #38bdf8)';
  const hotStreak = winStreak > 3;

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={panelContainerRef}
        data-testid="dragon-hud"
        data-hud-stage={stage}
        style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
        className="fixed left-0 top-0 z-30 flex items-center select-none"
      >
      <div
        style={{
          transform: `scale(${isDragging ? uiConfig.hudScale * 1.01 : uiConfig.hudScale})`,
          transformOrigin: 'top left',
        }}
        className={`flex items-center transition-transform duration-200 ${
          uiConfig.drawerSide === 'left' ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        {/* MAIN CHAMFERED GLASS PANEL */}
        <div className="relative">
          {uiConfig.showDragonFrame && <DragonFrameSvg />}

          <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel p-[2.5px]">
            <section
              aria-label="AZ X CORE AI control panel"
              className="dragon-chamfer-inner dragon-glass-panel relative w-[262px] overflow-hidden p-2 text-white sm:w-[304px] sm:p-3"
            >
              {/* Brushed Chassis Corner Micro-Rivets */}
              <span aria-hidden="true" className="azx-border-left-strong azx-surface-deep pointer-events-none absolute left-3 top-2.5 h-1.5 w-1.5 rounded-full border shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="azx-border-left-strong azx-surface-deep pointer-events-none absolute right-3 top-2.5 h-1.5 w-1.5 rounded-full border shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="azx-border-left-strong azx-surface-deep pointer-events-none absolute bottom-2.5 left-3 h-1.5 w-1.5 rounded-full border shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="azx-border-left-strong azx-surface-deep pointer-events-none absolute bottom-2.5 right-3 h-1.5 w-1.5 rounded-full border shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />

              {/* Subtle Scanline */}
              {uiConfig.showScanline && (
                <div className="scan-sweep-line azx-scanline pointer-events-none absolute left-0 right-0 top-0 z-10 h-0.5" />
              )}

              {/* Top Drag Handle & Brand Header */}
              <div
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                className="flex touch-none cursor-grab items-center justify-center pb-1.5 sm:pb-2 active:cursor-grabbing"
              >
                <div className="dragon-chamfer-sm dragon-brand-plate flex w-full items-center justify-between border border-white/25 px-2.5 py-1 sm:px-3 sm:py-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rotate-45 border"
                    style={{
                      borderColor: 'var(--theme-left-soft)',
                      backgroundColor: 'var(--theme-left)',
                      boxShadow: '0 0 8px var(--theme-left-glow)',
                    }}
                  />
                  <span
                    data-testid="hud-brand-title"
                    className="font-display azx-text-gradient truncate text-[10.5px] font-bold tracking-[0.14em] drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                  >
                    {uiConfig.brandTitle}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rotate-45 border"
                    style={{
                      borderColor: 'var(--theme-gold-soft)',
                      backgroundColor: 'var(--theme-right)',
                      boxShadow: '0 0 8px var(--theme-right-glow)',
                    }}
                  />
                </div>
              </div>

              {/* Period Bar + Live Cycle Countdown Progress Track */}
              <div className="dragon-chamfer-sm dragon-glass-card azx-border-left relative mb-1.5 overflow-hidden border px-2 pt-1 pb-1.5 text-center sm:mb-2 sm:px-2.5 sm:pt-1.5 sm:pb-2">
                <div
                  className="laser-ray-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent, color-mix(in srgb, var(--theme-left-soft) 22%, transparent), transparent)',
                  }}
                />
                <div className="azx-text-left flex items-center justify-between text-[9px] font-semibold tracking-wider opacity-95">
                  <span data-testid="hud-api-source-label">
                    {sourceProvider === 'khelv'
                      ? `KHELV ${interval.toUpperCase()} API`
                      : sourceProvider === 'jaiclub'
                        ? `JAICLUB ${interval.toUpperCase()} API`
                        : sourceProvider === 'dmplay'
                          ? `DMPLAY ${interval.toUpperCase()} API`
                          : liveSource === 'live'
                            ? `LIVE ${interval.toUpperCase()} API`
                            : stage === 'result'
                              ? `NEXT ${interval.toUpperCase()} PERIOD`
                              : `KHELV ${interval.toUpperCase()} PERIOD`}
                  </span>
                  <span
                    data-testid="hud-countdown-timer"
                    className="font-mono-tabular azx-text-accent"
                  >
                    {formatCountdownMmSs(countdown)}
                  </span>
                </div>
                <strong
                  data-testid="hud-period-display"
                  className="font-mono-tabular azx-glow-text mt-0.5 block text-[14px] font-extrabold tracking-wider text-white sm:text-[15px]"
                >
                  {displayPeriod}
                </strong>
                <div
                  className="azx-surface-deep mt-1 h-[2.5px] w-full overflow-hidden rounded-full sm:mt-1.5"
                  aria-hidden="true"
                >
                  <div
                    className={`h-full transition-[width] duration-700 ease-linear ${
                      countdown <= 5 ? 'azx-progress-urgent' : 'azx-progress-fill'
                    }`}
                    style={{ width: `${cycleProgressPct}%` }}
                  />
                </div>
              </div>

              {/* Compact Status Strip when minimized */}
              {isMinimized && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-display azx-text-left text-[9px] font-bold tracking-wider">
                    {stage === 'register'
                      ? 'REGISTER'
                      : stage === 'add_balance'
                        ? `DEPOSIT · ${formattedWallet}`
                        : 'PREDICTION LIVE'}
                  </span>
                </div>
              )}

              {/* Collapsible Stage Body */}
              {!isMinimized && (
                <div className="dragon-chamfer-sm dragon-glass-card azx-border-left relative flex flex-col items-center justify-center overflow-hidden border p-1.5 sm:p-2.5">
                  {/* Unified Top Stage Header Bar */}
                  <div className="azx-divider mb-1.5 flex w-full items-center justify-between gap-1 border-b px-0.5 pb-1 sm:mb-2 sm:pb-1.5">
                    <span className="font-display azx-text-accent whitespace-nowrap text-[9.5px] font-bold tracking-[0.16em]">
                      {stage === 'register'
                        ? 'REGISTRATION'
                        : stage === 'add_balance'
                          ? 'DEPOSIT GATE'
                          : 'PREDICTION'}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {stage === 'register' && (
                        <span className="font-mono-tabular azx-text-left flex items-center gap-1 text-[8px] font-bold tracking-wider">
                          <UserPlus className="azx-text-accent h-2.5 w-2.5" />
                          <span>{vipNoDeposit ? 'VIP LOGIN ACCESS' : 'NEW ACCOUNT'}</span>
                        </span>
                      )}
                      {stage === 'add_balance' && (
                        <span className="font-mono-tabular azx-text-left text-[8.5px] font-bold tracking-wider">
                          ₹500 / ₹1,000
                        </span>
                      )}
                      {stage === 'result' && (
                        <span
                          data-testid="hud-tier-badge"
                          className={`font-mono-tabular rounded border px-1.5 py-0.5 text-[7.5px] font-extrabold tracking-wider ${
                            numberWalletFunded || vipNoDeposit
                              ? 'azx-border-accent-strong azx-text-accent'
                              : 'azx-border-left-strong azx-text-left'
                          }`}
                          style={{
                            backgroundColor:
                              numberWalletFunded || vipNoDeposit
                                ? 'color-mix(in srgb, var(--theme-gold) 15%, transparent)'
                                : 'color-mix(in srgb, var(--theme-left) 15%, transparent)',
                          }}
                        >
                          {vipNoDeposit
                            ? 'VIP · 0–9 FULL'
                            : numberWalletFunded
                              ? '0–9 FULL'
                              : 'BIG / SMALL'}
                        </span>
                      )}
                      {stage === 'result' && walletBalance !== null && (
                        <span
                          data-testid="hud-result-wallet"
                          className="font-mono-tabular flex items-center gap-1 text-[8.5px] font-bold text-emerald-300"
                        >
                          <Wallet className="h-2.5 w-2.5 text-emerald-300" />
                          <span>{formattedWallet}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {stage === 'register' && (
                    <div
                      data-testid="hud-stage-register"
                      className="dragon-interior-console azx-border-left relative flex w-full flex-col items-center overflow-hidden rounded-xl border p-2 sm:p-3"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-10 left-1/2 h-24 w-44 -translate-x-1/2 rounded-full blur-xl"
                        style={{
                          background:
                            'linear-gradient(180deg, color-mix(in srgb, var(--theme-left) 24%, transparent), transparent)',
                        }}
                      />

                      <div className="flex w-full items-center gap-2.5 sm:flex-col sm:gap-0">
                        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center sm:h-[86px] sm:w-[86px]">
                          <div
                            className="reactor-spin-cw absolute -inset-1 rounded-full border border-dashed"
                            style={{ borderColor: 'color-mix(in srgb, var(--theme-left) 80%, transparent)' }}
                          />
                          <div
                            className="reactor-spin-ccw absolute inset-1 rounded-full border-2 border-transparent"
                            style={{
                              borderLeftColor: 'var(--theme-left)',
                              borderRightColor: 'var(--theme-right)',
                            }}
                          />
                          <div
                            className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border"
                            style={{ borderColor: 'color-mix(in srgb, var(--theme-left-soft) 50%, transparent)' }}
                          />

                          <div className="azx-orb-core relative flex h-9 w-9 flex-col items-center justify-center rounded-full border-2 sm:h-16 sm:w-16">
                            <Lock className="h-3.5 w-3.5 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:h-5 sm:w-5" />
                            <span className="font-display azx-text-left mt-0.5 hidden text-[7px] font-bold tracking-[0.18em] sm:block">
                              {vipNoDeposit ? 'VIP' : 'LOCKED'}
                            </span>
                          </div>
                        </div>

                        <div className="sm:azx-surface-well min-w-0 flex-1 text-left sm:mt-3 sm:w-full sm:rounded-xl sm:border sm:px-3 sm:py-2.5 sm:text-center">
                          <p className="font-display azx-text-gradient truncate text-[11px] font-bold tracking-[0.12em] sm:text-[12px] sm:tracking-[0.14em]">
                            {vipNoDeposit ? 'VIP OWNER PORTAL' : 'REGISTER ACCOUNT'}
                          </p>
                          <p className="azx-text-left mt-0.5 text-[9px] leading-snug opacity-85 sm:mt-1 sm:text-[9.5px]">
                            {vipNoDeposit
                              ? 'Owner VIP verified. Log in or register on KhelV for full 0–9 predictions.'
                              : 'Register on KhelV to automatically open the deposit panel.'}
                          </p>
                        </div>
                      </div>

                      {vipNoDeposit && onActionLogin ? (
                        <div className="mt-2 grid w-full grid-cols-2 gap-1.5 sm:mt-2.5">
                          <button
                            type="button"
                            data-testid="hud-stage-login-btn"
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                setIsMinimized(true);
                              }
                              onActionLogin();
                            }}
                            className="azx-btn-accent flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-extrabold tracking-wider whitespace-nowrap text-slate-950 transition hover:brightness-110 active:scale-95 sm:py-2.5"
                          >
                            <LogIn className="h-3.5 w-3.5 shrink-0" />
                            <span>LOGIN</span>
                          </button>
                          <button
                            type="button"
                            data-testid="hud-stage-register-btn"
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                setIsMinimized(true);
                              }
                              onActionRegister();
                            }}
                            className="azx-btn-left flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-extrabold tracking-wider whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 sm:py-2.5"
                          >
                            <UserPlus className="h-3.5 w-3.5 shrink-0" />
                            <span>REGISTER</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid="hud-stage-register-btn"
                          onClick={() => {
                            if (typeof window !== 'undefined' && window.innerWidth < 768) {
                              setIsMinimized(true);
                            }
                            onActionRegister();
                          }}
                          className="azx-btn-primary mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[10.5px] font-extrabold tracking-[0.12em] whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 sm:mt-2.5 sm:py-2.5 sm:text-[11px]"
                        >
                          <UserPlus className="h-3.5 w-3.5 shrink-0" />
                          <span>REGISTER NOW</span>
                        </button>
                      )}
                    </div>
                  )}

                  {stage === 'add_balance' && (
                    <div
                      data-testid="hud-stage-deposit"
                      className="dragon-interior-console azx-border-left relative flex w-full flex-col items-center overflow-hidden rounded-xl border p-2.5 sm:p-3"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-10 left-1/2 h-24 w-44 -translate-x-1/2 rounded-full blur-xl"
                        style={{
                          background:
                            'linear-gradient(180deg, color-mix(in srgb, var(--theme-left) 24%, transparent), color-mix(in srgb, var(--theme-right) 14%, transparent), transparent)',
                        }}
                      />

                      {/* Themed Vault Emblem */}
                      <button
                        type="button"
                        onClick={onCheckWallet}
                        className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full transition hover:scale-105 active:scale-95 sm:h-[84px] sm:w-[84px]"
                        aria-label="Verify deposit balance"
                      >
                        <div
                          className="reactor-spin-cw absolute -inset-1 rounded-full border border-dashed"
                          style={{ borderColor: 'color-mix(in srgb, var(--theme-gold) 85%, transparent)' }}
                        />
                        <div
                          className="reactor-spin-ccw absolute inset-1 rounded-full border-2 border-transparent"
                          style={{
                            borderLeftColor: 'var(--theme-left)',
                            borderRightColor: 'var(--theme-right)',
                          }}
                        />
                        <div
                          className="sub-orbit-c pointer-events-none absolute -inset-0.5 rounded-full border"
                          style={{ borderColor: 'color-mix(in srgb, var(--theme-left) 55%, transparent)' }}
                        />

                        <div className="azx-orb-vault relative flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 px-1.5 sm:h-16 sm:w-16">
                          <span className="font-mono-tabular text-[12.5px] font-extrabold tracking-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                            ₹500
                          </span>
                          <span className="font-display azx-text-accent text-[7px] font-bold tracking-[0.14em]">
                            {walletCheckStatus === 'checking' ? 'SYNCING' : 'VERIFY'}
                          </span>
                        </div>
                      </button>

                      {/* Deposit Meter Console */}
                      <div className="azx-surface-well mt-2.5 w-full rounded-xl border p-2.5">
                        <div className="azx-text-left flex items-center justify-between text-[8.5px] font-bold tracking-[0.14em] opacity-95">
                          <span>DEPOSITED</span>
                          <span className="font-mono-tabular azx-text-accent">
                            UNLOCK ₹500
                          </span>
                        </div>

                        <div
                          data-testid="hud-wallet-balance"
                          className="font-mono-tabular azx-glow-text mt-0.5 text-center text-[21px] font-extrabold tracking-wide text-white"
                        >
                          {formattedWallet}
                        </div>

                        <div className="azx-border-left azx-surface-deep mt-1.5 h-2 w-full overflow-hidden rounded-full border">
                          <div
                            className={`h-full transition-[width] duration-300 ${
                              walletFunded
                                ? 'bg-gradient-to-r from-emerald-400 to-emerald-300'
                                : 'azx-progress-fill'
                            }`}
                            style={{ width: `${walletProgressPct}%` }}
                          />
                        </div>

                        <div
                          data-testid="hud-wallet-remaining"
                          className={`mt-1.5 text-center text-[9px] font-semibold ${
                            walletFunded ? 'text-emerald-300' : 'azx-text-left opacity-90'
                          }`}
                        >
                          {walletCheckStatus === 'checking'
                            ? 'Checking live deposit balance…'
                            : walletFunded
                              ? '₹500 Verified · Opening Predictions…'
                              : `Deposit ₹${remainingDeposit500.toLocaleString('en-IN')} to unlock Big / Small`}
                        </div>

                        {/* Two-Tier Unlock Milestones */}
                        <div
                          data-testid="deposit-tier-milestones"
                          className="mt-2 grid grid-cols-2 gap-1.5"
                        >
                          <div className="azx-border-left azx-surface-deep rounded-lg border px-2 py-1 text-center">
                            <div className="font-mono-tabular azx-text-left text-[9px] font-extrabold">
                              ₹500
                            </div>
                            <div className="text-[7.5px] font-bold tracking-wider text-white/90">
                              BIG / SMALL
                            </div>
                          </div>
                          <div className="azx-border-accent azx-surface-deep rounded-lg border px-2 py-1 text-center">
                            <div className="font-mono-tabular azx-text-accent text-[9px] font-extrabold">
                              ₹1,000
                            </div>
                            <div className="azx-text-accent text-[7.5px] font-bold tracking-wider opacity-90">
                              NUMBERS 0–9
                            </div>
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="hud-open-deposit-btn"
                            onClick={onActionDeposit}
                            className="azx-btn-primary flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[9.5px] font-extrabold tracking-wide whitespace-nowrap text-white transition hover:brightness-110 active:scale-95"
                          >
                            <CreditCard className="h-3 w-3 shrink-0" />
                            <span>Deposit Now</span>
                          </button>
                          <button
                            type="button"
                            data-testid="hud-check-wallet-btn"
                            onClick={onCheckWallet}
                            className="dragon-btn-tactile azx-btn-secondary flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[9.5px] font-bold whitespace-nowrap transition active:scale-95"
                          >
                            <RefreshCw className={`h-3 w-3 shrink-0 ${walletCheckStatus === 'checking' ? 'animate-spin' : ''}`} />
                            <span>{walletCheckStatus === 'checking' ? 'Checking…' : 'Verify Now'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {stage === 'result' && (
                    <div className="flex w-full flex-col items-stretch gap-2">
                      {/* WinGo 1 Min Live Header & Real-Time Win Streak Tracker */}
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span
                          data-testid="hud-wingo-1m-badge"
                          className="font-mono-tabular azx-border-left azx-surface-deep azx-text-left flex items-center gap-1 rounded-md border px-2 py-1 text-[9px] font-bold tracking-wider"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: 'var(--theme-left)' }}
                          />
                          <span>WINGO 1 MIN</span>
                        </span>
                        <div
                          data-testid="hud-win-streak"
                          data-streak={winStreak}
                          data-hot-streak={hotStreak ? 'true' : 'false'}
                          className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2 py-1 text-[9px] font-extrabold tracking-wider transition-all ${
                            hotStreak
                              ? 'win-streak-glow azx-border-accent-strong azx-text-accent'
                              : 'azx-border-left azx-surface-deep azx-text-left'
                          }`}
                          style={
                            hotStreak
                              ? {
                                  background:
                                    'linear-gradient(90deg, color-mix(in srgb, var(--theme-gold) 28%, transparent), color-mix(in srgb, var(--theme-left) 24%, transparent), color-mix(in srgb, var(--theme-right) 28%, transparent))',
                                }
                              : undefined
                          }
                        >
                          <Flame
                            className={`h-3 w-3 shrink-0 ${
                              hotStreak ? 'azx-text-accent-strong' : 'azx-text-left-strong'
                            }`}
                          />
                          <span>STREAK · {winStreak}</span>
                          {hotStreak && (
                            <span
                              className="azx-text-accent rounded px-1 text-[7.5px] font-black"
                              style={{ backgroundColor: 'color-mix(in srgb, var(--theme-gold) 25%, transparent)' }}
                            >
                              HOT
                            </span>
                          )}
                        </div>
                      </div>

                      {/* WinGo 1M Prediction Console (revealed exclusively on GEN click with framer-motion entrance) */}
                      <div className="dragon-chamfer-sm dragon-metal-bezel p-[1.5px]">
                        <div
                          data-testid="prediction-result-card"
                          data-signal-pulse={signalPulseKey}
                          className={`dragon-chamfer-sm dragon-prediction-armor flex w-full flex-col gap-2.5 overflow-hidden p-2.5 transition-colors ${
                            hasGeneratedPrediction && prediction && signalPulseKey > 0
                              ? 'signal-result-pulse'
                              : ''
                          }`}
                        >
                          <AnimatePresence mode="wait">
                            {hasGeneratedPrediction && prediction ? (
                              <motion.div
                                key={`pred-${prediction.nextIssue}-${signalPulseKey}`}
                                initial={{ opacity: 0, y: 12, scale: 0.95 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                                transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                                className="flex w-full flex-col gap-2.5"
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center">
                                    <div
                                      className="reactor-spin-cw pointer-events-none absolute -inset-0.5 rounded-full border-[1.5px] border-dashed"
                                      style={{ borderColor: 'color-mix(in srgb, var(--theme-left) 75%, transparent)' }}
                                    />
                                    <div
                                      className="reactor-spin-ccw pointer-events-none absolute inset-1.5 rounded-full border-[1.5px] border-transparent"
                                      style={{
                                        borderLeftColor: 'var(--theme-left)',
                                        borderRightColor: 'var(--theme-right)',
                                      }}
                                    />
                                    <div
                                      className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border"
                                      style={{ borderColor: 'color-mix(in srgb, var(--theme-left-soft) 45%, transparent)' }}
                                    />

                                    <svg
                                      viewBox="0 0 72 72"
                                      className="pointer-events-none absolute inset-1 h-[76px] w-[76px] -rotate-90"
                                      aria-hidden="true"
                                    >
                                      <circle
                                        cx="36"
                                        cy="36"
                                        r={gaugeRadius}
                                        fill="none"
                                        style={{ stroke: 'var(--theme-left)', strokeOpacity: 0.18 }}
                                        strokeWidth="2.5"
                                      />
                                      <circle
                                        cx="36"
                                        cy="36"
                                        r={gaugeRadius}
                                        fill="none"
                                        stroke={gaugeStrokeColor}
                                        strokeWidth="2.8"
                                        strokeLinecap="round"
                                        strokeDasharray={gaugeCircumference}
                                        strokeDashoffset={gaugeDashOffset}
                                        className="transition-[stroke-dashoffset] duration-500 ease-out"
                                      />
                                    </svg>

                                    {signalPulseKey > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="signal-orb-halo azx-border-left-strong pointer-events-none absolute inset-1 rounded-full border-2"
                                      />
                                    )}

                                    {numberWalletFunded && prediction.predictedDigit >= 0 ? (
                                      <div
                                        data-testid="predicted-digit"
                                        data-digit={String(prediction.predictedDigit)}
                                        aria-label={`Predicted digit ${prediction.predictedDigit}`}
                                        className="orb-breath azx-border-left-strong azx-surface-deep relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 p-0.5"
                                        style={{ boxShadow: '0 0 26px var(--theme-left-glow)' }}
                                      >
                                        {ballImgError ? (
                                          <span className="font-display azx-text-accent text-2xl font-black drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                                            {prediction.predictedDigit}
                                          </span>
                                        ) : (
                                          <motion.img
                                            key={`ball-${prediction.predictedDigit}-${signalPulseKey}`}
                                            src={getWinGoBallImage(prediction.predictedDigit)}
                                            alt={`WinGo ball ${prediction.predictedDigit}`}
                                            referrerPolicy="no-referrer"
                                            decoding="async"
                                            onError={() => setBallImgError(true)}
                                            initial={{ scale: 0.65, opacity: 0, rotate: -14 }}
                                            animate={{ scale: 1, opacity: 1, rotate: 0 }}
                                            transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                            className="h-full w-full rounded-full object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]"
                                          />
                                        )}
                                        <span className="sr-only">{prediction.predictedDigit}</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        data-testid="locked-number-orb"
                                        onClick={onActionDeposit}
                                        title="Deposit ₹1,000 to unlock exact 0–9 number predictions"
                                        aria-label="Number locked. Deposit 1000 rupees to unlock 0 to 9 predictions"
                                        className="orb-breath azx-orb-vault azx-text-accent relative flex h-[60px] w-[60px] flex-col items-center justify-center rounded-full border-2 transition hover:scale-105 active:scale-95"
                                      >
                                        <Lock className="azx-text-accent h-4 w-4 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
                                        <span className="font-mono-tabular mt-0.5 text-[8.5px] font-extrabold tracking-tight text-white">
                                          ₹1,000
                                        </span>
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex min-w-0 flex-1 flex-col items-end text-right">
                                    <span className="azx-text-accent text-[9.5px] font-bold tracking-[0.14em]">
                                      LIVE PREDICTION
                                    </span>

                                    <motion.div
                                      key={`size-${prediction.predictedSize}-${signalPulseKey}`}
                                      data-testid="predicted-size"
                                      initial={{ opacity: 0, x: 10 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ duration: 0.28, delay: 0.05 }}
                                      className="font-display azx-glow-text text-[26px] font-bold leading-tight tracking-wider text-white"
                                    >
                                      {prediction.predictedSize}
                                    </motion.div>

                                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold">
                                      <span className="font-mono-tabular azx-text-left">
                                        {prediction.signalStrength}% SIGNAL
                                      </span>
                                      <span className="opacity-45" aria-hidden="true">·</span>
                                      <span className="font-mono-tabular azx-text-accent">
                                        1M
                                      </span>
                                    </div>

                                    {uiConfig.showAltDigit &&
                                      numberWalletFunded &&
                                      prediction.predictedDigit >= 0 &&
                                      prediction.secondaryDigit >= 0 && (
                                        <div
                                          data-testid="hud-backup-digits"
                                          className="font-mono-tabular azx-text-left mt-0.5 flex items-center gap-1 text-[8px] font-bold"
                                        >
                                          <span className="opacity-75">ALT</span>
                                          <span className="text-white">{prediction.secondaryDigit}</span>
                                        </div>
                                      )}
                                  </div>
                                </div>

                                {!numberWalletFunded ? (
                                  <div
                                    data-testid="number-tier-lock-bar"
                                    className="azx-border-accent azx-surface-deep flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-[8.5px]"
                                  >
                                    <span className="azx-text-accent flex min-w-0 items-center gap-1 truncate font-bold tracking-wide">
                                      <Lock className="azx-text-accent-strong h-3 w-3 shrink-0" />
                                      <span className="truncate">
                                        0–9 LOCKED · NEED ₹{remainingDeposit1000.toLocaleString('en-IN')}
                                      </span>
                                    </span>
                                    <button
                                      type="button"
                                      data-testid="unlock-numbers-btn"
                                      onClick={onActionDeposit}
                                      className="azx-btn-accent shrink-0 rounded border px-2 py-0.5 text-[8px] font-extrabold tracking-wider whitespace-nowrap text-slate-950 transition hover:brightness-110 active:scale-95"
                                    >
                                      Unlock 0–9
                                    </button>
                                  </div>
                                ) : (
                                  <div className="font-mono-tabular azx-divider azx-text-left flex items-center justify-between border-t pt-1.5 text-[8.5px] font-medium">
                                    <span className={liveSource === 'live' ? 'text-emerald-300' : ''}>
                                      {sourceProvider === 'khelv'
                                        ? 'KHELV 1M SYNC'
                                        : sourceProvider === 'jaiclub'
                                          ? 'JAICLUB 1M SYNC'
                                          : sourceProvider === 'dmplay'
                                            ? 'DMPLAY 1M SYNC'
                                            : liveSource === 'live'
                                              ? 'LIVE 1M SYNC'
                                              : '1M SYNC'}
                                    </span>
                                    <span className="opacity-45" aria-hidden="true">·</span>
                                    <span className="azx-text-accent">
                                      {vipNoDeposit ? 'VIP · PERMANENT' : 'FULL 0–9 ACTIVE'}
                                    </span>
                                  </div>
                                )}
                              </motion.div>
                            ) : (
                              <motion.div
                                key="standby-gen"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.2 }}
                                className="flex w-full flex-col gap-2.5"
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center">
                                    <div
                                      className="reactor-spin-cw pointer-events-none absolute -inset-0.5 rounded-full border-[1.5px] border-dashed"
                                      style={{ borderColor: 'color-mix(in srgb, var(--theme-left) 75%, transparent)' }}
                                    />
                                    <div
                                      className="reactor-spin-ccw pointer-events-none absolute inset-1.5 rounded-full border-[1.5px] border-transparent"
                                      style={{
                                        borderLeftColor: 'var(--theme-left)',
                                        borderRightColor: 'var(--theme-right)',
                                      }}
                                    />
                                    <div
                                      className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border"
                                      style={{ borderColor: 'color-mix(in srgb, var(--theme-left-soft) 45%, transparent)' }}
                                    />

                                    <svg
                                      viewBox="0 0 72 72"
                                      className="pointer-events-none absolute inset-1 h-[76px] w-[76px] -rotate-90"
                                      aria-hidden="true"
                                    >
                                      <circle
                                        cx="36"
                                        cy="36"
                                        r={gaugeRadius}
                                        fill="none"
                                        style={{ stroke: 'var(--theme-left)', strokeOpacity: 0.18 }}
                                        strokeWidth="2.5"
                                      />
                                    </svg>

                                    <div
                                      data-testid="predicted-digit"
                                      data-digit=""
                                      aria-label="No prediction generated"
                                      className="orb-breath azx-orb-core relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2"
                                    >
                                      <Zap
                                        className={`h-5 w-5 text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.9)] ${
                                          isFetching ? 'animate-spin' : ''
                                        }`}
                                      />
                                    </div>
                                  </div>

                                  <div className="flex min-w-0 flex-1 flex-col items-end text-right">
                                    <span className="azx-text-accent text-[9.5px] font-bold tracking-[0.14em]">
                                      {isFetching ? 'SYNCING SERVER…' : 'READY · CLICK GEN'}
                                    </span>

                                    <div
                                      data-testid="predicted-size"
                                      className="font-display azx-glow-text mt-0.5 text-[16px] font-bold leading-tight tracking-[0.1em] whitespace-nowrap text-white"
                                    >
                                      {isFetching ? 'COMPUTING' : 'TAP GEN'}
                                    </div>

                                    <button
                                      type="button"
                                      data-testid="inline-gen-btn"
                                      onClick={onActionRefreshPrediction}
                                      disabled={isFetching}
                                      className="azx-btn-primary mt-1.5 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[9.5px] font-bold tracking-wider whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 disabled:opacity-60"
                                    >
                                      <Zap className="h-3 w-3 shrink-0" />
                                      <span>{isFetching ? 'GEN…' : 'CLICK GEN'}</span>
                                    </button>
                                  </div>
                                </div>

                                <div className="font-mono-tabular azx-divider azx-text-left flex items-center justify-between border-t pt-1.5 text-[8.5px] font-medium">
                                  <span className={liveSource === 'live' ? 'text-emerald-300' : ''}>
                                    {sourceProvider === 'khelv'
                                      ? 'KHELV 1M SYNC'
                                      : sourceProvider === 'jaiclub'
                                        ? 'JAICLUB 1M SYNC'
                                        : sourceProvider === 'dmplay'
                                          ? 'DMPLAY 1M SYNC'
                                          : liveSource === 'live'
                                            ? 'LIVE 1M SYNC'
                                            : '1M SYNC'}
                                  </span>
                                  {!numberWalletFunded ? (
                                    <button
                                      type="button"
                                      onClick={onActionDeposit}
                                      className="font-mono-tabular azx-text-accent font-bold underline underline-offset-2 hover:text-white"
                                    >
                                      0–9 @ ₹1,000
                                    </button>
                                  ) : (
                                    <span>PRESS GEN TO SHOW</span>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* Dynamic CSS Live WinGo 1M Signal Wave */}
                      {hasGeneratedPrediction && prediction ? (
                        <SignalWaveVisualizer
                          interval={interval}
                          countdown={countdown}
                          signalStrength={prediction.signalStrength}
                          harmonics={prediction.waveHarmonics}
                          recentVerifiedDraws={prediction.recentVerifiedDraws}
                        />
                      ) : (
                        <div
                          data-testid="standby-signal-strip"
                          style={{ '--wave-speed-a': '5.0s' } as React.CSSProperties}
                          className="dragon-glass-card azx-border-left relative w-full overflow-hidden rounded-xl border px-2.5 py-2"
                        >
                          <svg
                            viewBox="0 0 400 32"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                            className="css-wave-ribbon-a pointer-events-none absolute bottom-0 left-0 h-6 w-[200%] opacity-50"
                          >
                            <path
                              d="M0,18 C50,8 100,28 150,18 C200,8 250,28 300,18 C350,8 375,23 400,18 L400,32 L0,32 Z"
                              style={{ fill: 'var(--theme-left-deep)', fillOpacity: 0.36 }}
                            />
                            <path
                              d="M0,18 C50,8 100,28 150,18 C200,8 250,28 300,18 C350,8 375,23 400,18"
                              fill="none"
                              style={{ stroke: 'var(--theme-left)' }}
                              strokeWidth="1.15"
                              strokeOpacity="0.7"
                            />
                          </svg>
                          <div className="relative z-10 mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider">
                            <span className="azx-text-left flex items-center gap-1.5 opacity-90">
                              <span>Live WinGo Signal</span>
                              <span className="opacity-45" aria-hidden="true">·</span>
                              <span className="font-mono-tabular azx-text-accent text-[9px] font-bold">
                                1M
                              </span>
                            </span>
                            <span className="font-mono-tabular azx-text-left-strong text-[9.5px] font-bold">
                              {isFetching ? 'SYNC' : 'STANDBY'}
                            </span>
                          </div>
                          <div
                            className="relative z-10 flex h-6 w-full items-end justify-between gap-[2.5px]"
                            aria-hidden="true"
                          >
                            {[24, 30, 38, 46, 54, 60, 56, 48, 40, 36, 36, 40, 48, 56, 60, 54, 46, 38, 30, 24, 22, 20].map(
                              (pct, idx) => (
                                <span
                                  key={idx}
                                  style={{ height: `${pct}%` }}
                                  className="azx-wave-bar flex-1 rounded-t-full opacity-75"
                                />
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* DUAL PLASMA CONDUIT STICKS BRIDGE */}
        {uiConfig.showPlasmaBridge ? (
          <div className="z-10 flex h-36 w-3.5 flex-col justify-between py-4 sm:w-4.5" aria-hidden="true">
            <div
              className="plasma-flow-strip azx-border-left-strong h-3 w-full rounded-sm border"
              style={{ boxShadow: '0 0 12px var(--theme-left-glow)' }}
            />
            <div
              className="plasma-flow-strip azx-border-right h-3 w-full rounded-sm border"
              style={{ boxShadow: '0 0 12px var(--theme-right-glow)' }}
            />
          </div>
        ) : (
          <div className="w-1.5" aria-hidden="true" />
        )}

        {/* SIDE ATTACHED VERTICAL CONTROL DRAWER */}
        <div
          data-testid="dragon-drawer-bezel"
          className="dragon-dock-outer dragon-border-glow dragon-metal-bezel relative z-20 p-[2.5px]"
        >
          <div
            data-testid="dragon-drawer-inner"
            className="dragon-dock-inner dragon-glass-dock relative flex flex-col items-center justify-center gap-2 px-1.5 py-2 sm:gap-2.5 sm:px-2 sm:py-2.5"
          >
            {/* Dynamic Split Side Rails */}
            <span
              aria-hidden="true"
              className="azx-drawer-rail-left pointer-events-none absolute bottom-3 left-[2px] top-3 w-[2px] rounded-full"
            />
            <span
              aria-hidden="true"
              className="azx-drawer-rail-right pointer-events-none absolute bottom-3 right-[2px] top-3 w-[2px] rounded-full"
            />

            {/* Featured AZ X CORE AI Split-Ring Logo Drawer Button */}
            {uiConfig.showDrawerLogo && !logoImgError && (
              <button
                type="button"
                data-testid="drawer-logo-btn"
                onClick={() => setIsMinimized((m) => !m)}
                aria-label={isMinimized ? 'Expand AZ X CORE AI drawer' : 'Collapse AZ X CORE AI drawer'}
                title={isMinimized ? 'Expand panel' : 'Minimize panel'}
                className="azx-split-ring group relative flex h-12 w-12 items-center justify-center rounded-full p-[2px] transition duration-200 hover:scale-105 active:scale-95 sm:h-14 sm:w-14"
              >
                <span className="azx-surface-deep relative flex h-full w-full overflow-hidden rounded-full">
                  <img
                    src={BRAND_LOGO_URL}
                    alt="AZ X CORE AI logo"
                    draggable={false}
                    onError={() => setLogoImgError(true)}
                    className="h-full w-full rounded-full object-cover transition duration-300 group-hover:scale-105"
                  />
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsMinimized((m) => !m)}
              aria-label={isMinimized ? 'Expand panel' : 'Minimize panel'}
              className="dragon-btn-tactile azx-btn-dock-mini azx-border-left-strong flex h-7 w-9 items-center justify-center rounded-md border text-sm font-bold text-white transition hover:brightness-125 active:scale-90 sm:h-8 sm:w-10"
            >
              {isMinimized ? '+' : '−'}
            </button>

            {stage === 'register' && vipNoDeposit && onActionLogin && (
              <button
                type="button"
                data-testid="dock-login-btn"
                onClick={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setIsMinimized(true);
                  }
                  onActionLogin();
                }}
                aria-label="Open VIP Login"
                className="azx-btn-accent flex h-12 w-[54px] flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[7.5px] font-extrabold tracking-normal whitespace-nowrap text-slate-950 transition hover:brightness-110 active:scale-95 sm:h-14 sm:w-[62px] sm:px-1.5 sm:text-[8px]"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>LOGIN</span>
              </button>
            )}

            {stage === 'register' && (
              <button
                type="button"
                data-testid="dock-register-btn"
                onClick={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setIsMinimized(true);
                  }
                  onActionRegister();
                }}
                aria-label="Open Registration"
                className="azx-btn-dock flex h-13 w-[54px] flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[7.5px] font-extrabold tracking-normal whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 sm:h-14 sm:w-[62px] sm:px-1.5 sm:text-[8px]"
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                <span>REGISTER</span>
              </button>
            )}

            {stage === 'add_balance' && (
              <button
                type="button"
                data-testid="dock-deposit-btn"
                onClick={onActionDeposit}
                aria-label="Open Deposit"
                className="azx-btn-dock flex h-13 w-[54px] flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[7.5px] font-extrabold leading-tight tracking-normal whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 sm:h-14 sm:w-[62px] sm:px-1.5 sm:text-[8px]"
              >
                <CreditCard className="azx-text-accent h-3.5 w-3.5 shrink-0" />
                <span>DEPOSIT</span>
              </button>
            )}

            {stage === 'result' && (
              <button
                type="button"
                data-testid="dock-gen-btn"
                onClick={onActionRefreshPrediction}
                disabled={isFetching}
                aria-label="Generate live prediction"
                className="azx-btn-dock flex h-13 w-[54px] flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[8.5px] font-extrabold tracking-wider whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 disabled:opacity-60 sm:h-14 sm:w-[62px] sm:text-[9px]"
              >
                <Zap className={`azx-text-accent h-4 w-4 shrink-0 ${isFetching ? 'animate-spin' : ''}`} />
                <span>GEN</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsClosed(true)}
              aria-label="Close panel"
              className="dragon-btn-tactile azx-btn-dock-mini azx-border-right flex h-7 w-9 items-center justify-center rounded-md border text-sm font-bold text-white transition hover:brightness-125 active:scale-90 sm:h-8 sm:w-10"
            >
              ×
            </button>
          </div>
        </div>
      </div>
    </div>
    </MotionConfig>
  );
};
