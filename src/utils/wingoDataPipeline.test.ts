import test from 'node:test';
import assert from 'node:assert/strict';
import { createWinGoDataPipeline, type ApiWinGoPayload } from './wingoDataPipeline';
import {
  clearWinGoPredictionCache,
  digitToColor,
  digitToSize,
  runWinGoPredictionEngine,
  type WinGoDraw,
  type WinGoInterval,
} from './wingoEngine';

function makeDraws(count: number, baseIssueNum: number): WinGoDraw[] {
  return Array.from({ length: count }, (_, idx) => {
    const n = (idx * 3 + (baseIssueNum % 10)) % 10;
    return {
      issueNumber: String(baseIssueNum - idx),
      number: n,
      size: digitToSize(n),
      colors: [digitToColor(n).toLowerCase()],
      primaryColor: digitToColor(n),
    };
  });
}

test('async data pipeline coalesces concurrent fetches and precomputes 30s, 1m, 3m & 5m predictions off critical path', async () => {
  clearWinGoPredictionCache();
  const fetchCalls: Record<WinGoInterval, number> = { '30s': 0, '1m': 0, '3m': 0, '5m': 0 };
  let computeCalls = 0;

  const drawsMap: Record<WinGoInterval, WinGoDraw[]> = {
    '30s': makeDraws(500, 2026112610005100),
    '1m': makeDraws(500, 2026112610001050),
    '3m': makeDraws(500, 2026112610002020),
    '5m': makeDraws(500, 2026112610003010),
  };

  const pipeline = createWinGoDataPipeline({
    fetchPayload: async (interval: WinGoInterval): Promise<ApiWinGoPayload> => {
      fetchCalls[interval]++;
      await new Promise((r) => setTimeout(r, 8));
      const draws = drawsMap[interval];
      return {
        ok: true,
        source: 'live',
        interval,
        latestIssue: draws[0].issueNumber,
        nextIssue: String(BigInt(draws[0].issueNumber) + 1n),
        countdownSeconds: interval === '5m' ? 280 : interval === '3m' ? 160 : interval === '1m' ? 45 : 22,
        version: 1,
        draws,
      };
    },
    computePrediction: async (draws, interval, nextIssue) => {
      computeCalls++;
      return runWinGoPredictionEngine(draws, interval, nextIssue);
    },
    createEventSource: () => null,
  });

  // Fire 3 concurrent syncInterval('30s') calls -> must coalesce into 1 upstream fetch
  await Promise.all([
    pipeline.syncInterval('30s'),
    pipeline.syncInterval('30s'),
    pipeline.syncInterval('30s'),
  ]);
  assert.equal(fetchCalls['30s'], 1);

  // Also warm 1m, 3m, and 5m
  await Promise.all([
    pipeline.syncInterval('1m'),
    pipeline.syncInterval('3m'),
    pipeline.syncInterval('5m'),
  ]);
  assert.equal(fetchCalls['1m'], 1);
  assert.equal(fetchCalls['3m'], 1);
  assert.equal(fetchCalls['5m'], 1);

  // Wait one microtask turn for speculative precomputation to settle
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(computeCalls, 4);

  // Instant GEN on all 4 intervals must hit precompute cache with ZERO additional compute calls
  const gen30 = await pipeline.generateInstantPrediction('30s');
  const gen1m = await pipeline.generateInstantPrediction('1m');
  const gen3m = await pipeline.generateInstantPrediction('3m');
  const gen5m = await pipeline.generateInstantPrediction('5m');
  assert.equal(gen30.fromPrecomputeCache, true);
  assert.equal(gen1m.fromPrecomputeCache, true);
  assert.equal(gen3m.fromPrecomputeCache, true);
  assert.equal(gen5m.fromPrecomputeCache, true);
  assert.equal(gen30.result.interval, '30s');
  assert.equal(gen1m.result.interval, '1m');
  assert.equal(gen3m.result.interval, '3m');
  assert.equal(gen5m.result.interval, '5m');
  assert.equal(gen30.result.analyzedDrawCount, 500);
  assert.equal(gen1m.result.analyzedDrawCount, 500);
  assert.equal(gen3m.result.analyzedDrawCount, 500);
  assert.equal(gen5m.result.analyzedDrawCount, 500);
  assert.equal(computeCalls, 4);
});

