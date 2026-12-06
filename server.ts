import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  WINGO_INTERVALS,
  getWinGoPeriodSeconds,
  normalizeWinGoInterval,
  runWinGoPredictionEngine,
  type WinGoDraw,
  type WinGoInterval,
  type WinGoPredictionResult,
} from './src/utils/wingoEngine';
import {
  fetchDmPlayEmerdHistory,
  fetchDmPlayGameIssue,
  resolveDmPlayEndTimeMs,
} from './src/utils/dmplayApi';
import {
  HISTORY_TARGET_COUNT,
  type RawWinGoItem,
  buildFallbackWinGoHistory,
  computeNextWinGoIssue,
  mergeLiveWinGoHistory,
  normalizeWinGoDraw,
  resolveNextWinGoIssue,
} from './src/utils/wingoHistory';
import {
  ACTIVATION_DURATION_MS,
  RENEWAL_GATE_TTL_MS,
  createRateLimiter,
  evaluateDepositUnlock,
  isTrustedSameOriginRequest,
  issueSessionToken,
  parseCookies,
  signPredictionIntegrity,
  signRenewalGate,
  signUnlockSeal,
  verifyRenewalGate,
  verifySessionToken,
  verifyUnlockSeal,
} from './src/utils/serverSecurity';
import {
  type UserGender,
  normalizeGameUid,
  validateUserProfileInput,
} from './src/utils/userProfile';
import {
  type AppUiConfig,
  DEFAULT_UI_CONFIG,
  resolveRegisterHash,
  sanitizeUiConfigPatch,
  validateSafeBackgroundUrl,
} from './src/utils/adminConfig';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const GAME_ORIGIN = 'https://www.khelv5.com';
const GAME_API_ORIGIN = 'https://api.khelvbb.com';
const REGISTER_HASH = '#/register?invitationCode=37492129439';
const SID_COOKIE = 'prime_sid';
const SEAL_COOKIE = 'prime_unlock_seal';
const RENEWAL_COOKIE = 'prime_renewal_gate';
const REQUIRED_UNLOCK_INR = 500;
const REQUIRED_NUMBER_UNLOCK_INR = 1000;
const FALLBACK_MEMBER_KEY = '__khelv_verified_member__';

const SITE_CONFIG_DIR = path.join(__dirname, '.data');
const SITE_CONFIG_PRIMARY_PATH = path.join(SITE_CONFIG_DIR, 'azx-site-config.json');
const SITE_CONFIG_FALLBACK_PATH = '/tmp/azx-site-config.json';
const ADMIN_AUTH_PATH = '/tmp/azx-admin-auth.json';
const ADMIN_TOKEN_FINGERPRINT = 'admin-panel-v1';
const ADMIN_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

interface StoredAdminCredential {
  saltHex: string;
  hashHex: string;
  createdAt: number;
}

function loadInitialSiteConfig(): AppUiConfig {
  for (const cfgPath of [SITE_CONFIG_PRIMARY_PATH, SITE_CONFIG_FALLBACK_PATH]) {
    try {
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as unknown;
        const sanitized = sanitizeUiConfigPatch(raw, DEFAULT_UI_CONFIG, Date.now());
        if (sanitized.ok) return sanitized.config;
      }
    } catch {
      // try next path
    }
  }
  return { ...DEFAULT_UI_CONFIG };
}

function persistSiteConfig(cfg: AppUiConfig): void {
  const payload = JSON.stringify(cfg, null, 2);
  try {
    fs.mkdirSync(SITE_CONFIG_DIR, { recursive: true });
    fs.writeFileSync(SITE_CONFIG_PRIMARY_PATH, payload, { mode: 0o600 });
  } catch {
    // ignore primary write failure
  }
  try {
    fs.writeFileSync(SITE_CONFIG_FALLBACK_PATH, payload, { mode: 0o600 });
  } catch {
    // ignore fallback write failure
  }
}

let activeSiteConfig: AppUiConfig = loadInitialSiteConfig();

function getActiveGameOrigin(): string {
  const check = validateSafeBackgroundUrl(activeSiteConfig.backgroundUrl);
  return check.ok && check.origin ? check.origin : GAME_ORIGIN;
}

function getActiveGameApiOrigin(): string {
  if (activeSiteConfig.backgroundApiUrl) {
    const check = validateSafeBackgroundUrl(activeSiteConfig.backgroundApiUrl);
    if (check.ok && check.origin) return check.origin;
  }
  return GAME_API_ORIGIN;
}

function getActiveRegisterHash(): string {
  return resolveRegisterHash(activeSiteConfig.inviteCode, activeSiteConfig.customHash);
}

/**
 * Fetches an external HTTPS URL while re-validating every redirect target
 * against SSRF rules (prevents open-redirect SSRF to private/metadata IPs).
 */
async function fetchWithSafeHttpsRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  timeoutMs = 8000,
  maxRedirects = 3
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateSafeBackgroundUrl(currentUrl);
    if (!check.ok || !check.normalizedUrl) {
      throw new Error(check.error || 'Blocked upstream URL');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === maxRedirects) {
          return { response: res, finalUrl: currentUrl };
        }
        const resolved = new URL(loc, currentUrl).toString();
        const nextCheck = validateSafeBackgroundUrl(resolved);
        if (!nextCheck.ok) {
          throw new Error('Blocked redirect to unsafe host');
        }
        currentUrl = resolved;
        continue;
      }
      return { response: res, finalUrl: currentUrl };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function loadClaimedAdminCredential(): StoredAdminCredential | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(ADMIN_AUTH_PATH, 'utf8')) as Partial<StoredAdminCredential>;
    if (
      parsed &&
      typeof parsed.saltHex === 'string' &&
      parsed.saltHex.length >= 32 &&
      typeof parsed.hashHex === 'string' &&
      parsed.hashHex.length === 128
    ) {
      return {
        saltHex: parsed.saltHex,
        hashHex: parsed.hashHex,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      };
    }
  } catch {
    // ignore malformed credential store
  }
  return null;
}

let claimedAdminCredential: StoredAdminCredential | null = loadClaimedAdminCredential();
const revokedAdminSids = new Set<string>();
const adminAuthLimiter = createRateLimiter(12, 10 * 60 * 1000);

function getConfiguredEnvAdminPasscode(): string {
  return (process.env.PRIME_ADMIN_PASSCODE || '').trim();
}

function getAdminAuthMode(): 'env' | 'claimed' | 'setup-required' {
  if (getConfiguredEnvAdminPasscode().length > 0) return 'env';
  if (claimedAdminCredential) return 'claimed';
  return 'setup-required';
}

function verifyEnvPasscode(submitted: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(submitted, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function hashAdminPasscode(passcode: string): StoredAdminCredential {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(passcode, salt, 64, { N: 16384, r: 8, p: 1 });
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
    createdAt: Date.now(),
  };
}

function verifyScryptPasscode(submitted: string, stored: StoredAdminCredential): boolean {
  try {
    const salt = Buffer.from(stored.saltHex, 'hex');
    const expected = Buffer.from(stored.hashHex, 'hex');
    const derived = crypto.scryptSync(submitted, salt, expected.length, { N: 16384, r: 8, p: 1 });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string') return '';
  const match = raw.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  return match ? match[1] : '';
}

function authenticateAdminRequest(req: Request): { sid: string; exp: number } | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload || payload.fp !== ADMIN_TOKEN_FINGERPRINT) return null;
  if (revokedAdminSids.has(payload.sid)) return null;
  return { sid: payload.sid, exp: payload.exp };
}

function issueAdminBearerToken(): { adminToken: string; expiresAt: number } {
  const sid = `adm_${crypto.randomBytes(18).toString('hex')}`;
  const adminToken = issueSessionToken(sid, ADMIN_TOKEN_FINGERPRINT, ADMIN_TOKEN_TTL_MS);
  return { adminToken, expiresAt: Date.now() + ADMIN_TOKEN_TTL_MS };
}

const WINGO_HISTORY_ENDPOINTS: Record<WinGoInterval, string> = {
  '30s': 'https://draw.ar-lottery01.com/WinGo/WinGo_30S/GetHistoryIssuePage.json',
  '1m': 'https://draw.ar-lottery01.com/WinGo/WinGo_1M/GetHistoryIssuePage.json',
  '3m': 'https://draw.ar-lottery01.com/WinGo/WinGo_3M/GetHistoryIssuePage.json',
  '5m': 'https://draw.ar-lottery01.com/WinGo/WinGo_5M/GetHistoryIssuePage.json',
};

const WINGO_ISSUE_ENDPOINTS: Record<WinGoInterval, string> = {
  '30s': 'https://draw.ar-lottery01.com/WinGo/WinGo_30S.json',
  '1m': 'https://draw.ar-lottery01.com/WinGo/WinGo_1M.json',
  '3m': 'https://draw.ar-lottery01.com/WinGo/WinGo_3M.json',
  '5m': 'https://draw.ar-lottery01.com/WinGo/WinGo_5M.json',
};

interface LiveIssueMeta {
  previous?: { issueNumber?: string; startTime?: number; endTime?: number };
  current?: { issueNumber?: string; startTime?: number; endTime?: number };
  next?: { issueNumber?: string; startTime?: number; endTime?: number };
}

export type NormalizedWinGoDraw = WinGoDraw;

function detectIntervalFromDmPlayHint(issueStr: string, typeIdRaw: string): WinGoInterval | null {
  if (issueStr.includes('10005') || typeIdRaw === '30' || typeIdRaw === '10005') return '30s';
  if (issueStr.includes('10001') || typeIdRaw === '1' || typeIdRaw === '10001') return '1m';
  if (issueStr.includes('10002') || typeIdRaw === '2' || typeIdRaw === '10002') return '3m';
  if (issueStr.includes('10003') || typeIdRaw === '3' || typeIdRaw === '10003') return '5m';
  return null;
}

const historyStore: Record<WinGoInterval, NormalizedWinGoDraw[]> = {
  '30s': [],
  '1m': [],
  '3m': [],
  '5m': [],
};
const lastSavedIssue: Record<WinGoInterval, string> = {
  '30s': '',
  '1m': '',
  '3m': '',
  '5m': '',
};

interface IntervalSnapshotState {
  interval: WinGoInterval;
  source: 'live' | 'sync-buffer';
  sourceProvider: 'khelv' | 'jaiclub' | 'dmplay' | 'ar-lottery' | 'sync-buffer';
  latestIssue: string;
  nextIssue: string;
  currentEndTime?: number;
  draws: NormalizedWinGoDraw[];
  serverPrediction: WinGoPredictionResult | null;
  version: number;
  lastUpstreamFetchAt: number;
  lastFetchLatencyMs: number;
  consecutiveFailures: number;
  realLiveDrawCount: number;
  lastBackfillAttemptAt: number;
  has500Backfill: boolean;
  backfillInFlight: Promise<void> | null;
  inFlight: Promise<IntervalSnapshotState> | null;
}

function makeInitialSnapshotState(interval: WinGoInterval): IntervalSnapshotState {
  return {
    interval,
    source: 'sync-buffer',
    sourceProvider: 'sync-buffer',
    latestIssue: '',
    nextIssue: '',
    draws: [],
    serverPrediction: null,
    version: 0,
    lastUpstreamFetchAt: 0,
    lastFetchLatencyMs: 0,
    consecutiveFailures: 0,
    realLiveDrawCount: 0,
    lastBackfillAttemptAt: 0,
    has500Backfill: false,
    backfillInFlight: null,
    inFlight: null,
  };
}

const realtimeHub: Record<WinGoInterval, IntervalSnapshotState> = {
  '30s': makeInitialSnapshotState('30s'),
  '1m': makeInitialSnapshotState('1m'),
  '3m': makeInitialSnapshotState('3m'),
  '5m': makeInitialSnapshotState('5m'),
};

interface ServerSessionState {
  sid: string;
  profileCompleted: boolean;
  userName: string;
  userGender: UserGender | '';
  isVipAzxOwner: boolean;
  activeInterval: WinGoInterval;
  registered: boolean;
  accountId: string;
  walletBalance: number | null;
  unlocked: boolean;
  numberUnlocked: boolean;
  activations: Record<string, number>;
  numberActivations: Record<string, number>;
  expiredBaselines: Record<string, number>;
  expiredNumberBaselines: Record<string, number>;
  activationExpiresAt: number | null;
  numberActivationExpiresAt: number | null;
  inWinGoPage: boolean;
  createdAt: number;
  lastSeenAt: number;
}

function isNumericGameUid(val: string): boolean {
  return /^\d{4,16}$/.test(val.trim());
}

function resolveTierExpForAccount(
  map: Record<string, number>,
  accountId: string,
  nowMs: number
): number | null {
  if (accountId) {
    const exp = map[accountId];
    return typeof exp === 'number' && exp > nowMs ? exp : null;
  }
  const fallbackExp = map[FALLBACK_MEMBER_KEY];
  if (typeof fallbackExp === 'number' && fallbackExp > nowMs) {
    return fallbackExp;
  }
  let best: number | null = null;
  for (const exp of Object.values(map)) {
    if (exp > nowMs && (best === null || exp > best)) {
      best = exp;
    }
  }
  return best;
}

function pruneAndSyncSessionActivation(
  session: ServerSessionState,
  nowMs: number = Date.now()
): boolean {
  const nextActivations: Record<string, number> = {};
  let expiredJustDetected = false;
  for (const [acct, exp] of Object.entries(session.activations)) {
    if (!acct || typeof exp !== 'number' || !Number.isFinite(exp)) continue;
    if (exp > nowMs) {
      nextActivations[acct] = exp;
    } else {
      if (session.expiredBaselines[acct] === undefined) {
        session.expiredBaselines[acct] =
          typeof session.walletBalance === 'number' && Number.isFinite(session.walletBalance)
            ? Math.max(0, Math.round(session.walletBalance * 100) / 100)
            : REQUIRED_UNLOCK_INR;
        expiredJustDetected = true;
      }
    }
  }
  session.activations = nextActivations;

  const nextNumActivations: Record<string, number> = {};
  for (const [acct, exp] of Object.entries(session.numberActivations)) {
    if (!acct || typeof exp !== 'number' || !Number.isFinite(exp)) continue;
    if (exp > nowMs) {
      nextNumActivations[acct] = exp;
    } else {
      if (session.expiredNumberBaselines[acct] === undefined) {
        session.expiredNumberBaselines[acct] =
          typeof session.walletBalance === 'number' && Number.isFinite(session.walletBalance)
            ? Math.max(0, Math.round(session.walletBalance * 100) / 100)
            : REQUIRED_NUMBER_UNLOCK_INR;
        expiredJustDetected = true;
      }
    }
  }
  session.numberActivations = nextNumActivations;

  const activeExp = resolveTierExpForAccount(nextActivations, session.accountId, nowMs);
  const activeNumExp = resolveTierExpForAccount(nextNumActivations, session.accountId, nowMs);

  // Never unlock predictions if KhelV registration/login has not happened yet
  if (!session.registered) {
    session.activationExpiresAt = null;
    session.numberActivationExpiresAt = null;
    session.unlocked = false;
    session.numberUnlocked = false;
    return expiredJustDetected;
  }

  // Verified VIP owner unlocks full Big/Small + 0-9 predictions permanently with no deposit requirement
  if (session.isVipAzxOwner) {
    session.activationExpiresAt = null;
    session.numberActivationExpiresAt = null;
    session.unlocked = true;
    session.numberUnlocked = true;
    return expiredJustDetected;
  }

  session.activationExpiresAt = activeExp ?? activeNumExp;
  session.numberActivationExpiresAt = activeNumExp;
  session.unlocked = activeExp !== null || activeNumExp !== null;
  session.numberUnlocked = activeNumExp !== null;
  return expiredJustDetected;
}

function evaluateBothDepositTiersForSession(
  session: ServerSessionState,
  params: {
    walletBal: number | null;
    depositAmt: number | null;
    priorBal: number | null;
    isRechargeConfirm: boolean;
    now: number;
  }
): { sealUpdated: boolean; renewalUpdated: boolean } {
  const key = session.accountId || FALLBACK_MEMBER_KEY;
  const deltaGain =
    typeof params.priorBal === 'number' &&
    Number.isFinite(params.priorBal) &&
    params.walletBal !== null
      ? params.walletBal - params.priorBal
      : 0;
  let sealUpdated = false;
  let renewalUpdated = false;

  // Tier 1: ₹500 unlocks BIG / SMALL
  const currentExp = session.activations[key];
  if (!currentExp || currentExp <= params.now) {
    const depEvent500 =
      (params.isRechargeConfirm &&
        ((params.depositAmt ?? 0) >= REQUIRED_UNLOCK_INR ||
          (params.walletBal ?? 0) >= REQUIRED_UNLOCK_INR)) ||
      deltaGain >= REQUIRED_UNLOCK_INR;
    const d1 = evaluateDepositUnlock({
      walletBalance: params.walletBal,
      depositAmount: params.isRechargeConfirm ? (params.depositAmt ?? params.walletBal) : deltaGain,
      isDepositEvent: depEvent500,
      renewalBaseline: session.expiredBaselines[key] ?? null,
      minUnlockInr: REQUIRED_UNLOCK_INR,
    });
    if (d1.shouldUnlock) {
      delete session.expiredBaselines[key];
      session.activations[key] = params.now + ACTIVATION_DURATION_MS;
      sealUpdated = true;
      renewalUpdated = true;
    } else if (
      d1.nextRenewalBaseline !== undefined &&
      d1.nextRenewalBaseline !== session.expiredBaselines[key]
    ) {
      session.expiredBaselines[key] = d1.nextRenewalBaseline;
      renewalUpdated = true;
    }
  }

  // Tier 2: ₹1,000 unlocks exact Numbers (0-9)
  const currentNumExp = session.numberActivations[key];
  if (!currentNumExp || currentNumExp <= params.now) {
    const depEvent1000 =
      (params.isRechargeConfirm &&
        ((params.depositAmt ?? 0) >= REQUIRED_NUMBER_UNLOCK_INR ||
          (params.walletBal ?? 0) >= REQUIRED_NUMBER_UNLOCK_INR)) ||
      deltaGain >= REQUIRED_NUMBER_UNLOCK_INR;
    const d2 = evaluateDepositUnlock({
      walletBalance: params.walletBal,
      depositAmount: params.isRechargeConfirm ? (params.depositAmt ?? params.walletBal) : deltaGain,
      isDepositEvent: depEvent1000,
      renewalBaseline: session.expiredNumberBaselines[key] ?? null,
      minUnlockInr: REQUIRED_NUMBER_UNLOCK_INR,
    });
    if (d2.shouldUnlock) {
      delete session.expiredNumberBaselines[key];
      session.numberActivations[key] = params.now + ACTIVATION_DURATION_MS;
      if (!session.activations[key] || session.activations[key] <= params.now) {
        delete session.expiredBaselines[key];
        session.activations[key] = params.now + ACTIVATION_DURATION_MS;
      }
      sealUpdated = true;
      renewalUpdated = true;
    } else if (
      d2.nextRenewalBaseline !== undefined &&
      d2.nextRenewalBaseline !== session.expiredNumberBaselines[key]
    ) {
      session.expiredNumberBaselines[key] = d2.nextRenewalBaseline;
      renewalUpdated = true;
    }
  }

  pruneAndSyncSessionActivation(session, params.now);
  return { sealUpdated, renewalUpdated };
}

function writeSecurityCookies(
  req: Request,
  res: Response,
  session: ServerSessionState,
  nowMs: number,
  options: { updateSeal?: boolean; updateRenewal?: boolean }
): void {
  const https = isHttpsRequest(req);
  if (options.updateSeal) {
    const seal = signUnlockSeal(
      session.activations,
      session.accountId,
      ACTIVATION_DURATION_MS,
      nowMs,
      session.numberActivations
    );
    appendSetCookie(
      res,
      formatHttpOnlyCookie(SEAL_COOKIE, seal, Math.floor(ACTIVATION_DURATION_MS / 1000), https)
    );
  }
  if (options.updateRenewal) {
    const gate = signRenewalGate(session.expiredBaselines, RENEWAL_GATE_TTL_MS, nowMs);
    appendSetCookie(
      res,
      formatHttpOnlyCookie(RENEWAL_COOKIE, gate, Math.floor(RENEWAL_GATE_TTL_MS / 1000), https)
    );
  }
}

