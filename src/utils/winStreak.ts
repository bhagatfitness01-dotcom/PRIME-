import type { WinGoDraw, WinGoSize } from './wingoEngine';

export const WIN_STREAK_STORAGE_KEY = 'prime_khelv_win_streak_v1';
export const HOT_WIN_STREAK_THRESHOLD = 3;

export interface PendingWinStreakPrediction {
  issueNumber: string;
  predictedSize: WinGoSize;
  predictedDigit: number;
}

export interface SettledWinDetail {
  issueNumber: string;
  predictedSize: WinGoSize;
  predictedDigit: number;
  actualDigit: number;
  actualSize: WinGoSize;
}

export interface WinStreakState {
  consecutiveWins: number;
  totalWins: number;
  totalEvaluated: number;
  lastOutcome: 'WIN' | 'LOSS' | null;
  lastEvaluatedIssue: string;
  lastWinDetail?: SettledWinDetail | null;
  pendingPredictions: PendingWinStreakPrediction[];
  evaluatedIssues: string[];
}

export function createInitialWinStreakState(): WinStreakState {
  return {
    consecutiveWins: 0,
    totalWins: 0,
    totalEvaluated: 0,
    lastOutcome: null,
    lastEvaluatedIssue: '',
    lastWinDetail: null,
    pendingPredictions: [],
    evaluatedIssues: [],
  };
}

export function isHotWinStreak(consecutiveWins: number): boolean {
  return Number.isFinite(consecutiveWins) && consecutiveWins > HOT_WIN_STREAK_THRESHOLD;
}

export function recordPendingPrediction(
  state: WinStreakState,
  prediction: PendingWinStreakPrediction
): WinStreakState {
  const issue = String(prediction.issueNumber || '').trim();
  if (!issue) return state;
  if (state.evaluatedIssues.includes(issue)) return state;

  const existingIdx = state.pendingPredictions.findIndex((p) => p.issueNumber === issue);
  const entry: PendingWinStreakPrediction = {
    issueNumber: issue,
    predictedSize: prediction.predictedSize,
    predictedDigit: prediction.predictedDigit,
  };

  if (existingIdx !== -1) {
    const existing = state.pendingPredictions[existingIdx];
    if (
      existing.predictedSize === entry.predictedSize &&
      existing.predictedDigit === entry.predictedDigit
    ) {
      return state;
    }
    const nextPending = [...state.pendingPredictions];
    nextPending[existingIdx] = entry;
    return {
      ...state,
      pendingPredictions: nextPending,
    };
  }

  return {
    ...state,
    pendingPredictions: [...state.pendingPredictions.slice(-7), entry],
  };
}

export function evaluateWinStreakWithDraws(
  state: WinStreakState,
  draws: readonly WinGoDraw[]
): WinStreakState {
  if (!draws || draws.length === 0 || state.pendingPredictions.length === 0) {
    return state;
  }

  const drawByIssue = new Map<string, WinGoDraw>();
  for (const d of draws) {
    if (d && d.issueNumber) {
      drawByIssue.set(d.issueNumber, d);
    }
  }

  const settled = state.pendingPredictions
    .filter((p) => drawByIssue.has(p.issueNumber) && !state.evaluatedIssues.includes(p.issueNumber))
    .sort((a, b) => a.issueNumber.localeCompare(b.issueNumber));

  if (settled.length === 0) {
    return state;
  }

  let consecutiveWins = state.consecutiveWins;
  let totalWins = state.totalWins;
  let totalEvaluated = state.totalEvaluated;
  let lastOutcome = state.lastOutcome;
  let lastEvaluatedIssue = state.lastEvaluatedIssue;
  let lastWinDetail = state.lastWinDetail ?? null;
  const evaluatedSet = new Set(state.evaluatedIssues);

  for (const pred of settled) {
    const draw = drawByIssue.get(pred.issueNumber);
    if (!draw) continue;
    const isWin = draw.size === pred.predictedSize;
    totalEvaluated += 1;
    if (isWin) {
      consecutiveWins += 1;
      totalWins += 1;
      lastOutcome = 'WIN';
      lastWinDetail = {
        issueNumber: pred.issueNumber,
        predictedSize: pred.predictedSize,
        predictedDigit: pred.predictedDigit,
        actualDigit: draw.number,
        actualSize: draw.size,
      };
    } else {
      consecutiveWins = 0;
      lastOutcome = 'LOSS';
    }
    lastEvaluatedIssue = pred.issueNumber;
    evaluatedSet.add(pred.issueNumber);
  }

  const remainingPending = state.pendingPredictions.filter(
    (p) => !evaluatedSet.has(p.issueNumber)
  );

  return {
    consecutiveWins,
    totalWins,
    totalEvaluated,
    lastOutcome,
    lastEvaluatedIssue,
    lastWinDetail,
    pendingPredictions: remainingPending,
    evaluatedIssues: Array.from(evaluatedSet).slice(-120),
  };
}

