import { getWinGoPeriodSeconds, type WinGoInterval } from './wingoEngine';

export type HudStage = 'register' | 'add_balance' | 'result';
export type PredictionUnlockTier = 'locked' | 'big_small' | 'full';
export type HudWinGoInterval = '1m';
export const HUD_PREDICTION_INTERVAL: HudWinGoInterval = '1m';
export const HUD_WINGO_INTERVALS: readonly HudWinGoInterval[] = ['1m'];

export function normalizeHudWinGoInterval(_raw: unknown): HudWinGoInterval {
  return '1m';
}

export const GAME_REGISTER_HASH = '#/register?invitationCode=37492129439';
export const GAME_REGISTER_URL = `/khelv/${GAME_REGISTER_HASH}`;
export const GAME_LOGIN_HASH = '#/login';
export const GAME_LOGIN_URL = `/khelv/${GAME_LOGIN_HASH}`;
export const GAME_WINGO_1M_HASH = '#/saasLottery/WinGo?gameCode=WinGo_1M&lottery=WinGo';
export const GAME_WINGO_1M_URL = `/khelv/${GAME_WINGO_1M_HASH}`;
export const GAME_EXTERNAL_URL = `https://www.khelv5.com/${GAME_REGISTER_HASH}`;

export const DMPLAY_REGISTER_HASH = GAME_REGISTER_HASH;
export const DMPLAY_REGISTER_URL = GAME_REGISTER_URL;
export const DMPLAY_EXTERNAL_URL = GAME_EXTERNAL_URL;
export const MIN_BIG_SMALL_UNLOCK = 500;
export const MIN_LIVE_WALLET_UNLOCK = MIN_BIG_SMALL_UNLOCK;
export const REQUIRED_DEPOSIT_INR = MIN_BIG_SMALL_UNLOCK;
export const MIN_NUMBER_UNLOCK = 1000;
export const REQUIRED_NUMBER_DEPOSIT_INR = MIN_NUMBER_UNLOCK;
export const ACTIVATION_DURATION_MS = 2 * 24 * 60 * 60 * 1000;

export const UNLOCKED_MEMBERS_STORAGE_KEY = 'prime_khelv_unlocked_members_v1';
export const VERIFIED_MEMBER_FALLBACK_KEY = '__khelv_verified_member__';
export const SECRET_OWNER_TAP_TARGET = 10;
export const SECRET_ADMIN_TAP_TARGET = 20;
export const SECRET_OWNER_TAP_WINDOW_MS = 5000;
export const SECRET_OWNER_PAUSE_MS = 1050;

export function advanceSecretOwnerTap(params: {
  currentCount: number;
  lastTapAtMs: number;
  nowMs: number;
  targetCount?: number;
  windowMs?: number;
}): { nextCount: number; lastTapAtMs: number; triggered: boolean } {
  const target = params.targetCount ?? SECRET_OWNER_TAP_TARGET;
  const windowMs = params.windowMs ?? SECRET_OWNER_TAP_WINDOW_MS;
  const withinWindow =
    params.lastTapAtMs > 0 && params.nowMs - params.lastTapAtMs <= windowMs;
  const base = withinWindow ? Math.max(0, Math.floor(params.currentCount)) : 0;
  const next = base + 1;
  if (next >= target) {
    return { nextCount: 0, lastTapAtMs: 0, triggered: true };
  }
  return { nextCount: next, lastTapAtMs: params.nowMs, triggered: false };
}

export interface HudSessionSignals {
  isRegistered: boolean;
  depositAmount: number;
  inWinGoPage: boolean;
  walletCheckPassed?: boolean;
  hasUnlockedMember?: boolean;
  hasNumberUnlock?: boolean;
  vipNoDeposit?: boolean;
}

/**
 * Pure state machine deciding the active HUD stage from real-time game signals.
 * Starts on `register` until registration is detected, enters `add_balance`
 * requiring a ₹500+ deposit for Big/Small (and ₹1,000+ for exact 0-9 Numbers),
 * and unlocks `result`. Verified VIP owner bypasses deposit after login/register.
 */
export function resolveHudStage(signals: HudSessionSignals): HudStage {
  if (!signals.isRegistered) {
    return 'register';
  }
  if (signals.vipNoDeposit) {
    return 'result';
  }
  if (signals.hasUnlockedMember || signals.hasNumberUnlock) {
    return 'result';
  }
  if (signals.walletCheckPassed === true && signals.depositAmount >= MIN_BIG_SMALL_UNLOCK) {
    return 'result';
  }
  if (signals.depositAmount >= MIN_BIG_SMALL_UNLOCK && signals.walletCheckPassed !== false) {
    return 'result';
  }
  return 'add_balance';
}

