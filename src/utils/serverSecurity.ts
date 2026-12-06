import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);
const MASTER_KEY_PATH = '/tmp/prime-api-fetcher-master.key';
let cachedMasterKey: Buffer | null = null;

function getSigningSecret(): Buffer {
  const configured = (process.env.PRIME_SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (cachedMasterKey) {
    return cachedMasterKey;
  }
  try {
    if (fs.existsSync(MASTER_KEY_PATH)) {
      const loaded = fs.readFileSync(MASTER_KEY_PATH);
      if (loaded.length === 32) {
        cachedMasterKey = loaded;
        return cachedMasterKey;
      }
    }
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(MASTER_KEY_PATH, fresh, { mode: 0o600 });
    cachedMasterKey = fresh;
    return cachedMasterKey;
  } catch {
    cachedMasterKey = EPHEMERAL_FALLBACK_SECRET;
    return cachedMasterKey;
  }
}

export interface SignedSessionPayload {
  sid: string;
  iat: number;
  exp: number;
  fp: string;
}

export const ACTIVATION_DURATION_MS = 2 * 24 * 60 * 60 * 1000;
export const RENEWAL_GATE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface UnlockSealPayload {
  unlockedAccounts: string[];
  activations: Record<string, number>;
  numberActivations?: Record<string, number>;
  lastAccountId: string;
  iat: number;
  exp: number;
}

export interface RenewalGatePayload {
  baselines: Record<string, number>;
  iat: number;
  exp: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
}

function signHmac(data: string): string {
  return base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update(data).digest());
}

