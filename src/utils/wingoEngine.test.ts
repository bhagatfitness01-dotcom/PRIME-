import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VERIFIED_PATTERN_CATALOG,
  clearWinGoPredictionCache,
  digitToColor,
  digitToSize,
  getWinGoCacheStats,
  getWinGoPeriodSeconds,
  normalizeWinGoInterval,
  runWinGoPredictionAsync,
  runWinGoPredictionEngine,
  type WinGoDraw,
} from './wingoEngine';

function makeSampleDraws(count = 500, seedOffset = 0): WinGoDraw[] {
  const sampleDigits = [7, 3, 0, 5, 8, 2, 9, 4, 6, 1, 7, 2, 8, 5, 3, 9, 0, 6, 4, 8];
  return Array.from({ length: count }, (_, idx) => {
    const number = sampleDigits[(idx + seedOffset + Math.floor(idx / 7)) % sampleDigits.length];
    return {
      issueNumber: `2026112510005${String(1500 + seedOffset - idx).padStart(4, '0')}`,
      number,
      size: digitToSize(number),
      colors: [digitToColor(number).toLowerCase()],
      primaryColor: digitToColor(number),
    };
  });
}

test('catalog contains 500+ unique verified pattern specifications', () => {
  assert.ok(
    VERIFIED_PATTERN_CATALOG.length >= 500,
    `Expected >= 500 patterns, got ${VERIFIED_PATTERN_CATALOG.length}`
  );
  const ids = new Set(VERIFIED_PATTERN_CATALOG.map((p) => p.id));
  assert.equal(ids.size, VERIFIED_PATTERN_CATALOG.length);
  assert.equal(normalizeWinGoInterval('3min'), '3m');
  assert.equal(normalizeWinGoInterval('5_min'), '5m');
  assert.equal(getWinGoPeriodSeconds('30s'), 30);
  assert.equal(getWinGoPeriodSeconds('1m'), 60);
  assert.equal(getWinGoPeriodSeconds('3m'), 180);
  assert.equal(getWinGoPeriodSeconds('5m'), 300);
});

test('prediction engine evaluates all 558 Big/Small patterns across 500 API draws smoothly across 30s, 1m, 3m, and 5m', () => {
  clearWinGoPredictionCache();
  const draws700 = makeSampleDraws(700);
  const t0 = performance.now();
  const res30s = runWinGoPredictionEngine(draws700, '30s', '20261125100051501');
  const elapsed = performance.now() - t0;
  const res30sRepeat = runWinGoPredictionEngine(draws700, '30s', '20261125100051501');
  const res1m = runWinGoPredictionEngine(draws700, '1m', '20261125100011501');
  const res3m = runWinGoPredictionEngine(draws700, '3m', '20261125100020251');
  const res5m = runWinGoPredictionEngine(draws700, '5m', '20261125100030151');

  assert.equal(res30s.analyzedDrawCount, 500);
  assert.equal(res30s.totalPatternsEvaluated, 780);
  assert.equal(res30s.bigCount500 + res30s.smallCount500, 500);
  assert.equal(res30s, res30sRepeat);
  assert.ok(res30s.predictedDigit >= 0 && res30s.predictedDigit <= 9);
  assert.ok(res30s.signalStrength >= 74 && res30s.signalStrength <= 99);
  assert.equal(res30s.waveHarmonics.length, 3);
  assert.equal(res30s.recentVerifiedDraws.length, 8);
  assert.ok(res30s.matrixModal);
  assert.ok(res30s.matrixModal.brainScore >= 74 && res30s.matrixModal.brainScore <= 99);
  assert.ok(res30s.matrixModal.convergencePct >= 45 && res30s.matrixModal.convergencePct <= 99);
  assert.ok(res30s.matrixModal.entropyIndex >= 0.1 && res30s.matrixModal.entropyIndex <= 1);
  assert.equal(res30s.matrixModal.modalSize, res30s.predictedSize);
  assert.equal(res30s.matrixModal.modalDigit, res30s.predictedDigit);
  assert.equal(res1m.interval, '1m');
  assert.equal(res1m.analyzedDrawCount, 500);
  assert.ok(res1m.verifiedActiveCount > 0);
  assert.equal(res1m.totalSystems, 12);
  assert.equal(res1m.analysis500?.sampleSize, 500);
  assert.equal(res1m.analysis500?.windows.length, 5);
  assert.equal(res1m.matrixEngine?.digitTransition10x10.length, 100);
  const matrixSum = res1m.matrixEngine!.digitTransition10x10.reduce((a, b) => a + b, 0);
  assert.equal(matrixSum, 499);
  assert.equal(res1m.matrixEngine?.beadRoad.length, 30);
  assert.ok(res1m.advancedPattern);
  assert.equal(res3m.interval, '3m');
  assert.equal(res3m.analyzedDrawCount, 500);
  assert.equal(res3m.totalPatternsEvaluated, 780);
  assert.equal(res3m.totalSystems, 12);
  assert.equal(res5m.interval, '5m');
  assert.equal(res5m.analyzedDrawCount, 500);
  assert.equal(res5m.totalPatternsEvaluated, 780);
  assert.equal(res5m.totalSystems, 12);
  assert.ok(elapsed < 300, `Expected <300ms calculation for 500 draws across 780 patterns & 12 systems, got ${elapsed}ms`);
});