export function loadWinStreakState(
  storage?: Pick<Storage, 'getItem'> | null
): WinStreakState {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return createInitialWinStreakState();
  try {
    const raw = target.getItem(WIN_STREAK_STORAGE_KEY);
    if (!raw) return createInitialWinStreakState();
    const parsed = JSON.parse(raw) as Partial<WinStreakState>;
    return {
      consecutiveWins:
        typeof parsed.consecutiveWins === 'number' && Number.isFinite(parsed.consecutiveWins) && parsed.consecutiveWins >= 0
          ? Math.floor(parsed.consecutiveWins)
          : 0,
      totalWins:
        typeof parsed.totalWins === 'number' && Number.isFinite(parsed.totalWins) && parsed.totalWins >= 0
          ? Math.floor(parsed.totalWins)
          : 0,
      totalEvaluated:
        typeof parsed.totalEvaluated === 'number' && Number.isFinite(parsed.totalEvaluated) && parsed.totalEvaluated >= 0
          ? Math.floor(parsed.totalEvaluated)
          : 0,
      lastOutcome: parsed.lastOutcome === 'WIN' || parsed.lastOutcome === 'LOSS' ? parsed.lastOutcome : null,
      lastEvaluatedIssue: typeof parsed.lastEvaluatedIssue === 'string' ? parsed.lastEvaluatedIssue : '',
      lastWinDetail:
        parsed.lastWinDetail &&
        typeof parsed.lastWinDetail === 'object' &&
        typeof parsed.lastWinDetail.issueNumber === 'string' &&
        (parsed.lastWinDetail.predictedSize === 'BIG' || parsed.lastWinDetail.predictedSize === 'SMALL') &&
        (parsed.lastWinDetail.actualSize === 'BIG' || parsed.lastWinDetail.actualSize === 'SMALL') &&
        typeof parsed.lastWinDetail.actualDigit === 'number'
          ? {
              issueNumber: parsed.lastWinDetail.issueNumber,
              predictedSize: parsed.lastWinDetail.predictedSize,
              predictedDigit:
                typeof parsed.lastWinDetail.predictedDigit === 'number'
                  ? parsed.lastWinDetail.predictedDigit
                  : parsed.lastWinDetail.actualDigit,
              actualDigit: parsed.lastWinDetail.actualDigit,
              actualSize: parsed.lastWinDetail.actualSize,
            }
          : null,
      pendingPredictions: Array.isArray(parsed.pendingPredictions)
        ? parsed.pendingPredictions.filter(
            (p): p is PendingWinStreakPrediction =>
              Boolean(p) &&
              typeof p.issueNumber === 'string' &&
              (p.predictedSize === 'BIG' || p.predictedSize === 'SMALL') &&
              typeof p.predictedDigit === 'number'
          )
        : [],
      evaluatedIssues: Array.isArray(parsed.evaluatedIssues)
        ? parsed.evaluatedIssues.filter((s): s is string => typeof s === 'string').slice(-120)
        : [],
    };
  } catch {
    return createInitialWinStreakState();
  }
}

export function saveWinStreakState(
  state: WinStreakState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(WIN_STREAK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function clearWinStreakState(
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.removeItem(WIN_STREAK_STORAGE_KEY);
  } catch {
    // ignore
  }
}