function verifyHmac(data: string, sig: string): boolean {
  if (!sig) return false;
  const expected = signHmac(data);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function issueSessionToken(
  sid: string,
  fingerprint: string = 'prime',
  ttlMs: number = 2 * 60 * 60 * 1000
): string {
  const now = Date.now();
  const payload: SignedSessionPayload = {
    sid,
    iat: now,
    exp: now + ttlMs,
    fp: fingerprint,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = signHmac(`sess.${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string | null | undefined,
  nowMs: number = Date.now()
): SignedSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!verifyHmac(`sess.${encoded}`, sig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as SignedSessionPayload;
    if (
      !parsed ||
      typeof parsed.sid !== 'string' ||
      !parsed.sid ||
      typeof parsed.exp !== 'number' ||
      nowMs > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signUnlockSeal(
  unlockedAccountsOrMap: readonly string[] | Record<string, number>,
  lastAccountId: string = '',
  ttlMs: number = ACTIVATION_DURATION_MS,
  nowMs: number = Date.now(),
  numberActivationsMap?: Record<string, number>
): string {
  const activeMap: Record<string, number> = {};
  if (Array.isArray(unlockedAccountsOrMap)) {
    for (const rawAcct of unlockedAccountsOrMap) {
      const clean = String(rawAcct || '').trim();
      if (clean) activeMap[clean] = nowMs + ttlMs;
    }
  } else if (unlockedAccountsOrMap && typeof unlockedAccountsOrMap === 'object') {
    for (const [rawAcct, exp] of Object.entries(unlockedAccountsOrMap)) {
      const clean = String(rawAcct || '').trim();
      if (clean && typeof exp === 'number' && Number.isFinite(exp) && exp > nowMs) {
        activeMap[clean] = exp;
      }
    }
  }

  const cleanAccounts = Object.keys(activeMap).slice(-50);
  const prunedActivations: Record<string, number> = {};
  let maxExp = nowMs + ttlMs;
  for (const acct of cleanAccounts) {
    prunedActivations[acct] = activeMap[acct];
    if (activeMap[acct] > maxExp) maxExp = activeMap[acct];
  }

  const prunedNumberActivations: Record<string, number> = {};
  if (numberActivationsMap && typeof numberActivationsMap === 'object') {
    for (const [rawAcct, exp] of Object.entries(numberActivationsMap)) {
      const clean = String(rawAcct || '').trim();
      if (clean && typeof exp === 'number' && Number.isFinite(exp) && exp > nowMs) {
        prunedNumberActivations[clean] = exp;
        if (exp > maxExp) maxExp = exp;
      }
    }
  }

  const payload: UnlockSealPayload = {
    unlockedAccounts: cleanAccounts,
    activations: prunedActivations,
    ...(Object.keys(prunedNumberActivations).length > 0
      ? { numberActivations: prunedNumberActivations }
      : {}),
    lastAccountId: String(lastAccountId || '').trim(),
    iat: nowMs,
    exp: maxExp,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = signHmac(`seal.${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifyUnlockSeal(
  seal: string | null | undefined,
  nowMs: number = Date.now()
): UnlockSealPayload | null {
  if (!seal || typeof seal !== 'string') return null;
  const dotIdx = seal.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = seal.slice(0, dotIdx);
  const sig = seal.slice(dotIdx + 1);
  if (!verifyHmac(`seal.${encoded}`, sig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as Partial<UnlockSealPayload>;
    if (!parsed || typeof parsed.exp !== 'number' || nowMs > parsed.exp) {
      return null;
    }
    const activations: Record<string, number> = {};
    if (parsed.activations && typeof parsed.activations === 'object') {
      for (const [acct, exp] of Object.entries(parsed.activations)) {
        const clean = String(acct || '').trim();
        if (clean && typeof exp === 'number' && Number.isFinite(exp) && exp > nowMs) {
          activations[clean] = exp;
        }
      }
    } else if (Array.isArray(parsed.unlockedAccounts)) {
      for (const rawAcct of parsed.unlockedAccounts) {
        const clean = String(rawAcct || '').trim();
        if (clean) activations[clean] = parsed.exp;
      }
    }

    const numberActivations: Record<string, number> = {};
    if (parsed.numberActivations && typeof parsed.numberActivations === 'object') {
      for (const [acct, exp] of Object.entries(parsed.numberActivations)) {
        const clean = String(acct || '').trim();
        if (clean && typeof exp === 'number' && Number.isFinite(exp) && exp > nowMs) {
          numberActivations[clean] = exp;
        }
      }
    }

    const activeAccounts = Object.keys(activations);
    if (activeAccounts.length === 0 && Object.keys(numberActivations).length === 0) {
      return null;
    }
    return {
      unlockedAccounts: activeAccounts,
      activations,
      numberActivations,
      lastAccountId: typeof parsed.lastAccountId === 'string' ? parsed.lastAccountId : '',
      iat: Number(parsed.iat) || nowMs,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function signRenewalGate(
  baselines: Record<string, number>,
  ttlMs: number = RENEWAL_GATE_TTL_MS,
  nowMs: number = Date.now()
): string {
  const cleanBaselines: Record<string, number> = {};
  const entries = Object.entries(baselines).slice(-50);
  for (const [acct, val] of entries) {
    const cleanAcct = String(acct || '').trim();
    if (cleanAcct && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      cleanBaselines[cleanAcct] = Math.round(val * 100) / 100;
    }
  }
  const payload: RenewalGatePayload = {
    baselines: cleanBaselines,
    iat: nowMs,
    exp: nowMs + ttlMs,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = signHmac(`renew.${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifyRenewalGate(
  token: string | null | undefined,
  nowMs: number = Date.now()
): RenewalGatePayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!verifyHmac(`renew.${encoded}`, sig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as Partial<RenewalGatePayload>;
    if (!parsed || typeof parsed.exp !== 'number' || nowMs > parsed.exp) {
      return null;
    }
    const cleanBaselines: Record<string, number> = {};
    if (parsed.baselines && typeof parsed.baselines === 'object') {
      for (const [acct, val] of Object.entries(parsed.baselines)) {
        const cleanAcct = String(acct || '').trim();
        if (cleanAcct && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          cleanBaselines[cleanAcct] = Math.round(val * 100) / 100;
        }
      }
    }
    return {
      baselines: cleanBaselines,
      iat: Number(parsed.iat) || nowMs,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export interface DepositUnlockInput {
  walletBalance: number | null;
  depositAmount?: number | null;
  isDepositEvent?: boolean;
  renewalBaseline?: number | null;
  minUnlockInr?: number;
}

export interface DepositUnlockDecision {
  shouldUnlock: boolean;
  nextRenewalBaseline: number | undefined;
}

export function evaluateDepositUnlock(input: DepositUnlockInput): DepositUnlockDecision {
  const minInr = typeof input.minUnlockInr === 'number' && input.minUnlockInr > 0 ? input.minUnlockInr : 500;
  const bal =
    typeof input.walletBalance === 'number' && Number.isFinite(input.walletBalance) && input.walletBalance >= 0
      ? Math.round(input.walletBalance * 100) / 100
      : null;
  const depAmt =
    typeof input.depositAmount === 'number' && Number.isFinite(input.depositAmount) && input.depositAmount >= 0
      ? Math.round(input.depositAmount * 100) / 100
      : null;
  const baseline =
    typeof input.renewalBaseline === 'number' && Number.isFinite(input.renewalBaseline) && input.renewalBaseline >= 0
      ? Math.round(input.renewalBaseline * 100) / 100
      : null;

  if (baseline === null) {
    if (input.isDepositEvent && depAmt !== null && depAmt >= minInr) {
      return { shouldUnlock: true, nextRenewalBaseline: undefined };
    }
    if (bal !== null && bal >= minInr) {
      return { shouldUnlock: true, nextRenewalBaseline: undefined };
    }
    return { shouldUnlock: false, nextRenewalBaseline: undefined };
  }

  // Post 2-day expiration renewal: old pre-expiry balance does NOT re-unlock; requires fresh ₹500 deposit
  if (input.isDepositEvent && depAmt !== null && depAmt >= minInr) {
    return { shouldUnlock: true, nextRenewalBaseline: undefined };
  }
  if (bal !== null && bal >= baseline + minInr) {
    return { shouldUnlock: true, nextRenewalBaseline: undefined };
  }
  if (bal !== null && bal < baseline) {
    return { shouldUnlock: false, nextRenewalBaseline: Math.max(0, bal) };
  }
  return { shouldUnlock: false, nextRenewalBaseline: baseline };
}

export function signPredictionIntegrity(payload: {
  interval: string;
  nextIssue: string;
  predictedDigit: number;
  predictedSize: string;
  sid: string;
}): string {
  const canonical = `${payload.sid}|${payload.interval}|${payload.nextIssue}|${payload.predictedDigit}|${payload.predictedSize}`;
  return signHmac(`pred.${canonical}`).slice(0, 24);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function isTrustedSameOriginRequest(
  headers: IncomingHttpHeaders,
  method: string = 'GET'
): boolean {
  const rawHost = String(headers['x-forwarded-host'] || headers.host || '').split(',')[0].trim().toLowerCase();
  if (!rawHost) return false;

  const origin = typeof headers.origin === 'string' ? headers.origin.trim() : '';
  const referer = typeof headers.referer === 'string' ? headers.referer.trim() : '';
  const secFetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].trim().toLowerCase() : '';

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === rawHost;
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      return refHost === rawHost;
    } catch {
      return false;
    }
  }

  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  return method.toUpperCase() === 'GET' || headers['x-requested-with'] === 'XMLHttpRequest';
}

export function createRateLimiter(maxHits: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (key: string, nowMs: number = Date.now()): RateLimitDecision => {
    const safeKey = key || 'anon';
    const current = buckets.get(safeKey);
    if (!current || nowMs >= current.resetAt) {
      const resetAt = nowMs + windowMs;
      if (buckets.size > 4000) {
        const first = buckets.keys().next().value;
        if (first) buckets.delete(first);
      }
      buckets.set(safeKey, { count: 1, resetAt });
      return { allowed: true, remaining: Math.max(0, maxHits - 1), resetAt };
    }

    current.count += 1;
    if (current.count > maxHits) {
      return { allowed: false, remaining: 0, resetAt: current.resetAt };
    }
    return { allowed: true, remaining: Math.max(0, maxHits - current.count), resetAt: current.resetAt };
  };
}

function getFieldEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(Buffer.concat([getSigningSecret(), Buffer.from(':aes-gcm-v1')])).digest();
}

export function encryptSensitiveValue(plainText: string): string {
  const clean = typeof plainText === 'string' ? plainText : '';
  if (!clean) return '';
  const key = getFieldEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(tag)}.${base64UrlEncode(encrypted)}`;
}

export function decryptSensitiveValue(cipherPayload: string | null | undefined): string {
  if (!cipherPayload || typeof cipherPayload !== 'string') return '';
  const parts = cipherPayload.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const iv = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const tag = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const enc = Buffer.from(parts[3].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const key = getFieldEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