/**
 * Resolves the two-tier prediction unlock state:
 * - 'locked': < ₹500 (or not registered)
 * - 'big_small': ₹500+ verified deposit (Big/Small unlocked, 0-9 numbers still locked until ₹1,000)
 * - 'full': ₹1,000+ verified deposit or verified VIP owner (both Big/Small and 0-9 numbers unlocked)
 */
export function resolvePredictionTier(signals: {
  isRegistered: boolean;
  depositAmount: number | null | undefined;
  walletCheckPassed?: boolean;
  hasUnlockedMember?: boolean;
  hasNumberUnlock?: boolean;
  vipNoDeposit?: boolean;
}): PredictionUnlockTier {
  if (!signals.isRegistered) return 'locked';
  if (signals.vipNoDeposit) return 'full';
  const amt =
    typeof signals.depositAmount === 'number' && Number.isFinite(signals.depositAmount)
      ? signals.depositAmount
      : 0;
  const walletPermitted = signals.walletCheckPassed !== false;
  if (signals.hasNumberUnlock || (walletPermitted && amt >= MIN_NUMBER_UNLOCK)) {
    return 'full';
  }
  if (signals.hasUnlockedMember || (walletPermitted && amt >= MIN_BIG_SMALL_UNLOCK)) {
    return 'big_small';
  }
  return 'locked';
}

/**
 * Normalizes a member account identifier for persistent unlock tracking.
 */
export function normalizeAccountKey(accountId?: string | null): string {
  const clean = typeof accountId === 'string' ? accountId.trim() : '';
  return clean || VERIFIED_MEMBER_FALLBACK_KEY;
}

/**
 * Loads the list of member account keys that already completed the ₹500 unlock.
 */