test('async data pipeline handles delta unchanged responses without invalidating precomputed cache', async () => {
  clearWinGoPredictionCache();
  let versionCounter = 1;
  let computeCalls = 0;
  const draws = makeDraws(500, 2026112610005200);

  const pipeline = createWinGoDataPipeline({
    fetchPayload: async (_interval, sinceVersion): Promise<ApiWinGoPayload> => {
      if (sinceVersion === versionCounter) {
        return {
          ok: true,
          unchanged: true,
          interval: '30s',
          latestIssue: draws[0].issueNumber,
          nextIssue: '2026112610005201',
          countdownSeconds: 18,
          version: versionCounter,
        };
      }
      return {
        ok: true,
        source: 'live',
        interval: '30s',
        latestIssue: draws[0].issueNumber,
        nextIssue: '2026112610005201',
        countdownSeconds: 19,
        version: versionCounter,
        draws,
      };
    },
    computePrediction: async (d, interval, nextIssue) => {
      computeCalls++;
      return runWinGoPredictionEngine(d, interval, nextIssue);
    },
    createEventSource: () => null,
  });

  await pipeline.syncInterval('30s');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(computeCalls, 1);

  // Delta sync returns unchanged:true -> keeps 500 draws and keeps cache hot
  const deltaSnap = await pipeline.syncInterval('30s');
  assert.equal(deltaSnap.draws.length, 500);
  assert.equal(deltaSnap.countdownSeconds, 18);

  const instant = await pipeline.generateInstantPrediction('30s');
  assert.equal(instant.fromPrecomputeCache, true);
  assert.equal(computeCalls, 1);
});

test('peekInstantPrediction returns null when cold and resolves synchronously once precomputed', async () => {
  clearWinGoPredictionCache();
  const draws = makeDraws(500, 2026112610005300);

  const pipeline = createWinGoDataPipeline({
    fetchPayload: async (): Promise<ApiWinGoPayload> => ({
      ok: true,
      source: 'live',
      interval: '30s',
      latestIssue: draws[0].issueNumber,
      nextIssue: '2026112610005301',
      countdownSeconds: 24,
      version: 1,
      draws,
    }),
    computePrediction: async (d, interval, nextIssue) =>
      runWinGoPredictionEngine(d, interval, nextIssue),
    createEventSource: () => null,
  });

  // Cold state before sync must return null synchronously
  assert.equal(pipeline.peekInstantPrediction('30s'), null);

  await pipeline.syncInterval('30s');
  await new Promise((r) => setTimeout(r, 20));

  // Warm state returns synchronously with fromPrecomputeCache: true
  const hot = pipeline.peekInstantPrediction('30s');
  assert.ok(hot !== null);
  assert.equal(hot.fromPrecomputeCache, true);
  assert.equal(hot.nextIssue, '2026112610005301');
  assert.equal(hot.result.analyzedDrawCount, 500);
});

test('pipeline handles locked payloads without leaking draws and syncs server clock + serverPrediction when unlocked', async () => {
  clearWinGoPredictionCache();
  const draws = makeDraws(500, 2026112610005400);
  const serverPred = runWinGoPredictionEngine(draws, '30s', '2026112610005401');
  let unlocked = false;

  const pipeline = createWinGoDataPipeline({
    fetchPayload: async (): Promise<ApiWinGoPayload> => {
      const now = Date.now();
      if (!unlocked) {
        return {
          ok: true,
          locked: true,
          source: 'live',
          interval: '30s',
          latestIssue: '2026112610005400',
          nextIssue: '2026112610005401',
          countdownSeconds: 17,
          currentEndTime: now + 17_000,
          serverNowMs: now,
          version: 1,
        };
      }
      return {
        ok: true,
        locked: false,
        source: 'live',
        interval: '30s',
        latestIssue: '2026112610005400',
        nextIssue: '2026112610005401',
        countdownSeconds: 15,
        currentEndTime: now + 15_000,
        serverNowMs: now,
        version: 2,
        draws,
        serverPrediction: serverPred,
      };
    },
    computePrediction: async () => {
      throw new Error('Should use authoritative serverPrediction when unlocked payload provides it');
    },
    createEventSource: () => null,
  });

  const lockedState = await pipeline.syncInterval('30s');
  assert.equal(lockedState.locked, true);
  assert.equal(lockedState.draws.length, 0);
  assert.equal(lockedState.nextIssue, '2026112610005401');
  assert.equal(pipeline.peekInstantPrediction('30s'), null);
  const remLocked = pipeline.getSyncedCountdown('30s');
  assert.ok(remLocked >= 16 && remLocked <= 18);

  unlocked = true;
  const unlockedState = await pipeline.syncInterval('30s');
  assert.equal(unlockedState.locked, false);
  assert.equal(unlockedState.draws.length, 500);
  const instant = pipeline.peekInstantPrediction('30s');
  assert.ok(instant !== null);
  assert.equal(instant.result.predictedDigit, serverPred.predictedDigit);
  assert.equal(instant.result.predictedSize, serverPred.predictedSize);
});

