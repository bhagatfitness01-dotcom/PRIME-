/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ElectricEmberCanvas } from './components/ElectricEmberCanvas';
import { FloatingDragonHud } from './components/FloatingDragonHud';
import { GameBackgroundFrame } from './components/GameBackgroundFrame';
import { SplashScreen } from './components/SplashScreen';
import { UserProfileGate } from './components/UserProfileGate';
import { installClientAntiCrackShield } from './utils/clientShield';
import {
  computeCountdown,
  formatActivationTimer,
  hasLiveGameTokenInStorage,
  isActivationActive,
  resolveHudStage,
  shouldOpenMemberVerification,
  type HudSessionSignals,
  type HudStage,
} from './utils/hudState';
import { playHapticFeedback } from './utils/peacefulSound';
import {
  buildSplashWelcomeMessage,
  buildStageAnnouncement,
  speakBilingual,
  stopSpeaking,
} from './utils/speakerVoice';
import { validateUserProfileInput, type UserGender } from './utils/userProfile';
import { wingoDataPipeline } from './utils/wingoDataPipeline';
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
  profileCompleted?: boolean;
  userName?: string;
  userGender?: UserGender | '';
  isVipAzxOwner?: boolean;
  activeInterval?: WinGoInterval;
  registered?: boolean;
  unlocked?: boolean;
  activationExpiresAt?: number | null;
  accountId?: string;
  walletBalance?: number | null;
  inWinGoPage?: boolean;
  serverNowMs?: number;
}

const PRIME_LOCAL_PROFILE_KEY = 'prime_verified_profile_v1';

interface LocalVerifiedProfile {
  name: string;
  gender: UserGender;
  isVipAzxOwner: boolean;
  gameRegistered: boolean;
}

function readLocalVerifiedProfile(): LocalVerifiedProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PRIME_LOCAL_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      name?: unknown;
      gender?: unknown;
      gameRegistered?: unknown;
    } | null;
    const check = validateUserProfileInput({
      name: typeof parsed?.name === 'string' ? parsed.name : '',
      gender: typeof parsed?.gender === 'string' ? parsed.gender : '',
    });
    if (!check.ok) return null;
    return {
      name: check.name,
      gender: check.gender,
      isVipAzxOwner: check.isVipAzxOwner,
      gameRegistered: parsed?.gameRegistered === true,
    };
  } catch {
    return null;
  }
}

