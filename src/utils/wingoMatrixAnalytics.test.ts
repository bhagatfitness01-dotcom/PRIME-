import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBayesianPosteriorVote,
  computeChiSquarePressureVote,
  computeLast500Analysis,
  computeMatrixEngineData,
  computeSpectralCycleVote,
  computeWaveletMomentumVote,
  detectAdvancedRoadPattern,
} from './wingoMatrixAnalytics';

function buildArrays(seq: number[]) {
  const digits = Uint8Array.from(seq);
  const sizes = Uint8Array.from(seq.map((d) => (d >= 5 ? 1 : 0)));
  const bigPrefix = new Int32Array(seq.length + 1);
  for (let i = 0; i < seq.length; i++) {
    bigPrefix[i + 1] = bigPrefix[i] + sizes[i];
  }
  const streakAt = new Uint8Array(seq.length);
  if (seq.length > 0) {
    streakAt[seq.length - 1] = 1;
    for (let i = seq.length - 2; i >= 0; i--) {
      streakAt[i] = sizes[i] === sizes[i + 1] ? streakAt[i + 1] + 1 : 1;
    }
  }
  return { digits, sizes, bigPrefix, streakAt };
}

test('computeLast500Analysis accurately computes multi-window ratios, colors, parity, streaks, and chi-square', () => {
  // Exact uniform 500 draws: 0..9 repeated 50 times -> chiSquareDigit = 0, bigCount = 250
  const seq = Array.from({ length: 500 }, (_, i) => i % 10);
  const { digits, sizes, bigPrefix } = buildArrays(seq);
  const stats = computeLast500Analysis(digits, sizes, bigPrefix);

  assert.equal(stats.sampleSize, 500);
  assert.equal(stats.chiSquareDigit, 0);
  assert.equal(stats.chiSquareSize, 0);
  assert.equal(stats.violetCount, 100); // 0 and 5
  assert.equal(stats.greenCount, 200); // 1, 3, 7, 9
  assert.equal(stats.redCount, 200); // 2, 4, 6, 8
  assert.equal(stats.oddCount, 250);
  assert.equal(stats.evenCount, 250);
  assert.equal(stats.maxBigStreak, 5);
  assert.equal(stats.maxSmallStreak, 5);
  assert.equal(stats.windows.length, 5);
  assert.equal(stats.windows[4].window, 500);
  assert.equal(stats.windows[4].bigPct, 50);
  assert.equal(stats.windows[4].zScore, 0);
  assert.equal(stats.hotDigits.length, 3);
  assert.equal(stats.coldDigits.length, 3);
  assert.equal(stats.overdueDigits.length, 3);
});

test('detectAdvancedRoadPattern identifies Dragon, Ping-Pong ABAB, Double-Jump AABB, and Mirror ABBA', () => {
  // Dragon: 4 BIG in a row at head (index 0..3)
  const dragon = buildArrays([8, 7, 9, 6, 2, 1, 3, 4, 8, 7, 6, 5, 2, 3]);
  const rDragon = detectAdvancedRoadPattern(dragon.digits, dragon.sizes, dragon.streakAt, 2, 0.1, 0, 0);
  assert.equal(rDragon.pattern.code, 'DRAGON');
  assert.ok(rDragon.pattern.label.includes('×4'));
  assert.equal(rDragon.pattern.continuationPct + rDragon.pattern.reversalPct, 100);

  // Ping-Pong: B S B S at head
  const pp = buildArrays([7, 2, 8, 1, 9, 0, 6, 3, 7, 4, 5, 2]);
  const rPp = detectAdvancedRoadPattern(pp.digits, pp.sizes, pp.streakAt, 2, 0.5, 0, 1);
  assert.equal(rPp.pattern.code, 'PING-PONG');
  assert.ok(rPp.pattern.historicalMatches > 0);

  // Double-Jump: B B S S at head
  const dj = buildArrays([8, 6, 2, 4, 9, 7, 1, 3, 8, 5, 0, 2]);
  const rDj = detectAdvancedRoadPattern(dj.digits, dj.sizes, dj.streakAt, 4, 0.5, 0, 2);
  assert.equal(rDj.pattern.code, 'DOUBLE-JUMP');

  // Mirror ABBA: B S S B at head
  const mir = buildArrays([8, 2, 3, 7, 1, 9, 6, 4, 0, 5, 2, 8]);
  const rMir = detectAdvancedRoadPattern(mir.digits, mir.sizes, mir.streakAt, 3, 0.2, 1, 3);
  assert.equal(rMir.pattern.code, 'MIRROR-ABBA');
});

test('computeMatrixEngineData builds valid 10x10 transition matrix, 2x2 size transition, and 30-cell bead road', () => {
  const seq = Array.from({ length: 120 }, (_, i) => (i * 3 + 1) % 10);
  const { digits, sizes } = buildArrays(seq);
  const { matrix, parityColorVote } = computeMatrixEngineData(digits, sizes, [], 0, 0);

  assert.equal(matrix.anchorDigit, seq[0]);
  assert.equal(matrix.digitTransition10x10.length, 100);
  const sum = matrix.digitTransition10x10.reduce((a, b) => a + b, 0);
  assert.equal(sum, seq.length - 1);
  assert.equal(
    matrix.sizeTransition.bb +
      matrix.sizeTransition.bs +
      matrix.sizeTransition.sb +
      matrix.sizeTransition.ss,
    seq.length - 1
  );
  assert.equal(matrix.sizeTransition.pBigAfterBig + matrix.sizeTransition.pSmallAfterBig, 100);
  assert.equal(matrix.sizeTransition.pBigAfterSmall + matrix.sizeTransition.pSmallAfterSmall, 100);
  assert.equal(matrix.colorTransition.length, 3);
  assert.equal(matrix.beadRoad.length, 30);
  assert.ok(parityColorVote.confidence >= 54 && parityColorVote.confidence <= 95);
});

test('Bayesian, Chi-Square, Momentum, and Spectral engines return valid bounded outputs', () => {
  const seq = Array.from({ length: 200 }, (_, i) => (i % 4 < 2 ? 7 + (i % 3) : 1 + (i % 3)));
  const { digits, sizes, bigPrefix } = buildArrays(seq);
  const analysis = computeLast500Analysis(digits, sizes, bigPrefix);

  const bayes = computeBayesianPosteriorVote(digits, sizes, 0, 1);
  const chi = computeChiSquarePressureVote(analysis, 1, 2);
  const mom = computeWaveletMomentumVote(digits, sizes, 0, 3);
  const spec = computeSpectralCycleVote(digits, sizes, 1, 4);

  for (const v of [bayes, chi, mom, spec.vote]) {
    assert.ok(v.predictedSize === 'BIG' || v.predictedSize === 'SMALL');
    assert.ok(v.predictedDigit >= 0 && v.predictedDigit <= 9);
    assert.equal(v.predictedDigit >= 5 ? 'BIG' : 'SMALL', v.predictedSize);
    assert.ok(v.confidence >= 54 && v.confidence <= 96);
    assert.ok(v.bigShare >= 0.15 && v.bigShare <= 0.85);
  }
  assert.ok(spec.dominantLag >= 1 && spec.dominantLag <= 24);
});