test('subscribeSession propagates server-pushed register and ₹200 1-day activation transitions immediately', () => {
  clearWinGoPredictionCache();
  const pipeline = createWinGoDataPipeline({ createEventSource: () => null });
  const received: Array<{
    registered: boolean;
    unlocked: boolean;
    walletBalance: number | null;
    activationExpiresAt: number | null;
  }> = [];
  const unsubscribe = pipeline.subscribeSession((snap) => {
    received.push({
      registered: snap.registered,
      unlocked: snap.unlocked,
      walletBalance: snap.walletBalance,
      activationExpiresAt: snap.activationExpiresAt,
    });
  });

  pipeline.ingestPayload({
    ok: true,
    locked: true,
    interval: '30s',
    latestIssue: '2026112610005400',
    nextIssue: '2026112610005401',
    countdownSeconds: 20,
    sessionRegistered: true,
    sessionUnlocked: false,
    sessionAccountId: 'dm_555',
    sessionWalletBalance: 0,
    sessionActivationExpiresAt: null,
  });

  const expAt = Date.now() + 86_400_000;
  pipeline.ingestPayload({
    ok: true,
    locked: false,
    interval: '30s',
    latestIssue: '2026112610005400',
    nextIssue: '2026112610005401',
    countdownSeconds: 18,
    draws: makeDraws(500, 2026112610005400),
    sessionRegistered: true,
    sessionUnlocked: true,
    sessionAccountId: 'dm_555',
    sessionWalletBalance: 200,
    sessionActivationExpiresAt: expAt,
  });

  unsubscribe();
  assert.equal(received.length, 2);
  assert.deepEqual(received[0], {
    registered: true,
    unlocked: false,
    walletBalance: 0,
    activationExpiresAt: null,
  });
  assert.deepEqual(received[1], {
    registered: true,
    unlocked: true,
    walletBalance: 200,
    activationExpiresAt: expAt,
  });
});

test('stale slow locked fetch does not overwrite a newer forceRefresh unlocked fetch', async () => {
  clearWinGoPredictionCache();
  const draws = makeDraws(500, 2026112610005500);
  const serverPred = runWinGoPredictionEngine(draws, '1m', '2026112610005501');

  const pipeline = createWinGoDataPipeline({
    fetchPayload: async (_interval, _sinceVersion, forceRefresh): Promise<ApiWinGoPayload> => {
      if (!forceRefresh) {
        // Slow pre-unlock request resolves AFTER the forceRefresh request
        await new Promise((r) => setTimeout(r, 40));
        return {
          ok: true,
          locked: true,
          source: 'live',
          interval: '1m',
          latestIssue: '2026112610005500',
          nextIssue: '2026112610005501',
          countdownSeconds: 30,
          version: 1,
        };
      }
      await new Promise((r) => setTimeout(r, 5));
      return {
        ok: true,
        locked: false,
        source: 'live',
        interval: '1m',
        latestIssue: '2026112610005500',
        nextIssue: '2026112610005501',
        countdownSeconds: 30,
        version: 2,
        draws,
        serverPrediction: serverPred,
      };
    },
    computePrediction: async (d, interval, nextIssue) =>
      runWinGoPredictionEngine(d, interval, nextIssue),
    createEventSource: () => null,
  });

  const slowLockedPromise = pipeline.syncInterval('1m', false);
  const fastForcePromise = pipeline.syncInterval('1m', true);

  await fastForcePromise;
  await slowLockedPromise;

  const finalState = pipeline.getState('1m');
  assert.equal(finalState.locked, false);
  assert.equal(finalState.draws.length, 500);
  const instant = pipeline.peekInstantPrediction('1m');
  assert.ok(instant !== null);
  assert.equal(instant.result.predictedDigit, serverPred.predictedDigit);
});

