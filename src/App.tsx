/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminPanelModal } from './components/AdminPanelModal';
import { ElectricEmberCanvas } from './components/ElectricEmberCanvas';
import { FloatingDragonHud } from './components/FloatingDragonHud';
import { GameBackgroundFrame } from './components/GameBackgroundFrame';
import { SplashScreen } from './components/SplashScreen';
import { UserProfileGate } from './components/UserProfileGate';
import { WinPartyPopup, type WinCelebrationEvent } from './components/WinPartyPopup';
import {
  DEFAULT_UI_CONFIG,
  resolveEffectiveIframeSrc,
  resolveThemePalette,
  type AppUiConfig,
} from './utils/adminConfig';
import { installClientAntiCrackShield } from './utils/clientShield';
import {
  computeCountdown,
  hasFundedNumberWallet,
  hasLiveGameTokenInStorage,
  isActivationActive,
  resolveHudStage,
  resolvePredictionTier,
  type HudSessionSignals,
  type HudStage,
} from './utils/hudState';
import { playHapticFeedback, playWinCelebrationSound } from './utils/peacefulSound';
import {
  buildSplashWelcomeMessage,
  buildStageAnnouncement,
  speakBilingual,
  stopSpeaking,
} from './utils/speakerVoice';
import { wingoDataPipeline } from './utils/wingoDataPipeline';
import type { UserGender } from './utils/userProfile';
import {
  getWinGoPeriodSeconds,
  type WinGoInterval,
  type WinGoPredictionResult,
} from './utils/wingoEngine';
import {
  clearWinStreakState,
  createInitialWinStreakState,
  evaluateWinStreakWithDraws,
  loadWinStreakState,
  recordPendingPrediction,
  saveWinStreakState,
  type WinStreakState,
} from './utils/winStreak';

interface ServerSecuritySnapshot {
  ok: boolean;
  sid?: string;
  sessionToken?: string;
  activeInterval?: WinGoInterval;
  registered?: boolean;
  unlocked?: boolean;
  numberUnlocked?: boolean;
  activationExpiresAt?: number | null;
  numberActivationExpiresAt?: number | null;
  accountId?: string;
  walletBalance?: number | null;
  inWinGoPage?: boolean;
  isVipAzxOwner?: boolean;
  serverNowMs?: number;
}