export function loadUnlockedMembers(
  storage?: Pick<Storage, 'getItem'> | null
): string[] {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return [];
  try {
    const raw = target.getItem(UNLOCKED_MEMBERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
  } catch {
    return [];
  }
}

/**
 * Checks whether a member already unlocked via ₹500 deposit so they stay unlocked during their pass.
 */
export function isMemberUnlocked(
  accountId: string | undefined | null,
  unlockedMembers: readonly string[]
): boolean {
  if (!unlockedMembers || unlockedMembers.length === 0) return false;
  const clean = typeof accountId === 'string' ? accountId.trim() : '';
  if (clean) {
    return unlockedMembers.includes(clean);
  }
  return unlockedMembers.includes(VERIFIED_MEMBER_FALLBACK_KEY);
}

/**
 * Records a member as unlocked after depositing ₹500 or verifying live wallet >= ₹500.
 */
export function markMemberUnlocked(
  accountId: string | undefined | null,
  unlockedMembers: readonly string[],
  storage?: Pick<Storage, 'setItem'> | null
): string[] {
  const key = normalizeAccountKey(accountId);
  const next = unlockedMembers.includes(key)
    ? [...unlockedMembers]
    : [...unlockedMembers, key];
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (target) {
    try {
      target.setItem(UNLOCKED_MEMBERS_STORAGE_KEY, JSON.stringify(next.slice(-50)));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function shouldTriggerInitialWalletCheck(params: {
  hasTriggeredInitialCheck: boolean;
  accountChanged: boolean;
}): boolean {
  return !params.hasTriggeredInitialCheck || params.accountChanged;
}

/**
 * Returns true when a valid live game deposit/wallet meets the ₹500 Big/Small unlock threshold.
 */
export function hasFundedLiveWallet(balance: number | null | undefined): boolean {
  return (
    balance !== null &&
    balance !== undefined &&
    Number.isFinite(balance) &&
    balance >= MIN_BIG_SMALL_UNLOCK
  );
}

/**
 * Returns true when a valid live game deposit/wallet meets the ₹1,000 Number (0-9) unlock threshold.
 */
export function hasFundedNumberWallet(balance: number | null | undefined): boolean {
  return (
    balance !== null &&
    balance !== undefined &&
    Number.isFinite(balance) &&
    balance >= MIN_NUMBER_UNLOCK
  );
}

/**
 * Masks the last 2 digits of the period number while in locked stages (`register` or `add_balance`),
 * and reveals the full period ID once unlocked (`result`).
 */
export function formatDisplayPeriod(period: string, stage: HudStage): string {
  if (!period) return 'SYNCING…';
  if (stage === 'result') return period;
  return period.length >= 2 ? `${period.slice(0, -2)}XX` : period;
}

/**
 * Returns true for registration and recovery/agreement routes, blocking Login routes cleanly.
 */
export function isAllowedAuthRoute(urlOrHash: string): boolean {
  const lower = urlOrHash.toLowerCase();
  if (lower.includes('login') || lower.includes('signin')) {
    return false;
  }
  return (
    lower.includes('register') ||
    lower.includes('forget') ||
    lower.includes('reset') ||
    lower.includes('agreement') ||
    lower.includes('privacy')
  );
}

/**
 * Formats an INR wallet balance cleanly, or returns SYNCING… while awaiting first wallet response.
 */
export function formatWalletInr(balance: number | null | undefined): string {
  if (balance === null || balance === undefined || !Number.isFinite(balance)) {
    return 'SYNCING…';
  }
  const normalized = Math.max(0, Math.round(balance * 100) / 100);
  return `₹${normalized.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Computes remaining INR needed to reach the specified deposit threshold (defaults to ₹500 Big/Small).
 */
export function computeRemainingDeposit(
  balance: number | null | undefined,
  targetInr: number = MIN_BIG_SMALL_UNLOCK
): number {
  const safeTarget = Number.isFinite(targetInr) && targetInr > 0 ? targetInr : MIN_BIG_SMALL_UNLOCK;
  if (balance === null || balance === undefined || !Number.isFinite(balance) || balance < 0) {
    return safeTarget;
  }
  const remaining = safeTarget - balance;
  if (remaining <= 0) return 0;
  return Math.round(remaining * 100) / 100;
}

/**
 * Computes remaining seconds in the current 30s, 1m, 3m, or 5m WinGo draw cycle.
 */
export function computeCountdown(interval: WinGoInterval, nowMs: number = Date.now()): number {
  const periodSec = getWinGoPeriodSeconds(interval);
  const currentSec = Math.floor(nowMs / 1000);
  const rem = periodSec - (currentSec % periodSec);
  return rem === 0 ? periodSec : rem;
}

/**
 * Formats seconds cleanly as MM:SS for 30s, 1m, 3m, and 5m countdowns.
 */
export function formatCountdownMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Returns true while a 2-day (48h) activation timestamp has remaining time.
 */
export function isActivationActive(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return (
    typeof expiresAtMs === 'number' &&
    Number.isFinite(expiresAtMs) &&
    expiresAtMs > nowMs
  );
}

/**
 * Formats the remaining 2-day (48h) activation window as HH:MM:SS.
 */
export function formatActivationTimer(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!isActivationActive(expiresAtMs, nowMs)) {
    return '00:00:00';
  }
  const remSec = Math.max(0, Math.floor(((expiresAtMs as number) - nowMs) / 1000));
  const hrs = Math.floor(remSec / 3600);
  const mins = Math.floor((remSec % 3600) / 60);
  const secs = remSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Checks whether KhelV5 has an active user auth token stored in browser storage on same origin.
 */
export function hasLiveGameTokenInStorage(
  storage?: Pick<Storage, 'length' | 'key' | 'getItem'> | null
): boolean {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return false;
  try {
    for (let i = 0; i < target.length; i++) {
      const key = target.key(i) || '';
      const kl = key.toLowerCase();
      const val = (target.getItem(key) || '').trim();
      if (!val || val === 'null' || val === 'undefined' || val === '{}') continue;
      if (kl === 'token' || kl === 'accesstoken' || kl === 'auth_token' || kl.includes('token')) {
        if (val.startsWith('{')) {
          try {
            const parsed = JSON.parse(val) as Record<string, unknown>;
            const inner = String(
              parsed.value ?? parsed.token ?? parsed.accessToken ?? ''
            ).trim();
            if (inner.length >= 12) return true;
          } catch {
            // ignore malformed JSON
          }
        } else if (val.length >= 12) {
          return true;
        }
      }
      if (val.startsWith('{')) {
        try {
          const obj = JSON.parse(val) as Record<string, unknown>;
          const innerObj =
            obj.value && typeof obj.value === 'object'
              ? (obj.value as Record<string, unknown>)
              : obj;
          const uidNum = Number(innerObj.userId ?? innerObj.memberId ?? 0);
          const tok = String(innerObj.token ?? innerObj.accessToken ?? '').trim();
          if (tok.length >= 12 || (Number.isFinite(uidNum) && uidNum > 0)) {
            return true;
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}