function writeLocalVerifiedProfile(
  name: string,
  gender: string,
  gameRegistered: boolean = false
): void {
  if (typeof window === 'undefined') return;
  const check = validateUserProfileInput({ name, gender });
  if (!check.ok) return;
  try {
    window.localStorage.setItem(
      PRIME_LOCAL_PROFILE_KEY,
      JSON.stringify({ name: check.name, gender: check.gender, gameRegistered })
    );
  } catch {
    // ignore storage quota / private mode error
  }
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

  const initialLocalProfile = readLocalVerifiedProfile();
  const [showSplash, setShowSplash] = useState(() => !autostart);
  const [profileCompleted, setProfileCompleted] = useState<boolean>(() =>
    Boolean(initialLocalProfile?.gameRegistered) &&
    !initialLocalProfile?.isVipAzxOwner &&
    hasLiveGameTokenInStorage()
  );
  const [userName, setUserName] = useState<string>(() =>
    initialLocalProfile?.isVipAzxOwner ? '' : (initialLocalProfile?.name ?? '')
  );
  const [userGender, setUserGender] = useState<UserGender | ''>(() =>
    initialLocalProfile?.isVipAzxOwner ? '' : (initialLocalProfile?.gender ?? '')
  );
  const [isVipAzxOwner, setIsVipAzxOwner] = useState<boolean>(() => Boolean(initialLocalProfile?.isVipAzxOwner));
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string>('');
  const [stealthHidden, setStealthHidden] = useState(false);
  const speakerEnabled = true;

  const [signals, setSignals] = useState<HudSessionSignals>({
    isRegistered: false,
    depositAmount: 0,
    inWinGoPage: false,
    walletCheckPassed: false,
    hasUnlockedMember: false,
    vipNoDeposit: false,
  });

  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [walletCheckStatus, setWalletCheckStatus] = useState<
    'idle' | 'checking' | 'verified' | 'empty'
  >('idle');
  const [hasGeneratedPrediction, setHasGeneratedPrediction] = useState<boolean>(false);
  const [accountId, setAccountId] = useState<string>('');
  const [activationExpiresAt, setActivationExpiresAt] = useState<number | null>(null);
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());

  const stage: HudStage = resolveHudStage({ ...signals, vipNoDeposit: isVipAzxOwner });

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

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const panelContainerRef = useRef<HTMLDivElement | null>(null);
  const genSeqRef = useRef<number>(0);
  const sessionTokenRef = useRef<string | null>(null);
  const accountIdRef = useRef<string>('');
  const walletBalanceRef = useRef<number | null>(null);
  const sessionUnlockedRef = useRef<boolean>(false);
  const activationExpiresAtRef = useRef<number | null>(null);
  const serverClockOffsetRef = useRef<number>(0);
  const speakerEnabledRef = useRef<boolean>(speakerEnabled);
  const splashWelcomedRef = useRef<boolean>(false);
  const prevStageRef = useRef<HudStage>(stage);
  const prevNavStageRef = useRef<HudStage>(stage);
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
  const localProfileSyncedSidRef = useRef<string>('');
  const hasSubmittedProfileThisPageRef = useRef<boolean>(false);
  const frameSyncSeqRef = useRef<number>(0);
  const lastAppliedFrameSyncSeqRef = useRef<number>(0);
  const userNameRef = useRef<string>(userName);
  const userGenderRef = useRef<UserGender | ''>(userGender);
  const lastHapticTickKeyRef = useRef<string>('');
  useEffect(() => {
    userNameRef.current = userName;
    userGenderRef.current = userGender;
  }, [userGender, userName]);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    saveWinStreakState(winStreakState);
  }, [winStreakState]);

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
  }, [speakerEnabled]);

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
  const isVipAzxOwnerRef = useRef<boolean>(isVipAzxOwner);
  useEffect(() => {
    isVipAzxOwnerRef.current = isVipAzxOwner;
  }, [isVipAzxOwner]);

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

      const localCachedProfile = readLocalVerifiedProfile();
      const serverRegistered = Boolean(status.registered);
      const hasLiveToken = hasLiveGameTokenInStorage();
      const effectiveRegistered =
        serverRegistered || (Boolean(localCachedProfile?.gameRegistered) && hasLiveToken);

      if (localCachedProfile?.gameRegistered && !serverRegistered && !hasLiveToken) {
        writeLocalVerifiedProfile(localCachedProfile.name, localCachedProfile.gender, false);
      }

      if (status.profileCompleted === true) {
        if (typeof status.userName === 'string' && status.userName) {
          setUserName(status.userName);
          userNameRef.current = status.userName;
        }
        if (typeof status.userGender === 'string' && status.userGender) {
          setUserGender(status.userGender);
          userGenderRef.current = status.userGender;
        }
        const resolvedVip =
          typeof status.isVipAzxOwner === 'boolean'
            ? status.isVipAzxOwner
            : isVipAzxOwnerRef.current;
        if (typeof status.isVipAzxOwner === 'boolean') {
          isVipAzxOwnerRef.current = status.isVipAzxOwner;
          setIsVipAzxOwner(status.isVipAzxOwner);
        }
        const requireGate = shouldOpenMemberVerification({
          isGameRegistered: effectiveRegistered,
          hasSubmittedProfileThisPage: hasSubmittedProfileThisPageRef.current,
          isVipAzxOwner: resolvedVip,
        });
        setProfileCompleted(!requireGate);
        if (effectiveRegistered && status.userName && status.userGender) {
          writeLocalVerifiedProfile(status.userName, status.userGender, true);
        }
      } else if (
        status.profileCompleted === false &&
        effectiveRegistered &&
        localCachedProfile &&
        !localCachedProfile.isVipAzxOwner
      ) {
        // Non-VIP registered in KhelV in this browser: silently restore verified profile to server session
        setProfileCompleted(true);
        setUserName(localCachedProfile.name);
        setUserGender(localCachedProfile.gender);
        userNameRef.current = localCachedProfile.name;
        userGenderRef.current = localCachedProfile.gender;
        isVipAzxOwnerRef.current = localCachedProfile.isVipAzxOwner;
        setIsVipAzxOwner(localCachedProfile.isVipAzxOwner);
        const sidKey = status.sid || sessionTokenRef.current || 'default';
        if (sessionTokenRef.current && localProfileSyncedSidRef.current !== sidKey) {
          localProfileSyncedSidRef.current = sidKey;
          void fetch('/api/user/profile', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionTokenRef.current}`,
            },
            body: JSON.stringify({
              name: localCachedProfile.name,
              gender: localCachedProfile.gender,
            }),
          })
            .then((res) => (res.ok ? (res.json() as Promise<ServerSecuritySnapshot>) : null))
            .then((saved) => {
              if (saved?.ok && typeof saved.isVipAzxOwner === 'boolean') {
                isVipAzxOwnerRef.current = saved.isVipAzxOwner;
                setIsVipAzxOwner(saved.isVipAzxOwner);
              }
            })
            .catch(() => {});
        }
      } else {
        if (typeof status.userName === 'string' && status.userName) {
          setUserName(status.userName);
          userNameRef.current = status.userName;
        }
        if (typeof status.userGender === 'string') {
          setUserGender(status.userGender);
          userGenderRef.current = status.userGender;
        }
        const resolvedVip =
          typeof status.isVipAzxOwner === 'boolean'
            ? status.isVipAzxOwner
            : Boolean(localCachedProfile?.isVipAzxOwner ?? isVipAzxOwnerRef.current);
        if (typeof status.isVipAzxOwner === 'boolean') {
          isVipAzxOwnerRef.current = status.isVipAzxOwner;
          setIsVipAzxOwner(status.isVipAzxOwner);
        }
        const requireGate = shouldOpenMemberVerification({
          isGameRegistered: effectiveRegistered,
          hasSubmittedProfileThisPage: hasSubmittedProfileThisPageRef.current,
          isVipAzxOwner: resolvedVip,
        });
        if (requireGate) {
          setProfileCompleted(false);
        }
      }

      const nextExpiry =
        typeof status.activationExpiresAt === 'number' && Number.isFinite(status.activationExpiresAt)
          ? status.activationExpiresAt
          : status.activationExpiresAt === null
            ? null
            : activationExpiresAtRef.current;

      const wasUnlocked = sessionUnlockedRef.current;
      const expiryValid = nextExpiry === null || isActivationActive(nextExpiry, effectiveNow);
      const isUnlockedNow = Boolean(status.unlocked && expiryValid);
      sessionUnlockedRef.current = isUnlockedNow;
      activationExpiresAtRef.current = isUnlockedNow ? nextExpiry : null;
      setActivationExpiresAt(isUnlockedNow ? nextExpiry : null);
      setClockNowMs(effectiveNow);

      if (isUnlockedNow) {
        setWalletCheckStatus('verified');
        if (!wasUnlocked) {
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

      const keepOptimisticReg = Date.now() < frameRegBoostUntilRef.current;
      const vipFlag =
        typeof status.isVipAzxOwner === 'boolean'
          ? status.isVipAzxOwner
          : localCachedProfile
            ? localCachedProfile.isVipAzxOwner
            : isVipAzxOwnerRef.current;
      setSignals((prev) => ({
        isRegistered: Boolean(status.registered || isUnlockedNow || (keepOptimisticReg && prev.isRegistered)),
        depositAmount:
          typeof status.walletBalance === 'number' && Number.isFinite(status.walletBalance)
            ? status.walletBalance
            : prev.depositAmount,
        inWinGoPage: Boolean(status.inWinGoPage || prev.inWinGoPage),
        walletCheckPassed: isUnlockedNow,
        hasUnlockedMember: isUnlockedNow,
        vipNoDeposit: vipFlag,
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
    if (showSplash || !profileCompleted) {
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
  }, [intervalMode, profileCompleted, showSplash, stage]);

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

      // Smoothly apply Gemini AI consensus upgrade for the currently GEN-revealed issue only
      if (
        hasGeneratedPredictionRef.current &&
        generatedIssueRef.current === targetIssue &&
        snap.precomputedResult &&
        snap.precomputedResult.nextIssue === targetIssue &&
        snap.precomputedResult.aiEnhanced &&
        !predictionRef.current?.aiEnhanced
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
      setClockNowMs(syncedNow);

      if (stageRef.current === 'result' && rem >= 1 && rem <= 5) {
        const periodKey = nextPeriodRef.current || latestPeriodRef.current || 'live';
        const hapticKey = `${activeIv}:${periodKey}:${rem}`;
        if (lastHapticTickKeyRef.current !== hapticKey) {
          lastHapticTickKeyRef.current = hapticKey;
          playHapticFeedback('countdown');
        }
      }

      const activeExpiry = activationExpiresAtRef.current;
      if (sessionUnlockedRef.current && activeExpiry && syncedNow >= activeExpiry) {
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

  // React in 0ms to SSE server-pushed session state transitions (Register -> Deposit -> Unlock)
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
        activationExpiresAt: sess.activationExpiresAt,
        accountId: sess.accountId,
        walletBalance: sess.walletBalance,
      });
    });
    return unsubSession;
  }, [applyServerSecurityState]);

  const navigateBackgroundGame = useCallback(
    (target: 'login' | 'register' | 'deposit' | 'wingo') => {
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

  // Auto-open Deposit (#/wallet/Recharge) for simple users right after registration, and WinGo 1 Min on unlock
  useEffect(() => {
    const prevStage = prevNavStageRef.current;
    prevNavStageRef.current = stage;

    if (stage === 'register') {
      autoOpenedDepositRef.current = false;
      autoOpenedWinGoRef.current = false;
      return;
    }

    if (
      stage === 'add_balance' &&
      prevStage === 'register' &&
      !isVipAzxOwnerRef.current &&
      !autoOpenedDepositRef.current
    ) {
      autoOpenedDepositRef.current = true;
      const t = window.setTimeout(() => {
        if (stageRef.current === 'add_balance' && !isVipAzxOwnerRef.current) {
          navigateBackgroundGame('deposit');
        }
      }, 120);
      return () => window.clearTimeout(t);
    }

    if (stage !== 'result') {
      autoOpenedWinGoRef.current = false;
      return;
    }
    if (!autoOpenedWinGoRef.current) {
      autoOpenedWinGoRef.current = true;
      navigateBackgroundGame('wingo');
    }
  }, [stage, navigateBackgroundGame]);

  const handleFrameLoad = useCallback(() => {
    if (stageRef.current === 'result') {
      navigateBackgroundGame('wingo');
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
      if (userNameRef.current && userGenderRef.current) {
        writeLocalVerifiedProfile(userNameRef.current, userGenderRef.current, true);
      }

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
    autoOpenedWinGoRef.current = false;
    hasSubmittedProfileThisPageRef.current = false;
    setProfileCompleted(false);
    clearWinStreakState();
    setWinStreakState(createInitialWinStreakState());
    if (userNameRef.current && userGenderRef.current) {
      writeLocalVerifiedProfile(userNameRef.current, userGenderRef.current, false);
    }
    accountIdRef.current = '';
    walletBalanceRef.current = null;
    sessionUnlockedRef.current = false;
    activationExpiresAtRef.current = null;
    generatedIssueRef.current = '';
    setAccountId('');
    setWalletBalance(null);
    setActivationExpiresAt(null);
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

  const handleSubmitProfile = useCallback(
    async ({ name, gender }: { name: string; gender: UserGender }) => {
      setIsSavingProfile(true);
      setProfileError('');
      try {
        let token = sessionTokenRef.current;
        if (!token) {
          token = await rebootstrapSession();
        }
        if (!token) {
          setProfileError('Session initialization failed. Please try again.');
          return;
        }
        const liveTokenPresent = hasLiveGameTokenInStorage();
        let res = await fetch('/api/user/profile', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ name, gender, hasLiveGameToken: liveTokenPresent }),
        });
        if (res.status === 401) {
          token = await rebootstrapSession();
          if (token) {
            res = await fetch('/api/user/profile', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ name, gender, hasLiveGameToken: liveTokenPresent }),
            });
          }
        }
        const data = (await res.json()) as ServerSecuritySnapshot & { error?: string };
        if (!res.ok || !data?.ok) {
          setProfileError(data?.error || 'Could not save profile.');
          return;
        }
        hasSubmittedProfileThisPageRef.current = true;
        const nextVip = Boolean(data.isVipAzxOwner);
        if (!nextVip && !liveTokenPresent) {
          frameRegBoostUntilRef.current = 0;
          autoOpenedDepositRef.current = false;
        }
        applyServerSecurityState(data);
        writeLocalVerifiedProfile(
          data.userName || name,
          data.userGender || gender,
          Boolean(data.registered)
        );
        setProfileCompleted(true);
        requestLiveWalletCheck(true);
        if (iframeRef.current?.contentWindow) {
          try {
            iframeRef.current.contentWindow.postMessage(
              { type: 'PRIME_VIP_MODE', allowLogin: nextVip },
              window.location.origin
            );
          } catch {
            // ignore
          }
        }
        if (nextVip && liveTokenPresent && !data.registered) {
          handleRegisterDetected();
        } else if (!nextVip && (!data.registered || !liveTokenPresent)) {
          navigateBackgroundGame('register');
        }
      } catch {
        setProfileError('Network error while saving profile.');
      } finally {
        setIsSavingProfile(false);
      }
    },
    [applyServerSecurityState, handleRegisterDetected, navigateBackgroundGame, rebootstrapSession, requestLiveWalletCheck]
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
      !isVipAzxOwnerRef.current &&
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
    if (speakerEnabledRef.current && profileCompleted) {
      speakCurrentPage({ onSplash: false, stage });
    }
  }, [profileCompleted, speakCurrentPage, stage]);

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

  const activationTimerText = formatActivationTimer(activationExpiresAt, clockNowMs);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#020614]">
      <GameBackgroundFrame
        iframeRef={iframeRef}
        vipAllowLogin={profileCompleted && isVipAzxOwner}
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

      <ElectricEmberCanvas panelRef={panelContainerRef} hidden={stealthHidden || !profileCompleted} />

      {showSplash ? (
        <SplashScreen onComplete={handleSplashComplete} />
      ) : !profileCompleted ? (
        <UserProfileGate
          initialName={isVipAzxOwner ? '' : userName}
          initialGender={isVipAzxOwner ? '' : userGender}
          isSubmitting={isSavingProfile}
          errorMessage={profileError}
          onSubmitProfile={handleSubmitProfile}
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
          signalPulseKey={signalPulseKey}
          winStreak={winStreakState.consecutiveWins}
          winStreakTotalWins={winStreakState.totalWins}
          winStreakLastOutcome={winStreakState.lastOutcome}
          accountId={accountId}
          activationTimerText={activationTimerText}
          vipNoDeposit={isVipAzxOwner}
          stealthHidden={stealthHidden}
          panelContainerRef={panelContainerRef}
          onActionLogin={() => {
            if (iframeRef.current?.contentWindow && isVipAzxOwnerRef.current) {
              try {
                iframeRef.current.contentWindow.postMessage(
                  { type: 'PRIME_VIP_MODE', allowLogin: true },
                  window.location.origin
                );
              } catch {
                // ignore
              }
            }
            navigateBackgroundGame('login');
          }}
          onActionRegister={() => navigateBackgroundGame('register')}
          onActionDeposit={() => navigateBackgroundGame('deposit')}
          onActionWinGo={() => navigateBackgroundGame('wingo')}
          onCheckWallet={startLiveWalletVerification}
          onActionRefreshPrediction={handleManualGenPrediction}
          onToggleStealthHide={() => setStealthHidden((prev) => !prev)}
        />
      )}
    </main>
  );
}