let sharedSessionBootstrapPromise: Promise<ServerSecuritySnapshot | null> | null = null;
function bootstrapServerSessionOnce(forceRefresh = false): Promise<ServerSecuritySnapshot | null> {
  if (forceRefresh) {
    sharedSessionBootstrapPromise = null;
  }
  if (!sharedSessionBootstrapPromise) {
    sharedSessionBootstrapPromise = fetch('/api/security/session', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
      .catch(() => null);
  }
  return sharedSessionBootstrapPromise;
}

export default function App() {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const autostart = initialParams?.get('autostart') === '1';

  const [showSplash, setShowSplash] = useState(() => !autostart);
  const [showOwnerVerification, setShowOwnerVerification] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [uiConfig, setUiConfig] = useState<AppUiConfig>(() => ({ ...DEFAULT_UI_CONFIG }));
  const [previewConfig, setPreviewConfig] = useState<AppUiConfig | null>(null);
  const activeUiConfig = previewConfig ?? uiConfig;
  const [frameReloadKey, setFrameReloadKey] = useState(0);
  const [isVipAzxOwner, setIsVipAzxOwner] = useState(false);
  const [stealthHidden, setStealthHidden] = useState(false);
  const speakerEnabled = activeUiConfig.voiceEnabled;

  const [signals, setSignals] = useState<HudSessionSignals>({
    isRegistered: false,
    depositAmount: 0,
    inWinGoPage: false,
    walletCheckPassed: false,
    hasUnlockedMember: false,
    hasNumberUnlock: false,
    vipNoDeposit: false,
  });

  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [walletCheckStatus, setWalletCheckStatus] = useState<
    'idle' | 'checking' | 'verified' | 'empty'
  >('idle');
  const [hasGeneratedPrediction, setHasGeneratedPrediction] = useState<boolean>(false);
  const [numberUnlocked, setNumberUnlocked] = useState<boolean>(false);
  const [accountId, setAccountId] = useState<string>('');

  const stage: HudStage = resolveHudStage(signals);

  const intervalMode: WinGoInterval = '1m';
  const [countdown, setCountdown] = useState<number>(() => computeCountdown('1m'));
  const [latestPeriod, setLatestPeriod] = useState<string>('');
  const [nextPeriod, setNextPeriod] = useState<string>('');
  const [prediction, setPrediction] = useState<WinGoPredictionResult | null>(null);
  const [winStreakState, setWinStreakState] = useState<WinStreakState>(() => loadWinStreakState());
  const [liveSource, setLiveSource] = useState<'live' | 'sync-buffer'>('sync-buffer');
  const [sourceProvider, setSourceProvider] = useState<'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer'>('sync-buffer');
  const [signalPulseKey, setSignalPulseKey] = useState<number>(0);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [activeWinCelebration, setActiveWinCelebration] = useState<WinCelebrationEvent | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const panelContainerRef = useRef<HTMLDivElement | null>(null);
  const genSeqRef = useRef<number>(0);
  const sessionTokenRef = useRef<string | null>(null);
  const accountIdRef = useRef<string>('');
  const walletBalanceRef = useRef<number | null>(null);
  const isVipAzxOwnerRef = useRef<boolean>(false);
  const sessionUnlockedRef = useRef<boolean>(false);
  const sessionNumberUnlockedRef = useRef<boolean>(false);
  const activationExpiresAtRef = useRef<number | null>(null);
  const numberActivationExpiresAtRef = useRef<number | null>(null);
  const serverClockOffsetRef = useRef<number>(0);
  const speakerEnabledRef = useRef<boolean>(speakerEnabled);
  const splashWelcomedRef = useRef<boolean>(false);
  const prevStageRef = useRef<HudStage>(stage);
  const stageRef = useRef<HudStage>(stage);
  const autoOpenedDepositRef = useRef<boolean>(false);
  const autoOpenedWinGoRef = useRef<boolean>(false);
  const intervalModeRef = useRef<WinGoInterval>('1m');
  const predictionRef = useRef<WinGoPredictionResult | null>(prediction);
  const hasGeneratedPredictionRef = useRef<boolean>(hasGeneratedPrediction);
  const generatedIssueRef = useRef<string>('');
  const generatedAtRef = useRef<number>(0);
  const generatedCountdownRef = useRef<number>(0);
  const latestPeriodRef = useRef<string>(latestPeriod);
  const nextPeriodRef = useRef<string>(nextPeriod);
  const countdownRef = useRef<number>(countdown);
  const walletCheckTimerRef = useRef<number | null>(null);
  const frameSyncSeqRef = useRef<number>(0);
  const lastAppliedFrameSyncSeqRef = useRef<number>(0);
  const lastHapticTickKeyRef = useRef<string>('');
  const lastCelebratedWinKeyRef = useRef<string>(
    winStreakState.totalWins > 0 && winStreakState.lastEvaluatedIssue
      ? `${winStreakState.totalWins}:${winStreakState.lastEvaluatedIssue}`
      : ''
  );

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    saveWinStreakState(winStreakState);
  }, [winStreakState]);

  useEffect(() => {
    if (
      winStreakState.lastOutcome !== 'WIN' ||
      winStreakState.totalWins <= 0 ||
      !winStreakState.lastEvaluatedIssue
    ) {
      return;
    }
    const celebrationKey = `${winStreakState.totalWins}:${winStreakState.lastEvaluatedIssue}`;
    if (lastCelebratedWinKeyRef.current === celebrationKey) return;
    lastCelebratedWinKeyRef.current = celebrationKey;

    if (stageRef.current !== 'result' || stealthHidden) return;
    const detail = winStreakState.lastWinDetail;
    const fallbackSize = predictionRef.current?.predictedSize ?? 'BIG';
    const fallbackDigit = sessionNumberUnlockedRef.current
      ? (predictionRef.current?.predictedDigit ?? (fallbackSize === 'BIG' ? 7 : 2))
      : -1;
    setActiveWinCelebration({
      id: celebrationKey,
      issueNumber: detail?.issueNumber || winStreakState.lastEvaluatedIssue,
      predictedSize: detail?.predictedSize || fallbackSize,
      actualDigit: detail?.actualDigit ?? fallbackDigit,
      actualSize: detail?.actualSize || fallbackSize,
      consecutiveWins: winStreakState.consecutiveWins,
      totalWins: winStreakState.totalWins,
    });
    playWinCelebrationSound();
  }, [
    stealthHidden,
    winStreakState.consecutiveWins,
    winStreakState.lastEvaluatedIssue,
    winStreakState.lastOutcome,
    winStreakState.lastWinDetail,
    winStreakState.totalWins,
  ]);

  useEffect(() => {
    predictionRef.current = prediction;
  }, [prediction]);

  useEffect(() => {
    hasGeneratedPredictionRef.current = hasGeneratedPrediction;
  }, [hasGeneratedPrediction]);

  useEffect(() => {
    latestPeriodRef.current = latestPeriod;
  }, [latestPeriod]);

  useEffect(() => {
    nextPeriodRef.current = nextPeriod;
  }, [nextPeriod]);

  useEffect(() => {
    countdownRef.current = countdown;
  }, [countdown]);

  useEffect(() => {
    speakerEnabledRef.current = speakerEnabled;
    if (!speakerEnabled) {
      stopSpeaking();
    }
  }, [speakerEnabled]);

  // Fetch public sanitized UI & background link config on mount + periodic multi-device sync
  useEffect(() => {
    let active = true;
    const loadConfig = () => {
      fetch('/api/config/ui', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { ok?: boolean; config?: AppUiConfig } | null) => {
          if (!active || !data?.ok || !data.config) return;
          setUiConfig((prev) => {
            if (prev.updatedAt > 0 && data.config!.updatedAt === prev.updatedAt) {
              return prev;
            }
            const linkChanged =
              prev.updatedAt > 0 &&
              (prev.backgroundUrl !== data.config!.backgroundUrl ||
                prev.backgroundMode !== data.config!.backgroundMode ||
                prev.customHash !== data.config!.customHash ||
                prev.inviteCode !== data.config!.inviteCode);
            if (linkChanged) {
              setFrameReloadKey((k) => k + 1);
            }
            return data.config!;
          });
        })
        .catch(() => {
          // keep current config
        });
    };
    loadConfig();
    const id = window.setInterval(loadConfig, 30000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Apply full resolved theme palette (all 10 presets + custom hex), frame shape, font style, glow/opacity/blur live
  useEffect(() => {
    const root = document.documentElement;
    const palette = resolveThemePalette(activeUiConfig);
    root.setAttribute('data-theme', activeUiConfig.themePreset);
    root.setAttribute('data-frame-shape', activeUiConfig.frameShape);
    root.setAttribute('data-font-style', activeUiConfig.fontStyle);
    root.style.setProperty('--hud-opacity', String(activeUiConfig.hudOpacity));
    root.style.setProperty('--hud-glow', String(activeUiConfig.glowIntensity));
    root.style.setProperty('--hud-blur', `${activeUiConfig.backdropBlurPx}px`);
    root.style.setProperty('--theme-left', palette.left);
    root.style.setProperty('--theme-left-deep', palette.leftDeep);
    root.style.setProperty('--theme-left-soft', palette.leftSoft);
    root.style.setProperty('--theme-left-glow', palette.leftGlow);
    root.style.setProperty('--theme-right', palette.right);
    root.style.setProperty('--theme-right-deep', palette.rightDeep);
    root.style.setProperty('--theme-right-soft', palette.rightSoft);
    root.style.setProperty('--theme-right-glow', palette.rightGlow);
    root.style.setProperty('--theme-gold', palette.accent);
    root.style.setProperty('--theme-gold-deep', palette.accentDeep);
    root.style.setProperty('--theme-gold-soft', palette.accentSoft);
    root.style.setProperty('--theme-gold-glow', palette.accentGlow);
    root.style.setProperty('--theme-surface', palette.surface);
    root.style.setProperty('--theme-surface-top', palette.surfaceTop);
    root.style.setProperty('--theme-surface-mid', palette.surfaceMid);
    root.style.setProperty('--theme-surface-bot', palette.surfaceBot);
    root.style.setProperty('--theme-card-top', palette.cardTop);
    root.style.setProperty('--theme-card-mid', palette.cardMid);
    root.style.setProperty('--theme-card-bot', palette.cardBot);
  }, [activeUiConfig]);

  const pendingWalletSyncRef = useRef<{ balance: number; acctId: string } | null>(null);
  const walletSyncThrottleTimerRef = useRef<number | null>(null);

  const clearWalletTimers = useCallback(() => {
    if (walletCheckTimerRef.current !== null) {
      window.clearTimeout(walletCheckTimerRef.current);
      walletCheckTimerRef.current = null;
    }
    if (walletSyncThrottleTimerRef.current !== null) {
      window.clearTimeout(walletSyncThrottleTimerRef.current);
      walletSyncThrottleTimerRef.current = null;
    }
    pendingWalletSyncRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearWalletTimers();
      stopSpeaking();
    };
  }, [clearWalletTimers]);

  // Install client anti-crack protection
  useEffect(() => {
    const cleanShield = installClientAntiCrackShield({
      onStealthToggle: () => setStealthHidden((prev) => !prev),
    });
    return () => {
      cleanShield();
    };
  }, []);

  const pendingStageSpeechRef = useRef<HudStage | null>(null);
  const frameRegBoostUntilRef = useRef<number>(0);

  const applyServerSecurityState = useCallback(
    (status: ServerSecuritySnapshot, opts?: { fromManualCheck?: boolean }) => {
      if (!status || !status.ok) return;

      if (typeof status.serverNowMs === 'number' && Number.isFinite(status.serverNowMs)) {
        serverClockOffsetRef.current = status.serverNowMs - Date.now();
      }
      const effectiveNow = Date.now() + serverClockOffsetRef.current;

      const serverAcct = typeof status.accountId === 'string' ? status.accountId.trim() : '';
      if (serverAcct !== accountIdRef.current) {
        const switched = Boolean(accountIdRef.current && serverAcct && serverAcct !== accountIdRef.current);
        accountIdRef.current = serverAcct;
        setAccountId(serverAcct);
        if (switched) {
          generatedIssueRef.current = '';
          setHasGeneratedPrediction(false);
          setPrediction(null);
        }
      }

      if (
        status.walletBalance !== undefined &&
        status.walletBalance !== null &&
        Number.isFinite(status.walletBalance)
      ) {
        const exact = Math.round(status.walletBalance * 100) / 100;
        walletBalanceRef.current = exact;
        setWalletBalance(exact);
      }

      const nextExpiry =
        typeof status.activationExpiresAt === 'number' && Number.isFinite(status.activationExpiresAt)
          ? status.activationExpiresAt
          : status.activationExpiresAt === null
            ? null
            : activationExpiresAtRef.current;

      const nextNumberExpiry =
        typeof status.numberActivationExpiresAt === 'number' && Number.isFinite(status.numberActivationExpiresAt)
          ? status.numberActivationExpiresAt
          : status.numberActivationExpiresAt === null
            ? null
            : numberActivationExpiresAtRef.current;

      const vipNow =
        typeof status.isVipAzxOwner === 'boolean'
          ? status.isVipAzxOwner
          : isVipAzxOwnerRef.current;
      isVipAzxOwnerRef.current = vipNow;
      setIsVipAzxOwner(vipNow);

      const wasUnlocked = sessionUnlockedRef.current;
      const wasNumberUnlocked = sessionNumberUnlockedRef.current;
      const expiryValid = nextExpiry === null || isActivationActive(nextExpiry, effectiveNow);
      const numberExpiryValid =
        nextNumberExpiry === null || isActivationActive(nextNumberExpiry, effectiveNow);
      const keepOptimisticReg = Date.now() < frameRegBoostUntilRef.current;
      const isRegisteredNow = Boolean(status.registered || (keepOptimisticReg && stageRef.current !== 'register'));
      const vipFullUnlock = Boolean(vipNow && isRegisteredNow);
      const isNumberUnlockedNow =
        vipFullUnlock ||
        Boolean(status.numberUnlocked && numberExpiryValid) ||
        hasFundedNumberWallet(walletBalanceRef.current);
      const isUnlockedNow =
        vipFullUnlock ||
        Boolean(status.unlocked && expiryValid) ||
        isNumberUnlockedNow;

      sessionUnlockedRef.current = isUnlockedNow;
      sessionNumberUnlockedRef.current = isNumberUnlockedNow;
      activationExpiresAtRef.current = isUnlockedNow && !vipFullUnlock ? nextExpiry : null;
      numberActivationExpiresAtRef.current = isNumberUnlockedNow && !vipFullUnlock ? nextNumberExpiry : null;
      setNumberUnlocked(isNumberUnlockedNow);

      if (isUnlockedNow) {
        setWalletCheckStatus('verified');
        if (!wasUnlocked || (isNumberUnlockedNow && !wasNumberUnlocked)) {
          void wingoDataPipeline.syncInterval('1m', true);
        }
      } else {
        if (wasUnlocked) {
          generatedIssueRef.current = '';
          setHasGeneratedPrediction(false);
          setPrediction(null);
          setSignalPulseKey(0);
          setWalletCheckStatus('empty');
        } else if (opts?.fromManualCheck) {
          setWalletCheckStatus('empty');
        }
      }

      setSignals((prev) => ({
        isRegistered: Boolean(
          status.registered || isUnlockedNow || (keepOptimisticReg && prev.isRegistered)
        ),
        depositAmount:
          typeof status.walletBalance === 'number' && Number.isFinite(status.walletBalance)
            ? status.walletBalance
            : prev.depositAmount,
        inWinGoPage: Boolean(status.inWinGoPage || prev.inWinGoPage),
        walletCheckPassed: isUnlockedNow,
        hasUnlockedMember: isUnlockedNow,
        hasNumberUnlock: isNumberUnlockedNow,
        vipNoDeposit: vipNow,
      }));
    },
    []
  );

  const statusSyncInFlightRef = useRef(false);

  const rebootstrapSession = useCallback(async (): Promise<string | null> => {
    const data = await bootstrapServerSessionOnce(true);
    if (!data?.ok || !data.sessionToken) return null;
    sessionTokenRef.current = data.sessionToken;
    wingoDataPipeline.setAuthToken(data.sessionToken);
    applyServerSecurityState(data);
    return data.sessionToken;
  }, [applyServerSecurityState]);

  const syncServerSecurityStatus = useCallback(
    async (opts?: { fromManualCheck?: boolean }) => {
      const token = sessionTokenRef.current;
      if (!token) return;
      if (statusSyncInFlightRef.current && !opts?.fromManualCheck) return;
      statusSyncInFlightRef.current = true;
      try {
        let res = await fetch('/api/security/status', {
          cache: 'no-store',
          credentials: 'include',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (res.status === 401) {
          const freshToken = await rebootstrapSession();
          if (!freshToken) return;
          res = await fetch('/api/security/status', {
            cache: 'no-store',
            credentials: 'include',
            headers: {
              Authorization: `Bearer ${freshToken}`,
            },
          });
        }
        if (!res.ok) return;
        const data = (await res.json()) as ServerSecuritySnapshot;
        applyServerSecurityState(data, opts);
      } catch {
        // ignore transient network failure
      } finally {
        statusSyncInFlightRef.current = false;
      }
    },
    [applyServerSecurityState, rebootstrapSession]
  );

  // Initialize server-issued HMAC session token in memory & restore verified HttpOnly unlock seal if present
  useEffect(() => {
    let active = true;
    void bootstrapServerSessionOnce().then((data) => {
      if (!active || !data?.ok || !data.sessionToken) return;
      sessionTokenRef.current = data.sessionToken;
      wingoDataPipeline.setAuthToken(data.sessionToken);
      applyServerSecurityState(data);
    });
    return () => {
      active = false;
    };
  }, [applyServerSecurityState]);

  const speakCurrentPage = useCallback(
    (
      override?: Partial<{
        onSplash: boolean;
        stage: HudStage;
        interval: WinGoInterval;
        walletBalance: number | null;
        prediction: WinGoPredictionResult | null;
        hasGeneratedPrediction: boolean;
        numberUnlocked: boolean;
      }>
    ) => {
      if (!speakerEnabledRef.current) return false;
      const isSplashView = override?.onSplash ?? showSplash;
      const targetStage = override?.stage ?? stage;
      const message = isSplashView
        ? buildSplashWelcomeMessage()
        : buildStageAnnouncement(targetStage, {
            interval: override?.interval ?? intervalMode,
            walletBalance: override?.walletBalance ?? walletBalance,
            prediction: override?.prediction ?? prediction,
            hasGeneratedPrediction:
              override?.hasGeneratedPrediction ?? hasGeneratedPrediction,
            numberUnlocked: override?.numberUnlocked ?? sessionNumberUnlockedRef.current,
            vipNoDeposit: isVipAzxOwnerRef.current,
          });
      pendingStageSpeechRef.current = null;
      return speakBilingual(message, {
        enabled: speakerEnabledRef.current,
        onBlocked: () => {
          if (isSplashView) {
            splashWelcomedRef.current = false;
          } else {
            pendingStageSpeechRef.current = targetStage;
          }
        },
      });
    },
    [hasGeneratedPrediction, intervalMode, prediction, showSplash, stage, walletBalance]
  );

  // Speak bilingual English + Hindi welcome on Splash page (and retry once on first user gesture if autoplay-blocked)
  useEffect(() => {
    if (!showSplash || !speakerEnabled) return;

    const triggerSplashWelcome = () => {
      if (splashWelcomedRef.current || !speakerEnabledRef.current) return;
      splashWelcomedRef.current = true;
      speakBilingual(buildSplashWelcomeMessage(), {
        enabled: true,
        onBlocked: () => {
          splashWelcomedRef.current = false;
        },
      });
    };

    triggerSplashWelcome();
    window.addEventListener('pointerdown', triggerSplashWelcome, { once: true, passive: true });
    window.addEventListener('keydown', triggerSplashWelcome, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', triggerSplashWelcome);
      window.removeEventListener('keydown', triggerSplashWelcome);
    };
  }, [showSplash, speakerEnabled]);

  const flushPendingStageSpeech = useCallback(() => {
    const pending = pendingStageSpeechRef.current;
    if (!pending || showSplash || !speakerEnabledRef.current) return;
    pendingStageSpeechRef.current = null;
    speakCurrentPage({ onSplash: false, stage: pending });
  }, [showSplash, speakCurrentPage]);

  // Retry blocked stage speech automatically on first gesture over HUD or window
  useEffect(() => {
    if (showSplash || !speakerEnabled) return;
    window.addEventListener('pointerdown', flushPendingStageSpeech, { passive: true });
    window.addEventListener('keydown', flushPendingStageSpeech, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', flushPendingStageSpeech);
      window.removeEventListener('keydown', flushPendingStageSpeech);
    };
  }, [flushPendingStageSpeech, showSplash, speakerEnabled]);

  // Announce stage transitions across Register, Deposit, and Prediction pages
  useEffect(() => {
    if (showSplash) {
      prevStageRef.current = stage;
      return;
    }
    if (prevStageRef.current !== stage) {
      prevStageRef.current = stage;
      if (speakerEnabledRef.current) {
        pendingStageSpeechRef.current = null;
        speakBilingual(
          buildStageAnnouncement(stage, {
            interval: intervalMode,
            walletBalance: walletBalanceRef.current,
            prediction: null,
            hasGeneratedPrediction: false,
            numberUnlocked: sessionNumberUnlockedRef.current,
            vipNoDeposit: isVipAzxOwnerRef.current,
          }),
          {
            enabled: true,
            onBlocked: () => {
              pendingStageSpeechRef.current = stage;
            },
          }
        );
      }
    }
  }, [intervalMode, showSplash, stage]);

  const applyPipelineSnapshot = useCallback(
    (snap: ReturnType<typeof wingoDataPipeline.getState>) => {
      if (snap.interval !== '1m') return;
      setLiveSource(snap.source);
      setSourceProvider(snap.sourceProvider);

      if (snap.draws.length > 0) {
        setWinStreakState((prev) => evaluateWinStreakWithDraws(prev, snap.draws));
      }

      if (!snap.latestIssue && !snap.nextIssue) return;
      setLatestPeriod(snap.latestIssue);
      setNextPeriod(snap.nextIssue);
      const syncedRem = wingoDataPipeline.getSyncedCountdown('1m');
      if (syncedRem > 0) {
        setCountdown(syncedRem);
      }

      if (snap.locked || !sessionUnlockedRef.current || stageRef.current !== 'result') {
        if (snap.locked && sessionUnlockedRef.current && stageRef.current === 'result') {
          void wingoDataPipeline.syncInterval('1m', true);
          return;
        }
        if (snap.locked && generatedIssueRef.current && !sessionUnlockedRef.current) {
          generatedIssueRef.current = '';
          setHasGeneratedPrediction(false);
          setPrediction(null);
          setSignalPulseKey(0);
        }
        return;
      }

      const targetIssue = snap.nextIssue || snap.latestIssue;
      if (
        hasGeneratedPredictionRef.current &&
        targetIssue &&
        generatedIssueRef.current &&
        targetIssue !== generatedIssueRef.current
      ) {
        // Period rolled over: reset to TAP GEN standby so prediction is revealed only when clicking GEN
        generatedIssueRef.current = '';
        setHasGeneratedPrediction(false);
        setPrediction(null);
        return;
      }

      // Smoothly apply Gemini AI consensus or ₹1,000 tier digit reveal for the currently GEN-revealed issue
      const tier2DigitRevealedNow =
        sessionNumberUnlockedRef.current &&
        snap.precomputedResult &&
        snap.precomputedResult.predictedDigit >= 0 &&
        (predictionRef.current?.predictedDigit ?? -1) < 0;
      if (
        hasGeneratedPredictionRef.current &&
        generatedIssueRef.current === targetIssue &&
        snap.precomputedResult &&
        snap.precomputedResult.nextIssue === targetIssue &&
        ((snap.precomputedResult.aiEnhanced && !predictionRef.current?.aiEnhanced) ||
          tier2DigitRevealedNow)
      ) {
        setPrediction(snap.precomputedResult);
        setWinStreakState((prev) =>
          recordPendingPrediction(prev, {
            issueNumber: targetIssue,
            predictedSize: snap.precomputedResult!.predictedSize,
            predictedDigit: snap.precomputedResult!.predictedDigit,
          })
        );
        playHapticFeedback('prediction');
      }
    },
    []
  );

  // Sync live WinGo 1m data upon entering Result stage; stay in standby until explicit GEN click
  useEffect(() => {
    if (stage !== 'result' || !sessionUnlockedRef.current) return;
    const snap = wingoDataPipeline.getState('1m');
    setLiveSource(snap.source);
    setSourceProvider(snap.sourceProvider);
    if (snap.latestIssue) setLatestPeriod(snap.latestIssue);
    if (snap.nextIssue) setNextPeriod(snap.nextIssue);
    if (snap.draws.length > 0) {
      setWinStreakState((prev) => evaluateWinStreakWithDraws(prev, snap.draws));
    }
    if (snap.locked || snap.draws.length === 0 || Date.now() - snap.lastSyncedAt > 1800) {
      void wingoDataPipeline.syncInterval('1m', true);
    }
  }, [stage]);

  // Start SSE + real-time WinGo 30s–5m server sync pipeline on mount
  useEffect(() => {
    wingoDataPipeline.start();
    const initialIv = intervalModeRef.current;
    const currentSnap = wingoDataPipeline.getState(initialIv);
    if (currentSnap.latestIssue || currentSnap.draws.length > 0) {
      applyPipelineSnapshot(currentSnap);
    } else {
      void wingoDataPipeline.syncInterval(initialIv);
    }

    const unsubscribe = wingoDataPipeline.subscribe((updatedInterval, snap) => {
      if (updatedInterval === intervalModeRef.current) {
        applyPipelineSnapshot(snap);
      }
    });

    const pollMs = stage === 'result' ? 1200 : 6000;
    const pollId = window.setInterval(() => {
      void wingoDataPipeline.syncInterval(intervalModeRef.current);
    }, pollMs);

    const tickId = window.setInterval(() => {
      const activeIv = intervalModeRef.current;
      const rem = wingoDataPipeline.getSyncedCountdown(activeIv);
      const syncedNow = wingoDataPipeline.getServerNowMs(activeIv);
      setCountdown(rem);

      if (stageRef.current === 'result' && rem >= 1 && rem <= 5) {
        const periodKey = nextPeriodRef.current || latestPeriodRef.current || 'live';
        const hapticKey = `${activeIv}:${periodKey}:${rem}`;
        if (lastHapticTickKeyRef.current !== hapticKey) {
          lastHapticTickKeyRef.current = hapticKey;
          playHapticFeedback('countdown');
        }
      }

      const activeExpiry = activationExpiresAtRef.current;
      const activeNumExpiry = numberActivationExpiresAtRef.current;
      if (
        (sessionUnlockedRef.current && activeExpiry && syncedNow >= activeExpiry) ||
        (sessionNumberUnlockedRef.current && activeNumExpiry && syncedNow >= activeNumExpiry)
      ) {
        void syncServerSecurityStatus();
      }

      const periodSec = getWinGoPeriodSeconds(activeIv);
      if (stageRef.current === 'result' && (rem <= 1 || rem === periodSec)) {
        void wingoDataPipeline.syncInterval(activeIv);
      }
    }, 1000);

    return () => {
      unsubscribe();
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [stage, applyPipelineSnapshot, syncServerSecurityStatus]);

  // React in 0ms to SSE server-pushed session state transitions (Register -> Deposit -> ₹500 -> ₹1,000)
  useEffect(() => {
    const unsubSession = wingoDataPipeline.subscribeSession((sess) => {
      // Ignore stale pre-unlock WinGo poll payloads that report unlocked:false after session already unlocked
      const exp = activationExpiresAtRef.current;
      const timerStillValid = exp === null || isActivationActive(exp, Date.now() + serverClockOffsetRef.current);
      if (!sess.unlocked && sessionUnlockedRef.current && timerStillValid) {
        return;
      }
      applyServerSecurityState({
        ok: true,
        registered: sess.registered,
        unlocked: sess.unlocked,
        numberUnlocked: sess.numberUnlocked,
        activationExpiresAt: sess.activationExpiresAt,
        numberActivationExpiresAt: sess.numberActivationExpiresAt,
        accountId: sess.accountId,
        walletBalance: sess.walletBalance,
        isVipAzxOwner: sess.isVipAzxOwner,
      });
    });
    return unsubSession;
  }, [applyServerSecurityState]);

  const navigateBackgroundGame = useCallback(
    (target: 'register' | 'login' | 'deposit' | 'wingo') => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage({ type: 'PRIME_NAVIGATE', target }, window.location.origin);
      } catch {
        // ignore
      }
    },
    []
  );

  // Auto-open Deposit (#/wallet/Recharge) reliably after registration, and WinGo 1 Min upon unlock
  useEffect(() => {
    if (showSplash || showOwnerVerification) return;

    if (stage === 'register') {
      autoOpenedDepositRef.current = false;
      autoOpenedWinGoRef.current = false;
      return;
    }

    if (stage === 'add_balance') {
      autoOpenedWinGoRef.current = false;
      if (!autoOpenedDepositRef.current) {
        autoOpenedDepositRef.current = true;
        navigateBackgroundGame('deposit');
        const t = window.setTimeout(() => {
          if (stageRef.current === 'add_balance') {
            navigateBackgroundGame('deposit');
          }
        }, 220);
        return () => window.clearTimeout(t);
      }
      return;
    }

    if (stage === 'result' && !autoOpenedWinGoRef.current) {
      autoOpenedWinGoRef.current = true;
      navigateBackgroundGame('wingo');
    }
  }, [showSplash, showOwnerVerification, stage, navigateBackgroundGame]);

  const handleFrameLoad = useCallback(() => {
    if (stageRef.current === 'result') {
      navigateBackgroundGame('wingo');
    } else if (stageRef.current === 'add_balance') {
      navigateBackgroundGame('deposit');
    } else if (!hasLiveGameTokenInStorage()) {
      navigateBackgroundGame(isVipAzxOwnerRef.current ? 'login' : 'register');
    }
  }, [navigateBackgroundGame]);

  const requestLiveWalletCheck = useCallback((forceRefresh = false) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage({ type: 'PRIME_CHECK_WALLET', forceRefresh }, window.location.origin);
    } catch {
      // ignore
    }
  }, []);

  // Resilient sync across Register, Deposit, and Prediction stages (SSE handles 0ms server pushes; polling is backup)
  useEffect(() => {
    if (stage === 'register') {
      const regPollId = window.setInterval(() => {
        void syncServerSecurityStatus();
      }, 3500);
      return () => window.clearInterval(regPollId);
    }

    requestLiveWalletCheck(false);
    void syncServerSecurityStatus();
    const localCheckMs = stage === 'add_balance' ? 900 : 1800;
    let tickCount = 0;
    const id = window.setInterval(() => {
      tickCount += 1;
      requestLiveWalletCheck(false);
      // Fallback server status heartbeat every ~4.5s (changed balances sync immediately via frame-sync)
      const serverSyncEveryTicks = stage === 'add_balance' ? 5 : 3;
      if (tickCount % serverSyncEveryTicks === 0) {
        void syncServerSecurityStatus();
      }
    }, localCheckMs);
    return () => window.clearInterval(id);
  }, [stage, requestLiveWalletCheck, syncServerSecurityStatus]);

  const startLiveWalletVerification = useCallback(() => {
    clearWalletTimers();
    if (sessionUnlockedRef.current) {
      setWalletCheckStatus('verified');
      requestLiveWalletCheck(true);
      void syncServerSecurityStatus({ fromManualCheck: true });
      return;
    }

    setWalletCheckStatus('checking');
    requestLiveWalletCheck(true);
    void syncServerSecurityStatus();

    walletCheckTimerRef.current = window.setTimeout(() => {
      walletCheckTimerRef.current = null;
      void syncServerSecurityStatus({ fromManualCheck: true });
    }, 300);
  }, [clearWalletTimers, requestLiveWalletCheck, syncServerSecurityStatus]);

  const handleRegisterDetected = useCallback(
    (payload?: { accountId?: string; balance?: number | null }) => {
      frameRegBoostUntilRef.current = Date.now() + 2500;
      // Flip to Deposit panel in 0ms on trusted iframe registration confirmation
      if (payload?.accountId && !accountIdRef.current) {
        accountIdRef.current = payload.accountId;
        setAccountId(payload.accountId);
      }
      if (
        payload?.balance !== undefined &&
        payload?.balance !== null &&
        Number.isFinite(payload.balance)
      ) {
        const exact = Math.round(payload.balance * 100) / 100;
        walletBalanceRef.current = exact;
        setWalletBalance(exact);
      }
      setSignals((prev) => (prev.isRegistered ? prev : { ...prev, isRegistered: true }));

      const syncRegistrationToServer = (token: string) => {
        const reqSeq = ++frameSyncSeqRef.current;
        void fetch('/api/security/frame-sync', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            registered: true,
            accountId: payload?.accountId || '',
          }),
        })
          .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
          .then((snap) => {
            if (snap && reqSeq >= lastAppliedFrameSyncSeqRef.current) {
              lastAppliedFrameSyncSeqRef.current = reqSeq;
              applyServerSecurityState(snap);
            }
          })
          .catch(() => {
            void syncServerSecurityStatus();
          });
      };

      const token = sessionTokenRef.current;
      if (token) {
        syncRegistrationToServer(token);
      } else {
        void bootstrapServerSessionOnce().then((boot) => {
          const resolvedToken = sessionTokenRef.current || boot?.sessionToken || null;
          if (resolvedToken) {
            sessionTokenRef.current = resolvedToken;
            syncRegistrationToServer(resolvedToken);
          } else {
            void syncServerSecurityStatus();
          }
        });
      }
    },
    [applyServerSecurityState, syncServerSecurityStatus]
  );

  const lastWalletSyncPostAtRef = useRef<number>(0);

  const postFrameWalletSync = useCallback(
    (exact: number, acctId: string) => {
      const token = sessionTokenRef.current;
      if (!token) {
        if (!sessionUnlockedRef.current) {
          void syncServerSecurityStatus();
        }
        return;
      }
      lastWalletSyncPostAtRef.current = Date.now();
      const reqSeq = ++frameSyncSeqRef.current;
      void fetch('/api/security/frame-sync', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          registered: true,
          walletChecked: true,
          walletBalance: exact,
          accountId: acctId,
        }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
        .then((snap) => {
          if (snap && reqSeq >= lastAppliedFrameSyncSeqRef.current) {
            lastAppliedFrameSyncSeqRef.current = reqSeq;
            applyServerSecurityState(snap);
          }
        })
        .catch(() => {
          void syncServerSecurityStatus();
        });
    },
    [applyServerSecurityState, syncServerSecurityStatus]
  );

  const handleWalletUpdate = useCallback(
    (bal: number, acctId?: string) => {
      const prevBal = walletBalanceRef.current;
      const acctChanged = Boolean(acctId && acctId !== accountIdRef.current);
      if (acctId && acctChanged) {
        accountIdRef.current = acctId;
        setAccountId(acctId);
      }
      if (Number.isFinite(bal) && bal >= 0) {
        const exact = Math.round(bal * 100) / 100;
        const balanceChanged = prevBal === null || exact !== prevBal;
        walletBalanceRef.current = exact;
        setWalletBalance(exact);
        setSignals((prev) =>
          prev.depositAmount === exact ? prev : { ...prev, depositAmount: exact }
        );
        const targetAcct = acctId || accountIdRef.current || '';
        const now = Date.now();
        if (balanceChanged || acctChanged || !sessionUnlockedRef.current) {
          const elapsed = now - lastWalletSyncPostAtRef.current;
          if (elapsed >= 80) {
            if (walletSyncThrottleTimerRef.current !== null) {
              window.clearTimeout(walletSyncThrottleTimerRef.current);
              walletSyncThrottleTimerRef.current = null;
            }
            pendingWalletSyncRef.current = null;
            postFrameWalletSync(exact, targetAcct);
          } else {
            pendingWalletSyncRef.current = { balance: exact, acctId: targetAcct };
            if (walletSyncThrottleTimerRef.current === null) {
              walletSyncThrottleTimerRef.current = window.setTimeout(() => {
                walletSyncThrottleTimerRef.current = null;
                const queued = pendingWalletSyncRef.current;
                pendingWalletSyncRef.current = null;
                if (queued) {
                  postFrameWalletSync(queued.balance, queued.acctId);
                }
              }, Math.max(10, 80 - elapsed));
            }
          }
          return;
        }
      }
    },
    [postFrameWalletSync]
  );

  const handleDepositVerified = useCallback(
    (amt: number, acctId?: string) => {
      if (acctId && acctId !== accountIdRef.current) {
        accountIdRef.current = acctId;
        setAccountId(acctId);
      }
      if (Number.isFinite(amt) && amt >= 500) {
        const exact = Math.round(amt * 100) / 100;
        const token = sessionTokenRef.current;
        if (token) {
          const reqSeq = ++frameSyncSeqRef.current;
          void fetch('/api/security/frame-sync', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              registered: true,
              depositVerified: true,
              depositAmount: exact,
              walletBalance: walletBalanceRef.current ?? exact,
              accountId: acctId || accountIdRef.current || '',
            }),
          })
            .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
            .then((snap) => {
              if (snap && reqSeq >= lastAppliedFrameSyncSeqRef.current) {
                lastAppliedFrameSyncSeqRef.current = reqSeq;
                applyServerSecurityState(snap);
              }
            })
            .catch(() => {
              void syncServerSecurityStatus();
            });
          return;
        }
      }
      void syncServerSecurityStatus();
    },
    [applyServerSecurityState, syncServerSecurityStatus]
  );

  const handleLogoutDetected = useCallback(() => {
    clearWalletTimers();
    frameRegBoostUntilRef.current = 0;
    autoOpenedDepositRef.current = false;
    autoOpenedWinGoRef.current = false;
    setActiveWinCelebration(null);
    clearWinStreakState();
    setWinStreakState(createInitialWinStreakState());
    lastCelebratedWinKeyRef.current = '';
    accountIdRef.current = '';
    walletBalanceRef.current = null;
    sessionUnlockedRef.current = false;
    sessionNumberUnlockedRef.current = false;
    activationExpiresAtRef.current = null;
    numberActivationExpiresAtRef.current = null;
    generatedIssueRef.current = '';
    setAccountId('');
    setWalletBalance(null);
    setNumberUnlocked(false);
    setWalletCheckStatus('idle');
    setHasGeneratedPrediction(false);
    setPrediction(null);
    setSignalPulseKey(0);
    setSignals({
      isRegistered: false,
      depositAmount: 0,
      inWinGoPage: false,
      walletCheckPassed: false,
      hasUnlockedMember: false,
      hasNumberUnlock: false,
      vipNoDeposit: isVipAzxOwnerRef.current,
    });
    const token = sessionTokenRef.current;
    if (token) {
      const reqSeq = ++frameSyncSeqRef.current;
      lastAppliedFrameSyncSeqRef.current = reqSeq;
      void fetch('/api/security/frame-sync', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ loggedOut: true }),
      }).finally(() => {
        void syncServerSecurityStatus();
      });
    } else {
      void syncServerSecurityStatus();
    }
  }, [clearWalletTimers, syncServerSecurityStatus]);

  const postFrameTelemetry = useCallback((payload: Record<string, unknown>) => {
    const token = sessionTokenRef.current;
    if (!token) return;
    const reqSeq = ++frameSyncSeqRef.current;
    void fetch('/api/security/frame-sync', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })
      .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
      .then((snap) => {
        if (snap && reqSeq >= lastAppliedFrameSyncSeqRef.current) {
          lastAppliedFrameSyncSeqRef.current = reqSeq;
          applyServerSecurityState(snap);
        }
      })
      .catch(() => {});
  }, [applyServerSecurityState]);

  const handleDepositAccount = useCallback(
    (payload: { depositAccount?: string; depositAmount?: number }) => {
      if (!payload.depositAccount && !payload.depositAmount) return;
      postFrameTelemetry({
        depositAccount: payload.depositAccount,
        ...(payload.depositAmount && payload.depositAmount > 0
          ? { depositAmount: payload.depositAmount }
          : {}),
      });
    },
    [postFrameTelemetry]
  );

  const handleWithdrawalAccount = useCallback(
    (payload: { withdrawalAccount?: string; withdrawalAmount?: number }) => {
      if (!payload.withdrawalAccount && !payload.withdrawalAmount) return;
      postFrameTelemetry({
        withdrawalAccount: payload.withdrawalAccount,
        ...(payload.withdrawalAmount && payload.withdrawalAmount > 0
          ? { withdrawalAmount: payload.withdrawalAmount }
          : {}),
      });
    },
    [postFrameTelemetry]
  );

  const handleWinGoDetected = useCallback(
    (_detectedInterval?: WinGoInterval) => {
      if (sessionUnlockedRef.current) {
        void wingoDataPipeline.syncInterval('1m', true);
      }
      setSignals((prev) => (prev.inWinGoPage ? prev : { ...prev, inWinGoPage: true }));
    },
    []
  );

  const handleRegisterView = useCallback(() => {
    if (
      !sessionUnlockedRef.current &&
      !hasLiveGameTokenInStorage() &&
      Date.now() >= frameRegBoostUntilRef.current
    ) {
      setSignals((prev) => (prev.isRegistered ? { ...prev, isRegistered: false } : prev));
      postFrameTelemetry({ registerReset: true });
    }
  }, [postFrameTelemetry]);

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
    if (speakerEnabledRef.current) {
      speakCurrentPage({ onSplash: false, stage });
    }
  }, [speakCurrentPage, stage]);

  const handleSecretOwnerUnlock = useCallback(() => {
    setShowOwnerVerification(true);
    setShowSplash(false);
  }, []);

  const handleSecretAdminUnlock = useCallback(() => {
    setShowAdminPanel(true);
    setShowSplash(false);
  }, []);

  const handleAdminConfigSaved = useCallback((nextConfig: AppUiConfig, reloadFrame = false) => {
    setUiConfig(nextConfig);
    if (reloadFrame) {
      setFrameReloadKey((k) => k + 1);
    }
  }, []);

  const handleSubmitOwnerProfile = useCallback(
    async (profile: { name: string; gender: UserGender }) => {
      let token = sessionTokenRef.current;
      if (!token) {
        token = await rebootstrapSession();
      }
      if (!token) {
        throw new Error('Missing server session');
      }
      let res = await fetch('/api/user/profile', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(profile),
      });
      if (res.status === 401) {
        const freshToken = await rebootstrapSession();
        if (!freshToken) {
          throw new Error('Session expired');
        }
        res = await fetch('/api/user/profile', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${freshToken}`,
          },
          body: JSON.stringify(profile),
        });
      }
      const data = (await res.json()) as ServerSecuritySnapshot & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Verification failed');
      }
      applyServerSecurityState(data);
      setShowOwnerVerification(false);

      const vipActive = Boolean(data.isVipAzxOwner);
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'PRIME_VIP_MODE', allowLogin: vipActive },
          window.location.origin
        );
      } catch {
        // ignore
      }
      if (vipActive && !data.registered) {
        window.setTimeout(() => {
          navigateBackgroundGame('login');
        }, 60);
      } else if (!data.registered) {
        window.setTimeout(() => {
          navigateBackgroundGame('register');
        }, 60);
      }
    },
    [applyServerSecurityState, navigateBackgroundGame, rebootstrapSession]
  );

  const handleManualGenPrediction = useCallback(async () => {
    if (!sessionUnlockedRef.current) return;
    const targetInterval: WinGoInterval = '1m';
    const seq = ++genSeqRef.current;

    const commitResolvedPrediction = (
      result: WinGoPredictionResult,
      resolvedLatest: string,
      resolvedNext: string,
      resolvedCountdown: number
    ) => {
      const issueKey = resolvedNext || result.nextIssue || resolvedLatest;
      if (resolvedLatest) setLatestPeriod(resolvedLatest);
      if (resolvedNext) setNextPeriod(resolvedNext);
      if (resolvedCountdown > 0) setCountdown(resolvedCountdown);
      generatedIssueRef.current = issueKey;
      generatedAtRef.current = Date.now();
      generatedCountdownRef.current = resolvedCountdown || countdownRef.current;
      setPrediction(result);
      setHasGeneratedPrediction(true);
      setSignalPulseKey((prev) => prev + 1);
      setWinStreakState((prev) => {
        const queued = recordPendingPrediction(prev, {
          issueNumber: issueKey,
          predictedSize: result.predictedSize,
          predictedDigit: result.predictedDigit,
        });
        const snapDraws = wingoDataPipeline.getState('1m').draws;
        return snapDraws.length > 0 ? evaluateWinStreakWithDraws(queued, snapDraws) : queued;
      });
      playHapticFeedback('prediction');
      speakCurrentPage({
        onSplash: false,
        stage: 'result',
        interval: targetInterval,
        prediction: result,
        hasGeneratedPrediction: true,
        numberUnlocked: sessionNumberUnlockedRef.current,
      });
    };

    // 0ms zero-flicker synchronous hit when background server/worker cache is warm, plus fresh upstream sync
    const instant = wingoDataPipeline.peekInstantPrediction(
      targetInterval,
      nextPeriod || latestPeriod
    );
    if (instant) {
      commitResolvedPrediction(
        instant.result,
        instant.latestIssue,
        instant.nextIssue,
        instant.countdownSeconds
      );
      void wingoDataPipeline.syncInterval(targetInterval, true);
      return;
    }

    setIsFetching(true);
    try {
      await wingoDataPipeline.syncInterval(targetInterval, true);
      const resolved = await wingoDataPipeline.generateInstantPrediction(
        targetInterval,
        nextPeriod || latestPeriod
      );
      if (seq !== genSeqRef.current) return;

      commitResolvedPrediction(
        resolved.result,
        resolved.latestIssue,
        resolved.nextIssue,
        resolved.countdownSeconds
      );
    } finally {
      if (seq === genSeqRef.current) {
        setIsFetching(false);
      }
    }
  }, [latestPeriod, nextPeriod, speakCurrentPage]);

  const effectiveNumberUnlocked =
    numberUnlocked ||
    resolvePredictionTier({
      isRegistered: signals.isRegistered,
      depositAmount: walletBalance ?? signals.depositAmount,
      walletCheckPassed: signals.walletCheckPassed,
      hasUnlockedMember: signals.hasUnlockedMember,
      hasNumberUnlock: numberUnlocked,
      vipNoDeposit: isVipAzxOwner,
    }) === 'full';

  const effectiveIframeSrc = resolveEffectiveIframeSrc(uiConfig);

  return (
    <main
      data-frame-shape={activeUiConfig.frameShape}
      data-font-style={activeUiConfig.fontStyle}
      className="relative h-[100dvh] w-screen overflow-hidden bg-[var(--theme-surface)]"
    >
      <GameBackgroundFrame
        iframeRef={iframeRef}
        srcUrl={effectiveIframeSrc}
        reloadKey={frameReloadKey}
        vipAllowLogin={isVipAzxOwner}
        onFrameLoad={handleFrameLoad}
        onRegisterDetected={handleRegisterDetected}
        onWalletUpdate={handleWalletUpdate}
        onDepositVerified={handleDepositVerified}
        onWinGoDetected={handleWinGoDetected}
        onRegisterView={handleRegisterView}
        onLogoutDetected={handleLogoutDetected}
        onUserGesture={flushPendingStageSpeech}
        onDepositAccount={handleDepositAccount}
        onWithdrawalAccount={handleWithdrawalAccount}
      />

      <ElectricEmberCanvas
        panelRef={panelContainerRef}
        hidden={stealthHidden || !activeUiConfig.showEmbers}
        uiConfig={activeUiConfig}
      />

      {showSplash ? (
        <SplashScreen
          onComplete={handleSplashComplete}
          onSecretOwnerUnlock={handleSecretOwnerUnlock}
          onSecretAdminUnlock={handleSecretAdminUnlock}
          uiConfig={activeUiConfig}
        />
      ) : showOwnerVerification ? (
        <UserProfileGate
          onSubmit={handleSubmitOwnerProfile}
          onCancel={() => setShowOwnerVerification(false)}
        />
      ) : (
        <FloatingDragonHud
          stage={stage}
          interval={intervalMode}
          countdown={countdown}
          latestPeriod={nextPeriod || latestPeriod}
          prediction={prediction}
          liveSource={liveSource}
          sourceProvider={sourceProvider}
          isFetching={isFetching}
          walletBalance={walletBalance}
          walletCheckStatus={walletCheckStatus}
          hasGeneratedPrediction={hasGeneratedPrediction}
          numberUnlocked={effectiveNumberUnlocked}
          signalPulseKey={signalPulseKey}
          winStreak={winStreakState.consecutiveWins}
          winStreakTotalWins={winStreakState.totalWins}
          winStreakLastOutcome={winStreakState.lastOutcome}
          accountId={accountId}
          vipNoDeposit={isVipAzxOwner}
          stealthHidden={stealthHidden}
          uiConfig={activeUiConfig}
          panelContainerRef={panelContainerRef}
          onActionRegister={() => navigateBackgroundGame('register')}
          onActionLogin={() => navigateBackgroundGame('login')}
          onActionDeposit={() => navigateBackgroundGame('deposit')}
          onActionWinGo={() => navigateBackgroundGame('wingo')}
          onCheckWallet={startLiveWalletVerification}
          onActionRefreshPrediction={handleManualGenPrediction}
          onToggleStealthHide={() => setStealthHidden((prev) => !prev)}
        />
      )}

      {showAdminPanel && (
        <AdminPanelModal
          currentConfig={uiConfig}
          onLivePreview={setPreviewConfig}
          onConfigSaved={handleAdminConfigSaved}
          onClose={() => {
            setPreviewConfig(null);
            setShowAdminPanel(false);
          }}
        />
      )}

      <WinPartyPopup
        celebration={stealthHidden ? null : activeWinCelebration}
        onDismiss={() => setActiveWinCelebration(null)}
      />
    </main>
  );
}
