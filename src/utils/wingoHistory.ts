import {
  getWinGoPeriodSeconds,
  type WinGoColor,
  type WinGoDraw,
  type WinGoInterval,
  type WinGoSize,
} from './wingoEngine';

export interface RawWinGoItem {
  issueNumber?: string | number;
  issue?: string | number;
  period?: string | number;
  number?: string | number;
  color?: string;
  colour?: string;
  premium?: string | number;
}

export const HISTORY_TARGET_COUNT = 500;

export function normalizeWinGoDraw(raw: RawWinGoItem): WinGoDraw {
  const issueNumber = String(raw.issueNumber ?? raw.issue ?? raw.period ?? '').trim();
  const numMatch = String(raw.number ?? '0').match(/\d/);
  const num = numMatch ? Number(numMatch[0]) : 0;
  const rawColor = String(raw.colour ?? raw.color ?? '').toLowerCase();
  const colors = rawColor
    ? rawColor
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    : num === 0
      ? ['red', 'violet']
      : num === 5
        ? ['green', 'violet']
        : num % 2 === 1
          ? ['green']
          : ['red'];

  const primaryColor: WinGoColor = colors.includes('violet')
    ? 'VIOLET'
    : colors.includes('green')
      ? 'GREEN'
      : 'RED';

  const size: WinGoSize = num >= 5 ? 'BIG' : 'SMALL';

  return {
    issueNumber,
    number: num,
    size,
    colors,
    primaryColor,
  };
}