const serverSessions = new Map<string, ServerSessionState>();

interface SseSubscriber {
  sid: string;
  listener: (eventName: string, state: IntervalSnapshotState, session: ServerSessionState | undefined) => void;
}
const sseSubscribers = new Set<SseSubscriber>();

function broadcastSse(eventName: string, state: IntervalSnapshotState): void {
  if (sseSubscribers.size === 0) return;
  for (const sub of sseSubscribers) {
    try {
      sub.listener(eventName, state, serverSessions.get(sub.sid));
    } catch {
      // ignore subscriber write error
    }
  }
}

function broadcastSseToSession(sid: string, eventName: string, state: IntervalSnapshotState): void {
  if (sseSubscribers.size === 0) return;
  const session = serverSessions.get(sid);
  for (const sub of sseSubscribers) {
    if (sub.sid === sid) {
      try {
        sub.listener(eventName, state, session);
      } catch {
        // ignore subscriber write error
      }
    }
  }
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.get('x-forwarded-proto') === 'https';
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
    return;
  }
  res.setHeader('Set-Cookie', [String(existing), cookieStr]);
}

function formatHttpOnlyCookie(name: string, value: string, maxAgeSec: number, https: boolean): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (https) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function getClientIp(req: Request): string {
  const fwd = String(req.get('x-forwarded-for') || '').split(',')[0].trim();
  return fwd || req.ip || req.socket.remoteAddress || 'anon';
}

function createOrRestoreSession(req: Request, res: Response): {
  session: ServerSessionState;
  sessionToken: string;
} {
  const cookies = parseCookies(req.headers.cookie);
  const existingSid = cookies[SID_COOKIE];
  const now = Date.now();
  const verifiedSeal = verifyUnlockSeal(cookies[SEAL_COOKIE], now);
  const verifiedRenewal = verifyRenewalGate(cookies[RENEWAL_COOKIE], now);

  let session = existingSid ? serverSessions.get(existingSid) : undefined;
  if (!session) {
    const sid = existingSid && /^[a-f0-9-]{16,64}$/i.test(existingSid) ? existingSid : crypto.randomUUID();
    const activations = verifiedSeal?.activations ? { ...verifiedSeal.activations } : {};
    const numberActivations = verifiedSeal?.numberActivations ? { ...verifiedSeal.numberActivations } : {};
    const expiredBaselines = verifiedRenewal?.baselines ? { ...verifiedRenewal.baselines } : {};
    const lastAccountId = verifiedSeal?.lastAccountId ?? '';
    session = {
      sid,
      profileCompleted: true,
      userName: 'KHEL MEMBER',
      userGender: '',
      isVipAzxOwner: false,
      activeInterval: '1m',
      registered: false,
      accountId: lastAccountId,
      walletBalance: null,
      unlocked: false,
      numberUnlocked: false,
      activations,
      numberActivations,
      expiredBaselines,
      expiredNumberBaselines: {},
      activationExpiresAt: null,
      numberActivationExpiresAt: null,
      inWinGoPage: false,
      createdAt: now,
      lastSeenAt: now,
    };
    pruneAndSyncSessionActivation(session, now);
    session.registered = session.registered || session.unlocked;
    if (serverSessions.size > 4000) {
      const oldestKey = serverSessions.keys().next().value;
      if (oldestKey) serverSessions.delete(oldestKey);
    }
    serverSessions.set(sid, session);
  } else {
    session.lastSeenAt = now;
    session.profileCompleted = true;
    if (verifiedSeal) {
      for (const [acct, exp] of Object.entries(verifiedSeal.activations)) {
        if (exp > now && (!session.activations[acct] || exp > session.activations[acct])) {
          session.activations[acct] = exp;
        }
      }
      if (verifiedSeal.numberActivations) {
        for (const [acct, exp] of Object.entries(verifiedSeal.numberActivations)) {
          if (exp > now && (!session.numberActivations[acct] || exp > session.numberActivations[acct])) {
            session.numberActivations[acct] = exp;
          }
        }
      }
      if (!session.accountId && verifiedSeal.lastAccountId) {
        session.accountId = verifiedSeal.lastAccountId;
      }
    }
    if (verifiedRenewal) {
      for (const [acct, base] of Object.entries(verifiedRenewal.baselines)) {
        if (session.expiredBaselines[acct] === undefined && !session.activations[acct]) {
          session.expiredBaselines[acct] = base;
        }
      }
    }
    pruneAndSyncSessionActivation(session, now);
  }

  const https = isHttpsRequest(req);
  appendSetCookie(res, formatHttpOnlyCookie(SID_COOKIE, session.sid, 7 * 24 * 60 * 60, https));
  const sessionToken = issueSessionToken(session.sid, 'prime');
  return { session, sessionToken };
}

function authenticateSessionRequest(req: Request): ServerSessionState | null {
  const authHeader = req.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = typeof req.query.st === 'string' ? req.query.st.trim() : '';
  const token = bearer || queryToken;
  const verified = verifySessionToken(token);
  if (!verified) return null;

  const cookies = parseCookies(req.headers.cookie);
  const cookieSid = cookies[SID_COOKIE];
  if (cookieSid && cookieSid !== verified.sid) {
    return null;
  }

  const now = Date.now();
  let session = serverSessions.get(verified.sid);
  if (!session) {
    const verifiedSeal = verifyUnlockSeal(cookies[SEAL_COOKIE], now);
    const verifiedRenewal = verifyRenewalGate(cookies[RENEWAL_COOKIE], now);
    const activations = verifiedSeal?.activations ? { ...verifiedSeal.activations } : {};
    const numberActivations = verifiedSeal?.numberActivations ? { ...verifiedSeal.numberActivations } : {};
    const expiredBaselines = verifiedRenewal?.baselines ? { ...verifiedRenewal.baselines } : {};
    const lastAccountId = verifiedSeal?.lastAccountId ?? '';
    session = {
      sid: verified.sid,
      profileCompleted: true,
      userName: 'KHEL MEMBER',
      userGender: '',
      isVipAzxOwner: false,
      activeInterval: '1m',
      registered: false,
      accountId: lastAccountId,
      walletBalance: null,
      unlocked: false,
      numberUnlocked: false,
      activations,
      numberActivations,
      expiredBaselines,
      expiredNumberBaselines: {},
      activationExpiresAt: null,
      numberActivationExpiresAt: null,
      inWinGoPage: false,
      createdAt: now,
      lastSeenAt: now,
    };
    pruneAndSyncSessionActivation(session, now);
    session.registered = session.registered || session.unlocked;
    serverSessions.set(verified.sid, session);
  } else {
    session.lastSeenAt = now;
    session.profileCompleted = true;
    pruneAndSyncSessionActivation(session, now);
  }
  return session;
}

function parseUpstreamTimestampMs(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val > 1_000_000_000_000 ? val : val > 1_000_000_000 ? val * 1000 : undefined;
  }
  if (typeof val === 'string' && val.trim()) {
    const num = Number(val.trim());
    if (Number.isFinite(num) && num > 0) {
      return num > 1_000_000_000_000 ? num : num > 1_000_000_000 ? num * 1000 : undefined;
    }
    const parsed = Date.parse(val.trim().replace(' ', 'T'));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function extractServerAccountId(obj: Record<string, unknown> | null): string {
  if (!obj || typeof obj !== 'object') return '';
  const ui = obj.userInfo && typeof obj.userInfo === 'object' ? (obj.userInfo as Record<string, unknown>) : null;
  const candidate =
    obj.userId ??
    obj.memberId ??
    obj.uid ??
    ui?.userId ??
    ui?.memberId ??
    ui?.uid ??
    obj.userName ??
    obj.nickName ??
    ui?.userName ??
    ui?.nickName ??
    '';
  const str = String(candidate || '').trim();
  return str && str !== '0' && str !== 'null' && str !== 'undefined' ? str : '';
}

function extractServerWalletBalance(obj: Record<string, unknown> | null): number | null {
  if (!obj || typeof obj !== 'object') return null;
  const ui = obj.userInfo && typeof obj.userInfo === 'object' ? (obj.userInfo as Record<string, unknown>) : null;
  const wi = obj.walletInfo && typeof obj.walletInfo === 'object' ? (obj.walletInfo as Record<string, unknown>) : null;
  const wl = obj.wallet && typeof obj.wallet === 'object' ? (obj.wallet as Record<string, unknown>) : null;
  const usr = obj.user && typeof obj.user === 'object' ? (obj.user as Record<string, unknown>) : null;
  const acct = obj.account && typeof obj.account === 'object' ? (obj.account as Record<string, unknown>) : null;
  const dt = obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null;
  const raw =
    obj.amount ??
    obj.balance ??
    obj.money ??
    obj.totalMoney ??
    obj.totalBalance ??
    obj.totalAmount ??
    obj.userAmount ??
    obj.usableAmount ??
    obj.memberAmount ??
    obj.winAmount ??
    ui?.amount ??
    ui?.balance ??
    ui?.money ??
    ui?.totalMoney ??
    ui?.totalBalance ??
    ui?.usableAmount ??
    wi?.amount ??
    wi?.balance ??
    wi?.money ??
    wi?.totalMoney ??
    wl?.amount ??
    wl?.balance ??
    wl?.money ??
    usr?.amount ??
    usr?.balance ??
    usr?.money ??
    usr?.totalBalance ??
    acct?.amount ??
    acct?.balance ??
    acct?.money ??
    acct?.totalBalance ??
    dt?.amount ??
    dt?.balance ??
    dt?.money ??
    dt?.totalMoney ??
    dt?.totalBalance;
  if (raw !== undefined && raw !== null && raw !== '') {
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num * 100) / 100;
    }
  }
  const arrCandidate = Array.isArray(obj)
    ? obj
    : Array.isArray(obj.list)
      ? obj.list
      : Array.isArray(obj.walletList)
        ? obj.walletList
        : Array.isArray(dt?.list)
          ? (dt.list as unknown[])
          : Array.isArray(obj.data)
            ? obj.data
            : null;
  if (arrCandidate && arrCandidate.length > 0) {
    let found = false;
    let total = 0;
    for (const item of arrCandidate) {
      if (item && typeof item === 'object') {
        const sub = extractServerWalletBalance(item as Record<string, unknown>);
        if (sub !== null) {
          found = true;
          total += sub;
        }
      }
    }
    if (found) return Math.round(total * 100) / 100;
  }
  return null;
}

function getCacheFilePath(interval: WinGoInterval): string {
  return `/tmp/azx-wingo-500-${interval}.json`;
}

function loadDiskHistory(interval: WinGoInterval): NormalizedWinGoDraw[] {
  try {
    const file = getCacheFilePath(interval);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    // Only keep valid 17-digit AR-Lottery WinGo issues
    return parsed
      .filter(
        (d): d is NormalizedWinGoDraw =>
          Boolean(d) &&
          typeof d.issueNumber === 'string' &&
          /^\d{17}$/.test(d.issueNumber)
      )
      .slice(0, HISTORY_TARGET_COUNT);
  } catch {
    return [];
  }
}

function saveDiskHistory(interval: WinGoInterval, draws: NormalizedWinGoDraw[]): void {
  const newest = draws[0]?.issueNumber || '';
  if (!newest || newest === lastSavedIssue[interval]) return;
  lastSavedIssue[interval] = newest;
  fs.promises
    .writeFile(getCacheFilePath(interval), JSON.stringify(draws.slice(0, HISTORY_TARGET_COUNT)))
    .catch(() => {});
}

function computeCycleCountdown(interval: WinGoInterval, currentEndTime?: number): number {
  const periodSec = getWinGoPeriodSeconds(interval);
  const nowMs = Date.now();
  if (typeof currentEndTime === 'number' && Number.isFinite(currentEndTime)) {
    const diff = Math.ceil((currentEndTime - nowMs) / 1000);
    if (diff > 0 && diff <= periodSec + 2) {
      return Math.min(periodSec, diff);
    }
    if (diff <= 0) {
      const elapsedPast = Math.floor((nowMs - currentEndTime) / 1000);
      const remFromEnd = periodSec - (elapsedPast % periodSec);
      return remFromEnd === 0 ? periodSec : remFromEnd;
    }
  }
  const sec = Math.floor(nowMs / 1000);
  const rem = periodSec - (sec % periodSec);
  return rem === 0 ? periodSec : rem;
}

function mergeInto500History(
  interval: WinGoInterval,
  freshLiveDraws: NormalizedWinGoDraw[]
): NormalizedWinGoDraw[] {
  if (historyStore[interval].length === 0) {
    historyStore[interval] = loadDiskHistory(interval);
  }
  const trimmed = mergeLiveWinGoHistory(
    historyStore[interval],
    freshLiveDraws,
    HISTORY_TARGET_COUNT
  );
  historyStore[interval] = trimmed;
  saveDiskHistory(interval, trimmed);
  return trimmed;
}

