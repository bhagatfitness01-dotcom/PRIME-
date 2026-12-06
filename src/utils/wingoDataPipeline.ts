import {
  WINGO_INTERVALS,
  buildMemoKey,
  getCachedWinGoPrediction,
  getWinGoPeriodSeconds,
  normalizeWinGoInterval,
  runWinGoPredictionAsync,
  type WinGoDraw,
  type WinGoInterval,
  type WinGoPredictionResult,
} from './wingoEngine';

export interface ApiWinGoPayload {
  ok: boolean;
  locked?: boolean;
  numberLocked?: boolean;
  unchanged?: boolean;
  source?: 'live' | 'sync-buffer';
  sourceProvider?: 'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer';
  interval: WinGoInterval;
  latestIssue: string;
  nextIssue: string;
  countdownSeconds: number;
  currentEndTime?: number;
  serverNowMs?: number;
  totalApiResultsAnalyzed?: number;
  draws?: WinGoDraw[];
  serverPrediction?: WinGoPredictionResult | null;
  integritySig?: string;
  version?: number;
  timestamp?: number;
  sessionRegistered?: boolean;
  sessionUnlocked?: boolean;
  sessionNumberUnlocked?: boolean;
  sessionAccountId?: string;
  sessionWalletBalance?: number | null;
  sessionActivationExpiresAt?: number | null;
  sessionNumberActivationExpiresAt?: number | null;
  isVipAzxOwner?: boolean;
}

export interface SessionSyncPayload {
  registered: boolean;
  unlocked: boolean;
  numberUnlocked: boolean;
  accountId: string;
  walletBalance: number | null;
  activationExpiresAt: number | null;
  numberActivationExpiresAt: number | null;
  isVipAzxOwner?: boolean;
}

export interface IntervalPipelineState {
  interval: WinGoInterval;
  locked: boolean;
  source: 'live' | 'sync-buffer';
  sourceProvider: 'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer';
  latestIssue: string;
  nextIssue: string;
  countdownSeconds: number;
  currentEndTime?: number;
  serverClockOffsetMs: number;
  version: number;
  draws: WinGoDraw[];
  serverPrediction: WinGoPredictionResult | null;
  integritySig?: string;
  precomputedKey: string;
  precomputedResult: WinGoPredictionResult | null;
  lastSyncedAt: number;
}

export interface PipelineDeps {
  fetchPayload: (
    interval: WinGoInterval,
    sinceVersion: number,
    forceRefresh?: boolean
  ) => Promise<ApiWinGoPayload | null>;
  computePrediction: (
    draws: WinGoDraw[],
    interval: WinGoInterval,
    nextIssue: string
  ) => Promise<WinGoPredictionResult>;
  createEventSource?: (url: string) => EventSource | null;
}

export type PipelineUpdateListener = (
  interval: WinGoInterval,
  state: Readonly<IntervalPipelineState>
) => void;

export type PipelineSessionListener = (session: Readonly<SessionSyncPayload>) => void;

function makeEmptyState(interval: WinGoInterval): IntervalPipelineState {
  return {
    interval,
    locked: true,
    source: 'sync-buffer',
    sourceProvider: 'sync-buffer',
    latestIssue: '',
    nextIssue: '',
    countdownSeconds: getWinGoPeriodSeconds(interval),
    currentEndTime: undefined,
    serverClockOffsetMs: 0,
    version: 0,
    draws: [],
    serverPrediction: null,
    integritySig: undefined,
    precomputedKey: '',
    precomputedResult: null,
    lastSyncedAt: 0,
  };
}

function buildFallbackSeedDraws(seedIssue: string): WinGoDraw[] {
  const safeSeed = seedIssue || `${Date.now()}`;
  return Array.from({ length: 12 }, (_, idx) => {
    const n = (idx * 7 + safeSeed.charCodeAt(idx % safeSeed.length)) % 10;
    return {
      issueNumber: `${safeSeed}-${idx}`,
      number: n,
      size: n >= 5 ? 'BIG' : 'SMALL',
      colors: n % 2 === 1 ? ['green'] : ['red'],
      primaryColor: n === 0 || n === 5 ? 'VIOLET' : n % 2 === 1 ? 'GREEN' : 'RED',
    };
  });
}