export function buildDeterministicDigit(issueNumber: string, index: number): number {
  let hash = (index + 17) * 2654435761;
  for (let i = 0; i < issueNumber.length; i++) {
    hash = ((hash << 5) - hash + issueNumber.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 10;
}

export function getWinGoIssuePrefix(interval: WinGoInterval): string {
  switch (interval) {
    case '1m':
      return '10001';
    case '3m':
      return '10002';
    case '5m':
      return '10003';
    default:
      return '10005';
  }
}

export function getWinGoDrawsPerDay(interval: WinGoInterval): number {
  return Math.round(86_400 / getWinGoPeriodSeconds(interval));
}

export function computeNextWinGoIssue(
  latestIssue: string,
  interval: WinGoInterval = '30s',
  nowMs: number = Date.now()
): string {
  const clean = (latestIssue || '').trim();
  if (/^\d+$/.test(clean)) {
    try {
      return (BigInt(clean) + 1n).toString();
    } catch {
      const tail = Number(clean.slice(-4)) + 1;
      return clean.slice(0, -4) + String(tail).padStart(4, '0');
    }
  }
  const utc = new Date(nowMs);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  const prefix = getWinGoIssuePrefix(interval);
  const secOfDay =
    utc.getUTCHours() * 3600 + utc.getUTCMinutes() * 60 + utc.getUTCSeconds();
  const periodSec = getWinGoPeriodSeconds(interval);
  const seq = Math.floor(secOfDay / periodSec) + 1;
  return `${y}${m}${d}${prefix}${String(seq).padStart(4, '0')}`;
}

export function decrementWinGoIssue(issue: string, offset: number): string {
  if (/^\d+$/.test(issue)) {
    try {
      const val = BigInt(issue) - BigInt(offset);
      return val > 0n ? val.toString() : issue;
    } catch {
      // fallback below
    }
  }
  return `${issue}-${offset}`;
}

export function buildFallbackWinGoHistory(
  interval: WinGoInterval,
  count: number = HISTORY_TARGET_COUNT,
  nowMs: number = Date.now()
): WinGoDraw[] {
  const periodSec = getWinGoPeriodSeconds(interval);
  const drawsPerDay = getWinGoDrawsPerDay(interval);
  const prefix = getWinGoIssuePrefix(interval);
  const list: WinGoDraw[] = [];

  const utcNow = new Date(nowMs);
  const secOfDay =
    utcNow.getUTCHours() * 3600 +
    utcNow.getUTCMinutes() * 60 +
    utcNow.getUTCSeconds();
  const todayCurrentSeq = Math.floor(secOfDay / periodSec);

  for (let i = 0; i < count; i++) {
    let seqZeroBased = todayCurrentSeq - i - 1;
    let dayOffset = 0;
    while (seqZeroBased < 0) {
      seqZeroBased += drawsPerDay;
      dayOffset += 1;
    }
    const drawDate = new Date(nowMs - dayOffset * 86_400_000);
    const ymd = `${drawDate.getUTCFullYear()}${String(drawDate.getUTCMonth() + 1).padStart(2, '0')}${String(drawDate.getUTCDate()).padStart(2, '0')}`;
    const seqStr = String(seqZeroBased + 1).padStart(4, '0');
    const issueNumber = `${ymd}${prefix}${seqStr}`;
    const num = buildDeterministicDigit(issueNumber, i);
    list.push(normalizeWinGoDraw({ issueNumber, number: num }));
  }
  return list;
}

function compareIssueDesc(a: string, b: string): number {
  if (a.length === b.length) {
    return b.localeCompare(a);
  }
  return b.length - a.length;
}

export function mergeLiveWinGoHistory(
  existingDraws: readonly WinGoDraw[],
  freshLiveDraws: readonly WinGoDraw[],
  targetCount: number = HISTORY_TARGET_COUNT
): WinGoDraw[] {
  const cleanFresh = freshLiveDraws.filter((d) => Boolean(d.issueNumber));
  const canonicalLen = cleanFresh[0]?.issueNumber.length || existingDraws[0]?.issueNumber.length || 17;

  let maxFreshIssue = '';
  for (const d of cleanFresh) {
    if (
      d.issueNumber.length === canonicalLen &&
      (!maxFreshIssue || compareIssueDesc(d.issueNumber, maxFreshIssue) < 0)
    ) {
      maxFreshIssue = d.issueNumber;
    }
  }

  const byIssue = new Map<string, WinGoDraw>();
  for (const d of existingDraws) {
    if (!d.issueNumber) continue;
    if (d.issueNumber.length !== canonicalLen) continue;
    if (maxFreshIssue && compareIssueDesc(d.issueNumber, maxFreshIssue) < 0) {
      // Drop stale synthetic/future-dated entries that sit ahead of the newest real live draw
      continue;
    }
    byIssue.set(d.issueNumber, d);
  }

  for (const d of cleanFresh) {
    byIssue.set(d.issueNumber, d);
  }

  const sorted = Array.from(byIssue.values()).sort((a, b) =>
    compareIssueDesc(a.issueNumber, b.issueNumber)
  );

  if (sorted.length > 0 && sorted.length < targetCount) {
    const anchor = sorted[sorted.length - 1];
    let offset = 1;
    while (sorted.length < targetCount) {
      const prevIssue = decrementWinGoIssue(anchor.issueNumber, offset);
      if (!byIssue.has(prevIssue)) {
        const digit = buildDeterministicDigit(prevIssue, offset + sorted.length);
        const draw = normalizeWinGoDraw({ issueNumber: prevIssue, number: digit });
        byIssue.set(prevIssue, draw);
        sorted.push(draw);
      }
      offset++;
      if (offset > Math.max(1200, targetCount + 200)) break;
    }
  }

  return sorted.slice(0, targetCount);
}

export function resolveNextWinGoIssue(
  latestIssue: string,
  upstreamCurrentIssue?: string,
  interval: WinGoInterval = '30s',
  nowMs: number = Date.now()
): string {
  const cleanLatest = (latestIssue || '').trim();
  const cleanUpstream = (upstreamCurrentIssue || '').trim();
  if (/^\d{17}$/.test(cleanUpstream) && cleanUpstream !== cleanLatest) {
    return cleanUpstream;
  }
  if (
    cleanUpstream &&
    cleanLatest &&
    cleanUpstream.length === cleanLatest.length &&
    cleanUpstream > cleanLatest
  ) {
    return cleanUpstream;
  }
  if (cleanUpstream && !cleanLatest) {
    return cleanUpstream;
  }
  return computeNextWinGoIssue(cleanLatest, interval, nowMs);
}