const GAME_INJECTED_BRIDGE = `
<script>
(function(){
  if (window.__PRIME_BRIDGE_ACTIVE__) return;
  window.__PRIME_BRIDGE_ACTIVE__ = true;

  var REG_HASH = (typeof window.__PRIME_REG_HASH__ === 'string' && window.__PRIME_REG_HASH__.indexOf('#/') === 0)
    ? window.__PRIME_REG_HASH__
    : '${REGISTER_HASH}';
  var vipAllowLogin = false;
  var lastReportedState = '';
  var lastReportedWinGoInterval = '';
  var lastWinGoApiInterval = '';
  var lastKnownBalance = -1;
  var lastApiBalance = null;
  var lastKnownAccountId = '';
  var wasAuthenticated = false;
  var emittedRegisteredForSession = false;
  var logoutMissCount = 0;
  var depositEnforceUntil = 0;

  function postToParent(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, '*');
      }
    } catch (e) {}
  }

  function isLoginHash(hashStr) {
    var pathPart = String(hashStr || '').toLowerCase().split('?')[0];
    return (pathPart.indexOf('/login') !== -1 || pathPart.indexOf('/signin') !== -1) && pathPart.indexOf('register') === -1;
  }

  function isBlockedLoginEndpoint(urlStr) {
    var clean = String(urlStr || '').toLowerCase().split('?')[0];
    return (
      (clean.slice(-6) === '/login' ||
        clean.indexOf('/loginby') !== -1 ||
        clean.indexOf('/signin') !== -1) &&
      clean.indexOf('loginstate') === -1 &&
      clean.indexOf('getlogin') === -1
    );
  }

  function isInsideFormInputOrRegister(el) {
    if (!el) return false;
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true;
    try {
      if (el.querySelector && el.querySelector('input, textarea, select')) return true;
    } catch (eQ) {}
    return false;
  }

  function matchesLoginOptionText(rawTxt) {
    var txt = String(rawTxt || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    if (!txt || txt.length > 64) return false;
    if (txt.indexOf('register') !== -1 || txt.indexOf('privacy') !== -1 || txt.indexOf('agree') !== -1 || txt.indexOf('forget') !== -1 || txt.indexOf('service') !== -1) {
      return false;
    }
    return (
      txt === 'i have an account login' ||
      txt === 'i have an account' ||
      txt === 'login' ||
      txt === 'log in' ||
      txt === 'login now' ||
      txt === 'sign in' ||
      /^i\\s*have\\s*an\\s*account(?:\\s*log\\s*in)?$/i.test(txt) ||
      /^log\\s*in$/i.test(txt)
    );
  }

  function isLoginTriggerElement(target) {
    if (!target) return false;
    var cur = target.nodeType === 3 ? target.parentElement : target;
    for (var depth = 0; cur && cur !== document.body && cur !== document.documentElement && depth < 7; depth++) {
      if (!isInsideFormInputOrRegister(cur)) {
        try {
          if (cur.classList && (cur.classList.contains('login') || cur.classList.contains('loginin'))) {
            if (!cur.closest || !cur.closest('.login__container')) {
              return true;
            }
          }
          var href = String((cur.getAttribute && (cur.getAttribute('href') || cur.getAttribute('to'))) || '').toLowerCase();
          if (href && (href.indexOf('/login') !== -1 || href.indexOf('signin') !== -1) && href.indexOf('register') === -1) {
            return true;
          }
        } catch (eHref) {}
        if (matchesLoginOptionText(cur.innerText || cur.textContent || '')) {
          return true;
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findRegisterLoginButton() {
    try {
      var explicitLoginBtn = document.querySelector(
        '.register__container-button button.login, .register__container-button .login, button.login'
      );
      if (explicitLoginBtn && !isInsideFormInputOrRegister(explicitLoginBtn)) {
        var expRect = explicitLoginBtn.getBoundingClientRect ? explicitLoginBtn.getBoundingClientRect() : null;
        if (expRect && expRect.width >= 32 && expRect.height >= 14 && expRect.height <= 120) {
          return explicitLoginBtn;
        }
      }
      var nodes = document.querySelectorAll('button, a, div, span, p');
      var bestFull = null;
      var bestFullArea = Infinity;
      var bestLoginOnly = null;
      var bestLoginArea = Infinity;
      for (var i = 0; i < nodes.length && i < 600; i++) {
        var el = nodes[i];
        if (!el || isInsideFormInputOrRegister(el)) continue;
        var txt = String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
        if (!txt || txt.length > 64) continue;
        if (txt.indexOf('register') !== -1 || txt.indexOf('privacy') !== -1 || txt.indexOf('agree') !== -1) continue;
        var isFullMatch = /^i\\s*have\\s*an\\s*account\\s*log\\s*in$/i.test(txt);
        var isLoginWord = /^log\\s*in$/i.test(txt) || txt === 'sign in';
        if (!isFullMatch && !isLoginWord) continue;
        var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (!rect || rect.width < 32 || rect.height < 14 || rect.height > 120) continue;
        var area = rect.width * rect.height;
        if (isFullMatch) {
          if (area < bestFullArea) {
            bestFull = el;
            bestFullArea = area;
          }
        } else if (area < bestLoginArea) {
          bestLoginOnly = el;
          bestLoginArea = area;
        }
      }
      if (bestFull) return bestFull;
      if (bestLoginOnly) {
        var parent = bestLoginOnly.parentElement;
        for (var up = 0; parent && parent !== document.body && up < 3; up++) {
          if (!isInsideFormInputOrRegister(parent)) {
            var pTxt = String(parent.innerText || parent.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
            var pRect = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
            if (pTxt.indexOf('register') === -1 && pTxt.indexOf('privacy') === -1 && pRect && pRect.height > 18 && pRect.height <= 96 && pRect.width >= 120) {
              return parent;
            }
          }
          parent = parent.parentElement;
        }
        return bestLoginOnly;
      }
      return null;
    } catch (eFind) {
      return null;
    }
  }

  function attachWallBlockers(wall) {
    var stopEvent = function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      return false;
    };
    var evs = ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick', 'submit', 'keydown'];
    for (var i = 0; i < evs.length; i++) {
      wall.addEventListener(evs[i], stopEvent, true);
    }
  }

  function syncInvisibleLoginWall() {
    try {
      var host = document.body || document.documentElement;
      if (!host) return;
      var routeWallId = 'prime-invisible-login-wall';
      var regWallId = 'prime-register-login-wall';
      var existingRouteWall = document.getElementById(routeWallId);
      var existingRegWall = document.getElementById(regWallId);

      var hashStr = window.location.hash || '';
      var shouldBlockRoute = !vipAllowLogin && isLoginHash(hashStr);
      if (shouldBlockRoute) {
        if (!existingRouteWall) {
          var wall = document.createElement('div');
          wall.id = routeWallId;
          wall.setAttribute('data-testid', 'invisible-login-wall');
          wall.setAttribute('aria-hidden', 'true');
          wall.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;background:transparent;opacity:0;pointer-events:auto;cursor:default;touch-action:none;';
          attachWallBlockers(wall);
          host.appendChild(wall);
        }
        try {
          if (document.activeElement && document.activeElement.blur) {
            document.activeElement.blur();
          }
        } catch (eBlur) {}
      } else if (existingRouteWall && existingRouteWall.parentNode) {
        existingRouteWall.parentNode.removeChild(existingRouteWall);
      }

      var lowerHash = String(hashStr || '').toLowerCase();
      var cleanHashPath = lowerHash.split('?')[0];
      var onRegisterOrGuestPage =
        !vipAllowLogin &&
        !shouldBlockRoute &&
        !wasAuthenticated &&
        (lowerHash.indexOf('register') !== -1 ||
          cleanHashPath === '' ||
          cleanHashPath === '#' ||
          cleanHashPath === '#/' ||
          cleanHashPath === '#/home');
      var regLoginTarget = onRegisterOrGuestPage ? findRegisterLoginButton() : null;
      if (regLoginTarget) {
        var r = regLoginTarget.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
          if (!existingRegWall) {
            existingRegWall = document.createElement('div');
            existingRegWall.id = regWallId;
            existingRegWall.setAttribute('data-testid', 'register-login-invisible-wall');
            existingRegWall.setAttribute('aria-hidden', 'true');
            attachWallBlockers(existingRegWall);
            host.appendChild(existingRegWall);
          }
          existingRegWall.style.cssText =
            'position:fixed;left:' + Math.max(0, Math.round(r.left - 3)) + 'px;' +
            'top:' + Math.max(0, Math.round(r.top - 3)) + 'px;' +
            'width:' + Math.round(r.width + 6) + 'px;' +
            'height:' + Math.round(r.height + 6) + 'px;' +
            'z-index:2147483647;background:transparent;opacity:0;pointer-events:auto;cursor:default;touch-action:none;';
        } else if (existingRegWall && existingRegWall.parentNode) {
          existingRegWall.parentNode.removeChild(existingRegWall);
        }
      } else if (existingRegWall && existingRegWall.parentNode) {
        existingRegWall.parentNode.removeChild(existingRegWall);
      }
    } catch (eWall) {}
  }

  function blockLoginInteraction(ev) {
    if (vipAllowLogin) return false;
    if (ev && ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') {
      return false;
    }
    if (isLoginHash(window.location.hash) || isLoginTriggerElement(ev.target)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      syncInvisibleLoginWall();
      return true;
    }
    return false;
  }

  window.addEventListener('pointerdown', blockLoginInteraction, true);
  window.addEventListener('mousedown', blockLoginInteraction, true);
  window.addEventListener('mouseup', blockLoginInteraction, true);
  window.addEventListener('touchstart', blockLoginInteraction, true);
  window.addEventListener('touchend', blockLoginInteraction, true);
  window.addEventListener('click', blockLoginInteraction, true);
  window.addEventListener('submit', blockLoginInteraction, true);
  window.addEventListener('keydown', blockLoginInteraction, true);
  window.addEventListener('resize', syncInvisibleLoginWall, { passive: true });
  window.addEventListener('scroll', syncInvisibleLoginWall, { capture: true, passive: true });

  function extractTokenValue(raw) {
    if (!raw || typeof raw !== 'string') return '';
    var trimmed = raw.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed === '{}') return '';
    if (trimmed.charAt(0) === '{') {
      try {
        var obj = JSON.parse(trimmed);
        var val = obj.value || obj.token || obj.accessToken || (obj.data && (obj.data.token || obj.data.value)) || '';
        return typeof val === 'string' && val !== 'null' && val !== 'undefined' ? val.trim() : '';
      } catch (e) {
        return '';
      }
    }
    return trimmed;
  }

  function extractAccountId(obj) {
    if (!obj || typeof obj !== 'object') return '';
    var ui = obj.userInfo && typeof obj.userInfo === 'object' ? obj.userInfo : null;
    var candidate =
      obj.userId ||
      obj.memberId ||
      obj.uid ||
      (ui && (ui.userId || ui.memberId || ui.uid)) ||
      obj.userName ||
      obj.nickName ||
      (ui && (ui.userName || ui.nickName)) ||
      '';
    var str = String(candidate || '').trim();
    return str && str !== '0' && str !== 'null' && str !== 'undefined' ? str : '';
  }

  function readVisibleDomUid() {
    try {
      var nodes = document.querySelectorAll('.userInfo__container, [class*="uid" i], [class*="UserInfo" i], [class*="userInfo" i]');
      for (var i = 0; i < nodes.length && i < 30; i++) {
        var txt = String(nodes[i].innerText || nodes[i].textContent || '').trim();
        var m = txt.match(/UID\\s*[|:\\s]\\s*(\\d{4,16})/i);
        if (m && m[1]) return m[1];
      }
    } catch (eUid) {}
    return '';
  }

  function extractWalletBalance(obj) {
    if (!obj || typeof obj !== 'object') return null;
    var ui = obj.userInfo && typeof obj.userInfo === 'object' ? obj.userInfo : null;
    var wi = obj.walletInfo && typeof obj.walletInfo === 'object' ? obj.walletInfo : null;
    var wl = obj.wallet && typeof obj.wallet === 'object' ? obj.wallet : null;
    var usr = obj.user && typeof obj.user === 'object' ? obj.user : null;
    var acct = obj.account && typeof obj.account === 'object' ? obj.account : null;
    var dt = obj.data && typeof obj.data === 'object' ? obj.data : null;
    var raw =
      obj.amount ??
      obj.balance ??
      obj.money ??
      obj.totalMoney ??
      obj.totalBalance ??
      obj.totalAmount ??
      obj.userAmount ??
      obj.usableAmount ??
      obj.memberAmount ??
      obj.winAmount ??
      (ui && (ui.amount ?? ui.balance ?? ui.money ?? ui.totalMoney ?? ui.totalBalance ?? ui.usableAmount)) ??
      (wi && (wi.amount ?? wi.balance ?? wi.money ?? wi.totalMoney)) ??
      (wl && (wl.amount ?? wl.balance ?? wl.money)) ??
      (usr && (usr.amount ?? usr.balance ?? usr.money ?? usr.totalBalance)) ??
      (acct && (acct.amount ?? acct.balance ?? acct.money ?? acct.totalBalance)) ??
      (dt && (dt.amount ?? dt.balance ?? dt.money ?? dt.totalMoney ?? dt.totalBalance));
    if (raw === undefined || raw === null || raw === '') return null;
    var num = Number(raw);
    if (!isFinite(num) || isNaN(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  }

  function emitWalletState(balance, accountId, hashUrl, opts) {
    if (typeof balance !== 'number' || !isFinite(balance) || balance < 0) return;
    var prevBal = lastKnownBalance;
    var accountChanged = Boolean(accountId && accountId !== lastKnownAccountId);
    if (accountId) lastKnownAccountId = accountId;
    if (balance !== lastKnownBalance || accountChanged) {
      lastKnownBalance = balance;
      postToParent({
        type: 'GAME_WALLET_UPDATE',
        balance: balance,
        accountId: lastKnownAccountId,
        url: hashUrl || window.location.hash,
      });
    }
    var deltaGain = prevBal >= 0 ? balance - prevBal : 0;
    var isExplicitDeposit = Boolean(opts && opts.isDepositApi);
    if (isExplicitDeposit || deltaGain >= 500) {
      postToParent({
        type: 'GAME_DEPOSIT_VERIFIED',
        balance: balance,
        depositAmount: isExplicitDeposit ? (opts.depositAmount || balance) : deltaGain,
        accountId: lastKnownAccountId,
        url: hashUrl || window.location.hash,
      });
    }
  }

  function detectIntervalFromIssuePrefix(issueText) {
    var s = String(issueText || '');
    if (s.indexOf('10003') !== -1) return '5m';
    if (s.indexOf('10002') !== -1) return '3m';
    if (s.indexOf('10001') !== -1) return '1m';
    if (s.indexOf('10005') !== -1) return '30s';
    return '';
  }

  function matchIntervalLabel(rawText) {
    var compact = String(rawText || '').trim();
    if (!compact || compact.length > 64) return '';
    var t = compact.toLowerCase().replace(/[\\s_-]+/g, '');
    if (!t) return '';
    if (t.indexOf('5min') !== -1 || t.indexOf('5minute') !== -1 || t.indexOf('wingo5m') !== -1 || t === '5m') return '5m';
    if (t.indexOf('3min') !== -1 || t.indexOf('3minute') !== -1 || t.indexOf('wingo3m') !== -1 || t === '3m') return '3m';
    if (t.indexOf('1min') !== -1 || t.indexOf('1minute') !== -1 || t.indexOf('wingo1m') !== -1 || t === '1m') return '1m';
    if (t.indexOf('30s') !== -1 || t.indexOf('30sec') !== -1 || t.indexOf('wingo30s') !== -1) return '30s';
    return '';
  }

  function scanVisibleDomIssueInterval() {
    try {
      var issueNodes = document.querySelectorAll(
        '.TimeLeft__C-id, [class*="TimeLeft" i], [class*="issue" i], [class*="period" i], [class*="number" i]'
      );
      for (var j = 0; j < issueNodes.length && j < 40; j++) {
        var txt = (issueNodes[j].innerText || issueNodes[j].textContent || '').trim();
        var m = txt.match(/20\\d{6}(10005|10001|10002|10003)\\d{4}/);
        if (m && m[1]) {
          var byPrefix = detectIntervalFromIssuePrefix(m[1]);
          if (byPrefix) return byPrefix;
        }
      }
    } catch (eScan) {}
    return '';
  }

  function detectActiveDomTabInterval() {
    try {
      // 1. Active WinGo game tab inside DmPlay20 DOM (highest priority; inspect leaf/compact nodes first)
      var activeNodes = document.querySelectorAll(
        '.GameList__C-item.active, .GameList__C-item[class*="active" i], [class*="GameList" i] [class*="active" i], [class*="gameList" i] [class*="active" i], [role="tab"][aria-selected="true"], [aria-selected="true"], .van-tab--active, [class*="tab" i][class*="active" i]'
      );
      for (var i = 0; i < activeNodes.length; i++) {
        var node = activeNodes[i];
        var direct = matchIntervalLabel(node.innerText || node.textContent || '');
        if (direct) return direct;
        var leaves = node.querySelectorAll('span, div, p, em');
        for (var k = 0; k < leaves.length && k < 12; k++) {
          var leafMatch = matchIntervalLabel(leaves[k].innerText || leaves[k].textContent || '');
          if (leafMatch) return leafMatch;
        }
      }

      // 2. Live issue number visible inside WinGo header (10005=30s, 10001=1m, 10002=3m, 10003=5m)
      var domIssueIv = scanVisibleDomIssueInterval();
      if (domIssueIv) return domIssueIv;

      // 3. Explicit hash query hint
      var hash = (window.location.hash || '').toLowerCase();
      if (hash.indexOf('5min') !== -1 || hash.indexOf('typeid=3') !== -1 || hash.indexOf('wingo_5m') !== -1 || hash.indexOf('10003') !== -1) {
        return '5m';
      }
      if (hash.indexOf('3min') !== -1 || hash.indexOf('typeid=2') !== -1 || hash.indexOf('wingo_3m') !== -1 || hash.indexOf('10002') !== -1) {
        return '3m';
      }
      if (hash.indexOf('1min') !== -1 || hash.indexOf('typeid=1') !== -1 || hash.indexOf('wingo_1m') !== -1 || hash.indexOf('10001') !== -1) {
        return '1m';
      }
      if (hash.indexOf('30s') !== -1 || hash.indexOf('typeid=30') !== -1 || hash.indexOf('wingo_30s') !== -1 || hash.indexOf('10005') !== -1) {
        return '30s';
      }
    } catch (e) {}
    return '';
  }

  function detectWinGoIntervalFromDom() {
    var domIv = detectActiveDomTabInterval();
    if (domIv) return domIv;
    if (lastWinGoApiInterval) return lastWinGoApiInterval;
    return '30s';
  }

  function inspectApiPayload(urlStr, json, reqBodyRaw) {
    if (!json || typeof json !== 'object') return;
    var lowerUrl = String(urlStr || '').toLowerCase();
    var d = json.data && typeof json.data === 'object' ? json.data : json;

    var isGetGameIssue = lowerUrl.indexOf('getgameissue') !== -1;
    var isEmerdList = lowerUrl.indexOf('getnoaverageemerdlist') !== -1;
    if (isGetGameIssue || isEmerdList) {
      var reqTypeId = '';
      if (typeof reqBodyRaw === 'string') {
        var trimmedReq = reqBodyRaw.trim();
        if (trimmedReq.charAt(0) === '{') {
          try {
            var parsedReq = JSON.parse(trimmedReq);
            if (parsedReq && parsedReq.typeId !== undefined) reqTypeId = String(parsedReq.typeId);
          } catch (eReq) {}
        } else if (trimmedReq.indexOf('typeId=') !== -1 || trimmedReq.indexOf('typeid=') !== -1) {
          var mReq = trimmedReq.match(/typeid=([0-9]+)/i);
          if (mReq && mReq[1]) reqTypeId = mReq[1];
        }
      }
      if (!reqTypeId) {
        var mUrl = lowerUrl.match(/typeid=([0-9]+)/i);
        if (mUrl && mUrl[1]) reqTypeId = mUrl[1];
      }
      var firstItem = Array.isArray(d.list) && d.list.length > 0 ? d.list[0] : null;
      var issueHint = String(d.issueNumber || d.issue || (firstItem && (firstItem.issueNumber || firstItem.issue)) || '');
      var detectedIv =
        detectIntervalFromIssuePrefix(issueHint) ||
        (reqTypeId === '3'
          ? '5m'
          : reqTypeId === '2'
            ? '3m'
            : reqTypeId === '1'
              ? '1m'
              : reqTypeId === '30'
                ? '30s'
                : '');
      if (detectedIv) {
        var domActiveIv = detectActiveDomTabInterval();
        var effectiveIv = domActiveIv || detectedIv;
        if (!domActiveIv || domActiveIv === detectedIv || !lastWinGoApiInterval) {
          lastWinGoApiInterval = effectiveIv;
        }
        var currHash = (window.location.hash || '').toLowerCase();
        if (
          currHash.indexOf('wingo') !== -1 ||
          currHash.indexOf('saaslottery') !== -1 ||
          currHash.indexOf('lottery') !== -1 ||
          lastReportedWinGoInterval !== effectiveIv
        ) {
          lastReportedWinGoInterval = effectiveIv;
          lastReportedState = 'wingo:' + effectiveIv + ':' + currHash;
          postToParent({
            type: 'GAME_WINGO_OPENED',
            url: currHash,
            interval: effectiveIv,
            issueNumber: issueHint || undefined,
          });
        }
      }
    }

    var tokenStr = extractTokenValue(
      d.token || d.accessToken || (d.userInfo && (d.userInfo.token || d.userInfo.accessToken)) || ''
    );
    var cleanPath = lowerUrl.split('?')[0];
    var isExactRegisterEndpoint =
      (cleanPath.slice(-9) === '/register' ||
        cleanPath.indexOf('/phoneregister') !== -1 ||
        cleanPath.indexOf('/emailregister') !== -1 ||
        cleanPath.indexOf('/registernocaptcha') !== -1) &&
      cleanPath.indexOf('registerstate') === -1;
    var isExactLoginEndpoint =
      (cleanPath.slice(-6) === '/login' ||
        cleanPath.indexOf('/loginby') !== -1 ||
        cleanPath.indexOf('/signin') !== -1) &&
      cleanPath.indexOf('loginstate') === -1 &&
      cleanPath.indexOf('getlogin') === -1;
    var isSuccessAuth =
      (isExactRegisterEndpoint || isExactLoginEndpoint) &&
      (json.code === 0 || json.msgCode === 0);

    var acctId = extractAccountId(d) || extractAccountId(json);
    var isConfigOrListPath =
      cleanPath.indexOf('getfirstrecharge') !== -1 ||
      cleanPath.indexOf('getcontinuoussignin') !== -1 ||
      cleanPath.indexOf('getrechargelist') !== -1 ||
      cleanPath.indexOf('getrechargerecord') !== -1 ||
      cleanPath.indexOf('getpaytype') !== -1 ||
      cleanPath.indexOf('getwithdrawaltype') !== -1 ||
      cleanPath.indexOf('getwithdrawallist') !== -1 ||
      cleanPath.indexOf('getbank') !== -1 ||
      cleanPath.indexOf('getreword') !== -1 ||
      cleanPath.indexOf('getactivity') !== -1;
    var isRechargeConfirm =
      !isConfigOrListPath &&
      (cleanPath.slice(-9) === '/recharge' ||
        cleanPath.indexOf('/setrecharge') !== -1 ||
        cleanPath.indexOf('/paynotify') !== -1) &&
      cleanPath.indexOf('getrecharge') === -1 &&
      (json.code === 0 || json.msgCode === 0);
    var isUserOrWalletEndpoint =
      !isConfigOrListPath &&
      (isExactRegisterEndpoint ||
        isExactLoginEndpoint ||
        cleanPath.indexOf('getuserinfo') !== -1 ||
        cleanPath.indexOf('getuser') !== -1 ||
        cleanPath.indexOf('usercenter') !== -1 ||
        cleanPath.indexOf('getbalance') !== -1 ||
        cleanPath.indexOf('recoverbalance') !== -1 ||
        cleanPath.indexOf('recoversaasbalance') !== -1 ||
        cleanPath.indexOf('saasbalance') !== -1 ||
        cleanPath.indexOf('getwinsuseramount') !== -1 ||
        cleanPath.indexOf('getuseramount') !== -1 ||
        cleanPath.indexOf('allwallet') !== -1 ||
        cleanPath.indexOf('getwallet') !== -1 ||
        cleanPath.indexOf('getuserwallet') !== -1 ||
        cleanPath.indexOf('userinfo') !== -1 ||
        isRechargeConfirm);

    var lsAuthNow = scanStorageForAuth(window.localStorage);
    var ssAuthNow = scanStorageForAuth(window.sessionStorage);
    var isAuthedApiContext =
      wasAuthenticated || tokenStr.length >= 12 || isSuccessAuth || lsAuthNow.foundToken || ssAuthNow.foundToken;
    var walletBal = isUserOrWalletEndpoint && isAuthedApiContext ? extractWalletBalance(d) : null;
    if (walletBal === null && isUserOrWalletEndpoint && isAuthedApiContext) {
      walletBal = extractWalletBalance(json);
    }

    if (tokenStr.length >= 12 || isSuccessAuth) {
      wasAuthenticated = true;
      if (acctId && acctId !== lastKnownAccountId) {
        lastKnownAccountId = acctId;
        lastKnownBalance = -1;
        lastApiBalance = null;
      }
      postToParent({
        type: 'GAME_REGISTERED',
        url: window.location.hash,
        hasToken: true,
        accountId: lastKnownAccountId || acctId,
        balance: walletBal,
      });
    }

    var reqObj = null;
    if (typeof reqBodyRaw === 'string') {
      var trimmedBody = reqBodyRaw.trim();
      if (trimmedBody.charAt(0) === '{') {
        try {
          reqObj = JSON.parse(trimmedBody);
        } catch (eBody) {}
      } else if (trimmedBody.indexOf('=') !== -1) {
        try {
          var usp = new URLSearchParams(trimmedBody);
          var tmpObj = {};
          usp.forEach(function (val, key) {
            tmpObj[key] = val;
          });
          reqObj = tmpObj;
        } catch (eForm) {}
      }
    }
    var listFirst = Array.isArray(d.list) && d.list.length > 0 && typeof d.list[0] === 'object' ? d.list[0] : {};
    var safeReq = reqObj && typeof reqObj === 'object' ? reqObj : {};
    var depAcct = String(
      safeReq.payName || safeReq.channelName || safeReq.upi || safeReq.payAccount || safeReq.bankName ||
      d.payName || d.channelName || listFirst.payName || listFirst.channelName || ''
    ).trim();
    var depAmt = Number(safeReq.amount ?? safeReq.money ?? safeReq.rechargeAmount ?? d.amount ?? 0);
    if ((cleanPath.indexOf('recharge') !== -1 || cleanPath.indexOf('pay') !== -1) && (depAcct || depAmt > 0)) {
      postToParent({
        type: 'GAME_DEPOSIT_ACCOUNT',
        depositAccount: depAcct || cleanPath.split('/').pop() || 'Online Pay',
        depositAmount: isFinite(depAmt) && depAmt > 0 ? depAmt : 0,
      });
    }
    var wdAcct = String(
      safeReq.bankName || safeReq.accountNo || safeReq.cardNumber || safeReq.upi || safeReq.walletAddress ||
      d.bankName || d.accountNo || d.cardNumber || d.bankAccount || d.upi ||
      listFirst.bankName || listFirst.accountNo || listFirst.cardNumber || listFirst.upi || ''
    ).trim();
    var wdNum = String(
      safeReq.accountNo || safeReq.cardNumber || safeReq.upi ||
      d.accountNo || d.cardNumber || listFirst.accountNo || listFirst.cardNumber || ''
    ).trim();
    var wdLabel = wdAcct && wdNum && wdAcct !== wdNum ? (wdAcct + ' · ' + wdNum) : (wdAcct || wdNum);
    var wdAmt = Number(safeReq.amount ?? safeReq.withdrawAmount ?? d.amount ?? 0);
    if ((cleanPath.indexOf('withdraw') !== -1 || cleanPath.indexOf('bank') !== -1 || cleanPath.indexOf('card') !== -1) && (wdLabel || wdAmt > 0)) {
      postToParent({
        type: 'GAME_WITHDRAW_ACCOUNT',
        withdrawalAccount: wdLabel,
        withdrawalAmount: isFinite(wdAmt) && wdAmt > 0 ? wdAmt : 0,
      });
    }

    var isGuestEmptyUserInfo =
      cleanPath.indexOf('getuserinfo') !== -1 &&
      (d.userId === 0 || d.userId === '0') &&
      !acctId &&
      tokenStr.length < 12;

    if (!isGuestEmptyUserInfo && walletBal !== null && (json.code === 0 || json.msgCode === 0 || json.code === undefined)) {
      lastApiBalance = walletBal;
      emitWalletState(walletBal, acctId, window.location.hash, {
        isDepositApi: isRechargeConfirm && walletBal >= 500,
        depositAmount: walletBal,
      });
    }
  }

  function scanStorageForAuth(storage) {
    var foundToken = false;
    var foundBalance = null;
    var foundAccountId = '';
    try {
      for (var i = 0; i < storage.length; i++) {
        var k = storage.key(i) || '';
        var kl = k.toLowerCase();
        var v = storage.getItem(k) || '';

        if (kl === 'token' || kl === 'accesstoken' || kl === 'auth_token' || kl.indexOf('token') !== -1) {
          var tok = extractTokenValue(v);
          if (tok.length >= 12) {
            foundToken = true;
          }
        }

        if (
          (kl === 'amount' || kl === 'balance' || kl === 'useramount' || kl === 'walletbalance') &&
          v &&
          !isNaN(Number(v)) &&
          Number(v) >= 0
        ) {
          foundBalance = Math.round(Number(v) * 100) / 100;
        }

        if (v && v.charAt(0) === '{') {
          try {
            var obj = JSON.parse(v);
            var valObj = obj && obj.value && typeof obj.value === 'object' ? obj.value : obj;
            var bal = extractWalletBalance(valObj);
            if (bal !== null) {
              foundBalance = bal;
            }
            var acct = extractAccountId(valObj);
            if (acct && !foundAccountId) {
              foundAccountId = acct;
            }

            if (valObj.userId || valObj.memberId || valObj.token) {
              var nestedTok = extractTokenValue(String(valObj.token || ''));
              if (nestedTok.length >= 12 || Number(valObj.userId) > 0) {
                foundToken = true;
              }
            }
          } catch (e2) {}
        }
      }
    } catch (e) {}
    return {
      foundToken: foundToken,
      foundBalance: foundBalance,
      foundAccountId: foundAccountId,
    };
  }

  function readVisibleDomBalance() {
    try {
      var selectors =
        '.Wallet__C-balance, .Wallet__C-balance-l1, [class*="Wallet__C-balance" i], [class*="walletInfo" i], [class*="userBalance" i], [class*="totalBalance" i]';
      var nodes = document.querySelectorAll(selectors);
      for (var i = 0; i < nodes.length && i < 80; i++) {
        var el = nodes[i];
        if (!el || el.children.length > 4) continue;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') continue;
        if (el.closest && el.closest('[class*="game" i], [class*="banner" i], [class*="promo" i], [class*="recharge__list" i], [class*="Recharge__container-tab" i]')) continue;
        var txt = (el.innerText || el.textContent || '').trim();
        if (!txt || txt.length > 32) continue;
        var m = txt.match(/(?:₹|rs\\.?|inr)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)/i);
        if (m && m[1]) {
          var parsed = Number(m[1].replace(/,/g, ''));
          if (isFinite(parsed) && !isNaN(parsed) && parsed >= 0) {
            return Math.round(parsed * 100) / 100;
          }
        }
        var cls = String(el.className || '').toLowerCase();
        if (
          (cls.indexOf('balance') !== -1 || cls.indexOf('wallet') !== -1 || cls.indexOf('money') !== -1) &&
          /^[0-9][0-9,]*(?:\\.[0-9]{1,2})?$/.test(txt)
        ) {
          var plain = Number(txt.replace(/,/g, ''));
          if (isFinite(plain) && !isNaN(plain) && plain >= 0 && plain < 10000000) {
            return Math.round(plain * 100) / 100;
          }
        }
      }
    } catch (e) {}
    return null;
  }

  function checkSessionAndRoute() {
    var hash = (window.location.hash || '').toLowerCase();
    var ls = scanStorageForAuth(window.localStorage);
    var ss = scanStorageForAuth(window.sessionStorage);
    var hasToken = ls.foundToken || ss.foundToken;
    var domUid = hasToken ? readVisibleDomUid() : '';
    var detectedAccountId = domUid || ls.foundAccountId || ss.foundAccountId || '';
    var domBalance = hasToken ? readVisibleDomBalance() : null;
    var storageBalance =
      ls.foundBalance !== null ? ls.foundBalance : ss.foundBalance;
    var detectedBalance =
      domBalance !== null
        ? domBalance
        : lastApiBalance !== null
          ? lastApiBalance
          : storageBalance;

    if (!hasToken && wasAuthenticated) {
      logoutMissCount++;
      if (logoutMissCount >= 2) {
        wasAuthenticated = false;
        emittedRegisteredForSession = false;
        logoutMissCount = 0;
        lastKnownBalance = -1;
        lastApiBalance = null;
        lastKnownAccountId = '';
        lastReportedState = '';
        postToParent({ type: 'GAME_LOGOUT', url: hash });
      }
    } else if (hasToken) {
      logoutMissCount = 0;
      wasAuthenticated = true;
      var isNewNumericUid = /^\\d{4,16}$/.test(detectedAccountId);
      var hadNumericUid = /^\\d{4,16}$/.test(lastKnownAccountId);
      if (detectedAccountId && detectedAccountId !== lastKnownAccountId && (isNewNumericUid || !hadNumericUid)) {
        lastKnownAccountId = detectedAccountId;
        lastKnownBalance = -1;
        lastApiBalance = null;
      }
      if (!emittedRegisteredForSession) {
        emittedRegisteredForSession = true;
        postToParent({
          type: 'GAME_REGISTERED',
          url: hash,
          hasToken: true,
          accountId: lastKnownAccountId || detectedAccountId,
          balance: detectedBalance,
        });
      }
      if (detectedBalance !== null) {
        emitWalletState(detectedBalance, lastKnownAccountId || detectedAccountId, hash);
      }
    }

    if (!vipAllowLogin && !hasToken && isLoginHash(hash)) {
      try {
        window.location.hash = REG_HASH;
        hash = REG_HASH.toLowerCase();
      } catch (eForceReg) {}
    }

    if (hasToken && Date.now() < depositEnforceUntil) {
      var depCleanHash = hash.split('?')[0];
      if (depCleanHash.indexOf('/wallet/recharge') !== -1 || depCleanHash.indexOf('recharge') !== -1) {
        depositEnforceUntil = Math.min(depositEnforceUntil, Date.now() + 1800);
      } else if (
        depCleanHash === '' ||
        depCleanHash === '#' ||
        depCleanHash === '#/' ||
        depCleanHash.indexOf('#/home') === 0 ||
        depCleanHash.indexOf('#/main') === 0 ||
        depCleanHash.indexOf('register') !== -1 ||
        depCleanHash.indexOf('login') !== -1
      ) {
        try {
          window.location.hash = '#/wallet/Recharge';
          hash = '#/wallet/recharge';
        } catch (eDep) {}
      }
    }

    var domIssueHint = scanVisibleDomIssueInterval();
    var hasWinGoDomSurface = Boolean(
      domIssueHint ||
      lastWinGoApiInterval ||
      hash.indexOf('wingo') !== -1 ||
      hash.indexOf('saaslottery') !== -1 ||
      hash.indexOf('lottery') !== -1 ||
      document.querySelector('.GameList__C-item, [class*="TimeLeft__C-id"]')
    );

    if (hasWinGoDomSurface) {
      var interval = detectWinGoIntervalFromDom();
      var winKey = 'wingo:' + interval + ':' + hash;
      if (lastReportedState !== winKey || lastReportedWinGoInterval !== interval) {
        lastReportedState = winKey;
        lastReportedWinGoInterval = interval;
        postToParent({ type: 'GAME_WINGO_OPENED', url: hash, interval: interval });
      }
    } else if (hasToken) {
      if (lastReportedState !== 'registered') {
        lastReportedState = 'registered';
        emittedRegisteredForSession = true;
        postToParent({
          type: 'GAME_REGISTERED',
          url: hash,
          hasToken: true,
          accountId: lastKnownAccountId || detectedAccountId,
          balance: detectedBalance,
        });
      }
    } else if (hash.indexOf('register') !== -1 && hash.indexOf('login') === -1) {
      if (hash.indexOf('invitationcode') === -1) {
        try {
          window.location.hash = REG_HASH;
        } catch (e) {}
      }
      if (lastReportedState !== 'register') {
        lastReportedState = 'register';
        postToParent({ type: 'GAME_REGISTER_VIEW', url: hash });
      }
    }
  }

  function rewriteApiUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return rawUrl;
    var lower = rawUrl.toLowerCase();
    var originLower = '${GAME_API_ORIGIN}'.toLowerCase();
    if (lower.indexOf(originLower) === 0) {
      return '/khelv-api' + rawUrl.slice('${GAME_API_ORIGIN}'.length);
    }
    if (lower.indexOf('//api.khelvbb.com') === 0) {
      return '/khelv-api' + rawUrl.slice('//api.khelvbb.com'.length);
    }
    if (lower.indexOf('https://api.jaiclubapi.com') === 0) {
      return '/khelv-api' + rawUrl.slice('https://api.jaiclubapi.com'.length);
    }
    if (lower.indexOf('//api.jaiclubapi.com') === 0) {
      return '/khelv-api' + rawUrl.slice('//api.jaiclubapi.com'.length);
    }
    if (lower.indexOf('https://api.dmplay9api.com') === 0) {
      return '/khelv-api' + rawUrl.slice('https://api.dmplay9api.com'.length);
    }
    if (lower.indexOf('//api.dmplay9api.com') === 0) {
      return '/khelv-api' + rawUrl.slice('//api.dmplay9api.com'.length);
    }
    var arbHosts = ['apiweb.payapiar.com', 'apiweb.apiarbpay.com', 'apiweb.arbargateway.com'];
    for (var hi = 0; hi < arbHosts.length; hi++) {
      var h = arbHosts[hi];
      if (lower.indexOf('https://' + h) === 0) {
        return '/arb-api/' + h + rawUrl.slice(('https://' + h).length);
      }
      if (lower.indexOf('http://' + h) === 0) {
        return '/arb-api/' + h + rawUrl.slice(('http://' + h).length);
      }
      if (lower.indexOf('//' + h) === 0) {
        return '/arb-api/' + h + rawUrl.slice(('//' + h).length);
      }
    }
    var webApiIdx = lower.indexOf('/api/webapi/');
    if (
      (lower.indexOf('http') === 0 || lower.indexOf('//') === 0) &&
      webApiIdx !== -1 &&
      lower.indexOf('/khelv-api/') === -1 &&
      lower.indexOf('/jaiclub-api/') === -1 &&
      lower.indexOf('/dmplay-api/') === -1
    ) {
      return '/khelv-api' + rawUrl.slice(webApiIdx);
    }
    return rawUrl;
  }

  // Intercept both XMLHttpRequest (used by axios in KhelV) and fetch responses
  var origXhrOpen = XMLHttpRequest.prototype.open;
  var origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    var rewritten = rewriteApiUrl(url);
    this.__primeUrl = typeof rewritten === 'string' ? rewritten : '';
    var args = Array.prototype.slice.call(arguments);
    if (typeof rewritten === 'string') {
      args[1] = rewritten;
    }
    return origXhrOpen.apply(this, args);
  };
  XMLHttpRequest.prototype.send = function(body) {
    var xhr = this;
    xhr.__primeBody = typeof body === 'string' ? body : '';
    if (!vipAllowLogin && isBlockedLoginEndpoint(xhr.__primeUrl)) {
      try {
        Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
        Object.defineProperty(xhr, 'status', { value: 403, configurable: true });
        Object.defineProperty(xhr, 'responseText', { value: JSON.stringify({ code: 1, msg: 'Restricted' }), configurable: true });
      } catch (eDef) {}
      setTimeout(function() {
        try {
          if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
          xhr.dispatchEvent(new Event('load'));
        } catch (eEv) {}
      }, 0);
      return;
    }
    xhr.addEventListener('load', function() {
      try {
        var u = (xhr.__primeUrl || xhr.responseURL || '').toLowerCase();
        if (
          u.indexOf('/khelv-api') !== -1 ||
          u.indexOf('/arb-api') !== -1 ||
          u.indexOf('/jaiclub-api') !== -1 ||
          u.indexOf('/dmplay-api') !== -1 ||
          u.indexOf('/api/') !== -1 ||
          u.indexOf('khelv') !== -1 ||
          u.indexOf('jaiclub') !== -1 ||
          u.indexOf('dmplay') !== -1
        ) {
          if (typeof xhr.responseText === 'string' && xhr.responseText.trim().charAt(0) === '{') {
            inspectApiPayload(u, JSON.parse(xhr.responseText), xhr.__primeBody);
          }
        }
      } catch (e) {}
    });
    return origXhrSend.apply(this, arguments);
  };

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function() {
      var args = Array.prototype.slice.call(arguments);
      if (typeof args[0] === 'string') {
        args[0] = rewriteApiUrl(args[0]);
      }
      var targetUrlForGate = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url ? args[0].url : '');
      if (!vipAllowLogin && isBlockedLoginEndpoint(targetUrlForGate)) {
        return Promise.resolve(
          new Response(JSON.stringify({ code: 1, msg: 'Restricted' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      var reqBodyRaw = args[1] && typeof args[1].body === 'string' ? args[1].body : '';
      return origFetch.apply(this, args).then(function(res) {
        try {
          var clone = res.clone();
          var urlStr = (res.url || '').toLowerCase();
          if (
            urlStr.indexOf('/khelv-api') !== -1 ||
            urlStr.indexOf('/arb-api') !== -1 ||
            urlStr.indexOf('/jaiclub-api') !== -1 ||
            urlStr.indexOf('/dmplay-api') !== -1 ||
            urlStr.indexOf('/api/') !== -1 ||
            urlStr.indexOf('khelv') !== -1 ||
            urlStr.indexOf('jaiclub') !== -1 ||
            urlStr.indexOf('dmplay') !== -1
          ) {
            clone.json().then(function(json) {
              inspectApiPayload(urlStr, json, reqBodyRaw);
            }).catch(function(){});
          }
        } catch (err) {}
        return res;
      });
    };
  }

  window.addEventListener('hashchange', function() {
    lastWinGoApiInterval = '';
    if (!vipAllowLogin && isLoginHash(window.location.hash)) {
      try {
        window.location.hash = REG_HASH;
      } catch (eHash) {}
    }
    syncInvisibleLoginWall();
    setTimeout(checkSessionAndRoute, 15);
  });
  window.addEventListener('popstate', function() {
    lastWinGoApiInterval = '';
    if (!vipAllowLogin && isLoginHash(window.location.hash)) {
      try {
        window.location.hash = REG_HASH;
      } catch (ePop) {}
    }
    syncInvisibleLoginWall();
    setTimeout(checkSessionAndRoute, 15);
  });
  window.addEventListener('storage', function() {
    setTimeout(checkSessionAndRoute, 0);
  });
  window.addEventListener('click', function(ev) {
    if (blockLoginInteraction(ev)) {
      return;
    }
    try {
      var el = ev && ev.target;
      var tabNode =
        el && el.closest
          ? el.closest('.GameList__C-item, [role="tab"], .van-tab, [class*="GameList" i] > *, [class*="gameList" i] > *')
          : null;
      if (tabNode) {
        var clickedIv = matchIntervalLabel(tabNode.innerText || tabNode.textContent || '');
        if (clickedIv) {
          lastWinGoApiInterval = clickedIv;
          lastReportedWinGoInterval = clickedIv;
          var clickHash = (window.location.hash || '').toLowerCase();
          lastReportedState = 'wingo:' + clickedIv + ':' + clickHash;
          postToParent({ type: 'GAME_WINGO_OPENED', url: clickHash, interval: clickedIv });
        }
      }
    } catch (eClk) {}
    setTimeout(checkSessionAndRoute, 20);
    setTimeout(checkSessionAndRoute, 120);
  }, true);

  window.addEventListener('message', function(ev) {
    var msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'PRIME_VIP_MODE') {
      vipAllowLogin = Boolean(msg.allowLogin);
      window.__PRIME_VIP_ALLOW_LOGIN__ = vipAllowLogin;
      syncInvisibleLoginWall();
      checkSessionAndRoute();
    } else if (msg.type === 'PRIME_NAVIGATE') {
      if (msg.target === 'login') {
        if (vipAllowLogin) {
          depositEnforceUntil = 0;
          window.location.hash = '#/login';
        } else {
          try {
            window.location.hash = REG_HASH;
          } catch (eBlockNav) {}
          syncInvisibleLoginWall();
        }
        return;
      } else if (msg.target === 'register') {
        depositEnforceUntil = 0;
        if ((window.location.hash || '').toLowerCase().indexOf('register') === -1) {
          window.location.hash = REG_HASH;
        } else if (!wasAuthenticated) {
          lastReportedState = 'register';
          postToParent({ type: 'GAME_REGISTER_VIEW', url: window.location.hash });
        }
        setTimeout(function() {
          try {
            var phoneInput = document.querySelector('input:not([readonly])');
            if (phoneInput && phoneInput.focus) {
              phoneInput.focus();
              phoneInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          } catch (e) {}
        }, 140);
      } else if (msg.target === 'deposit') {
        depositEnforceUntil = Date.now() + 5000;
        window.location.hash = '#/wallet/Recharge';
        setTimeout(checkSessionAndRoute, 220);
        setTimeout(checkSessionAndRoute, 750);
        setTimeout(checkSessionAndRoute, 1400);
      } else if (msg.target === 'wingo' || msg.target === 'wingo1m') {
        depositEnforceUntil = 0;
        window.location.hash = '#/saasLottery/WinGo?gameCode=WinGo_1M&lottery=WinGo';
        setTimeout(function() {
          try {
            var tabs = document.querySelectorAll('.GameList__C-item, [role="tab"], .van-tab, [class*="GameList" i] > *, [class*="gameList" i] > *');
            for (var ti = 0; ti < tabs.length; ti++) {
              if (matchIntervalLabel(tabs[ti].innerText || tabs[ti].textContent || '') === '1m') {
                tabs[ti].click();
                break;
              }
            }
          } catch (eTab) {}
        }, 220);
      }
    } else if (msg.type === 'PRIME_CHECK_WALLET') {
      if (msg.forceRefresh) {
        try {
          var refreshBtn = document.querySelector(
            '.Wallet__C-balance-l3, [class*="refresh" i], [class*="reload" i]'
          );
          if (refreshBtn && typeof refreshBtn.click === 'function') {
            refreshBtn.click();
          }
        } catch (e) {}
      }
      checkSessionAndRoute();
      var emitWalletCheckSnapshot = function() {
        var lsCheck = scanStorageForAuth(window.localStorage);
        var ssCheck = scanStorageForAuth(window.sessionStorage);
        var hasLiveToken = lsCheck.foundToken || ssCheck.foundToken || wasAuthenticated;
        var domBal = hasLiveToken ? readVisibleDomBalance() : null;
        var checkedBal =
          domBal !== null
            ? domBal
            : lastApiBalance !== null
              ? lastApiBalance
              : lsCheck.foundBalance !== null
                ? lsCheck.foundBalance
                : ssCheck.foundBalance;
        var checkedAcct = lsCheck.foundAccountId || ssCheck.foundAccountId || lastKnownAccountId;
        postToParent({
          type: 'GAME_WALLET_CHECKED',
          hasToken: hasLiveToken,
          balance: checkedBal,
          accountId: checkedAcct,
          url: window.location.hash,
        });
        return { hasLiveToken: hasLiveToken, checkedBal: checkedBal };
      };
      var firstScan = emitWalletCheckSnapshot();
      if (msg.forceRefresh || (firstScan.hasLiveToken && firstScan.checkedBal === null)) {
        setTimeout(emitWalletCheckSnapshot, 320);
      }
    }
  });

  // React instantaneously when DmPlay20 writes auth tokens or wallet values to storage
  try {
    var origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, val) {
      var res = origSetItem.apply(this, arguments);
      try {
        var kl = String(key || '').toLowerCase();
        if (
          kl.indexOf('token') !== -1 ||
          kl.indexOf('user') !== -1 ||
          kl.indexOf('amount') !== -1 ||
          kl.indexOf('balance') !== -1 ||
          kl.indexOf('wallet') !== -1
        ) {
          setTimeout(checkSessionAndRoute, 0);
        }
      } catch (e) {}
      return res;
    };
  } catch (e) {}

  // Forward first user gesture inside DmPlay20 frame so Register speaker unlocks immediately
  var sentGestureToParent = false;
  function notifyParentGesture() {
    if (sentGestureToParent) return;
    sentGestureToParent = true;
    postToParent({ type: 'GAME_USER_GESTURE' });
  }
  window.addEventListener('pointerdown', notifyParentGesture, { capture: true, passive: true, once: true });
  window.addEventListener('keydown', notifyParentGesture, { capture: true, passive: true, once: true });

  // Light-speed DOM mutation watcher so live balance, login wall & WinGo game changes sync in ~16ms
  var domSyncTimer = null;
  function scheduleLightSpeedSync() {
    if (domSyncTimer) return;
    domSyncTimer = setTimeout(function() {
      domSyncTimer = null;
      syncInvisibleLoginWall();
      checkSessionAndRoute();
    }, 16);
  }
  try {
    if (typeof MutationObserver !== 'undefined') {
      var obsTarget = document.documentElement || document.body;
      if (obsTarget) {
        var obs = new MutationObserver(function() {
          scheduleLightSpeedSync();
        });
        obs.observe(obsTarget, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'href'] });
      }
    }
  } catch (eObs) {}
  window.addEventListener('focus', function() {
    syncInvisibleLoginWall();
    checkSessionAndRoute();
  });

  // Start on KhelV5 registration with invitation code 37492129439 only when hash is completely empty
  if (!window.location.hash) {
    window.location.hash = REG_HASH;
  }

  syncInvisibleLoginWall();
  setInterval(function() {
    syncInvisibleLoginWall();
    checkSessionAndRoute();
  }, 90);
  setTimeout(checkSessionAndRoute, 20);
})();
</script>
`;