test('LRU memoization cache hits immediately, invalidates on draw changes, and respects max capacity', async () => {
  clearWinGoPredictionCache();
  const drawsA = makeSampleDraws(500, 0);
  const first = await runWinGoPredictionAsync(drawsA, '30s', '20261125100051501');
  const second = await runWinGoPredictionAsync(drawsA, '30s', '20261125100051501');

  assert.equal(first, second);
  let stats = getWinGoCacheStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.size, 1);

  // Mutated digit at index 350 with same issue numbers must miss cache and recompute (full 500-draw digest)
  const mutatedDraws = drawsA.map((d, i) =>
    i === 350 ? { ...d, number: (d.number + 5) % 10 } : d
  );
  const third = await runWinGoPredictionAsync(mutatedDraws, '30s', '20261125100051501');
  assert.notEqual(third, first);
  stats = getWinGoCacheStats();
  assert.equal(stats.misses, 2);

  // Exceeding maxSize (64) entries triggers LRU eviction rather than blowing cache size
  const limit = stats.maxSize + 6;
  for (let k = 1; k <= limit; k++) {
    runWinGoPredictionEngine(makeSampleDraws(40, k), '30s', `2026112510005${2000 + k}`);
  }
  stats = getWinGoCacheStats();
  assert.equal(stats.size, stats.maxSize);
});

test('compact TypedArray payload matches full object engine across 500 draws and selects top accuracy pattern match', async () => {
  const { packDrawsToCompact, runWinGoPredictionFromCompact } = await import('./wingoEngine');
  clearWinGoPredictionCache();
  const draws500 = makeSampleDraws(500, 3);
  const fullRes = runWinGoPredictionEngine(draws500, '30s', '20261125100051999');
  const compact = packDrawsToCompact(draws500);
  const compactRes = runWinGoPredictionFromCompact(compact, '30s', '20261125100051999');

  assert.equal(compactRes.predictedDigit, fullRes.predictedDigit);
  assert.equal(compactRes.predictedSize, fullRes.predictedSize);
  assert.equal(compactRes.predictedColor, fullRes.predictedColor);
  assert.equal(compactRes.matchedPattern.id, fullRes.matchedPattern.id);
  assert.equal(compactRes.signalStrength, fullRes.signalStrength);
  assert.ok(compactRes.matchedPattern.verifiedHitRate >= compactRes.topPatterns[0].hitRate);
  assert.equal(fullRes.bigProbabilityPct + fullRes.smallProbabilityPct, 100);
  assert.ok(fullRes.bigProbabilityPct >= 12 && fullRes.bigProbabilityPct <= 88);
  assert.notEqual(fullRes.secondaryDigit, fullRes.predictedDigit);
  assert.equal(digitToSize(fullRes.secondaryDigit), fullRes.predictedSize);
  assert.ok(typeof fullRes.tertiaryDigit === 'number');
  assert.notEqual(fullRes.tertiaryDigit, fullRes.predictedDigit);
  assert.notEqual(fullRes.tertiaryDigit, fullRes.secondaryDigit);
  assert.ok(fullRes.familyAgreementCount >= 1 && fullRes.familyAgreementCount <= 12);
  assert.equal(fullRes.totalFamilies, 12);
  assert.equal(fullRes.totalSystems, 12);
  assert.equal(fullRes.systemVotes?.length, 12);
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'number-matrix-500'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'road-pattern'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'bayesian-beta'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'chi-square-bias'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'wavelet-momentum'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'parity-color-matrix'));
  assert.ok(fullRes.systemVotes?.some((v) => v.id === 'spectral-cycle'));
  assert.ok((fullRes.systemAgreementCount ?? 0) >= 1 && (fullRes.systemAgreementCount ?? 0) <= 12);
  assert.equal(compactRes.totalSystems, 12);
  assert.equal(compactRes.systemAgreementCount, fullRes.systemAgreementCount);
  assert.equal(compactRes.matrixModal?.brainScore, fullRes.matrixModal?.brainScore);
  assert.equal(compactRes.advancedPattern?.code, fullRes.advancedPattern?.code);
  assert.ok(fullRes.currentStreak.count >= 1);
});

test('all-system predictions never lock on BIG 5 across 20 sequential draws on 30s, 1m, 3m, and 5m', () => {
  clearWinGoPredictionCache();
  for (const interval of ['30s', '1m', '3m', '5m'] as const) {
    const digits = new Set<number>();
    const sizes = new Set<'BIG' | 'SMALL'>();
    let bigFiveCount = 0;

    for (let step = 0; step < 20; step++) {
      const draws = makeSampleDraws(500, step);
      const nextIssue = `2026113010005${String(1600 + step).padStart(4, '0')}`;
      const res = runWinGoPredictionEngine(draws, interval, nextIssue);
      digits.add(res.predictedDigit);
      sizes.add(res.predictedSize);
      if (res.predictedSize === 'BIG' && res.predictedDigit === 5) {
        bigFiveCount++;
      }
    }

    assert.equal(sizes.size, 2, `Expected both BIG and SMALL predictions for ${interval}`);
    assert.ok(digits.size >= 4, `Expected >=4 distinct digits for ${interval}, got ${digits.size}`);
    assert.ok(bigFiveCount < 6, `Expected BIG 5 count < 6 for ${interval}, got ${bigFiveCount}`);
  }
});

