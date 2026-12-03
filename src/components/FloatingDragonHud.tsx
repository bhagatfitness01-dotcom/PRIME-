import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  CreditCard,
  Crown,
  Flame,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wallet,
  Zap,
} from 'lucide-react';
import { DragonFrameSvg } from './DragonFrameSvg';
import { SignalWaveVisualizer } from './SignalWaveVisualizer';
import {
  MIN_LIVE_WALLET_UNLOCK,
  computeRemainingDeposit,
  formatCountdownMmSs,
  formatDisplayPeriod,
  formatWalletInr,
  hasFundedLiveWallet,
  type HudStage,
} from '../utils/hudState';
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
  signalPulseKey?: number;
  winStreak?: number;
  winStreakTotalWins?: number;
  winStreakLastOutcome?: 'WIN' | 'LOSS' | null;
  accountId?: string;
  activationTimerText?: string;
  vipNoDeposit?: boolean;
  stealthHidden?: boolean;
  panelContainerRef: React.RefObject<HTMLDivElement | null>;
  onActionLogin?: () => void;
  onActionRegister: () => void;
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
  signalPulseKey = 0,
  winStreak = 0,
  activationTimerText = '00:00:00',
  vipNoDeposit = false,
  stealthHidden = false,
  panelContainerRef,
  onActionLogin,
  onActionRegister,
  onActionDeposit,
  onCheckWallet,
  onActionRefreshPrediction,
  onToggleStealthHide,
}) => {
  const [isClosed, setIsClosed] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const prevStageRef = useRef<HudStage>(stage);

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
        y: 8,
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
    if (typeof window === 'undefined') return { x: 24, y: 24 };
    return {
      x: Math.max(12, window.innerWidth - 96),
      y: Math.max(12, window.innerHeight - 106),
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
        className={`fixed left-0 top-0 z-40 flex h-20 w-20 touch-none select-none will-change-transform flex-col items-center justify-center rounded-2xl border-2 border-sky-300/90 bg-[radial-gradient(circle_at_35%_25%,#e0f2fe_0%,#38bdf8_26%,#1d4ed8_66%,#040b24_100%)] text-white shadow-[0_0_28px_rgba(56,189,248,0.75)] ${
          isOrbDragging ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
        }`}
      >
        <span
          className={`pointer-events-none flex flex-col items-center ${
            isOrbDragging ? '' : 'fab-float'
          }`}
        >
          <ShieldCheck className="h-6 w-6 text-amber-200 drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]" />
          <span className="font-display mt-1 text-[9px] font-bold tracking-widest text-sky-100">
            𝐀𝐙 𝐗
          </span>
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
  const remainingDeposit = computeRemainingDeposit(walletBalance);
  const walletProgressPct =
    walletBalance !== null && Number.isFinite(walletBalance)
      ? walletFunded
        ? 100
        : Math.max(4, Math.min(99, Math.round((walletBalance / MIN_LIVE_WALLET_UNLOCK) * 100)))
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
  const gaugeStrokeColor = '#38bdf8';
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
        className={`flex items-center transition-transform duration-200 ${isDragging ? 'scale-[1.01]' : ''}`}
      >
        {/* LEFT/MAIN ROYAL SAPPHIRE CHAMFERED GLASS PANEL */}
        <div className="relative">
          <DragonFrameSvg />

          <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel p-[2.5px]">
            <section
              aria-label="AZ X CORE AI control panel"
              className="dragon-chamfer-inner dragon-glass-panel relative w-[262px] overflow-hidden p-2.5 text-white sm:w-[304px] sm:p-3"
            >
              {/* Brushed Platinum Chassis Corner Micro-Rivets */}
              <span aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-1.5 w-1.5 rounded-full border border-sky-200/75 bg-[#061436] shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="pointer-events-none absolute right-3 top-2.5 h-1.5 w-1.5 rounded-full border border-sky-200/75 bg-[#061436] shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-3 h-1.5 w-1.5 rounded-full border border-sky-200/75 bg-[#061436] shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-3 h-1.5 w-1.5 rounded-full border border-sky-200/75 bg-[#061436] shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]" />

              {/* Subtle Ice-Cyan Scanline */}
              <div className="scan-sweep-line pointer-events-none absolute left-0 right-0 top-0 z-10 h-0.5 bg-gradient-to-r from-transparent via-sky-300 to-transparent" />

              {/* Top Drag Handle & Brand Header */}
              <div
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                className="flex touch-none cursor-grab items-center justify-center pb-2 active:cursor-grabbing"
              >
                <div className="dragon-chamfer-sm dragon-brand-plate flex w-full items-center justify-between border border-sky-300/60 px-3 py-1.5">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 border border-amber-200/85 bg-sky-400/90" />
                  <span className="font-display truncate text-[10.5px] font-bold tracking-[0.14em] text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                    𝐀𝐙 𝐗 𝐂𝐎𝐑𝐄 𝐀𝐈
                  </span>
                  <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 border border-amber-200/85 bg-sky-400/90" />
                </div>
              </div>

              {/* Period Bar + Live Cycle Countdown Progress Track */}
              <div className="dragon-chamfer-sm dragon-glass-card relative mb-2 overflow-hidden border border-sky-400/45 px-2.5 pt-1.5 pb-2 text-center">
                <div className="laser-ray-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-sky-200/20 to-transparent" />
                <div className="flex items-center justify-between text-[9px] font-semibold tracking-wider text-sky-200/90">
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
                    className="font-mono-tabular text-amber-200"
                  >
                    {formatCountdownMmSs(countdown)}
                  </span>
                </div>
                <strong
                  data-testid="hud-period-display"
                  className="font-mono-tabular mt-0.5 block text-[15px] font-extrabold tracking-wider text-white drop-shadow-[0_0_12px_rgba(56,189,248,0.75)]"
                >
                  {displayPeriod}
                </strong>
                <div
                  className="mt-1.5 h-[2.5px] w-full overflow-hidden rounded-full bg-slate-950/90"
                  aria-hidden="true"
                >
                  <div
                    className={`h-full transition-[width] duration-700 ease-linear ${
                      countdown <= 5
                        ? 'bg-gradient-to-r from-amber-300 to-sky-400'
                        : 'bg-gradient-to-r from-blue-600 via-sky-400 to-amber-200'
                    }`}
                    style={{ width: `${cycleProgressPct}%` }}
                  />
                </div>
              </div>

              {/* Compact Status Strip when minimized */}
              {isMinimized && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-display text-[9px] font-bold tracking-wider text-sky-200/90">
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
                <div className="dragon-chamfer-sm dragon-glass-card relative flex flex-col items-center justify-center overflow-hidden border border-sky-400/45 p-2.5">
                  {/* Unified Top Stage Header Bar */}
                  <div className="mb-2 flex w-full items-center justify-between gap-1 border-b border-sky-400/25 pb-1.5 px-0.5">
                    <span className="font-display whitespace-nowrap text-[9.5px] font-bold tracking-[0.16em] text-amber-200/95">
                      {stage === 'register'
                        ? 'MEMBER ACCESS'
                        : stage === 'add_balance'
                          ? '₹500 DEPOSIT'
                          : 'PREDICTION'}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {stage === 'register' && (
                        <span className="font-mono-tabular flex items-center gap-1 text-[8px] font-bold tracking-wider text-sky-200/95">
                          {vipNoDeposit ? (
                            <Crown className="h-2.5 w-2.5 text-amber-200" />
                          ) : (
                            <Sparkles className="h-2.5 w-2.5 text-amber-200" />
                          )}
                          <span>{vipNoDeposit ? 'NO DEPOSIT' : 'REGISTER'}</span>
                        </span>
                      )}
                      {stage === 'add_balance' && (
                        <span className="font-mono-tabular text-[8.5px] font-bold tracking-wider text-sky-200">
                          WALLET GATE
                        </span>
                      )}
                      {stage === 'result' && vipNoDeposit && (
                        <span
                          data-testid="activation-timer"
                          title="VIP Permanent Access (No Deposit)"
                          className="font-mono-tabular text-[8.5px] font-bold tracking-wider text-amber-200"
                        >
                          VIP · PERMANENT
                        </span>
                      )}
                      {stage === 'result' && walletBalance !== null && (
                        <span
                          data-testid="hud-result-wallet"
                          className="font-mono-tabular flex items-center gap-1 text-[8.5px] font-bold text-emerald-300"
                        >
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                          <Wallet className="h-2.5 w-2.5 text-emerald-300" />
                          <span>{formattedWallet}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {stage === 'register' && (
                    <div
                      data-testid="hud-stage-register"
                      className="dragon-interior-console relative flex w-full flex-col items-center overflow-hidden rounded-xl border border-sky-300/40 p-2 sm:p-3 shadow-[inset_0_0_28px_rgba(56,189,248,0.14)]"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-10 left-1/2 h-24 w-44 -translate-x-1/2 rounded-full bg-gradient-to-b from-sky-300/20 via-blue-500/12 to-transparent blur-xl"
                      />

                      {/* Luxury Sapphire Chamfered Crest (compact on mobile so KhelV inputs stay visible) */}
                      <div className="flex w-full items-center gap-2.5 sm:flex-col sm:gap-0">
                        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center sm:h-[86px] sm:w-[86px]">
                          <div className="reactor-spin-cw absolute -inset-1 rounded-full border border-dashed border-sky-300/80" />
                          <div className="reactor-spin-ccw absolute inset-1 rounded-full border-2 border-transparent border-l-blue-500 border-r-amber-200" />
                          <div className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border border-sky-300/50" />

                          <div className="relative flex h-9 w-9 flex-col items-center justify-center rounded-full border-2 border-sky-200/95 bg-[radial-gradient(circle_at_30%_25%,#e0f2fe_0%,#38bdf8_28%,#1d4ed8_72%,#03091f_100%)] shadow-[0_0_20px_rgba(56,189,248,0.72)] sm:h-16 sm:w-16 sm:shadow-[0_0_28px_rgba(56,189,248,0.72)]">
                            {vipNoDeposit ? (
                              <Crown className="h-3.5 w-3.5 text-amber-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:h-5 sm:w-5" />
                            ) : (
                              <Lock className="h-3.5 w-3.5 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:h-5 sm:w-5" />
                            )}
                            <span className="font-display mt-0.5 hidden text-[7px] font-bold tracking-[0.18em] text-sky-100 sm:block">
                              {vipNoDeposit ? 'VIP' : 'LOCKED'}
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0 flex-1 text-left sm:mt-3 sm:w-full sm:rounded-xl sm:border sm:border-sky-300/25 sm:bg-gradient-to-b sm:from-[#0b1d44]/95 sm:to-[#040b20]/98 sm:px-3 sm:py-2.5 sm:text-center sm:shadow-[inset_0_1px_0_rgba(186,230,253,0.2)]">
                          <p className="font-display truncate bg-gradient-to-r from-white via-sky-200 to-amber-200 bg-clip-text text-[11px] font-bold tracking-[0.12em] text-transparent sm:text-[12px] sm:tracking-[0.14em]">
                            {vipNoDeposit ? 'VIP LOGIN ACCESS' : 'REGISTER ACCOUNT'}
                          </p>
                          <p className="mt-0.5 text-[9px] leading-snug text-sky-100/80 sm:mt-1 sm:text-[9.5px]">
                            {vipNoDeposit
                              ? 'Login or register on KhelV — no ₹500 deposit required.'
                              : 'Register on KhelV to open the ₹500 deposit panel.'}
                          </p>
                        </div>
                      </div>

                      {vipNoDeposit ? (
                        <div className="mt-2 grid w-full grid-cols-2 gap-1.5 sm:mt-2.5">
                          <button
                            type="button"
                            data-testid="hud-stage-login-btn"
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                setIsMinimized(true);
                              }
                              onActionLogin?.();
                            }}
                            className="dragon-btn-tactile flex items-center justify-center gap-1 rounded-lg border border-amber-200/90 bg-gradient-to-r from-[#1d4ed8] via-[#0284c7] to-[#38bdf8] px-2 py-2 text-[10px] font-extrabold tracking-wider whitespace-nowrap text-white shadow-[0_6px_22px_rgba(56,189,248,0.35)] transition hover:brightness-110 active:scale-95 sm:py-2.5 sm:text-[10.5px]"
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
                            className="dragon-btn-tactile flex items-center justify-center gap-1 rounded-lg border border-sky-200/70 bg-[#081536]/95 px-2 py-2 text-[10px] font-bold tracking-wider whitespace-nowrap text-sky-100 transition hover:border-sky-300 hover:text-white active:scale-95 sm:py-2.5 sm:text-[10.5px]"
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
                          className="dragon-btn-tactile mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-200/90 bg-gradient-to-r from-[#1d4ed8] via-[#0284c7] to-[#38bdf8] px-3 py-2 text-[10.5px] font-extrabold tracking-[0.12em] whitespace-nowrap text-white shadow-[0_6px_22px_rgba(56,189,248,0.35)] transition hover:brightness-110 active:scale-95 sm:mt-2.5 sm:py-2.5 sm:text-[11px]"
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
                      className="dragon-interior-console relative flex w-full flex-col items-center overflow-hidden rounded-xl border border-sky-300/40 p-3 shadow-[inset_0_0_28px_rgba(56,189,248,0.14)]"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-10 left-1/2 h-24 w-44 -translate-x-1/2 rounded-full bg-gradient-to-b from-sky-300/20 via-amber-300/12 to-transparent blur-xl"
                      />

                      {/* Luxury ₹500 Sapphire & Gold Vault Emblem */}
                      <button
                        type="button"
                        onClick={onCheckWallet}
                        className="relative flex h-[86px] w-[86px] items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
                        aria-label="Verify 500 rupee deposit"
                      >
                        <div className="reactor-spin-cw absolute -inset-1 rounded-full border border-dashed border-amber-200/85" />
                        <div className="reactor-spin-ccw absolute inset-1 rounded-full border-2 border-transparent border-l-sky-400 border-r-amber-200" />
                        <div className="sub-orbit-c pointer-events-none absolute -inset-0.5 rounded-full border border-sky-400/55" />

                        <div className="relative flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-amber-200 bg-[radial-gradient(circle_at_30%_25%,#fef3c7_0%,#38bdf8_30%,#1e40af_74%,#03091f_100%)] px-1.5 shadow-[0_0_28px_rgba(56,189,248,0.68)]">
                          <span className="font-mono-tabular text-[13px] font-extrabold tracking-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                            ₹500
                          </span>
                          <span className="font-display text-[7px] font-bold tracking-[0.14em] text-amber-100">
                            {walletCheckStatus === 'checking' ? 'SYNCING' : 'VERIFY'}
                          </span>
                        </div>
                      </button>

                      {/* Premium Deposit Meter Console */}
                      <div className="mt-2.5 w-full rounded-xl border border-sky-300/30 bg-gradient-to-b from-[#0b1d44]/95 to-[#040b20]/98 p-2.5 shadow-[inset_0_1px_0_rgba(186,230,253,0.2)]">
                        <div className="flex items-center justify-between text-[8.5px] font-bold tracking-[0.14em] text-sky-200/90">
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" />
                            <span>DEPOSITED</span>
                          </span>
                          <span className="font-mono-tabular text-amber-200">
                            TARGET ₹500.00
                          </span>
                        </div>

                        <div
                          data-testid="hud-wallet-balance"
                          className="font-mono-tabular mt-1 text-center text-[22px] font-extrabold tracking-wide text-white drop-shadow-[0_0_14px_rgba(56,189,248,0.55)]"
                        >
                          {formattedWallet}
                        </div>

                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full border border-sky-400/25 bg-[#03091d]">
                          <div
                            className={`h-full transition-[width] duration-300 ${
                              walletFunded
                                ? 'bg-gradient-to-r from-sky-300 via-emerald-400 to-emerald-300'
                                : 'bg-gradient-to-r from-blue-600 via-sky-400 to-amber-200'
                            }`}
                            style={{ width: `${walletProgressPct}%` }}
                          />
                        </div>

                        <div
                          data-testid="hud-wallet-remaining"
                          className={`mt-1.5 text-center text-[9px] font-semibold ${
                            walletFunded
                              ? 'text-emerald-300'
                              : 'text-sky-100/85'
                          }`}
                        >
                          {walletCheckStatus === 'checking'
                            ? 'Checking ₹500 deposit status…'
                            : walletFunded
                              ? '₹500 Verified · Opening Predictions…'
                              : `Deposit ₹${remainingDeposit.toLocaleString('en-IN')} to open predictions`}
                        </div>

                        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="hud-open-deposit-btn"
                            onClick={onActionDeposit}
                            className="dragon-btn-tactile flex items-center justify-center gap-1 rounded-lg border border-sky-200/90 bg-gradient-to-r from-[#1d4ed8] via-[#0284c7] to-[#38bdf8] px-2 py-2 text-[9.5px] font-extrabold tracking-wide whitespace-nowrap text-white shadow-[0_4px_14px_rgba(56,189,248,0.3)] transition hover:brightness-110 active:scale-95"
                          >
                            <CreditCard className="h-3 w-3 shrink-0" />
                            <span>Deposit ₹500</span>
                          </button>
                          <button
                            type="button"
                            data-testid="hud-check-wallet-btn"
                            onClick={onCheckWallet}
                            className="dragon-btn-tactile flex items-center justify-center gap-1 rounded-lg border border-amber-200/60 bg-[#081536]/95 px-2 py-2 text-[9.5px] font-bold whitespace-nowrap text-sky-100 transition hover:border-sky-300 hover:text-white active:scale-95"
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
                          className="font-mono-tabular flex items-center gap-1 rounded-md border border-sky-400/35 bg-[#05102b]/90 px-2 py-1 text-[9px] font-bold tracking-wider text-sky-200"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                          <span>WINGO 1 MIN</span>
                        </span>
                        <div
                          data-testid="hud-win-streak"
                          data-streak={winStreak}
                          data-hot-streak={hotStreak ? 'true' : 'false'}
                          className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2 py-1 text-[9px] font-extrabold tracking-wider transition-all ${
                            hotStreak
                              ? 'win-streak-glow border-amber-300/95 bg-gradient-to-r from-amber-500/30 via-sky-500/25 to-amber-400/30 text-amber-100'
                              : 'border-sky-400/35 bg-[#05102b]/90 text-sky-200/95'
                          }`}
                        >
                          <Flame
                            className={`h-3 w-3 shrink-0 ${
                              hotStreak
                                ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]'
                                : 'text-sky-300'
                            }`}
                          />
                          <span>STREAK · {winStreak}</span>
                          {hotStreak && (
                            <span className="rounded bg-amber-300/25 px-1 text-[7.5px] font-black text-amber-200">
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
                                    <div className="reactor-spin-cw pointer-events-none absolute -inset-0.5 rounded-full border-[1.5px] border-dashed border-sky-400/75" />
                                    <div className="reactor-spin-ccw pointer-events-none absolute inset-1.5 rounded-full border-[1.5px] border-transparent border-l-blue-500 border-r-amber-200" />
                                    <div className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border border-sky-300/45" />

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
                                        stroke="rgba(56, 189, 248, 0.16)"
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
                                        className="signal-orb-halo pointer-events-none absolute inset-1 rounded-full border-2 border-sky-300/80"
                                      />
                                    )}

                                    <div
                                      data-testid="predicted-digit"
                                      data-digit={String(prediction.predictedDigit)}
                                      aria-label={`Predicted digit ${prediction.predictedDigit}`}
                                      className="orb-breath relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 border-sky-200/90 bg-[#030b24]/95 p-0.5 shadow-[0_0_26px_rgba(56,189,248,0.68)]"
                                    >
                                      <motion.img
                                        key={`ball-${prediction.predictedDigit}-${signalPulseKey}`}
                                        src={getWinGoBallImage(prediction.predictedDigit)}
                                        alt={`WinGo ball ${prediction.predictedDigit}`}
                                        decoding="async"
                                        initial={{ scale: 0.65, opacity: 0, rotate: -14 }}
                                        animate={{ scale: 1, opacity: 1, rotate: 0 }}
                                        transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                        className="h-full w-full rounded-full object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]"
                                      />
                                      <span className="sr-only">{prediction.predictedDigit}</span>
                                    </div>
                                  </div>

                                  <div className="flex min-w-0 flex-1 flex-col items-end text-right">
                                    <span className="text-[9.5px] font-bold tracking-[0.14em] text-amber-200/95">
                                      LIVE PREDICTION
                                    </span>

                                    <motion.div
                                      key={`size-${prediction.predictedSize}-${signalPulseKey}`}
                                      data-testid="predicted-size"
                                      initial={{ opacity: 0, x: 10 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ duration: 0.28, delay: 0.05 }}
                                      className="font-display text-[26px] font-bold leading-tight tracking-wider text-white drop-shadow-[0_0_14px_rgba(56,189,248,0.75)]"
                                    >
                                      {prediction.predictedSize}
                                    </motion.div>

                                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold">
                                      <span className="font-mono-tabular text-sky-200">
                                        {prediction.signalStrength}% SIGNAL
                                      </span>
                                      <span className="text-sky-300/45" aria-hidden="true">·</span>
                                      <span className="font-mono-tabular text-amber-200/95">
                                        1M
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="font-mono-tabular flex items-center justify-between border-t border-sky-400/20 pt-1.5 text-[8.5px] font-medium text-sky-200/85">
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
                                  <span className="text-sky-300/45" aria-hidden="true">·</span>
                                  <span>ACTIVE SIGNAL</span>
                                </div>

                                {prediction.matrixModal && (
                                  <div
                                    data-testid="hud-matrix-modal-row"
                                    className="font-mono-tabular flex items-center justify-between gap-1.5 rounded-md border border-sky-400/25 bg-[#030b20]/85 px-2 py-1 text-[8px] font-bold tracking-wider text-sky-200"
                                  >
                                    <span className="min-w-0 truncate text-amber-200/95">
                                      {prediction.matrixModal.regimeLabel}
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap text-sky-300">
                                      {prediction.systemAgreementCount ?? 6}/{prediction.totalSystems ?? 6} SYS · {prediction.matrixModal.convergencePct}%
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
                                    <div className="reactor-spin-cw pointer-events-none absolute -inset-0.5 rounded-full border-[1.5px] border-dashed border-sky-400/75" />
                                    <div className="reactor-spin-ccw pointer-events-none absolute inset-1.5 rounded-full border-[1.5px] border-transparent border-l-blue-500 border-r-amber-200" />
                                    <div className="sub-orbit-a pointer-events-none absolute inset-0 rounded-full border border-sky-300/45" />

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
                                        stroke="rgba(56, 189, 248, 0.16)"
                                        strokeWidth="2.5"
                                      />
                                    </svg>

                                    <div
                                      data-testid="predicted-digit"
                                      data-digit=""
                                      aria-label="No prediction generated"
                                      className="orb-breath relative flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 border-sky-200/80 bg-gradient-to-br from-[#e0f2fe] via-[#2563eb] to-[#040b24] shadow-[0_0_24px_rgba(56,189,248,0.65)]"
                                    >
                                      <Zap
                                        className={`h-5 w-5 text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.9)] ${
                                          isFetching ? 'animate-spin' : ''
                                        }`}
                                      />
                                    </div>
                                  </div>

                                  <div className="flex min-w-0 flex-1 flex-col items-end text-right">
                                    <span className="text-[9.5px] font-bold tracking-[0.14em] text-amber-200/95">
                                      {isFetching ? 'SYNCING SERVER…' : 'READY · CLICK GEN'}
                                    </span>

                                    <div
                                      data-testid="predicted-size"
                                      className="font-display mt-0.5 text-[16px] font-bold leading-tight tracking-[0.1em] whitespace-nowrap text-white drop-shadow-[0_0_10px_rgba(56,189,248,0.65)]"
                                    >
                                      {isFetching ? 'COMPUTING' : 'TAP GEN'}
                                    </div>

                                    <button
                                      type="button"
                                      data-testid="inline-gen-btn"
                                      onClick={onActionRefreshPrediction}
                                      disabled={isFetching}
                                      className="dragon-btn-tactile mt-1.5 inline-flex items-center gap-1 rounded-md border border-sky-200/85 bg-gradient-to-r from-[#1d4ed8] via-[#0284c7] to-[#38bdf8] px-2.5 py-1 text-[9.5px] font-bold tracking-wider whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 disabled:opacity-60"
                                    >
                                      <Zap className="h-3 w-3 shrink-0" />
                                      <span>{isFetching ? 'GEN…' : 'CLICK GEN'}</span>
                                    </button>
                                  </div>
                                </div>

                                <div className="font-mono-tabular flex items-center justify-between border-t border-sky-400/20 pt-1.5 text-[8.5px] font-medium text-sky-200/85">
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
                                  <span className="text-sky-300/45" aria-hidden="true">·</span>
                                  <span>PRESS GEN TO SHOW</span>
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
                          className="dragon-glass-card relative w-full overflow-hidden rounded-xl border border-sky-400/40 bg-gradient-to-b from-[#0a1b42]/92 via-[#050f28]/95 to-[#020614]/98 px-2.5 py-2"
                        >
                          <svg
                            viewBox="0 0 400 32"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                            className="css-wave-ribbon-a pointer-events-none absolute bottom-0 left-0 h-6 w-[200%] opacity-50"
                          >
                            <path
                              d="M0,18 C50,8 100,28 150,18 C200,8 250,28 300,18 C350,8 375,23 400,18 L400,32 L0,32 Z"
                              fill="rgba(37, 99, 235, 0.36)"
                            />
                            <path
                              d="M0,18 C50,8 100,28 150,18 C200,8 250,28 300,18 C350,8 375,23 400,18"
                              fill="none"
                              stroke="#38bdf8"
                              strokeWidth="1.15"
                              strokeOpacity="0.7"
                            />
                          </svg>
                          <div className="relative z-10 mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider">
                            <span className="flex items-center gap-1.5 text-sky-100/85">
                              <span>Live WinGo Signal</span>
                              <span className="text-sky-300/45" aria-hidden="true">·</span>
                              <span className="font-mono-tabular text-[9px] font-bold text-amber-200/85">
                                1M
                              </span>
                            </span>
                            <span className="font-mono-tabular text-[9.5px] font-bold text-sky-300">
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
                                  className="flex-1 rounded-t-full border-t border-sky-200/50 bg-gradient-to-t from-blue-950/90 via-blue-700/65 to-sky-400/60 opacity-80"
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

        {/* DUAL SAPPHIRE PLASMA CONDUIT STICKS BRIDGE */}
        <div className="z-10 flex h-36 w-3.5 flex-col justify-between py-4 sm:w-5" aria-hidden="true">
          <div className="plasma-flow-strip h-3.5 w-full rounded-sm border border-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.75)]" />
          <div className="plasma-flow-strip h-3.5 w-full rounded-sm border border-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.75)]" />
        </div>

        {/* RIGHT SIDE ATTACHED VERTICAL CONTROL DOCK */}
        <div className="dragon-dock-shape dragon-glass-dock z-20 flex flex-col items-center justify-center gap-2 border-2 border-sky-300/80 px-1 py-2 sm:gap-2.5 sm:px-1.5 sm:py-2.5">
          <button
            type="button"
            onClick={() => setIsMinimized((m) => !m)}
            aria-label={isMinimized ? 'Expand panel' : 'Minimize panel'}
            className="dragon-btn-tactile flex h-8 w-8 items-center justify-center rounded-md border border-sky-300/75 bg-gradient-to-b from-blue-700 to-[#040c24] text-sm font-bold text-white transition active:scale-90 sm:h-9 sm:w-9"
          >
            {isMinimized ? '+' : '−'}
          </button>

          {stage === 'register' && (
            <button
              type="button"
              data-testid={vipNoDeposit ? 'dock-login-btn' : 'dock-register-btn'}
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                  setIsMinimized(true);
                }
                if (vipNoDeposit && onActionLogin) {
                  onActionLogin();
                } else {
                  onActionRegister();
                }
              }}
              aria-label={vipNoDeposit ? 'Open VIP Login' : 'Open Registration'}
              className="dragon-btn-tactile flex h-14 w-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-sky-200 bg-gradient-to-b from-sky-400 via-blue-600 to-blue-950 px-1 text-[7.5px] font-extrabold tracking-wide whitespace-nowrap text-white shadow-[0_0_18px_rgba(56,189,248,0.7)] transition active:scale-95 sm:h-16 sm:w-[56px] sm:text-[8px]"
            >
              {vipNoDeposit ? (
                <>
                  <LogIn className="h-4 w-4 shrink-0" />
                  <span>LOGIN</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span>REGISTER</span>
                </>
              )}
            </button>
          )}

          {stage === 'add_balance' && (
            <button
              type="button"
              onClick={onActionDeposit}
              aria-label="Open KhelV Deposit"
              className="dragon-btn-tactile flex h-14 w-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-amber-200 bg-gradient-to-b from-sky-400 via-blue-600 to-blue-950 px-1 text-[7.5px] font-extrabold leading-tight tracking-wide whitespace-nowrap text-white shadow-[0_0_18px_rgba(56,189,248,0.75)] transition active:scale-95 sm:h-16 sm:w-[56px] sm:text-[8px]"
            >
              <CreditCard className="h-4 w-4 shrink-0" />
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
              className="dragon-btn-tactile flex h-14 w-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-sky-200 bg-gradient-to-b from-sky-400 via-blue-600 to-blue-950 px-1 text-[8.5px] font-extrabold tracking-wider whitespace-nowrap text-white shadow-[0_0_18px_rgba(56,189,248,0.75)] transition active:scale-95 disabled:opacity-60 sm:h-16 sm:w-[56px] sm:text-[9px]"
            >
              <Zap className={`h-4 w-4 shrink-0 ${isFetching ? 'animate-spin' : ''}`} />
              <span>GEN</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsClosed(true)}
            aria-label="Close panel"
            className="dragon-btn-tactile flex h-8 w-8 items-center justify-center rounded-md border border-sky-300/75 bg-gradient-to-b from-blue-700 to-[#040c24] text-sm font-bold text-white transition active:scale-90 sm:h-9 sm:w-9"
          >
            ×
          </button>
        </div>
      </div>
    </div>
    </MotionConfig>
  );
};