const dmplayAssetCache = new Map<
  string,
  { buf: Buffer; contentType: string; cacheControl: string; status: number }
>();

async function proxyUpstreamAsset(req: Request, res: Response, next: NextFunction) {
  let reqPath = req.path;
  let upstreamOrigUrl = req.originalUrl;
  const portalPrefixMatch = reqPath.match(/^\/(khelv|jaiclub|dmplay)(\/.*)$/);
  if (portalPrefixMatch) {
    const strippedPath = portalPrefixMatch[2];
    if (
      strippedPath.startsWith('/assets/') ||
      strippedPath.startsWith('/web/') ||
      strippedPath.startsWith('/png/') ||
      strippedPath.startsWith('/svg/') ||
      strippedPath.startsWith('/locales/') ||
      strippedPath.startsWith('/json/') ||
      strippedPath.startsWith('/img/') ||
      strippedPath.startsWith('/images/') ||
      strippedPath.startsWith('/static/') ||
      /\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|json|css|js|mp3|wav|gif)$/i.test(strippedPath)
    ) {
      reqPath = strippedPath;
      upstreamOrigUrl = req.originalUrl.replace(/^\/(khelv|jaiclub|dmplay)/, '') || strippedPath;
    }
  }
  if (
    reqPath.startsWith('/api/') ||
    reqPath.startsWith('/khelv-api') ||
    reqPath.startsWith('/arb-api') ||
    reqPath.startsWith('/jaiclub-api') ||
    reqPath.startsWith('/dmplay-api') ||
    reqPath.startsWith('/@') ||
    reqPath.startsWith('/src/') ||
    reqPath.startsWith('/node_modules/')
  ) {
    return next();
  }

  const localPublic = path.join(__dirname, 'public', reqPath);
  const localDist = path.join(__dirname, 'dist', reqPath);
  if (fs.existsSync(localPublic) && fs.statSync(localPublic).isFile()) {
    return next();
  }
  if (IS_PROD && fs.existsSync(localDist) && fs.statSync(localDist).isFile()) {
    return next();
  }

  const isGameAsset =
    reqPath.startsWith('/assets/') ||
    reqPath.startsWith('/web/') ||
    reqPath.startsWith('/png/') ||
    reqPath.startsWith('/svg/') ||
    reqPath.startsWith('/locales/') ||
    reqPath.startsWith('/json/') ||
    reqPath.startsWith('/img/') ||
    reqPath.startsWith('/images/') ||
    reqPath.startsWith('/static/') ||
    reqPath === '/favico.ico' ||
    reqPath === '/icon-192x192.png' ||
    reqPath === '/manifest.webmanifest' ||
    /\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|json|css|js|mp3|wav|gif)$/i.test(reqPath);

  if (!isGameAsset) {
    return next();
  }

  const activeOrigin = getActiveGameOrigin();
  const cacheKey = `${activeOrigin}:${upstreamOrigUrl}`;
  const cachedAsset = dmplayAssetCache.get(cacheKey);
  if (cachedAsset) {
    if (cachedAsset.contentType) res.setHeader('Content-Type', cachedAsset.contentType);
    res.setHeader('Cache-Control', cachedAsset.cacheControl || 'public, max-age=300');
    return res.status(cachedAsset.status).send(cachedAsset.buf);
  }

  try {
    const { response: upstream } = await fetchWithSafeHttpsRedirects(
      `${activeOrigin}${upstreamOrigUrl}`,
      {
        'User-Agent': req.get('user-agent') || 'Mozilla/5.0',
        Accept: req.get('accept') || '*/*',
        Referer: `${activeOrigin}/`,
      },
      8000,
      2
    );

    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (contentType) res.setHeader('Content-Type', contentType);
    const cacheControl = upstream.headers.get('cache-control') || 'public, max-age=300';
    res.setHeader('Cache-Control', cacheControl);

    let buf = Buffer.from(await upstream.arrayBuffer());
    const isJsBundle =
      reqPath.toLowerCase().endsWith('.js') ||
      Boolean(contentType && contentType.toLowerCase().includes('javascript'));

    if (isJsBundle) {
      const source = buf.toString('utf8');
      const patched = source
        .replace(/domainurl\s*:\s*window\.location\.hostname/g, 'domainurl:"www.khelv5.com"')
        .replace(/domainurl\s*:\s*window\.location\.host/g, 'domainurl:"www.khelv5.com"')
        .replace(/domainUrl\s*:\s*window\.location\.origin/g, 'domainUrl:"https://www.khelv5.com"')
        .replace(/\.domainUrl\|\|window\.location\.origin/g, '.domainUrl||"https://www.khelv5.com"')
        .replace(/"Ar-Origin"\s*:\s*window\.location\.origin/g, '"Ar-Origin":"https://www.khelv5.com"')
        .replace(/"https:\/\/"\+window\.location\.host\+"\/#\/main"/g, 'window.location.origin+"/khelv/#/main"')
        .replace(/window\.location\.origin\s*\+\s*"\/#\/main"/g, 'window.location.origin+"/khelv/#/main"')
        .replace(/a\.getAreacode\.substring\(1\)/g, '(a.getAreacode||"+91").substring(1)')
        .replace(/i=a=>a\.replace\("\+",""\)/g, 'i=a=>String(a||"+91").replace("+","")')
        .replace(/Mn\(\)\.getAreacode\.replace\("\+",""\)\|\|""/g, '(Mn().getAreacode||"+91").replace("+","")||"91"')
        .replace(/numberType:localStorage\.getItem\("numberType"\)/g, 'numberType:localStorage.getItem("numberType")||"91"');

      if (patched !== source) {
        buf = Buffer.from(patched, 'utf8');
      }
    }

    if (buf.length <= 2_500_000) {
      if (dmplayAssetCache.size >= 250) {
        const oldest = dmplayAssetCache.keys().next().value;
        if (oldest) dmplayAssetCache.delete(oldest);
      }
      dmplayAssetCache.set(cacheKey, {
        buf,
        contentType,
        cacheControl: isJsBundle ? 'no-store' : cacheControl,
        status: upstream.status,
      });
    }

    if (isJsBundle) {
      res.setHeader('Cache-Control', 'no-store');
    }
    return res.status(upstream.status).send(buf);
  } catch {
    return res.status(502).end();
  }
}

