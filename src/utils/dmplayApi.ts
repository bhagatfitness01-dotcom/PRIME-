import crypto from 'node:crypto';
import type { WinGoDraw, WinGoInterval } from './wingoEngine';
import { normalizeWinGoDraw, type RawWinGoItem } from './wingoHistory';

export const KHELV_SITE_ORIGIN = 'https://www.khelv5.com';
export const KHELV_API_ORIGIN = 'https://api.khelvbb.com';
export const DMPLAY_SITE_ORIGIN = KHELV_SITE_ORIGIN;
export const DMPLAY_API_ORIGIN = KHELV_API_ORIGIN;

const EXCLUDED_SIGN_KEYS = new Set(['signature', 'track', 'xosoBettingData']);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getDmPlayWinGoTypeId(interval: WinGoInterval): 30 | 1 | 2 | 3 {
  switch (interval) {
    case '1m':
      return 1;
    case '3m':
      return 2;
    case '5m':
      return 3;
    default:
      return 30;
  }
}

export function generateDmPlayRandomHex(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export function signDmPlayPayload(
  payload: Record<string, unknown>,
  options?: { random?: string; timestampSec?: number; language?: number }
): Record<string, unknown> {
  const signed: Record<string, unknown> = { ...payload };
  delete signed.signature;
  delete signed.timestamp;
  signed.language = options?.language ?? 0;
  signed.random = options?.random ?? generateDmPlayRandomHex();

  const sortedForHash: Record<string, unknown> = {};
  Object.keys(signed)
    .sort()
    .forEach((key) => {
      const val = signed[key];
      if (val !== null && val !== undefined && val !== '' && !EXCLUDED_SIGN_KEYS.has(key)) {
        sortedForHash[key] = val === 0 ? 0 : val;
      }
    });

  signed.signature = crypto
    .createHash('md5')
    .update(JSON.stringify(sortedForHash))
    .digest('hex')
    .toUpperCase()
    .slice(0, 32);
  signed.timestamp = options?.timestampSec ?? Math.floor(Date.now() / 1000);
  return signed;
}

/**
 * Parses DmPlay20 `"YYYY-MM-DD HH:mm:ss"` IST timestamps relative to `serviceTime`
 * so `endTimeMs` is invariant to local Node server timezone.
 */
export function parseDmPlayDateTimeIstMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1_000_000_000_000 ? raw : raw > 1_000_000_000 ? raw * 1000 : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  if (!clean) return undefined;

  if (/^\d+$/.test(clean)) {
    const num = Number(clean);
    return num > 1_000_000_000_000 ? num : num > 1_000_000_000 ? num * 1000 : undefined;
  }

  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2}):(\d{2})$/);
  if (m) {
    const utcFromFields = Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6])
    );
    return utcFromFields - IST_OFFSET_MS;
  }

  const parsed = Date.parse(clean.replace(' ', 'T'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function resolveDmPlayEndTimeMs(
  endTimeRaw: unknown,
  serviceTimeRaw?: unknown,
  localNowMs: number = Date.now()
): number | undefined {
  const endMs = parseDmPlayDateTimeIstMs(endTimeRaw);
  if (!endMs) return undefined;
  const serviceMs = parseDmPlayDateTimeIstMs(serviceTimeRaw);
  if (serviceMs) {
    const remainingMs = endMs - serviceMs;
    if (remainingMs > -60_000 && remainingMs < 420_000) {
      return localNowMs + remainingMs;
    }
  }
  return endMs;
}

export interface DmPlayGameIssueSnapshot {
  issueNumber: string;
  startTimeMs?: number;
  endTimeMs?: number;
  serviceTimeMs?: number;
}

let dmplayRateLimitedUntilMs = 0;

async function postDmPlayWebApi<T>(
  endpointPath: string,
  payload: Record<string, unknown>,
  timeoutMs: number = 3500
): Promise<T | null> {
  if (Date.now() < dmplayRateLimitedUntilMs) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const signedBody = signDmPlayPayload(payload);
    const res = await fetch(`${DMPLAY_API_ORIGIN}${endpointPath}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Origin: DMPLAY_SITE_ORIGIN,
        Referer: `${DMPLAY_SITE_ORIGIN}/`,
        'Ar-Origin': DMPLAY_SITE_ORIGIN,
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      },
      body: JSON.stringify(signedBody),
    });
    if (res.status === 429) {
      const retryAfterSec = Number(res.headers.get('retry-after') || '0');
      const cooldownMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(900_000, Math.max(120_000, retryAfterSec * 1000))
          : 300_000;
      dmplayRateLimitedUntilMs = Date.now() + cooldownMs;
      return null;
    }
    if (!res.ok) return null;
    const json = (await res.json()) as T & { code?: number; msgCode?: number };
    if (json && (json.code === 0 || json.msgCode === 0)) {
      return json;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDmPlayGameIssue(
  interval: WinGoInterval
): Promise<DmPlayGameIssueSnapshot | null> {
  const typeId = getDmPlayWinGoTypeId(interval);
  const resp = await postDmPlayWebApi<{
    data?: {
      issueNumber?: string | number;
      startTime?: string | number;
      endTime?: string | number;
      serviceTime?: string | number;
    };
    serviceNowTime?: string | number;
  }>('/api/webapi/GetGameIssue', { typeId });

  const issueNumber = String(resp?.data?.issueNumber ?? '').trim();
  if (!/^\d{17}$/.test(issueNumber)) return null;

  const serviceRaw = resp?.data?.serviceTime ?? resp?.serviceNowTime;
  return {
    issueNumber,
    startTimeMs: parseDmPlayDateTimeIstMs(resp?.data?.startTime),
    endTimeMs: resolveDmPlayEndTimeMs(resp?.data?.endTime, serviceRaw),
    serviceTimeMs: parseDmPlayDateTimeIstMs(serviceRaw),
  };
}

export async function fetchDmPlayEmerdHistory(
  interval: WinGoInterval,
  pages: number = 1,
  pageSize: number = 50
): Promise<WinGoDraw[]> {
  const typeId = getDmPlayWinGoTypeId(interval);
  const safePages = Math.max(1, Math.min(10, pages));
  const safePageSize = Math.max(10, Math.min(100, pageSize));
  const requestTimeoutMs = safePages > 1 ? 6500 : 3500;

  const combined: WinGoDraw[] = [];
  const batchSize = 5;
  for (let startIdx = 0; startIdx < safePages; startIdx += batchSize) {
    if (Date.now() < dmplayRateLimitedUntilMs) break;
    const endIdx = Math.min(safePages, startIdx + batchSize);
    const batchRequests = Array.from({ length: endIdx - startIdx }, (_, offset) =>
      postDmPlayWebApi<{ data?: { list?: RawWinGoItem[] } }>(
        '/api/webapi/GetNoaverageEmerdList',
        {
          typeId,
          pageSize: safePageSize,
          pageNo: startIdx + offset + 1,
        },
        requestTimeoutMs
      )
    );

    const results = await Promise.all(batchRequests);
    let batchAdded = 0;
    for (const res of results) {
      const rawList = res?.data?.list;
      if (!Array.isArray(rawList)) continue;
      for (const item of rawList) {
        const normalized = normalizeWinGoDraw(item);
        if (/^\d{17}$/.test(normalized.issueNumber)) {
          combined.push(normalized);
          batchAdded++;
        }
      }
    }
    if (batchAdded === 0) break;
  }
  return combined;
}