export function createWinGoDataPipeline(customDeps?: Partial<PipelineDeps>) {
  let authToken: string | null = null;
  const usesDefaultFetch = !customDeps?.fetchPayload;

  const defaultFetchPayload = async (
    interval: WinGoInterval,
    sinceVersion: number,
    forceRefresh = false
  ): Promise<ApiWinGoPayload | null> => {
    if (!authToken) return null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId =
      controller && typeof setTimeout !== 'undefined'
        ? setTimeout(() => controller.abort(), 2200)
        : null;

    try {
      const queryParts = [`t=${Date.now()}`];
      if (forceRefresh) {
        queryParts.push('force=1');
      } else if (sinceVersion > 0) {
        queryParts.push(`sinceVersion=${sinceVersion}`);
      }
      const qs = `?${queryParts.join('&')}`;
      const res = await fetch(`/api/wingo/${interval}${qs}`, {
        cache: 'no-store',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as ApiWinGoPayload;
    } catch {
      return null;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  };

  const deps: PipelineDeps = {
    fetchPayload: customDeps?.fetchPayload ?? defaultFetchPayload,
    computePrediction:
      customDeps?.computePrediction ??
      ((draws, interval, nextIssue) => runWinGoPredictionAsync(draws, interval, nextIssue, false)),
    createEventSource:
      customDeps?.createEventSource ??
      ((url) =>
        typeof window !== 'undefined' && typeof EventSource !== 'undefined'
          ? new EventSource(url)
          : null),
  };

  const stateByInterval: Record<WinGoInterval, IntervalPipelineState> = {
    '30s': makeEmptyState('30s'),
    '1m': makeEmptyState('1m'),
    '3m': makeEmptyState('3m'),
    '5m': makeEmptyState('5m'),
  };

  const inFlightFetch: Partial<Record<WinGoInterval, Promise<IntervalPipelineState>>> = {};
  let fetchSeqCounter = 0;
  const latestForceFetchSeq: Record<WinGoInterval, number> = {
    '30s': 0,
    '1m': 0,
    '3m': 0,
    '5m': 0,
  };
  const inFlightPrecompute: Partial<
    Record<WinGoInterval, { key: string; promise: Promise<WinGoPredictionResult> }>
  > = {};
  const listeners = new Set<PipelineUpdateListener>();
  const sessionListeners = new Set<PipelineSessionListener>();

  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  let aiConfigured: boolean | null = null;
  const aiCheckedKeys = new Set<string>();

  const notifySession = (payload: ApiWinGoPayload) => {
    if (
      typeof payload.sessionRegistered !== 'boolean' &&
      typeof payload.sessionUnlocked !== 'boolean' &&
      typeof payload.sessionNumberUnlocked !== 'boolean' &&
      typeof payload.isVipAzxOwner !== 'boolean' &&
      payload.sessionWalletBalance === undefined
    ) {
      return;
    }
    const snapshot: SessionSyncPayload = {
      registered: Boolean(payload.sessionRegistered || payload.sessionUnlocked || payload.sessionNumberUnlocked),
      unlocked: Boolean(payload.sessionUnlocked || payload.sessionNumberUnlocked),
      numberUnlocked: Boolean(payload.sessionNumberUnlocked),
      accountId: typeof payload.sessionAccountId === 'string' ? payload.sessionAccountId : '',
      walletBalance:
        typeof payload.sessionWalletBalance === 'number' && Number.isFinite(payload.sessionWalletBalance)
          ? payload.sessionWalletBalance
          : null,
      activationExpiresAt:
        typeof payload.sessionActivationExpiresAt === 'number' && Number.isFinite(payload.sessionActivationExpiresAt)
          ? payload.sessionActivationExpiresAt
          : null,
      numberActivationExpiresAt:
        typeof payload.sessionNumberActivationExpiresAt === 'number' && Number.isFinite(payload.sessionNumberActivationExpiresAt)
          ? payload.sessionNumberActivationExpiresAt
          : null,
      ...(typeof payload.isVipAzxOwner === 'boolean'
        ? { isVipAzxOwner: payload.isVipAzxOwner }
        : {}),
    };
    for (const listener of sessionListeners) {
      try {
        listener(snapshot);
      } catch {
        // ignore listener failure
      }
    }
  };

  const notify = (interval: WinGoInterval) => {
    const snapshot = stateByInterval[interval];
    for (const listener of listeners) {
      try {
        listener(interval, snapshot);
      } catch {
        // ignore listener failure
      }
    }
  };

  let aiBackoffUntil = 0;

  const preserveExistingAiConsensus = (
    base: WinGoPredictionResult,
    existing: WinGoPredictionResult | null | undefined
  ): WinGoPredictionResult => {
    const ai = existing?.aiEnhanced;
    if (!ai) return base;
    const baseVotes = (base.systemVotes || []).filter((v) => v.id !== 'gemini-ai');
    const mergedVotes = [
      ...baseVotes,
      {
        id: 'gemini-ai',
        label: 'Gemini AI Consensus',
        predictedSize: ai.predictedSize,
        predictedDigit: ai.predictedDigit,
        confidence: ai.confidence,
      },
    ];
    const agreedCount = mergedVotes.filter((v) => v.predictedSize === base.predictedSize).length;
    return {
      ...base,
      systemVotes: mergedVotes,
      systemAgreementCount: agreedCount,
      totalSystems: mergedVotes.length,
      aiEnhanced: ai,
    };
  };

  const enrichWithGeminiAi = async (
    interval: WinGoInterval,
    key: string,
    baseResult: WinGoPredictionResult
  ) => {
    if (!authToken) return;
    if (aiConfigured === null) {
      await checkAiCapability();
    }
    if (aiConfigured !== true || aiCheckedKeys.has(key) || Date.now() < aiBackoffUntil) {
      return;
    }
    aiCheckedKeys.add(key);
    if (aiCheckedKeys.size > 40) {
      const first = aiCheckedKeys.values().next().value;
      if (first) aiCheckedKeys.delete(first);
    }
    try {
      const res = await fetch('/api/wingo/ai-predict', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          interval,
          nextIssue: baseResult.nextIssue,
          ensembleHint: {
            predictedDigit: baseResult.predictedDigit,
            predictedSize: baseResult.predictedSize,
            matchedCode: baseResult.matchedPattern.code,
            matchedHitRate: baseResult.matchedPattern.verifiedHitRate,
            analyzedDrawCount: baseResult.analyzedDrawCount,
            matrixModal: baseResult.matrixModal,
          },
        }),
      });
      if (!res.ok) {
        aiBackoffUntil = Date.now() + 15000;
        return;
      }
      const aiData = (await res.json()) as {
        ok?: boolean;
        predictedDigit?: number;
        predictedSize?: 'BIG' | 'SMALL';
        predictedColor?: 'GREEN' | 'RED' | 'VIOLET';
        confidence?: number;
        model?: string;
        summary?: string;
      };
      if (!aiData.ok || typeof aiData.predictedDigit !== 'number') {
        aiBackoffUntil = Date.now() + 30000;
        return;
      }

      const current = stateByInterval[interval];
      if (current.precomputedKey === key && current.precomputedResult) {
        const blendedStrength = Math.min(
          98,
          Math.max(
            74,
            Math.round(
              current.precomputedResult.signalStrength * 0.55 +
                (aiData.confidence ?? current.precomputedResult.signalStrength) * 0.45
            )
          )
        );
        const aiSize = aiData.predictedSize || (aiData.predictedDigit >= 5 ? 'BIG' : 'SMALL');
        const aiColor = aiData.predictedColor || current.precomputedResult.predictedColor;
        const aiConfidence = aiData.confidence || blendedStrength;
        const baseVotes = (current.precomputedResult.systemVotes || []).filter(
          (v) => v.id !== 'gemini-ai'
        );
        const mergedVotes = [
          ...baseVotes,
          {
            id: 'gemini-ai',
            label: 'Gemini AI Consensus',
            predictedSize: aiSize,
            predictedDigit: aiData.predictedDigit,
            confidence: aiConfidence,
          },
        ];
        const agreedCount = mergedVotes.filter(
          (v) => v.predictedSize === current.precomputedResult!.predictedSize
        ).length;
        current.precomputedResult = {
          ...current.precomputedResult,
          signalStrength: blendedStrength,
          systemVotes: mergedVotes,
          systemAgreementCount: agreedCount,
          totalSystems: mergedVotes.length,
          aiEnhanced: {
            model: aiData.model || 'gemini-4-hydrogen',
            summary: aiData.summary || 'AZ X CORE AI + 500 Matrix',
            predictedDigit: aiData.predictedDigit,
            predictedSize: aiSize,
            predictedColor: aiColor,
            confidence: aiConfidence,
          },
        };
        notify(interval);
      }
    } catch {
      aiBackoffUntil = Date.now() + 15000;
    }
  };

  const scheduleSpeculativePrecompute = (interval: WinGoInterval): Promise<WinGoPredictionResult> | null => {
    const st = stateByInterval[interval];
    if (st.draws.length < 6) return null;

    const targetIssue = st.nextIssue || st.latestIssue;
    const key = buildMemoKey(st.draws, interval, targetIssue);

    if (st.precomputedKey === key && st.precomputedResult) {
      return Promise.resolve(st.precomputedResult);
    }

    const memCached = getCachedWinGoPrediction(st.draws, interval, targetIssue);
    if (memCached) {
      st.precomputedKey = key;
      st.precomputedResult = memCached;
      return Promise.resolve(memCached);
    }

    const existing = inFlightPrecompute[interval];
    if (existing && existing.key === key) {
      return existing.promise;
    }

    const promise = deps
      .computePrediction(st.draws, interval, targetIssue)
      .then((result) => {
        if (
          buildMemoKey(
            stateByInterval[interval].draws,
            interval,
            stateByInterval[interval].nextIssue || stateByInterval[interval].latestIssue
          ) === key
        ) {
          stateByInterval[interval].precomputedKey = key;
          stateByInterval[interval].precomputedResult = result;
        }
        return result;
      })
      .finally(() => {
        if (inFlightPrecompute[interval]?.key === key) {
          delete inFlightPrecompute[interval];
        }
      });

    inFlightPrecompute[interval] = { key, promise };
    return promise;
  };

  const ingestPayload = (payload: ApiWinGoPayload): IntervalPipelineState => {
    notifySession(payload);
    const interval: WinGoInterval = normalizeWinGoInterval(payload.interval);
    const st = stateByInterval[interval];

    if (typeof payload.serverNowMs === 'number' && Number.isFinite(payload.serverNowMs)) {
      st.serverClockOffsetMs = payload.serverNowMs - Date.now();
    }
    if (typeof payload.currentEndTime === 'number' && Number.isFinite(payload.currentEndTime)) {
      st.currentEndTime = payload.currentEndTime;
    }
    if (typeof payload.locked === 'boolean') {
      st.locked = payload.locked;
    } else if (Array.isArray(payload.draws) && payload.draws.length > 0) {
      st.locked = false;
    }

    if (payload.unchanged && st.draws.length > 0) {
      st.countdownSeconds = payload.countdownSeconds || st.countdownSeconds;
      st.latestIssue = payload.latestIssue || st.latestIssue;
      st.nextIssue = payload.nextIssue || st.nextIssue;
      st.lastSyncedAt = Date.now();
      return st;
    }

    // Even when locked, sync live period identifiers & server clock cleanly
    if (payload.locked && (!Array.isArray(payload.draws) || payload.draws.length === 0)) {
      st.latestIssue = payload.latestIssue || st.latestIssue;
      st.nextIssue = payload.nextIssue || st.nextIssue;
      st.source = payload.source ?? st.source;
      st.sourceProvider = payload.sourceProvider ?? st.sourceProvider;
      st.version = typeof payload.version === 'number' ? payload.version : st.version;
      st.lastSyncedAt = Date.now();
      if (typeof payload.countdownSeconds === 'number' && payload.countdownSeconds > 0) {
        st.countdownSeconds = payload.countdownSeconds;
      }
      notify(interval);
      return st;
    }

    if (Array.isArray(payload.draws) && payload.draws.length > 0) {
      const nextIssue = payload.nextIssue || st.nextIssue;
      const latestIssue = payload.latestIssue || payload.draws[0].issueNumber;
      const newKey = buildMemoKey(payload.draws, interval, nextIssue || latestIssue);
      const isDifferentKey = newKey !== st.precomputedKey;

      st.draws = payload.draws;
      st.latestIssue = latestIssue;
      st.nextIssue = nextIssue;
      st.source = payload.source ?? st.source;
      st.sourceProvider = payload.sourceProvider ?? st.sourceProvider;
      st.version = typeof payload.version === 'number' ? payload.version : st.version + 1;
      st.lastSyncedAt = Date.now();
      st.integritySig = payload.integritySig ?? st.integritySig;
      if (typeof payload.countdownSeconds === 'number' && payload.countdownSeconds > 0) {
        st.countdownSeconds = payload.countdownSeconds;
      }

      if (payload.serverPrediction) {
        const isServerDigitMasked = payload.serverPrediction.predictedDigit < 0 || payload.numberLocked === true;
        st.serverPrediction = payload.serverPrediction;
        if (!isServerDigitMasked) {
          st.precomputedKey = newKey;
          st.precomputedResult = !isDifferentKey
            ? preserveExistingAiConsensus(payload.serverPrediction, st.precomputedResult)
            : payload.serverPrediction;
        } else {
          // Tier 1 (₹500) only: keep BIG/SMALL + signal strength from serverPrediction without exposing masked digit
          st.precomputedKey = newKey;
          st.precomputedResult = !isDifferentKey
            ? preserveExistingAiConsensus(payload.serverPrediction, st.precomputedResult)
            : payload.serverPrediction;
        }
      } else if (isDifferentKey) {
        st.precomputedKey = '';
        st.precomputedResult = null;
        void scheduleSpeculativePrecompute(interval);
      }
      notify(interval);
    }

    return st;
  };

  const syncInterval = async (
    interval: WinGoInterval,
    forceRefresh = false
  ): Promise<IntervalPipelineState> => {
    if (usesDefaultFetch && !authToken) {
      return stateByInterval[interval];
    }
    const existing = inFlightFetch[interval];
    if (existing && !forceRefresh) return existing;

    const mySeq = ++fetchSeqCounter;
    if (forceRefresh) {
      latestForceFetchSeq[interval] = mySeq;
    }

    const currentVersion =
      !forceRefresh && !stateByInterval[interval].locked && stateByInterval[interval].draws.length > 0
        ? stateByInterval[interval].version
        : 0;
    const task = deps
      .fetchPayload(interval, currentVersion, forceRefresh)
      .then((payload) => {
        if (payload && payload.ok) {
          if (mySeq < latestForceFetchSeq[interval] && payload.locked) {
            return stateByInterval[interval];
          }
          return ingestPayload(payload);
        }
        return stateByInterval[interval];
      })
      .catch(() => stateByInterval[interval])
      .finally(() => {
        if (inFlightFetch[interval] === task) {
          delete inFlightFetch[interval];
        }
      });

    inFlightFetch[interval] = task;
    return task;
  };

  const connectStream = () => {
    if (!started || eventSource) return;
    if (usesDefaultFetch && !authToken) return;
    const streamUrl = authToken
      ? `/api/wingo/stream?st=${encodeURIComponent(authToken)}`
      : '/api/wingo/stream';
    const source = deps.createEventSource?.(streamUrl) ?? null;
    if (!source) return;
    eventSource = source;

    const onDataEvent = (ev: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(ev.data) as ApiWinGoPayload;
        if (parsed && parsed.ok) {
          ingestPayload(parsed);
        }
      } catch {
        // ignore malformed SSE chunk
      }
    };

    source.addEventListener('snapshot', onDataEvent as EventListener);
    source.addEventListener('update', onDataEvent as EventListener);
    source.addEventListener('session', onDataEvent as EventListener);
    source.onerror = () => {
      try {
        source.close();
      } catch {
        // ignore
      }
      if (eventSource === source) {
        eventSource = null;
      }
      if (started && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectStream();
        }, 2500);
      }
    };
  };

  const checkAiCapability = async () => {
    if (aiConfigured !== null || typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) {
        aiConfigured = false;
        return;
      }
      const data = (await res.json()) as { aiConfigured?: boolean };
      aiConfigured = Boolean(data.aiConfigured);
    } catch {
      aiConfigured = false;
    }
  };

  const setAuthToken = (token: string | null) => {
    const clean = token && token.trim() ? token.trim() : null;
    if (clean === authToken) return;
    authToken = clean;
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }
    if (started && authToken) {
      connectStream();
      void syncInterval('1m');
      for (const iv of WINGO_INTERVALS) {
        if (iv !== '1m') void syncInterval(iv);
      }
    }
  };

  const start = () => {
    if (started) return;
    started = true;
    void checkAiCapability();
    connectStream();
    void syncInterval('1m');
    for (const iv of WINGO_INTERVALS) {
      if (iv !== '1m') void syncInterval(iv);
    }
  };

  const stop = () => {
    started = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }
  };

  const subscribe = (listener: PipelineUpdateListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const subscribeSession = (listener: PipelineSessionListener): (() => void) => {
    sessionListeners.add(listener);
    return () => {
      sessionListeners.delete(listener);
    };
  };

  const getState = (interval: WinGoInterval): Readonly<IntervalPipelineState> => {
    return stateByInterval[interval];
  };

  const getServerNowMs = (interval: WinGoInterval = '1m'): number => {
    const st = stateByInterval[interval];
    return Date.now() + st.serverClockOffsetMs;
  };

  const getSyncedCountdown = (interval: WinGoInterval): number => {
    const st = stateByInterval[interval];
    const periodSec = getWinGoPeriodSeconds(interval);
    const syncedNowMs = Date.now() + st.serverClockOffsetMs;
    if (typeof st.currentEndTime === 'number' && Number.isFinite(st.currentEndTime)) {
      const diff = Math.ceil((st.currentEndTime - syncedNowMs) / 1000);
      if (diff > 0 && diff <= periodSec + 2) {
        return Math.min(periodSec, diff);
      }
      if (diff <= 0) {
        const elapsedPast = Math.floor((syncedNowMs - st.currentEndTime) / 1000);
        const remFromEnd = periodSec - (elapsedPast % periodSec);
        return remFromEnd === 0 ? periodSec : remFromEnd;
      }
    }
    const sec = Math.floor(syncedNowMs / 1000);
    const rem = periodSec - (sec % periodSec);
    return rem === 0 ? periodSec : rem;
  };

  const fetchServerPrediction = async (
    interval: WinGoInterval
  ): Promise<{
    result: WinGoPredictionResult;
    latestIssue: string;
    nextIssue: string;
    countdownSeconds: number;
  } | null> => {
    if (!authToken || typeof fetch !== 'function') return null;
    try {
      const res = await fetch('/api/wingo/predict', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ interval }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        source?: 'live' | 'sync-buffer';
        sourceProvider?: 'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer';
        latestIssue?: string;
        nextIssue?: string;
        countdownSeconds?: number;
        currentEndTime?: number;
        serverNowMs?: number;
        prediction?: WinGoPredictionResult;
        integritySig?: string;
      };
      if (!data.ok || !data.prediction) return null;
      const st = stateByInterval[interval];
      if (typeof data.serverNowMs === 'number') {
        st.serverClockOffsetMs = data.serverNowMs - Date.now();
      }
      if (typeof data.currentEndTime === 'number') {
        st.currentEndTime = data.currentEndTime;
      }
      if (data.source) {
        st.source = data.source;
      }
      if (data.sourceProvider) {
        st.sourceProvider = data.sourceProvider;
      }
      st.latestIssue = data.latestIssue || st.latestIssue;
      st.nextIssue = data.nextIssue || st.nextIssue;
      st.serverPrediction = data.prediction;
      st.integritySig = data.integritySig;
      if (st.draws.length >= 6) {
        const key = buildMemoKey(st.draws, interval, st.nextIssue || st.latestIssue);
        st.precomputedKey = key;
        st.precomputedResult = preserveExistingAiConsensus(data.prediction, st.precomputedResult);
      }
      notify(interval);
      return {
        result: st.precomputedResult || data.prediction,
        latestIssue: st.latestIssue,
        nextIssue: st.nextIssue,
        countdownSeconds: data.countdownSeconds || getSyncedCountdown(interval),
      };
    } catch {
      return null;
    }
  };

  const peekInstantPrediction = (
    interval: WinGoInterval,
    fallbackIssue?: string
  ): {
    result: WinGoPredictionResult;
    latestIssue: string;
    nextIssue: string;
    countdownSeconds: number;
    fromPrecomputeCache: true;
  } | null => {
    const st = stateByInterval[interval];
    if (st.draws.length < 6) return null;
    const targetIssue = st.nextIssue || st.latestIssue || fallbackIssue || '';
    const hotKey = buildMemoKey(st.draws, interval, targetIssue);
    if (st.precomputedKey === hotKey && st.precomputedResult) {
      if (Date.now() - st.lastSyncedAt > 2400) {
        void syncInterval(interval);
      }
      if (started && !st.precomputedResult.aiEnhanced) {
        void enrichWithGeminiAi(interval, hotKey, st.precomputedResult);
      }
      return {
        result: st.precomputedResult,
        latestIssue: st.latestIssue,
        nextIssue: st.nextIssue || targetIssue,
        countdownSeconds: getSyncedCountdown(interval),
        fromPrecomputeCache: true,
      };
    }
    return null;
  };

  /**
   * Resolves a prediction for `interval` with zero perceived latency by using the
   * server-synced & Web Worker precomputed cache, or querying the authoritative server endpoint.
   */
  const generateInstantPrediction = async (
    interval: WinGoInterval,
    fallbackIssue?: string
  ): Promise<{
    result: WinGoPredictionResult;
    latestIssue: string;
    nextIssue: string;
    countdownSeconds: number;
    fromPrecomputeCache: boolean;
  }> => {
    const hot = peekInstantPrediction(interval, fallbackIssue);
    if (hot) return hot;

    if (usesDefaultFetch && authToken) {
      const serverRes = await fetchServerPrediction(interval);
      if (serverRes) {
        const st = stateByInterval[interval];
        if (started && st.precomputedKey && !serverRes.result.aiEnhanced) {
          void enrichWithGeminiAi(interval, st.precomputedKey, serverRes.result);
        }
        return {
          ...serverRes,
          fromPrecomputeCache: false,
        };
      }
    }

    const st = stateByInterval[interval];

    // Coalesce onto already in-flight speculative worker computation
    if (st.draws.length >= 6) {
      const targetIssue = st.nextIssue || st.latestIssue || fallbackIssue || '';
      const hotKey = buildMemoKey(st.draws, interval, targetIssue);
      const pending = inFlightPrecompute[interval];
      if (pending && pending.key === hotKey) {
        const res = await pending.promise;
        if (started && !res.aiEnhanced) {
          void enrichWithGeminiAi(interval, hotKey, res);
        }
        return {
          result: res,
          latestIssue: st.latestIssue,
          nextIssue: st.nextIssue || targetIssue,
          countdownSeconds: getSyncedCountdown(interval),
          fromPrecomputeCache: true,
        };
      }
    }

    // Cold path (first load before SSE/sync finished): fetch or seed & run worker
    const updated = st.draws.length >= 6 ? st : await syncInterval(interval);
    const drawsToUse =
      updated.draws.length >= 6
        ? updated.draws
        : buildFallbackSeedDraws(fallbackIssue || updated.nextIssue || updated.latestIssue);
    const targetIssue =
      updated.nextIssue || updated.latestIssue || fallbackIssue || drawsToUse[0].issueNumber;

    const result = await deps.computePrediction(drawsToUse, interval, targetIssue);
    if (updated.draws.length >= 6) {
      const key = buildMemoKey(updated.draws, interval, targetIssue);
      updated.precomputedKey = key;
      updated.precomputedResult = result;
      if (started) {
        void enrichWithGeminiAi(interval, key, result);
      }
    }

    return {
      result,
      latestIssue: updated.latestIssue || drawsToUse[0].issueNumber,
      nextIssue: targetIssue,
      countdownSeconds: getSyncedCountdown(interval),
      fromPrecomputeCache: false,
    };
  };

  return {
    start,
    stop,
    setAuthToken,
    subscribe,
    subscribeSession,
    getState,
    getServerNowMs,
    getSyncedCountdown,
    ingestPayload,
    syncInterval,
    peekInstantPrediction,
    generateInstantPrediction,
  };
}

export const wingoDataPipeline = createWinGoDataPipeline();