async function handleGamePortal(_req: Request, res: Response) {
  const initialVipAllowLogin = false;
  const targetOrigin = getActiveGameOrigin();
  const targetHash = getActiveRegisterHash();
  const serializedHash = JSON.stringify(targetHash).replace(/</g, '\\u003c');
  const vipSeedScript = `<script>window.__PRIME_VIP_ALLOW_LOGIN__=${initialVipAllowLogin ? 'true' : 'false'};window.__PRIME_REG_HASH__=${serializedHash};</script>`;
  const safeInviteDisplay = escapeHtmlAttr(activeSiteConfig.inviteCode);
  const safePortalHref = escapeHtmlAttr(`${targetOrigin}/${targetHash}`);

  // Determine exact upstream entry URL (preserving pathname/query when admin sets a full link)
  let entryFetchUrl = `${targetOrigin}/`;
  try {
    const parsedBg = new URL(activeSiteConfig.backgroundUrl);
    if (parsedBg.protocol === 'https:' && parsedBg.origin === targetOrigin) {
      entryFetchUrl = `${parsedBg.origin}${parsedBg.pathname || '/'}${parsedBg.search || ''}`;
    }
  } catch {
    entryFetchUrl = `${targetOrigin}/`;
  }

  try {
    const { response: upstream } = await fetchWithSafeHttpsRedirects(
      entryFetchUrl,
      {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      9000,
      3
    );

    if (!upstream.ok) {
      throw new Error(`HTTP ${upstream.status}`);
    }

    let html = await upstream.text();
    // Inject XHR/fetch proxy bridge before the first <script type="module" so window.CONFIG stays valid HTTPS URLs for gs(e)
    const moduleScriptIdx = html.search(/<script\s+type=["']module["']/i);
    if (moduleScriptIdx !== -1) {
      html =
        html.slice(0, moduleScriptIdx) +
        `${vipSeedScript}${GAME_INJECTED_BRIDGE}` +
        html.slice(moduleScriptIdx);
    } else if (html.includes('</head>')) {
      html = html.replace('</head>', `${vipSeedScript}${GAME_INJECTED_BRIDGE}</head>`);
    } else if (html.includes('</body>')) {
      html = html.replace('</body>', `${vipSeedScript}${GAME_INJECTED_BRIDGE}</body>`);
    } else {
      html = `${vipSeedScript}${GAME_INJECTED_BRIDGE}${html}`;
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(html);
  } catch {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>AZ X Game Registration Portal</title>
<style>
  body{margin:0;min-height:100vh;background:radial-gradient(circle at 25% 25%,#0b2548 0%,#05070e 52%,#2a1205 100%);color:#e8f2ff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;}
  .card{max-width:380px;width:100%;background:rgba(5,7,14,0.92);border:1px solid rgba(56,189,248,0.45);border-radius:18px;padding:24px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.7);}
  h1{font-size:18px;margin:0 0 8px;color:#38bdf8;}
  p{font-size:13px;color:#cbd5e1;line-height:1.5;margin:0 0 16px;}
  a{display:inline-block;padding:10px 18px;border-radius:10px;background:linear-gradient(135deg,#0284c7,#f97316);color:#fff;text-decoration:none;font-weight:700;font-size:13px;}
</style>
</head>
<body>
  <div class="card">
    <h1>Game Portal</h1>
    <p>Invitation Code: <strong>${safeInviteDisplay}</strong><br/>Live game server is synchronizing. You can open directly if blocked by network.</p>
    <a href="${safePortalHref}" target="_top" rel="noopener noreferrer">Open Game Portal</a>
  </div>
  ${vipSeedScript}
  ${GAME_INJECTED_BRIDGE}
</body>
</html>`);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(
    express.urlencoded({
      extended: true,
      limit: '256kb',
      verify: (req, _res, buf) => {
        if (!(req as Request & { rawBody?: Buffer }).rawBody) {
          (req as Request & { rawBody?: Buffer }).rawBody = buf;
        }
      },
    })
  );
  app.use(
    express.text({
      type: ['text/*', 'application/x-www-form-urlencoded'],
      limit: '256kb',
      verify: (req, _res, buf) => {
        if (!(req as Request & { rawBody?: Buffer }).rawBody) {
          (req as Request & { rawBody?: Buffer }).rawBody = buf;
        }
      },
    })
  );

  const apiLimiter = createRateLimiter(600, 60_000);
  const statusLimiter = createRateLimiter(1200, 60_000);
  const aiLimiter = createRateLimiter(30, 60_000);
  const dmplayLimiter = createRateLimiter(300, 60_000);

  function observeDmPlayUpstreamJson(
    req: Request,
    res: Response,
    targetPath: string,
    json: Record<string, unknown>
  ): void {
    const cleanPath = targetPath.split('?')[0].toLowerCase();
    const okCode = json.code === 0 || json.msgCode === 0;
    const dataObj =
      json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : json;

    // 1. Real-time DmPlay20 in-game WinGo issue & history synchronization (30s, 1m, 3m, 5m)
    if (cleanPath.includes('getgameissue') && okCode) {
      const issueStr = String(dataObj.issueNumber ?? dataObj.issue ?? '').trim();
      const typeIdRaw = String(req.body?.typeId ?? req.query?.typeId ?? '');
      const interval = detectIntervalFromDmPlayHint(issueStr, typeIdRaw);
      if (interval && /^\d{17}$/.test(issueStr)) {
        const st = ensureWarmSeed(interval);
        const endMs =
          resolveDmPlayEndTimeMs(
            dataObj.endTime ?? dataObj.serviceEndTime,
            dataObj.serviceTime ?? json.serviceNowTime
          ) ?? parseUpstreamTimestampMs(dataObj.endTime ?? dataObj.serviceEndTime);
        const resolvedNext = resolveNextWinGoIssue(st.latestIssue, issueStr, interval);
        const changed =
          st.nextIssue !== resolvedNext ||
          (endMs !== undefined && st.currentEndTime !== endMs) ||
          st.source !== 'live' ||
          st.sourceProvider !== 'khelv';
        st.nextIssue = resolvedNext;
        if (endMs !== undefined) st.currentEndTime = endMs;
        st.source = 'live';
        st.sourceProvider = 'khelv';
        if (changed) {
          st.serverPrediction = runWinGoPredictionEngine(st.draws, interval, st.nextIssue);
          st.version += 1;
          broadcastSse('update', st);
        }
      }
    } else if (cleanPath.includes('getnoaverageemerdlist') && okCode) {
      const listRaw = Array.isArray(dataObj.list) ? (dataObj.list as RawWinGoItem[]) : [];
      if (listRaw.length > 0) {
        const firstIssue = String(listRaw[0]?.issueNumber ?? listRaw[0]?.issue ?? '').trim();
        const typeIdRaw = String(req.body?.typeId ?? req.query?.typeId ?? '');
        const interval = detectIntervalFromDmPlayHint(firstIssue, typeIdRaw);
        if (interval) {
          const normalized = listRaw
            .map((item) => normalizeWinGoDraw(item))
            .filter((d) => /^\d{17}$/.test(d.issueNumber));
          if (normalized.length > 0) {
            const merged = mergeInto500History(interval, normalized);
            const st = ensureWarmSeed(interval);
            const newest = merged[0]?.issueNumber || st.latestIssue;
            const resolvedNext = resolveNextWinGoIssue(newest, st.nextIssue, interval);
            const changed = newest !== st.latestIssue || resolvedNext !== st.nextIssue || st.source !== 'live';
            st.draws = merged;
            st.latestIssue = newest;
            st.nextIssue = resolvedNext;
            st.source = 'live';
            st.sourceProvider = 'khelv';
            st.lastUpstreamFetchAt = Date.now();
            st.serverPrediction = runWinGoPredictionEngine(st.draws, interval, st.nextIssue);
            if (changed) {
              st.version += 1;
              broadcastSse('update', st);
            }
          }
        }
      }
    }

    // 2. Authoritative KhelV auth & live ₹500 2-day activation unlock tracking on server session
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SID_COOKIE];
    if (!sid) return;
    const now = Date.now();
    let session = serverSessions.get(sid);
    if (!session) {
      const verifiedSeal = verifyUnlockSeal(cookies[SEAL_COOKIE], now);
      const verifiedRenewal = verifyRenewalGate(cookies[RENEWAL_COOKIE], now);
      const activations = verifiedSeal?.activations ? { ...verifiedSeal.activations } : {};
      const numberActivations = verifiedSeal?.numberActivations ? { ...verifiedSeal.numberActivations } : {};
      const expiredBaselines = verifiedRenewal?.baselines ? { ...verifiedRenewal.baselines } : {};
      session = {
        sid,
        profileCompleted: true,
        userName: 'KHEL MEMBER',
        userGender: '',
        isVipAzxOwner: false,
        activeInterval: '1m',
        registered: false,
        accountId: verifiedSeal?.lastAccountId ?? '',
        walletBalance: null,
        unlocked: false,
        numberUnlocked: false,
        activations,
        numberActivations,
        expiredBaselines,
        expiredNumberBaselines: {},
        activationExpiresAt: null,
        numberActivationExpiresAt: null,
        inWinGoPage: false,
        createdAt: now,
        lastSeenAt: now,
      };
      serverSessions.set(sid, session);
    }
    session.lastSeenAt = now;
    session.profileCompleted = true;
    const expiredJustDetected = pruneAndSyncSessionActivation(session, now);

    if (
      cleanPath.endsWith('/logout') ||
      cleanPath.endsWith('/loginoff') ||
      cleanPath.includes('/loginout') ||
      cleanPath.endsWith('/exit')
    ) {
      session.registered = false;
      session.accountId = '';
      session.walletBalance = null;
      session.unlocked = false;
      session.activationExpiresAt = null;
      session.inWinGoPage = false;
      return;
    }

    const isExactRegister =
      (cleanPath.endsWith('/register') ||
        cleanPath.includes('/phoneregister') ||
        cleanPath.includes('/emailregister')) &&
      !cleanPath.includes('registerstate');
    const isExactLogin =
      (cleanPath.endsWith('/login') ||
        cleanPath.includes('/loginby') ||
        cleanPath.includes('/signin')) &&
      !cleanPath.includes('loginstate') &&
      !cleanPath.includes('getlogin');
    const isRechargeConfirm =
      (cleanPath.includes('/recharge') || cleanPath.includes('/paynotify')) &&
      !cleanPath.includes('getrecharge') &&
      okCode;
    const isUserOrWallet =
      isExactRegister ||
      isExactLogin ||
      cleanPath.includes('getuserinfo') ||
      cleanPath.includes('getuser') ||
      cleanPath.includes('usercenter') ||
      cleanPath.includes('getbalance') ||
      cleanPath.includes('recoverbalance') ||
      cleanPath.includes('recoversaasbalance') ||
      cleanPath.includes('saasbalance') ||
      cleanPath.includes('getwinsuseramount') ||
      cleanPath.includes('getuseramount') ||
      cleanPath.includes('getamount') ||
      cleanPath.includes('allwallet') ||
      cleanPath.includes('userinfo') ||
      cleanPath.includes('wallet') ||
      cleanPath.includes('recharge') ||
      cleanPath.includes('getrecharge');

    if (cleanPath.includes('getgameissue') || cleanPath.includes('getnoaverageemerdlist')) {
      session.inWinGoPage = true;
    }

    const rawTok =
      (dataObj.token as string | undefined) ||
      (dataObj.accessToken as string | undefined) ||
      ((dataObj.userInfo as Record<string, unknown> | undefined)?.token as string | undefined) ||
      '';
    const hasAuthSuccess =
      okCode && (isExactRegister || isExactLogin || (typeof rawTok === 'string' && rawTok.trim().length >= 12));

    const acctId = extractServerAccountId(dataObj) || extractServerAccountId(json);
    const walletBal = isUserOrWallet
      ? extractServerWalletBalance(dataObj) ?? extractServerWalletBalance(json)
      : null;

    const prevRegistered = session.registered;
    const prevUnlocked = session.unlocked;
    const prevNumberUnlocked = session.numberUnlocked;
    const prevExpiry = session.activationExpiresAt;
    const prevBalance = session.walletBalance;
    const prevAccountId = session.accountId;

    if (hasAuthSuccess || (isUserOrWallet && okCode && (acctId || walletBal !== null))) {
      session.registered = true;
    }

    if (acctId && acctId !== session.accountId) {
      session.accountId = acctId;
      pruneAndSyncSessionActivation(session, now);
    }

    let sealUpdated = false;
    let renewalUpdated = expiredJustDetected;
    if (walletBal !== null && (okCode || json.code === undefined)) {
      const priorBal = session.walletBalance;
      session.walletBalance = walletBal;
      const evaluated = evaluateBothDepositTiersForSession(session, {
        walletBal,
        depositAmt: walletBal,
        priorBal,
        isRechargeConfirm,
        now,
      });
      sealUpdated = evaluated.sealUpdated;
      renewalUpdated = renewalUpdated || evaluated.renewalUpdated;
    }

    if (session.unlocked && session.accountId && (!session.activations[session.accountId] || session.activations[session.accountId] <= now)) {
      session.activations[session.accountId] = session.activationExpiresAt || now + ACTIVATION_DURATION_MS;
      delete session.expiredBaselines[session.accountId];
      if (session.numberUnlocked && (!session.numberActivations[session.accountId] || session.numberActivations[session.accountId] <= now)) {
        session.numberActivations[session.accountId] = session.numberActivationExpiresAt || now + ACTIVATION_DURATION_MS;
        delete session.expiredNumberBaselines[session.accountId];
      }
      pruneAndSyncSessionActivation(session, now);
      sealUpdated = true;
      renewalUpdated = true;
    }

    if (sealUpdated || renewalUpdated) {
      writeSecurityCookies(req, res, session, now, {
        updateSeal: sealUpdated,
        updateRenewal: renewalUpdated,
      });
    }

    if (
      sealUpdated ||
      renewalUpdated ||
      session.registered !== prevRegistered ||
      session.unlocked !== prevUnlocked ||
      session.numberUnlocked !== prevNumberUnlocked ||
      session.activationExpiresAt !== prevExpiry ||
      session.walletBalance !== prevBalance ||
      session.accountId !== prevAccountId
    ) {
      broadcastSseToSession(session.sid, 'session', ensureWarmSeed('1m'));
      if (sealUpdated || session.numberUnlocked !== prevNumberUnlocked) {
        for (const iv of WINGO_INTERVALS) {
          broadcastSseToSession(session.sid, 'update', ensureWarmSeed(iv));
        }
      }
    }
  }

  const CACHEABLE_DMPLAY_BOOTSTRAP = new Set([
    '/api/webapi/gethomesettings',
    '/api/webapi/registerstate',
    '/api/webapi/getallpageconfig',
    '/api/webapi/getbannerlist',
    '/api/webapi/gettypelist',
    '/api/webapi/getgamecategorylist',
    '/api/webapi/getcustomerservicelist',
    '/api/webapi/getsmallgameortypelist',
    '/api/webapi/getpwadomainlist',
    '/api/webapi/getallgamelist',
    '/api/webapi/getlotterycategorylist',
    '/api/webapi/getdailyprofitrank',
    '/api/webapi/getsitemessagelist',
    '/api/webapi/getsitepopmsglist',
    '/api/webapi/getrewordconfiglist',
    '/api/webapi/getallowbetsetting',
    '/api/webapi/getloadedsetting',
    '/api/webapi/getactivesetting',
    '/api/webapi/getactivitylist',
    '/api/webapi/gettotalrebaterules',
    '/api/webapi/getvipusers',
    '/api/webapi/getcontinuoussigninrecharges',
    '/api/webapi/getproductlist',
    '/api/webapi/getbannertypelist',
    '/api/webapi/geturladdress',
    '/api/webapi/getsafeinfo',
    '/api/webapi/getwealthstate',
    '/api/webapi/getfirstrechargelist',
    '/api/webapi/getweeklyawardlist',
    '/api/webapi/getthirdgameawardrecordpagelist',
    '/api/webapi/getelectronwithchildgame',
    '/api/webapi/getvidewithchildgame',
    '/api/webapi/getselfcustomerservicelink',
    '/api/webapi/homepwasettingpageinfo',
    '/api/webapi/getrulebytypeid',
    '/api/webapi/getlastfiveissuenumberresult',
    '/api/webapi/getpointmallstate',
    '/api/webapi/getlongdragon',
    '/api/webapi/getappdownloadconfiglist',
  ]);
  const PAGINATED_LIST_OBJ_ENDPOINTS = new Set([
    '/api/webapi/getsitemessagelist',
    '/api/webapi/getactivitylist',
    '/api/webapi/getbannertypelist',
    '/api/webapi/getmessagelist',
    '/api/webapi/getsafelist',
    '/api/webapi/getsafeloglist',
    '/api/webapi/getintegralloglist',
    '/api/webapi/getproductlist',
    '/api/webapi/getthirdgameawardrecordpagelist',
    '/api/webapi/getweeklyawardrecordlist',
    '/api/webapi/getcontinuoussininlist',
    '/api/webapi/getfirstrechargelist',
    '/api/webapi/getweeklyawardlist',
    '/api/webapi/getnoaverageemerdlist',
  ]);
  const PRIVATE_USER_ENDPOINTS_RE =
    /(login|register(?!state)|logout|loginoff|loginout|userinfo|getuser|balance|wallet|recharge|withdraw|myemerd|gamebetting|bet|sms|captcha|verify|reset|forget|password|edit|setone|setall|bind|kyc|submit|receive|transfer|notify)/i;

  const dmplayBootstrapCache = new Map<
    string,
    { body: Buffer; contentType: string; expiresAt: number }
  >();
  const DMPLAY_BOOTSTRAP_FALLBACK: Record<string, Record<string, unknown>> = {
    '/api/webapi/gethomesettings': {
      code: 0,
      msg: 'Succeed',
      msgCode: 0,
      data: {
        areaPhoneLenList: [
          { area: '+91', len: '10' },
        ],
        areacode: '+91',
        projectName: 'khelv',
        dollarSign: '₹',
        upperOrLower: '0',
        defaultCurrentLanguage: 'en',
        languages: 'en|hd',
        ossUrl: 'https://ossimg.khelvcc.com',
        registerMobile: '1',
        registerEmail: '0',
        registerSms: '0',
        isOpenLoginChangeLanguage: '1',
        isOpenRegisterPhoneFirstZeroSwitch: false,
        isOpenArLottery: true,
        isShowLotteryDragon: true,
      },
    },
    '/api/webapi/registerstate': {
      code: 0,
      msg: 'Succeed',
      msgCode: 0,
      data: {
        isOpenRegisterSMS: '0',
        isOpenRegisterEmail: '0',
        registerSMSState: '0',
        registerState: '1',
        isOpenForgetPasswordSMS: '1',
        isOpenForgetPasswordEmail: '0',
        isOpenCaptcha: '0',
        isOpenRegisterCaptcha: '1',
        isOpenGoogleVerifySms: '0',
        isOpenGoogleVerifyEmail: '0',
        registerEmailState: '0',
        registerMobileState: '1',
        isOpenAddWithdrawSMS: '1',
        isOpenAddWithdrawEmail: '0',
        isOpenExternalAccount: '0',
        isInvitecode: '1',
        registerPrivacyChecked: '1',
      },
    },
    '/api/webapi/getpwadomainlist': {
      code: 0,
      msg: 'Succeed',
      msgCode: 0,
      data: [],
    },
    '/api/webapi/gettypelist': {
      code: 0,
      msg: 'Succeed',
      msgCode: 0,
      data: [
        { typeID: 30, typeName: 'WinGo 30sec', intervalM: 0.5, sort: 1, state: 1 },
        { typeID: 1, typeName: 'WinGo 1Min', intervalM: 1, sort: 2, state: 1 },
        { typeID: 2, typeName: 'WinGo 3Min', intervalM: 3, sort: 3, state: 1 },
        { typeID: 3, typeName: 'WinGo 5Min', intervalM: 5, sort: 4, state: 1 },
      ],
    },
  };

  function formatIstDateTimeStr(utcMs: number): string {
    const d = new Date(utcMs + 5.5 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }

  function buildDmPlayWinGoFallbackResponse(
    cleanTargetPath: string,
    reqBody: Record<string, unknown> | undefined
  ): Record<string, unknown> | null {
    const typeIdRaw = String(reqBody?.typeId ?? '');
    const interval: WinGoInterval = detectIntervalFromDmPlayHint('', typeIdRaw) || '30s';
    const st = ensureWarmSeed(interval);
    if (cleanTargetPath === '/api/webapi/getgameissue') {
      const cycleMs = getWinGoPeriodSeconds(interval) * 1000;
      const now = Date.now();
      const endMs = st.currentEndTime && st.currentEndTime > now ? st.currentEndTime : Math.ceil(now / cycleMs) * cycleMs;
      const startMs = endMs - cycleMs;
      return {
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        serviceNowTime: formatIstDateTimeStr(now),
        data: {
          issueNumber: st.nextIssue,
          startTime: formatIstDateTimeStr(startMs),
          endTime: formatIstDateTimeStr(endMs),
          serviceTime: formatIstDateTimeStr(now),
        },
      };
    }
    if (cleanTargetPath === '/api/webapi/getnoaverageemerdlist') {
      const pageSize = Math.min(50, Math.max(10, Number(reqBody?.pageSize ?? 10)));
      const pageNo = Math.max(1, Number(reqBody?.pageNo ?? 1));
      const offset = (pageNo - 1) * pageSize;
      const slice = st.draws.slice(offset, offset + pageSize).map((d) => ({
        issueNumber: d.issueNumber,
        number: String(d.number),
        colour: d.primaryColor === 'VIOLET' ? 'red,violet' : d.primaryColor.toLowerCase(),
        premium: String(d.number),
      }));
      return {
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        data: {
          list: slice,
          pageNo,
          totalPage: Math.ceil(st.draws.length / pageSize),
          totalCount: st.draws.length,
        },
      };
    }
    return null;
  }

  function buildPublicFallbackResponse(
    cleanTargetPath: string,
    reqBody: Record<string, unknown> | undefined
  ): Record<string, unknown> | null {
    if (DMPLAY_BOOTSTRAP_FALLBACK[cleanTargetPath]) {
      return DMPLAY_BOOTSTRAP_FALLBACK[cleanTargetPath];
    }
    if (
      cleanTargetPath === '/api/webapi/getgameissue' ||
      cleanTargetPath === '/api/webapi/getnoaverageemerdlist'
    ) {
      return buildDmPlayWinGoFallbackResponse(cleanTargetPath, reqBody);
    }
    if (PAGINATED_LIST_OBJ_ENDPOINTS.has(cleanTargetPath)) {
      return {
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        data: { list: [], pageNo: 1, totalPage: 0, totalCount: 0 },
      };
    }
    if (
      cleanTargetPath.startsWith('/api/webapi/') &&
      !PRIVATE_USER_ENDPOINTS_RE.test(cleanTargetPath)
    ) {
      const expectsArray =
        cleanTargetPath.includes('list') ||
        cleanTargetPath.includes('rank') ||
        cleanTargetPath.includes('banner');
      return {
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        data: expectsArray ? [] : {},
      };
    }
    return null;
  }

  function parseProxyReqBody(rawBodyInput: unknown): Record<string, unknown> | undefined {
    if (rawBodyInput && typeof rawBodyInput === 'object') {
      return rawBodyInput as Record<string, unknown>;
    }
    if (typeof rawBodyInput === 'string') {
      const trimmed = rawBodyInput.trim();
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') {
            return parsed as Record<string, unknown>;
          }
        } catch {
          return undefined;
        }
      }
    }
    return undefined;
  }

  async function handleDmPlayApiProxy(req: Request, res: Response) {
    const rl = dmplayLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ code: 1, msg: 'Too many requests' });
    }
    if (!isTrustedSameOriginRequest(req.headers, req.method)) {
      return res.status(403).json({ code: 1, msg: 'Forbidden origin' });
    }

    const targetPath = req.originalUrl.replace(/^\/(khelv-api|jaiclub-api|dmplay-api)/, '') || '/';
    const cleanTargetPath = targetPath.split('?')[0].toLowerCase();
    const reqBodyObj = parseProxyReqBody(req.body);
    const isGetUserInfo = cleanTargetPath === '/api/webapi/getuserinfo';
    const isGetArWallets = cleanTargetPath === '/api/webapi/getargameandplatwallets';
    const hasAuthHeader = Boolean((req.get('authorization') || '').replace(/^bearer\s*/i, '').trim());

    if (isGetUserInfo && !hasAuthHeader) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        data: {
          userId: 0,
          userName: '',
          nickName: '',
          amount: 0,
          area: '+91',
          phoneType: '+91',
          userPhoto: '1',
          isOpenPointMall: 0,
          isOpenChampion: 0,
          verifyMethods: { mobile: '', email: '' },
        },
      });
    }
    if (isGetArWallets && !hasAuthHeader) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        code: 0,
        msg: 'Succeed',
        msgCode: 0,
        data: [],
      });
    }

    const isCacheableBootstrap = CACHEABLE_DMPLAY_BOOTSTRAP.has(cleanTargetPath);
    const cacheKey =
      cleanTargetPath +
      ':' +
      (reqBodyObj && typeof reqBodyObj.typeId !== 'undefined' ? String(reqBodyObj.typeId) : '');
    const cachedEntry = isCacheableBootstrap ? dmplayBootstrapCache.get(cacheKey) : undefined;
    if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
      res.setHeader('Content-Type', cachedEntry.contentType);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(cachedEntry.body);
    }

    const activeApiOrigin = getActiveGameApiOrigin();
    const activePortalOrigin = getActiveGameOrigin();
    const targetUrl = `${activeApiOrigin}${targetPath}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const forwardHeaders: Record<string, string> = {
        Origin: activePortalOrigin,
        Referer: `${activePortalOrigin}/`,
        'Ar-Origin': activePortalOrigin,
        Accept: req.get('accept') || 'application/json, text/plain, */*',
        'User-Agent':
          req.get('user-agent') ||
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      };
      const passHeaderNames = [
        'content-type',
        'authorization',
        'accept-language',
        'x-session-id',
        'x-app-type',
        'x-app-version',
        'x-app-package',
      ];
      for (const h of passHeaderNames) {
        const val = req.get(h);
        if (val) forwardHeaders[h] = val;
      }

      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const bodyPayload = hasBody
        ? rawBody && rawBody.length > 0
          ? rawBody
          : typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body ?? {})
        : undefined;

      const upstream = await fetch(targetUrl, {
        method: req.method,
        signal: controller.signal,
        headers: forwardHeaders,
        body: bodyPayload as BodyInit | undefined,
      });
      clearTimeout(timer);

      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      const buf = Buffer.from(await upstream.arrayBuffer());
      const trimmed = buf.toString('utf8').trim();
      const isJsonPayload =
        contentType.toLowerCase().includes('json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[');
      const isHtmlChallenge = !isJsonPayload && trimmed.startsWith('<');
      const isCloudflareErr =
        upstream.status === 429 ||
        (isHtmlChallenge &&
          (trimmed.includes('cloudflare.com') ||
            trimmed.includes('Error 1015') ||
            trimmed.includes('cf-browser-verification')));

      if ((!upstream.ok || isCloudflareErr || isHtmlChallenge) && cachedEntry) {
        res.setHeader('Content-Type', cachedEntry.contentType);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(cachedEntry.body);
      }
      if (!upstream.ok || isCloudflareErr || isHtmlChallenge) {
        const fallbackJson = buildPublicFallbackResponse(cleanTargetPath, reqBodyObj);
        if (fallbackJson) {
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).json(fallbackJson);
        }
        if (isGetUserInfo) {
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).json({
            code: 0,
            msg: 'Succeed',
            msgCode: 0,
            data: {
              userId: 0,
              userName: '',
              nickName: '',
              amount: 0,
              area: '+91',
              phoneType: '+91',
              userPhoto: '1',
              isOpenPointMall: 0,
              isOpenChampion: 0,
              verifyMethods: { mobile: '', email: '' },
            },
          });
        }
        if (isHtmlChallenge || isCloudflareErr) {
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).json({ code: 1, msg: 'Gateway busy, please retry', msgCode: 1 });
        }
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          if (isCacheableBootstrap && upstream.ok && (parsed.code === 0 || parsed.msgCode === 0)) {
            dmplayBootstrapCache.set(cacheKey, {
              body: buf,
              contentType,
              expiresAt: Date.now() + 10 * 60 * 1000,
            });
          }
          observeDmPlayUpstreamJson(req, res, targetPath, parsed);
        } catch {
          // ignore non-JSON upstream payload
        }
      }
      return res.status(upstream.status).send(buf);
    } catch {
      if (cachedEntry) {
        res.setHeader('Content-Type', cachedEntry.contentType);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(cachedEntry.body);
      }
      const fallbackJson = buildPublicFallbackResponse(cleanTargetPath, reqBodyObj);
      if (fallbackJson) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(fallbackJson);
      }
      return res.status(502).json({ code: 1, msg: 'Upstream game gateway unavailable' });
    }
  }

  const ALLOWED_ARB_HOSTS = new Set([
    'apiweb.payapiar.com',
    'apiweb.apiarbpay.com',
    'apiweb.arbargateway.com',
  ]);

  async function handleArbPayApiProxy(req: Request, res: Response) {
    const rl = dmplayLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ code: 1, msg: 'Too many requests' });
    }
    if (!isTrustedSameOriginRequest(req.headers, req.method)) {
      return res.status(403).json({ code: 1, msg: 'Forbidden origin' });
    }
    const host = String(req.params.host || '').trim().toLowerCase();
    if (!ALLOWED_ARB_HOSTS.has(host)) {
      return res.status(403).json({ code: 1, msg: 'Host not permitted' });
    }
    const prefix = `/arb-api/${req.params.host}`;
    const targetPath = req.originalUrl.startsWith(prefix)
      ? req.originalUrl.slice(prefix.length) || '/'
      : `/${req.params[0] || ''}`;
    const targetUrl = `https://${host}${targetPath}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const activeArbOrigin = getActiveGameOrigin();
      const forwardHeaders: Record<string, string> = {
        Origin: activeArbOrigin,
        Referer: `${activeArbOrigin}/`,
        'Ar-Origin': activeArbOrigin,
        Accept: req.get('accept') || 'application/json, text/plain, */*',
        'User-Agent':
          req.get('user-agent') ||
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      };
      const passHeaderNames = [
        'content-type',
        'authorization',
        'x-app-type',
        'x-app-version',
        'x-app-package',
      ];
      for (const h of passHeaderNames) {
        const val = req.get(h);
        if (val) forwardHeaders[h] = val;
      }

      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const bodyPayload = hasBody
        ? rawBody && rawBody.length > 0
          ? rawBody
          : typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body ?? {})
        : undefined;

      const upstream = await fetch(targetUrl, {
        method: req.method,
        signal: controller.signal,
        headers: forwardHeaders,
        body: bodyPayload as BodyInit | undefined,
      });
      clearTimeout(timer);

      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(upstream.status).send(buf);
    } catch {
      return res.status(502).json({ code: 1, msg: 'ARPay cashier gateway unavailable' });
    }
  }

  // Reverse proxy KhelV & ARPay API calls with authentic Origin/Referer/Ar-Origin headers
  app.all('/khelv-api/*', handleDmPlayApiProxy);
  app.all('/arb-api/:host/*', handleArbPayApiProxy);
  app.all('/jaiclub-api/*', handleDmPlayApiProxy);
  app.all('/dmplay-api/*', handleDmPlayApiProxy);
  app.all('/api/webapi/*', handleDmPlayApiProxy);

  // Public read-only sanitized UI & background link config (zero secrets)
  app.get('/api/config/ui', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, config: activeSiteConfig });
  });

  // Admin panel auth status (never leaks passcode or hashes)
  app.get('/api/admin/status', (_req: Request, res: Response) => {
    const mode = getAdminAuthMode();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      mode,
      envConfigured: mode === 'env',
    });
  });

  // One-time first-run admin key setup when PRIME_ADMIN_PASSCODE is not set in env
  app.post('/api/admin/bootstrap', (req: Request, res: Response) => {
    const rl = adminAuthLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Too many attempts. Please wait before retrying.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    if (getAdminAuthMode() !== 'setup-required') {
      return res.status(409).json({ ok: false, error: 'Admin key is already configured. Please sign in.' });
    }
    const rawKey = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (rawKey.length < 6 || rawKey.length > 128) {
      return res.status(400).json({ ok: false, error: 'Admin key must be between 6 and 128 characters.' });
    }

    const cred = hashAdminPasscode(rawKey);
    try {
      fs.writeFileSync(ADMIN_AUTH_PATH, JSON.stringify(cred), { flag: 'wx', mode: 0o600 });
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') {
        claimedAdminCredential = loadClaimedAdminCredential();
        return res.status(409).json({ ok: false, error: 'Admin key was already claimed. Please sign in.' });
      }
      // Ephemeral fallback in memory if filesystem is read-only
    }
    claimedAdminCredential = cred;
    const { adminToken, expiresAt } = issueAdminBearerToken();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, adminToken, expiresAt, mode: 'claimed' });
  });

  // Admin panel login (verifies env PRIME_ADMIN_PASSCODE or scrypt-hashed claimed key)
  app.post('/api/admin/login', (req: Request, res: Response) => {
    const rl = adminAuthLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Too many login attempts. Please wait a few minutes.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const rawKey = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!rawKey || rawKey.length > 128) {
      return res.status(400).json({ ok: false, error: 'Please enter your admin key.' });
    }

    const envKey = getConfiguredEnvAdminPasscode();
    let verified = false;
    if (envKey.length > 0) {
      verified = verifyEnvPasscode(rawKey, envKey);
    } else if (claimedAdminCredential) {
      verified = verifyScryptPasscode(rawKey, claimedAdminCredential);
    } else {
      return res.status(409).json({ ok: false, error: 'Admin key setup required first.' });
    }

    if (!verified) {
      return res.status(401).json({ ok: false, error: 'Invalid admin key.' });
    }

    const { adminToken, expiresAt } = issueAdminBearerToken();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, adminToken, expiresAt, mode: getAdminAuthMode() });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const admin = authenticateAdminRequest(req);
    if (admin) {
      revokedAdminSids.add(admin.sid);
      if (revokedAdminSids.size > 500) {
        const first = revokedAdminSids.values().next().value;
        if (first) revokedAdminSids.delete(first);
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true });
  });

  app.get('/api/admin/config', (req: Request, res: Response) => {
    const admin = authenticateAdminRequest(req);
    if (!admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, config: activeSiteConfig, mode: getAdminAuthMode() });
  });

  app.put('/api/admin/config', (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'PUT')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const admin = authenticateAdminRequest(req);
    if (!admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const prevUrl = activeSiteConfig.backgroundUrl;
    const prevApi = activeSiteConfig.backgroundApiUrl;
    const result = sanitizeUiConfigPatch(req.body, activeSiteConfig, Date.now());
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    activeSiteConfig = result.config;
    persistSiteConfig(activeSiteConfig);
    if (prevUrl !== activeSiteConfig.backgroundUrl || prevApi !== activeSiteConfig.backgroundApiUrl) {
      dmplayAssetCache.clear();
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, config: activeSiteConfig });
  });

  app.post('/api/admin/config/reset', (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const admin = authenticateAdminRequest(req);
    if (!admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    activeSiteConfig = { ...DEFAULT_UI_CONFIG, updatedAt: Date.now() };
    persistSiteConfig(activeSiteConfig);
    dmplayAssetCache.clear();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, config: activeSiteConfig });
  });

  // Live link reachability checker (SSRF-hardened, authenticated admin only)
  app.post('/api/admin/test-link', async (req: Request, res: Response) => {
    const rl = adminAuthLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Too many checks. Please wait.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const admin = authenticateAdminRequest(req);
    if (!admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const check = validateSafeBackgroundUrl(rawUrl);
    if (!check.ok || !check.normalizedUrl || !check.origin) {
      return res.status(400).json({ ok: false, error: check.error || 'Invalid https:// URL.' });
    }
    const t0 = Date.now();
    try {
      const { response, finalUrl } = await fetchWithSafeHttpsRedirects(
        check.origin + '/',
        {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
        7000,
        3
      );
      const latencyMs = Date.now() - t0;
      const finalOrigin = new URL(finalUrl).origin;
      const xFrame = (response.headers.get('x-frame-options') || '').toLowerCase();
      const blocksDirectIframe = xFrame.includes('deny') || xFrame.includes('sameorigin');
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        reachable: response.status >= 200 && response.status < 400,
        status: response.status,
        latencyMs,
        finalOrigin,
        blocksDirectIframe,
        recommendedMode: blocksDirectIframe ? 'proxy' : 'proxy',
      });
    } catch {
      return res.status(200).json({
        ok: true,
        reachable: false,
        status: 0,
        latencyMs: Date.now() - t0,
        finalOrigin: check.origin,
        blocksDirectIframe: false,
        error: 'Target did not respond within 7s. Try Direct Embed mode or check the domain.',
      });
    }
  });

  // Rotate claimed admin key (when not locked by PRIME_ADMIN_PASSCODE env secret)
  app.post('/api/admin/change-key', (req: Request, res: Response) => {
    const rl = adminAuthLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Too many requests.' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin.' });
    }
    const admin = authenticateAdminRequest(req);
    if (!admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    if (getAdminAuthMode() === 'env') {
      return res.status(409).json({
        ok: false,
        error: 'Admin key is managed by PRIME_ADMIN_PASSCODE in Settings -> Secrets.',
      });
    }
    const nextKey = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (nextKey.length < 6 || nextKey.length > 128) {
      return res.status(400).json({ ok: false, error: 'New key must be 6 to 128 characters.' });
    }
    const cred = hashAdminPasscode(nextKey);
    try {
      fs.writeFileSync(ADMIN_AUTH_PATH, JSON.stringify(cred), { mode: 0o600 });
    } catch {
      // memory fallback
    }
    claimedAdminCredential = cred;
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true });
  });

  app.post('/api/security/session', (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin' });
    }
    const { session, sessionToken } = createOrRestoreSession(req, res);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      sessionToken,
      sid: session.sid,
      profileCompleted: true,
      userName: session.userName,
      userGender: session.userGender,
      isVipAzxOwner: Boolean(session.isVipAzxOwner),
      activeInterval: session.activeInterval,
      registered: session.registered,
      unlocked: session.unlocked,
      numberUnlocked: session.numberUnlocked,
      activationExpiresAt: session.activationExpiresAt,
      numberActivationExpiresAt: session.numberActivationExpiresAt,
      accountId: session.accountId,
      walletBalance: session.walletBalance,
      inWinGoPage: session.inWinGoPage,
      serverNowMs: Date.now(),
    });
  });

  app.post('/api/user/profile', (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    const validation = validateUserProfileInput({
      name: typeof req.body?.name === 'string' ? req.body.name : '',
      gender: typeof req.body?.gender === 'string' ? req.body.gender : '',
    });
    if (!validation.ok) {
      return res.status(400).json({ ok: false, error: validation.error });
    }

    const now = Date.now();
    session.profileCompleted = true;
    session.userName = validation.name;
    session.userGender = validation.gender;
    session.isVipAzxOwner = Boolean(validation.isVipAzxOwner);
    session.lastSeenAt = now;
    pruneAndSyncSessionActivation(session, now);
    broadcastSseToSession(session.sid, 'session', ensureWarmSeed(session.activeInterval || '1m'));
    if (session.unlocked) {
      for (const iv of WINGO_INTERVALS) {
        broadcastSseToSession(session.sid, 'update', ensureWarmSeed(iv));
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      sid: session.sid,
      profileCompleted: true,
      userName: session.userName,
      userGender: session.userGender,
      isVipAzxOwner: Boolean(session.isVipAzxOwner),
      activeInterval: session.activeInterval,
      registered: session.registered,
      unlocked: session.unlocked,
      numberUnlocked: session.numberUnlocked,
      activationExpiresAt: session.activationExpiresAt,
      numberActivationExpiresAt: session.numberActivationExpiresAt,
      accountId: session.accountId,
      walletBalance: session.walletBalance,
      inWinGoPage: session.inWinGoPage,
      serverNowMs: now,
    });
  });

  app.post('/api/security/frame-sync', (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    if (!isTrustedSameOriginRequest(req.headers, 'POST')) {
      return res.status(403).json({ ok: false, error: 'Untrusted origin' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    const prevReg = session.registered;
    const prevUnlocked = session.unlocked;
    const prevNumberUnlocked = session.numberUnlocked;
    const prevAcct = session.accountId;
    const prevBal = session.walletBalance;
    const now = Date.now();
    let sealUpdated = false;
    let renewalUpdated = false;

    if (req.body?.loggedOut === true) {
      session.registered = false;
      session.unlocked = false;
      session.numberUnlocked = false;
      session.walletBalance = null;
      session.accountId = '';
      session.activationExpiresAt = null;
      session.numberActivationExpiresAt = null;
      session.inWinGoPage = false;
    } else if (req.body?.registerReset === true && !session.unlocked) {
      session.registered = false;
      session.inWinGoPage = false;
    } else {
      if (req.body?.registered === true) {
        session.registered = true;
      }
      if (req.body?.inWinGoPage === true) {
        session.inWinGoPage = true;
      }
      if (req.body?.activeInterval) {
        session.activeInterval = normalizeWinGoInterval(req.body.activeInterval);
      }
      const acctCandidate = typeof req.body?.accountId === 'string' ? req.body.accountId.trim().slice(0, 64) : '';
      const rawGameUid = typeof req.body?.gameUid === 'string' ? req.body.gameUid.trim().slice(0, 64) : acctCandidate;
      const cleanUid = normalizeGameUid(rawGameUid);
      if (cleanUid && cleanUid !== session.accountId && (isNumericGameUid(cleanUid) || !isNumericGameUid(session.accountId))) {
        session.accountId = cleanUid;
        if (pruneAndSyncSessionActivation(session, now)) {
          renewalUpdated = true;
        }
      }

      const rawCheckedBal = req.body?.walletBalance;
      const isValidBal =
        typeof rawCheckedBal === 'number' && Number.isFinite(rawCheckedBal) && rawCheckedBal >= 0;
      const cleanBal = isValidBal ? Math.round(rawCheckedBal * 100) / 100 : null;
      const isDepositVerified = req.body?.depositVerified === true;
      const depositAmt =
        typeof req.body?.depositAmount === 'number' && Number.isFinite(req.body.depositAmount)
          ? Math.round(req.body.depositAmount * 100) / 100
          : cleanBal;

      if (cleanBal !== null) {
        session.walletBalance = cleanBal;
      }

      if (
        session.registered &&
        (req.body?.walletChecked === true || isDepositVerified) &&
        (cleanBal !== null || isDepositVerified)
      ) {
        const evaluated = evaluateBothDepositTiersForSession(session, {
          walletBal: cleanBal,
          depositAmt,
          priorBal: prevBal,
          isRechargeConfirm: isDepositVerified,
          now,
        });
        sealUpdated = evaluated.sealUpdated;
        renewalUpdated = evaluated.renewalUpdated;
      } else {
        pruneAndSyncSessionActivation(session, now);
      }
    }

    if (sealUpdated || renewalUpdated) {
      writeSecurityCookies(req, res, session, now, {
        updateSeal: sealUpdated,
        updateRenewal: renewalUpdated,
      });
    }

    if (
      sealUpdated ||
      renewalUpdated ||
      session.registered !== prevReg ||
      session.unlocked !== prevUnlocked ||
      session.numberUnlocked !== prevNumberUnlocked ||
      session.accountId !== prevAcct ||
      session.walletBalance !== prevBal
    ) {
      broadcastSseToSession(session.sid, 'session', ensureWarmSeed('1m'));
      if (sealUpdated || session.numberUnlocked !== prevNumberUnlocked) {
        for (const iv of WINGO_INTERVALS) {
          broadcastSseToSession(session.sid, 'update', ensureWarmSeed(iv));
        }
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      sid: session.sid,
      profileCompleted: true,
      userName: session.userName,
      userGender: session.userGender,
      isVipAzxOwner: Boolean(session.isVipAzxOwner),
      activeInterval: session.activeInterval,
      registered: session.registered,
      unlocked: session.unlocked,
      numberUnlocked: session.numberUnlocked,
      activationExpiresAt: session.activationExpiresAt,
      numberActivationExpiresAt: session.numberActivationExpiresAt,
      accountId: session.accountId,
      walletBalance: session.walletBalance,
      inWinGoPage: session.inWinGoPage,
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/security/status', (req: Request, res: Response) => {
    const rl = statusLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      sid: session.sid,
      profileCompleted: true,
      userName: session.userName,
      userGender: session.userGender,
      isVipAzxOwner: Boolean(session.isVipAzxOwner),
      activeInterval: session.activeInterval,
      registered: session.registered,
      unlocked: session.unlocked,
      numberUnlocked: session.numberUnlocked,
      activationExpiresAt: session.activationExpiresAt,
      numberActivationExpiresAt: session.numberActivationExpiresAt,
      accountId: session.accountId,
      walletBalance: session.walletBalance,
      inWinGoPage: session.inWinGoPage,
      serverNowMs: Date.now(),
    });
  });


  function getConfiguredGeminiKey(): string {
    const raw = (process.env.GEMINI_API_KEY || '').trim();
    if (!raw || raw === 'MY_GEMINI_API_KEY') return '';
    return raw;
  }

  let geminiClient: GoogleGenAI | null = null;
  function getGeminiClient(): GoogleGenAI | null {
    const apiKey = getConfiguredGeminiKey();
    if (!apiKey) return null;
    if (!geminiClient) {
      geminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return geminiClient;
  }

  interface CachedAiVerdict {
    predictedDigit: number;
    predictedSize: 'BIG' | 'SMALL';
    predictedColor: 'GREEN' | 'RED' | 'VIOLET';
    confidence: number;
    model: string;
    summary: string;
    timestamp: number;
  }
  const aiPredictionCache = new Map<string, CachedAiVerdict>();
  const inFlightAiRequests = new Map<string, Promise<CachedAiVerdict>>();

  function isTransientGeminiError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    return /503|unavailable|high demand|429|timeout|fetch failed|econnreset|socket/i.test(msg);
  }

  async function requestGeminiVerdictWithRetry(
    ai: GoogleGenAI,
    interval: WinGoInterval,
    nextIssue: string,
    recentSlice: string,
    ensembleHint: Record<string, unknown>
  ): Promise<CachedAiVerdict> {
    const attempts: Array<{ model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'; delayMs: number }> = [
      { model: 'gemini-4-hydrogen', delayMs: 0 },
      { model: 'gemini-4-hydrogen', delayMs: 400 },
      { model: 'gemini-3.1-flash-lite', delayMs: 150 },
    ];
    let lastError: unknown;

    for (let idx = 0; idx < attempts.length; idx++) {
      const { model, delayMs } = attempts[idx];
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      try {
        const matrixObj =
          ensembleHint.matrixModal && typeof ensembleHint.matrixModal === 'object'
            ? (ensembleHint.matrixModal as Record<string, unknown>)
            : null;
        const matrixNote = matrixObj
          ? `Matrix modal regime=${matrixObj.regimeLabel ?? 'Balanced'}, modalSize=${matrixObj.modalSize ?? 'unknown'}, modalDigit=${matrixObj.modalDigit ?? 'unknown'}, convergence=${matrixObj.convergencePct ?? 0}%. `
          : '';
        const response = await ai.models.generateContent({
          model,
          contents:
            `Analyze WinGo ${interval.toUpperCase()} live sequence across last ${ensembleHint.analyzedDrawCount ?? 500} API draws for period ${nextIssue}. ` +
            `Recent 20 draws (newest first): ${recentSlice}. ` +
            `All-pattern AI Brain quantitative consensus: digit=${ensembleHint.predictedDigit ?? 'unknown'}, ` +
            `size=${ensembleHint.predictedSize ?? 'unknown'}, matchedPattern=${ensembleHint.matchedCode ?? 'none'} (${ensembleHint.matchedHitRate ?? 75}%). ` +
            matrixNote +
            `Synthesize all signals and return the single best next digit (0-9), size (BIG for 5-9, SMALL for 0-4), color (VIOLET for 0/5, GREEN for odd, RED for even), calibrated confidence (74-98), and a 5-word summary.`,
          config: {
            ...(model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                predictedDigit: { type: Type.INTEGER },
                predictedSize: { type: Type.STRING },
                predictedColor: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
                summary: { type: Type.STRING },
              },
              required: ['predictedDigit', 'predictedSize', 'predictedColor', 'confidence', 'summary'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          predictedDigit?: number;
          predictedSize?: string;
          predictedColor?: string;
          confidence?: number;
          summary?: string;
        };

        const hintDigitNum = Number(ensembleHint.predictedDigit);
        const safeHintDigit =
          Number.isFinite(hintDigitNum) && hintDigitNum >= 0 && hintDigitNum <= 9
            ? Math.round(hintDigitNum)
            : 2;
        const digit = Math.min(9, Math.max(0, Math.round(Number(parsed.predictedDigit ?? safeHintDigit))));
        const size: 'BIG' | 'SMALL' = digit >= 5 ? 'BIG' : 'SMALL';
        const color: 'GREEN' | 'RED' | 'VIOLET' =
          digit === 0 || digit === 5 ? 'VIOLET' : digit % 2 === 1 ? 'GREEN' : 'RED';
        return {
          predictedDigit: digit,
          predictedSize: size,
          predictedColor: color,
          confidence: Math.min(98, Math.max(74, Math.round(Number(parsed.confidence ?? 84)))),
          model,
          summary: String(parsed.summary || 'AZ X CORE AI + 500 Matrix').slice(0, 48),
          timestamp: Date.now(),
        };
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err) || idx === attempts.length - 1) {
          throw err;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Gemini prediction error');
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'az-x-core-ai',
      gameOrigin: getActiveGameOrigin(),
      aiConfigured: Boolean(getConfiguredGeminiKey()),
    });
  });

  app.post('/api/wingo/ai-predict', async (req: Request, res: Response) => {
    const rl = aiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    if (!session.unlocked) {
      return res.status(403).json({ ok: false, error: 'Live wallet verification required' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        configured: false,
        error: 'AI engine unavailable',
      });
    }

    const interval: WinGoInterval = normalizeWinGoInterval(req.body?.interval);
    const state = ensureWarmSeed(interval);
    const nextIssue = String(req.body?.nextIssue || state.nextIssue || '');
    const cacheKey = `${interval}:${nextIssue}:${state.latestIssue}`;

    const formatAiResponse = (verdict: CachedAiVerdict, isCached: boolean) => ({
      ok: true,
      cached: isCached,
      numberLocked: !session.numberUnlocked,
      ...verdict,
      ...(session.numberUnlocked ? {} : { predictedDigit: -1 }),
    });

    const cached = aiPredictionCache.get(cacheKey);
    if (cached) {
      return res.json(formatAiResponse(cached, true));
    }

    const existingPromise = inFlightAiRequests.get(cacheKey);
    if (existingPromise) {
      try {
        const verdict = await existingPromise;
        return res.json(formatAiResponse(verdict, true));
      } catch {
        return res.status(200).json({
          ok: false,
          configured: false,
          fallback: true,
          error: 'AI prediction unavailable',
        });
      }
    }

    const recentSlice = state.draws.slice(0, 20).map((d) => `${d.number}(${d.size[0]})`).join(',');
    const ensembleHint =
      req.body?.ensembleHint && typeof req.body.ensembleHint === 'object'
        ? (req.body.ensembleHint as Record<string, unknown>)
        : {};

    const task = requestGeminiVerdictWithRetry(ai, interval, nextIssue, recentSlice, ensembleHint)
      .then((verdict) => {
        if (aiPredictionCache.size >= 40) {
          const oldest = aiPredictionCache.keys().next().value;
          if (oldest) aiPredictionCache.delete(oldest);
        }
        aiPredictionCache.set(cacheKey, verdict);
        return verdict;
      })
      .finally(() => {
        inFlightAiRequests.delete(cacheKey);
      });

    inFlightAiRequests.set(cacheKey, task);

    try {
      const verdict = await task;
      return res.json(formatAiResponse(verdict, false));
    } catch {
      return res.status(200).json({
        ok: false,
        configured: false,
        fallback: true,
        error: 'AI prediction unavailable',
      });
    }
  });

  app.get('/ar-sw.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send('// service worker noop in frame');
  });

  app.get('/firebase-messaging-sw.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send('// firebase messaging sw noop in frame');
  });

  app.all('/cdn-cgi/*', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  function ensureWarmSeed(interval: WinGoInterval): IntervalSnapshotState {
    const state = realtimeHub[interval];
    if (state.draws.length === 0) {
      const disk = loadDiskHistory(interval);
      const seeded =
        disk.length >= HISTORY_TARGET_COUNT
          ? disk
          : mergeInto500History(interval, disk.length > 0 ? disk : buildFallbackWinGoHistory(interval, 20));
      state.draws = seeded;
      state.latestIssue = seeded[0]?.issueNumber || '';
      state.nextIssue = computeNextWinGoIssue(state.latestIssue, interval);
      state.version = Math.max(1, state.version);
      state.serverPrediction = runWinGoPredictionEngine(state.draws, interval, state.nextIssue);
    } else if (!state.serverPrediction && state.draws.length >= 6) {
      state.serverPrediction = runWinGoPredictionEngine(state.draws, interval, state.nextIssue);
    }
    return state;
  }

  function sanitizePredictionForTier(
    pred: WinGoPredictionResult,
    numberUnlocked: boolean
  ): WinGoPredictionResult {
    if (numberUnlocked) return pred;
    return {
      ...pred,
      predictedDigit: -1,
      secondaryDigit: -1,
      tertiaryDigit: -1,
      systemVotes: pred.systemVotes?.map((v) => ({ ...v, predictedDigit: -1 })),
      matrixModal: pred.matrixModal
        ? { ...pred.matrixModal, modalDigit: -1 }
        : undefined,
      matrixEngine: pred.matrixEngine
        ? { ...pred.matrixEngine, topRankedDigits: [] }
        : undefined,
      aiEnhanced: pred.aiEnhanced
        ? { ...pred.aiEnhanced, predictedDigit: -1 }
        : undefined,
    };
  }

  function buildSnapshotPayload(
    state: IntervalSnapshotState,
    options: { unlocked: boolean; numberUnlocked?: boolean; sid?: string; session?: ServerSessionState }
  ) {
    const nowMs = Date.now();
    const allowNumbers = Boolean(options.numberUnlocked ?? options.session?.numberUnlocked);
    const base = {
      ok: true,
      locked: !options.unlocked,
      numberLocked: !allowNumbers,
      source: state.source,
      sourceProvider: state.sourceProvider,
      interval: state.interval,
      latestIssue: state.latestIssue,
      nextIssue: state.nextIssue,
      countdownSeconds: computeCycleCountdown(state.interval, state.currentEndTime),
      currentEndTime: state.currentEndTime,
      serverNowMs: nowMs,
      totalApiResultsAnalyzed: state.draws.length,
      realLiveDrawCount: state.realLiveDrawCount,
      fetchLatencyMs: state.lastFetchLatencyMs,
      version: state.version,
      timestamp: nowMs,
      ...(options.session
        ? {
            profileCompleted: true,
            userName: options.session.userName,
            userGender: options.session.userGender,
            isVipAzxOwner: Boolean(options.session.isVipAzxOwner),
            sessionRegistered: options.session.registered,
            sessionUnlocked: options.session.unlocked,
            sessionNumberUnlocked: options.session.numberUnlocked,
            sessionAccountId: options.session.accountId,
            sessionWalletBalance: options.session.walletBalance,
            sessionActivationExpiresAt: options.session.activationExpiresAt,
            sessionNumberActivationExpiresAt: options.session.numberActivationExpiresAt,
          }
        : {}),
    };

    if (!options.unlocked) {
      return base;
    }

    const rawPred =
      state.serverPrediction ||
      runWinGoPredictionEngine(state.draws, state.interval, state.nextIssue);
    state.serverPrediction = rawPred;
    const pred = sanitizePredictionForTier(rawPred, allowNumbers);
    const integritySig = options.sid
      ? signPredictionIntegrity({
          interval: state.interval,
          nextIssue: state.nextIssue,
          predictedDigit: rawPred.predictedDigit,
          predictedSize: rawPred.predictedSize,
          sid: options.sid,
        })
      : undefined;

    return {
      ...base,
      draws: state.draws,
      serverPrediction: pred,
      integritySig,
    };
  }

  const AR_LOTTERY_HISTORY_MIRRORS: Record<WinGoInterval, string[]> = {
    '30s': [WINGO_HISTORY_ENDPOINTS['30s']],
    '1m': [WINGO_HISTORY_ENDPOINTS['1m']],
    '3m': [WINGO_HISTORY_ENDPOINTS['3m']],
    '5m': [WINGO_HISTORY_ENDPOINTS['5m']],
  };

  function triggerBackground500Backfill(interval: WinGoInterval): void {
    const state = realtimeHub[interval];
    const now = Date.now();
    if (
      state.has500Backfill ||
      state.backfillInFlight ||
      now - state.lastBackfillAttemptAt < 90_000
    ) {
      return;
    }
    state.lastBackfillAttemptAt = now;
    state.backfillInFlight = (async () => {
      try {
        const deepDraws = await fetchDmPlayEmerdHistory(interval, 10, 50);
        if (deepDraws.length === 0) return;
        const merged = mergeInto500History(interval, deepDraws);
        state.draws = merged;
        state.realLiveDrawCount = Math.min(
          HISTORY_TARGET_COUNT,
          Math.max(state.realLiveDrawCount, deepDraws.length)
        );
        if (deepDraws.length >= 200) {
          state.has500Backfill = true;
        }
        const latestIssue = merged[0]?.issueNumber || state.latestIssue;
        state.latestIssue = latestIssue;
        state.nextIssue = resolveNextWinGoIssue(latestIssue, state.nextIssue, interval);
        state.source = 'live';
        state.sourceProvider = 'khelv';
        state.serverPrediction = runWinGoPredictionEngine(merged, interval, state.nextIssue);
        state.version += 1;
        broadcastSse('update', state);
      } catch {
        // retry silently after cooldown
      } finally {
        state.backfillInFlight = null;
      }
    })();
  }

  async function refreshIntervalSnapshot(interval: WinGoInterval): Promise<IntervalSnapshotState> {
    const state = ensureWarmSeed(interval);
    if (state.inFlight) {
      return state.inFlight;
    }

    const task = (async () => {
      const startedAt = Date.now();
      const historyUrl = AR_LOTTERY_HISTORY_MIRRORS[interval][0];
      const issueUrl = WINGO_ISSUE_ENDPOINTS[interval];

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3200);
        const headers = {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
        };

        // Fast primary live WinGo sync via AR-Lottery (zero Cloudflare rate-limit);
        // automatic failover to signed KhelV WebAPI when AR-Lottery misses.
        const [arHistRes, arIssueRes] = await Promise.all([
          fetch(`${historyUrl}?ts=${Date.now()}`, { signal: controller.signal, headers }).catch(() => null),
          fetch(`${issueUrl}?ts=${Date.now()}`, { signal: controller.signal, headers }).catch(() => null),
        ]);
        clearTimeout(timer);

        let arDraws: NormalizedWinGoDraw[] = [];
        if (arHistRes && arHistRes.ok) {
          try {
            const payload = (await arHistRes.json()) as {
              data?: { list?: RawWinGoItem[] };
              list?: RawWinGoItem[];
            };
            const rawList = payload?.data?.list ?? payload?.list ?? [];
            if (Array.isArray(rawList)) {
              arDraws = rawList.map(normalizeWinGoDraw).filter((d) => /^\d{17}$/.test(d.issueNumber));
            }
          } catch {
            arDraws = [];
          }
        }

        let arIssueMeta: LiveIssueMeta | null = null;
        if (arIssueRes && arIssueRes.ok) {
          try {
            arIssueMeta = (await arIssueRes.json()) as LiveIssueMeta;
          } catch {
            arIssueMeta = null;
          }
        }

        const needDmIssue = !arIssueMeta?.current?.issueNumber;
        const needDmHistory = arDraws.length === 0;
        const [dmIssue, dmDraws] = await Promise.all([
          needDmIssue ? fetchDmPlayGameIssue(interval) : Promise.resolve(null),
          needDmHistory ? fetchDmPlayEmerdHistory(interval, 1, 50) : Promise.resolve([]),
        ]);

        const combinedFresh = [...dmDraws, ...arDraws];
        if (combinedFresh.length === 0 && !dmIssue && !arIssueMeta?.current?.issueNumber) {
          throw new Error('No live WinGo upstream data');
        }

        const prevLatest = state.latestIssue;
        const draws500 =
          combinedFresh.length > 0 ? mergeInto500History(interval, combinedFresh) : state.draws;

        const newestLive = draws500[0]?.issueNumber || '';
        const rolledOver = Boolean(newestLive && prevLatest && newestLive !== prevLatest);
        state.realLiveDrawCount = Math.min(
          HISTORY_TARGET_COUNT,
          Math.max(
            state.realLiveDrawCount + (rolledOver ? 1 : 0),
            combinedFresh.length
          )
        );

        const latestIssue = newestLive || state.latestIssue;
        const upstreamCurrentIssue = dmIssue?.issueNumber || arIssueMeta?.current?.issueNumber;
        const nextIssue = resolveNextWinGoIssue(latestIssue, upstreamCurrentIssue, interval);
        const endTime = dmIssue?.endTimeMs ?? arIssueMeta?.current?.endTime;
        const provider: 'khelv' | 'ar-lottery' =
          dmIssue || dmDraws.length > 0 ? 'khelv' : 'ar-lottery';

        const changed =
          latestIssue !== state.latestIssue ||
          nextIssue !== state.nextIssue ||
          (typeof endTime === 'number' && endTime !== state.currentEndTime) ||
          state.source !== 'live' ||
          state.sourceProvider !== provider;

        state.draws = draws500;
        state.latestIssue = latestIssue;
        state.nextIssue = nextIssue;
        if (typeof endTime === 'number' && Number.isFinite(endTime)) {
          state.currentEndTime = endTime;
        }
        state.source = 'live';
        state.sourceProvider = provider;
        state.lastUpstreamFetchAt = Date.now();
        state.lastFetchLatencyMs = Math.max(1, state.lastUpstreamFetchAt - startedAt);
        state.consecutiveFailures = 0;

        if (changed || !state.serverPrediction) {
          state.serverPrediction = runWinGoPredictionEngine(draws500, interval, nextIssue);
        }

        if (changed) {
          state.version += 1;
          broadcastSse('update', state);
        }

        // Kick off non-blocking deep 500-draw KhelV backfill for 1m (or until 200+ live draws accumulated)
        if (!state.has500Backfill && interval === '1m') {
          triggerBackground500Backfill(interval);
        }
      } catch {
        const nowMs = Date.now();
        state.lastUpstreamFetchAt = nowMs;
        state.consecutiveFailures = Math.min(20, state.consecutiveFailures + 1);
        if (state.draws.length === 0) {
          ensureWarmSeed(interval);
        } else {
          // Smooth rollover safety: never freeze on an expired period if upstream blips
          const periodMs = getWinGoPeriodSeconds(interval) * 1000;
          if (
            typeof state.currentEndTime === 'number' &&
            nowMs > state.currentEndTime + 2500
          ) {
            const missed = Math.max(1, Math.floor((nowMs - state.currentEndTime) / periodMs) + 1);
            state.currentEndTime = state.currentEndTime + missed * periodMs;
            const freshFallback = buildFallbackWinGoHistory(interval, 2, nowMs);
            if (freshFallback[0] && freshFallback[0].issueNumber > state.latestIssue) {
              state.draws = mergeInto500History(interval, [freshFallback[0]]);
              state.latestIssue = state.draws[0].issueNumber;
              state.nextIssue = computeNextWinGoIssue(state.latestIssue, interval, nowMs);
              state.serverPrediction = runWinGoPredictionEngine(state.draws, interval, state.nextIssue);
              state.version += 1;
              broadcastSse('update', state);
            }
          }
        }
      } finally {
        state.inFlight = null;
      }
      return state;
    })();

    state.inFlight = task;
    return task;
  }

  // Warm WinGo 1m live cache immediately first (plus background 500-draw backfill), then secondary intervals
  WINGO_INTERVALS.forEach((iv, idx) => {
    ensureWarmSeed(iv);
    if (iv === '1m') {
      void refreshIntervalSnapshot(iv);
      setTimeout(() => triggerBackground500Backfill('1m'), 1200);
    } else {
      setTimeout(() => {
        void refreshIntervalSnapshot(iv);
      }, (idx + 1) * 450);
    }
  });

  setInterval(() => {
    const nowMs = Date.now();
    WINGO_INTERVALS.forEach((iv) => {
      const st = realtimeHub[iv];
      if (st.inFlight) return;
      const rem = computeCycleCountdown(iv, st.currentEndTime);
      const periodSec = getWinGoPeriodSeconds(iv);
      const isPrimary1m = iv === '1m';
      const nearBoundary = isPrimary1m ? rem <= 4 || rem >= periodSec - 4 : rem <= 2 || rem >= periodSec - 2;
      const failBackoff =
        st.consecutiveFailures > 2 ? Math.min(12_000, st.consecutiveFailures * 1500) : 0;
      const baseMs = isPrimary1m ? (nearBoundary ? 900 : 3200) : 28_000;
      if (nowMs - st.lastUpstreamFetchAt >= baseMs + failBackoff) {
        void refreshIntervalSnapshot(iv);
      }
    });
  }, 650);

  // Real-time Server-Sent Events stream pushing 30s, 1m, 3m & 5m updates without polling latency
  app.get('/api/wingo/stream', (req: Request, res: Response) => {
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (
      eventName: string,
      state: IntervalSnapshotState,
      activeSession: ServerSessionState | undefined
    ) => {
      if (activeSession) {
        pruneAndSyncSessionActivation(activeSession);
      }
      const payload = buildSnapshotPayload(state, {
        unlocked: Boolean(activeSession?.unlocked),
        numberUnlocked: Boolean(activeSession?.numberUnlocked),
        sid: session.sid,
        session: activeSession,
      });
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    for (const iv of WINGO_INTERVALS) {
      writeEvent('snapshot', ensureWarmSeed(iv), session);
    }

    const subscriber: SseSubscriber = {
      sid: session.sid,
      listener: writeEvent,
    };
    sseSubscribers.add(subscriber);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: hb ${Date.now()}\n\n`);
      } catch {
        // ignore
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseSubscribers.delete(subscriber);
    });
  });

  // Authoritative server prediction endpoint (requires ₹500 Big/Small unlock; masks digit until ₹1,000)
  app.post('/api/wingo/predict', async (req: Request, res: Response) => {
    const rl = apiLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    if (!session.unlocked) {
      return res.status(403).json({ ok: false, error: 'Live wallet verification required' });
    }

    const interval: WinGoInterval = normalizeWinGoInterval(req.body?.interval || '1m');
    let state = ensureWarmSeed(interval);
    if (Date.now() - state.lastUpstreamFetchAt > 1800 && !state.inFlight) {
      await Promise.race([
        refreshIntervalSnapshot(interval),
        new Promise<void>((resolve) => setTimeout(resolve, 750)),
      ]);
      state = realtimeHub[interval];
    }

    const rawPrediction =
      state.serverPrediction || runWinGoPredictionEngine(state.draws, interval, state.nextIssue);
    state.serverPrediction = rawPrediction;
    const prediction = sanitizePredictionForTier(rawPrediction, session.numberUnlocked);

    const integritySig = signPredictionIntegrity({
      interval,
      nextIssue: state.nextIssue,
      predictedDigit: rawPrediction.predictedDigit,
      predictedSize: rawPrediction.predictedSize,
      sid: session.sid,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      numberLocked: !session.numberUnlocked,
      source: state.source,
      sourceProvider: state.sourceProvider,
      interval,
      latestIssue: state.latestIssue,
      nextIssue: state.nextIssue,
      totalApiResultsAnalyzed: state.draws.length,
      countdownSeconds: computeCycleCountdown(interval, state.currentEndTime),
      currentEndTime: state.currentEndTime,
      serverNowMs: Date.now(),
      prediction,
      integritySig,
    });
  });

  // Instant in-memory WinGo 30s & 1m API with delta version support & background refresh
  app.get('/api/wingo/:interval', async (req: Request, res: Response) => {
    const rl = statusLimiter(getClientIp(req));
    if (!rl.allowed) {
      return res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
    }
    const session = authenticateSessionRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    const interval: WinGoInterval = normalizeWinGoInterval(req.params.interval);
    const sinceVersion = Number(req.query.sinceVersion || 0);
    const forceRefresh = req.query.force === '1';

    let state = ensureWarmSeed(interval);
    const ageMs = Date.now() - state.lastUpstreamFetchAt;

    if (forceRefresh || state.source !== 'live') {
      const refreshPromise = refreshIntervalSnapshot(interval);
      if (forceRefresh) {
        await Promise.race([
          refreshPromise,
          new Promise<void>((resolve) => setTimeout(resolve, 1400)),
        ]);
      }
      state = realtimeHub[interval];
    } else if (ageMs > 2400 && !state.inFlight) {
      void refreshIntervalSnapshot(interval);
    }

    res.setHeader('Cache-Control', 'no-store');
    if (
      session.unlocked &&
      Number.isFinite(sinceVersion) &&
      sinceVersion > 0 &&
      sinceVersion === state.version
    ) {
      return res.json({
        ok: true,
        unchanged: true,
        locked: false,
        numberLocked: !session.numberUnlocked,
        interval,
        version: state.version,
        latestIssue: state.latestIssue,
        nextIssue: state.nextIssue,
        countdownSeconds: computeCycleCountdown(interval, state.currentEndTime),
        currentEndTime: state.currentEndTime,
        serverNowMs: Date.now(),
        timestamp: Date.now(),
      });
    }

    return res.json(
      buildSnapshotPayload(state, {
        unlocked: session.unlocked,
        numberUnlocked: session.numberUnlocked,
        sid: session.sid,
        session,
      })
    );
  });

  // Return strict 404 JSON for unknown /api/* routes (including removed admin endpoints)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'Not found' });
  });

  // Proxy game SPA static chunks cleanly when not present locally (including /khelv/assets/* paths)
  app.use(proxyUpstreamAsset);

  // Same-origin proxied KhelV5 host page with XHR/Fetch registration + login + deposit observers
  app.get('/khelv', handleGamePortal);
  app.get('/khelv/*', handleGamePortal);
  app.get('/jaiclub', handleGamePortal);
  app.get('/jaiclub/*', handleGamePortal);
  app.get('/dmplay', handleGamePortal);
  app.get('/dmplay/*', handleGamePortal);
  app.get('/raxiwin', handleGamePortal);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AZ X CORE AI server running at http://localhost:${PORT}`);
  });
}

startServer();
