import { getWinGoPeriodSeconds, type WinGoInterval } from './wingoEngine';

export type HudStage = 'register' | 'add_balance' | 'result';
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
export const MIN_LIVE_WALLET_UNLOCK = 500;
export const REQUIRED_DEPOSIT_INR = 500;
export const ACTIVATION_DURATION_MS = 2 * 24 * 60 * 60 * 1000;

export const UNLOCKED_MEMBERS_STORAGE_KEY = 'prime_khelv_unlocked_members_v1';
export const VERIFIED_MEMBER_FALLBACK_KEY = '__khelv_verified_member__';

export interface HudSessionSignals {
  isRegistered: boolean;
  depositAmount: number;
  inWinGoPage: boolean;
  walletCheckPassed?: boolean;
  hasUnlockedMember?: boolean;
  vipNoDeposit?: boolean;
}

/**
 * Pure state machine deciding the active HUD stage from real-time game signals.
 * Starts on `register` until registration/login is detected, enters `add_balance`
 * requiring a ₹500+ deposit (bypassed for VIP AZX OWNER), and unlocks `result`.
 */
export function resolveHudStage(signals: HudSessionSignals): HudStage {
  if (!signals.isRegistered) {
    return 'register';
  }
  if (signals.hasUnlockedMember || signals.vipNoDeposit) {
    return 'result';
  }
  if (signals.walletCheckPassed === true && signals.depositAmount >= MIN_LIVE_WALLET_UNLOCK) {
    return 'result';
  }
  if (signals.depositAmount >= MIN_LIVE_WALLET_UNLOCK && signals.walletCheckPassed !== false) {
    return 'result';
  }
  return 'add_balance';
}

/**
 * Normalizes a member account identifier for persistent ₹500 unlock tracking.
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
 * Checks whether a member already unlocked via ₹500 deposit so they stay unlocked during their 2-day pass.
 * Named accounts match only their own account key (preventing cross-account leakage).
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

/**
 * Ensures the live wallet verification runs once per authenticated account session
 * rather than re-locking the prediction panel on subsequent in-game route changes.
 */
export function shouldTriggerInitialWalletCheck(params: {
  hasTriggeredInitialCheck: boolean;
  accountChanged: boolean;
}): boolean {
  return !params.hasTriggeredInitialCheck || params.accountChanged;
}

/**
 * Returns true when a valid live game deposit/wallet meets the ₹500 unlock threshold.
 */
export function hasFundedLiveWallet(balance: number | null | undefined): boolean {
  return (
    balance !== null &&
    balance !== undefined &&
    Number.isFinite(balance) &&
    balance >= MIN_LIVE_WALLET_UNLOCK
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
 * Computes remaining INR needed to reach the ₹500 unlock threshold.
 */
export function computeRemainingDeposit(balance: number | null | undefined): number {
  if (balance === null || balance === undefined || !Number.isFinite(balance) || balance < 0) {
    return MIN_LIVE_WALLET_UNLOCK;
  }
  const remaining = MIN_LIVE_WALLET_UNLOCK - balance;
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
 * Member Verification must open on fresh loads/revisits when unregistered in the game,
 * and ALWAYS on refresh or close-reopen for VIP (AZAAN X PRIME) members until verified in the current page load.
 */
export function shouldOpenMemberVerification(params: {
  isGameRegistered: boolean;
  hasSubmittedProfileThisPage: boolean;
  isVipAzxOwner?: boolean;
}): boolean {
  if (params.hasSubmittedProfileThisPage) return false;
  if (params.isVipAzxOwner) return true;
  if (params.isGameRegistered) return false;
  return true;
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
