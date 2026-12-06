export type MatrixWinGoSize = 'BIG' | 'SMALL';
export type MatrixWinGoColor = 'GREEN' | 'RED' | 'VIOLET';

export interface WindowRatioSummary {
  window: 20 | 50 | 100 | 200 | 500;
  sampleSize: number;
  bigCount: number;
  smallCount: number;
  bigPct: number;
  smallPct: number;
  zScore: number;
}

export interface DigitStat500 {
  digit: number;
  size: MatrixWinGoSize;
  color: MatrixWinGoColor;
  count500: number;
  count100: number;
  count50: number;
  pct500: number;
  gap: number;
  status: 'HOT' | 'COLD' | 'OVERDUE' | 'BALANCED';
}

export interface Last500Analysis {
  sampleSize: number;
  windows: WindowRatioSummary[];
  greenCount: number;
  redCount: number;
  violetCount: number;
  oddCount: number;
  evenCount: number;
  maxBigStreak: number;
  maxSmallStreak: number;
  maxAlternation: number;
  currentAlternation: number;
  chiSquareDigit: number;
  chiSquareSize: number;
  digitStats: DigitStat500[];
  hotDigits: number[];
  coldDigits: number[];
  overdueDigits: number[];
}

export type RoadPatternCode =
  | 'DRAGON'
  | 'PING-PONG'
  | 'DOUBLE-JUMP'
  | 'TRIPLE-STEP'
  | 'MIRROR-ABBA'
  | 'CYCLE-121'
  | 'CYCLE-313'
  | 'MIXED-FLOW';

export interface AdvancedRoadPattern {
  code: RoadPatternCode;
  label: string;
  recentSequence: string;
  historicalMatches: number;
  continuationPct: number;
  reversalPct: number;
  suggestedSize: MatrixWinGoSize;
  confidence: number;
  dominantLag: number;
  dominantLagCorr: number;
}

export interface ColorTransitionRow {
  color: MatrixWinGoColor;
  total: number;
  nextBigPct: number;
  nextSmallPct: number;
}

export interface RankedDigitEntry {
  digit: number;
  scorePct: number;
  size: MatrixWinGoSize;
  color: MatrixWinGoColor;
}

export interface BeadRoadCell {
  number: number;
  size: MatrixWinGoSize;
  color: MatrixWinGoColor;
}

export interface MatrixEngineData {
  anchorDigit: number;
  anchorSize: MatrixWinGoSize;
  sizeTransition: {
    bb: number;
    bs: number;
    sb: number;
    ss: number;
    pBigAfterBig: number;
    pSmallAfterBig: number;
    pBigAfterSmall: number;
    pSmallAfterSmall: number;
  };
  colorTransition: ColorTransitionRow[];
  parityBigPct: {
    afterOdd: number;
    afterEven: number;
  };
  /** Flat 100-length row-major transition counts: row = prev digit (0-9), col = next digit (0-9) */
  digitTransition10x10: number[];
  /** Conditional probability percentages (0-100) for next digit given anchorDigit */
  anchorDigitRowPct: number[];
  topRankedDigits: RankedDigitEntry[];
  beadRoad: BeadRoadCell[];
}

export interface AuxEngineVoteResult {
  predictedSize: MatrixWinGoSize;
  bigShare: number;
  predictedDigit: number;
  confidence: number;
}

const BIG_POOL = [5, 6, 7, 8, 9] as const;
const SMALL_POOL = [0, 1, 2, 3, 4] as const;

function colorOf(d: number): MatrixWinGoColor {
  if (d === 0 || d === 5) return 'VIOLET';
  return d % 2 === 1 ? 'GREEN' : 'RED';
}

function sizeOf(d: number): MatrixWinGoSize {
  return d >= 5 ? 'BIG' : 'SMALL';
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function pickBestDigitInPool(
  scores: Float64Array,
  size: MatrixWinGoSize,
  poolRotate: number
): number {
  const pool = size === 'BIG' ? BIG_POOL : SMALL_POOL;
  let bestDigit: number = pool[poolRotate % 5];
  let bestScore = -Infinity;
  for (let i = 0; i < 5; i++) {
    const d = pool[(poolRotate + i) % 5];
    if (scores[d] > bestScore) {
      bestScore = scores[d];
      bestDigit = d;
    }
  }
  return bestDigit;
}

/**
 * Full statistical breakdown of up to the last 500 WinGo draws.
 * `digits[0]` is the newest draw, `digits[len - 1]` is the oldest draw.
 */
export function computeLast500Analysis(
  digits: Uint8Array,
  sizes: Uint8Array,
  bigPrefix: Int32Array
): Last500Analysis {
  const len = digits.length;
  const count500 = new Uint16Array(10);
  const count100 = new Uint16Array(10);
  const count50 = new Uint16Array(10);
  const firstSeen = new Int16Array(10).fill(len);

  let greenCount = 0;
  let redCount = 0;
  let violetCount = 0;
  let oddCount = 0;
  let evenCount = 0;

  let maxBigStreak = 0;
  let maxSmallStreak = 0;
  let runBig = 0;
  let runSmall = 0;

  let maxAlternation = 1;
  let curAltRun = 1;
  let currentAlternation = len > 0 ? 1 : 0;
  let altBrokenFromHead = false;

  for (let i = 0; i < len; i++) {
    const d = digits[i];
    const s = sizes[i];
    count500[d]++;
    if (i < 100) count100[d]++;
    if (i < 50) count50[d]++;
    if (firstSeen[d] === len) firstSeen[d] = i;

    if (d === 0 || d === 5) violetCount++;
    else if (d % 2 === 1) greenCount++;
    else redCount++;

    if ((d & 1) === 1) oddCount++;
    else evenCount++;

    if (s === 1) {
      runBig++;
      runSmall = 0;
      if (runBig > maxBigStreak) maxBigStreak = runBig;
    } else {
      runSmall++;
      runBig = 0;
      if (runSmall > maxSmallStreak) maxSmallStreak = runSmall;
    }

    if (i > 0) {
      if (sizes[i] !== sizes[i - 1]) {
        curAltRun++;
        if (curAltRun > maxAlternation) maxAlternation = curAltRun;
        if (!altBrokenFromHead) currentAlternation++;
      } else {
        curAltRun = 1;
        altBrokenFromHead = true;
      }
    }
  }

  const windowSizes: readonly (20 | 50 | 100 | 200 | 500)[] = [20, 50, 100, 200, 500];
  const windows: WindowRatioSummary[] = windowSizes.map((w) => {
    const sampleSize = Math.min(w, len);
    const bigCount = sampleSize > 0 ? bigPrefix[sampleSize] : 0;
    const smallCount = sampleSize - bigCount;
    const bigPct = sampleSize > 0 ? Math.round((bigCount / sampleSize) * 100) : 50;
    const std = Math.sqrt(Math.max(1, sampleSize) * 0.25);
    const zScore =
      sampleSize > 0 ? Math.round(((bigCount - sampleSize * 0.5) / std) * 100) / 100 : 0;
    return {
      window: w,
      sampleSize,
      bigCount,
      smallCount,
      bigPct,
      smallPct: 100 - bigPct,
      zScore,
    };
  });

  const expectedDigit = Math.max(1, len) / 10;
  let chiSquareDigit = 0;
  for (let d = 0; d < 10; d++) {
    const diff = count500[d] - expectedDigit;
    chiSquareDigit += (diff * diff) / expectedDigit;
  }
  const totalBig = len > 0 ? bigPrefix[len] : 0;
  const totalSmall = len - totalBig;
  const expectedSize = Math.max(1, len) * 0.5;
  const chiSquareSize =
    ((totalBig - expectedSize) ** 2 + (totalSmall - expectedSize) ** 2) / expectedSize;

  const digitStats: DigitStat500[] = [];
  const hotWin = Math.min(100, Math.max(1, len));
  const avgHot = hotWin / 10;
  for (let d = 0; d < 10; d++) {
    const c500 = count500[d];
    const c100 = count100[d];
    const c50 = count50[d];
    const gap = firstSeen[d];
    const pct500 = len > 0 ? Math.round((c500 / len) * 1000) / 10 : 10;
    let status: DigitStat500['status'] = 'BALANCED';
    if (gap >= 18) status = 'OVERDUE';
    else if (c100 >= avgHot * 1.32 || c50 >= (Math.min(50, len) / 10) * 1.45) status = 'HOT';
    else if (c100 <= avgHot * 0.68) status = 'COLD';
    digitStats.push({
      digit: d,
      size: sizeOf(d),
      color: colorOf(d),
      count500: c500,
      count100: c100,
      count50: c50,
      pct500,
      gap,
      status,
    });
  }

  const hotDigits = [...digitStats]
    .sort((a, b) => b.count100 - a.count100 || b.count500 - a.count500 || a.gap - b.gap)
    .slice(0, 3)
    .map((x) => x.digit);

  const coldDigits = [...digitStats]
    .sort((a, b) => a.count100 - b.count100 || a.count500 - b.count500 || b.gap - a.gap)
    .slice(0, 3)
    .map((x) => x.digit);

  const overdueDigits = [...digitStats]
    .sort((a, b) => b.gap - a.gap || a.count50 - b.count50)
    .slice(0, 3)
    .map((x) => x.digit);

  return {
    sampleSize: len,
    windows,
    greenCount,
    redCount,
    violetCount,
    oddCount,
    evenCount,
    maxBigStreak,
    maxSmallStreak,
    maxAlternation: len > 0 ? maxAlternation : 0,
    currentAlternation,
    chiSquareDigit: Math.round(chiSquareDigit * 100) / 100,
    chiSquareSize: Math.round(chiSquareSize * 100) / 100,
    digitStats,
    hotDigits,
    coldDigits,
    overdueDigits,
  };
}

/**
 * Autocorrelation lag scanner across lags 1..24 over the last 500 draws.
 */
export function computeSpectralCycleVote(
  digits: Uint8Array,
  sizes: Uint8Array,
  neutralTieBit: number,
  poolRotate: number
): {
  vote: AuxEngineVoteResult;
  dominantLag: number;
  dominantLagCorr: number;
} {
  const len = sizes.length;
  const maxLag = Math.min(24, Math.floor(len / 4));
  let bestLag = 2;
  let bestAbsCorr = -1;
  let bestCorr = 0;

  let weightedBig = 0;
  let weightedSmall = 0;
  const digitAcc = new Float64Array(10);

  for (let lag = 1; lag <= maxLag; lag++) {
    const pairs = len - lag;
    if (pairs < 8) break;
    let same = 0;
    for (let i = 0; i < pairs; i++) {
      if (sizes[i] === sizes[i + lag]) same++;
    }
    const corr = (same / pairs) * 2 - 1; // [-1, +1]
    const absCorr = Math.abs(corr);
    if (absCorr > bestAbsCorr) {
      bestAbsCorr = absCorr;
      bestLag = lag;
      bestCorr = corr;
    }
    if (absCorr >= 0.04 && lag - 1 < len) {
      const refSize = sizes[lag - 1];
      const refDigit = digits[lag - 1];
      const projectedSize = corr >= 0 ? refSize : 1 - refSize;
      const w = absCorr * absCorr * 12;
      if (projectedSize === 1) weightedBig += w;
      else weightedSmall += w;
      if (corr >= 0) digitAcc[refDigit] += w;
      else digitAcc[9 - refDigit] += w;
    }
  }

  const total = weightedBig + weightedSmall;
  const bigShare =
    total > 0.001
      ? clamp(weightedBig / total, 0.18, 0.82)
      : bestLag - 1 < len
        ? (bestCorr >= 0 ? sizes[bestLag - 1] : 1 - sizes[bestLag - 1]) === 1
          ? 0.54
          : 0.46
        : 0.5;
  const diff = bigShare - 0.5;
  const predictedSize: MatrixWinGoSize =
    diff > 0.008 ? 'BIG' : diff < -0.008 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const confidence = clamp(Math.round(54 + Math.abs(diff) * 82 + bestAbsCorr * 18), 54, 95);
  const predictedDigit = pickBestDigitInPool(digitAcc, predictedSize, poolRotate);

  return {
    vote: { predictedSize, bigShare, predictedDigit, confidence },
    dominantLag: bestLag,
    dominantLagCorr: Math.round(bestCorr * 100) / 100,
  };
}

/**
 * Advanced Road Pattern Recognition Engine across all 500 draws:
 * Detects Dragon (3+), Ping-Pong (ABAB), Double-Jump (AABB), Triple-Step (AAABBB),
 * Mirror (ABBA), 1-2-1 Cycle, 3-1-3 Cycle, and computes real historical follow-up odds.
 */
export function detectAdvancedRoadPattern(
  digits: Uint8Array,
  sizes: Uint8Array,
  streakAt: Uint8Array,
  dominantLag: number,
  dominantLagCorr: number,
  neutralTieBit: number,
  poolRotate: number
): {
  pattern: AdvancedRoadPattern;
  vote: AuxEngineVoteResult;
} {
  const len = sizes.length;
  const s = (i: number) => (i < len ? sizes[i] : sizes[Math.max(0, len - 1)] ?? 0);
  const s0 = s(0);
  const headStreak = len > 0 ? streakAt[0] : 1;

  // Chronological recent sequence (oldest -> newest, max 12 chars)
  const seqLen = Math.min(12, len);
  let recentSequence = '';
  for (let i = seqLen - 1; i >= 0; i--) {
    recentSequence += sizes[i] === 1 ? 'B' : 'S';
  }

  let code: RoadPatternCode = 'MIXED-FLOW';
  let label = 'Mixed Equilibrium Flow';
  let templateLen = 4;

  if (headStreak >= 3) {
    code = 'DRAGON';
    label = `${s0 === 1 ? 'Big' : 'Small'} Dragon ×${headStreak}`;
    templateLen = Math.min(5, headStreak);
  } else if (len >= 4 && s0 !== s(1) && s(1) !== s(2) && s(2) !== s(3)) {
    code = 'PING-PONG';
    label = 'Ping-Pong ABAB';
    templateLen = 4;
  } else if (len >= 6 && s0 === s(1) && s(1) === s(2) && s(2) !== s(3) && s(3) === s(4) && s(4) === s(5)) {
    code = 'TRIPLE-STEP';
    label = 'Triple-Step AAABBB';
    templateLen = 6;
  } else if (len >= 4 && s0 === s(1) && s(1) !== s(2) && s(2) === s(3)) {
    code = 'DOUBLE-JUMP';
    label = 'Double-Jump AABB';
    templateLen = 4;
  } else if (len >= 4 && s0 === s(3) && s(1) === s(2) && s0 !== s(1)) {
    code = 'MIRROR-ABBA';
    label = 'Mirror Symmetry ABBA';
    templateLen = 4;
  } else if (len >= 5 && s0 !== s(1) && s(1) === s(2) && s(2) !== s(3) && s(3) === s(4)) {
    code = 'CYCLE-121';
    label = 'Cadence 1-2-1-2';
    templateLen = 5;
  } else if (len >= 5 && s0 !== s(1) && s(1) === s(2) && s(2) === s(3) && s(3) !== s(4)) {
    code = 'CYCLE-313';
    label = 'Cadence 3-1-3';
    templateLen = 5;
  }

  // Exact historical scan across all 500 draws for the detected template (relative to s0)
  let contWeight = 0;
  let revWeight = 0;
  let historicalMatches = 0;
  const digitHits = new Float64Array(10);

  if (len > templateLen + 1) {
    for (let t = 0; t + templateLen < len; t++) {
      let matchExact = true;
      let matchInverted = true;
      for (let k = 0; k < templateLen; k++) {
        const histVal = sizes[t + 1 + k];
        const curVal = sizes[k];
        if (histVal !== curVal) matchExact = false;
        if (histVal === curVal) matchInverted = false;
        if (!matchExact && !matchInverted) break;
      }
      if (matchExact || matchInverted) {
        historicalMatches++;
        const recency = t < 60 ? 1.75 : t < 180 ? 1.25 : 0.9;
        const baseW = (matchExact ? 1.35 : 0.85) * recency;
        const outcome = sizes[t];
        const anchor = sizes[t + 1];
        const isContinuation = outcome === anchor;
        if (isContinuation) contWeight += baseW;
        else revWeight += baseW;
        const mappedDigit = matchExact ? digits[t] : 9 - digits[t];
        digitHits[mappedDigit] += baseW;
      }
    }
  }

  const totalW = contWeight + revWeight;
  let continuationPct = totalW > 0 ? Math.round((contWeight / totalW) * 100) : 50;
  if (totalW === 0) {
    // Structural priors when a rare 6-step road hasn't repeated in the 500 window
    continuationPct =
      code === 'DRAGON'
        ? headStreak >= 5
          ? 38
          : 46
        : code === 'PING-PONG'
          ? 36
          : code === 'DOUBLE-JUMP'
            ? 42
            : 50;
  }
  continuationPct = clamp(continuationPct, 18, 82);
  const reversalPct = 100 - continuationPct;

  const bigShare = s0 === 1 ? continuationPct / 100 : reversalPct / 100;
  const diff = bigShare - 0.5;
  const suggestedSize: MatrixWinGoSize =
    diff > 0.01 ? 'BIG' : diff < -0.01 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const confidence = clamp(
    Math.round(54 + Math.abs(diff) * 84 + Math.min(8, historicalMatches * 0.25)),
    54,
    96
  );
  const predictedDigit = pickBestDigitInPool(digitHits, suggestedSize, poolRotate);

  return {
    pattern: {
      code,
      label,
      recentSequence,
      historicalMatches,
      continuationPct,
      reversalPct,
      suggestedSize,
      confidence,
      dominantLag,
      dominantLagCorr,
    },
    vote: {
      predictedSize: suggestedSize,
      bigShare,
      predictedDigit,
      confidence,
    },
  };
}

/**
 * Bayesian Beta-Binomial (Big/Small) + Dirichlet (0-9 digits) posterior engine
 * using exponentially decay-weighted evidence over all 500 draws.
 */
export function computeBayesianPosteriorVote(
  digits: Uint8Array,
  sizes: Uint8Array,
  neutralTieBit: number,
  poolRotate: number
): AuxEngineVoteResult {
  const len = digits.length;
  // Informative symmetric Beta(12, 12) prior prevents overreacting to tiny sample noise
  let alphaBig = 12;
  let betaSmall = 12;
  const dirichlet = new Float64Array(10).fill(2.5);

  // Two-tier exponential decay: captures recent drift while honoring full 500-draw baseline
  let decayFast = 1;
  for (let i = 0; i < len; i++) {
    const w = 0.22 + decayFast * 1.15;
    if (sizes[i] === 1) alphaBig += w;
    else betaSmall += w;
    dirichlet[digits[i]] += w;
    decayFast *= 0.968;
  }

  const posteriorBig = alphaBig / (alphaBig + betaSmall);
  // Subtle shrinkage back toward mean if recent drift overshoots equilibrium (> 0.62 or < 0.38)
  const effectiveBigShare =
    posteriorBig > 0.62 || posteriorBig < 0.38
      ? clamp(0.5 - (posteriorBig - 0.5) * 0.55, 0.22, 0.78)
      : clamp(posteriorBig, 0.22, 0.78);

  const diff = effectiveBigShare - 0.5;
  const predictedSize: MatrixWinGoSize =
    diff > 0.004 ? 'BIG' : diff < -0.004 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const confidence = clamp(Math.round(54 + Math.abs(diff) * 140), 54, 95);
  const predictedDigit = pickBestDigitInPool(dirichlet, predictedSize, poolRotate);

  return { predictedSize, bigShare: effectiveBigShare, predictedDigit, confidence };
}

/**
 * Chi-Square uniformity & Hot/Cold/Overdue pressure engine across 500 & 100 draws.
 */
export function computeChiSquarePressureVote(
  analysis: Last500Analysis,
  neutralTieBit: number,
  poolRotate: number
): AuxEngineVoteResult {
  const digitPressure = new Float64Array(10);
  const expected500 = Math.max(1, analysis.sampleSize) / 10;
  const win100 = Math.min(100, Math.max(1, analysis.sampleSize));
  const expected100 = win100 / 10;

  let bigScore = 0;
  let smallScore = 0;
  for (const st of analysis.digitStats) {
    // Combine long-run deficit (mean reversion) + bounded overdue gap + mild hot-hand stability
    const deficit500 = (expected500 - st.count500) / Math.sqrt(expected500);
    const deficit100 = (expected100 - st.count100) / Math.sqrt(expected100);
    const gapBoost = clamp(st.gap / 14, 0, 2.2);
    const score = Math.max(0.2, 5 + deficit500 * 0.85 + deficit100 * 1.15 + gapBoost * 0.9);
    digitPressure[st.digit] = score;
    if (st.digit >= 5) bigScore += score;
    else smallScore += score;
  }

  const total = Math.max(1, bigScore + smallScore);
  const bigShare = clamp(bigScore / total, 0.2, 0.8);
  const diff = bigShare - 0.5;
  const predictedSize: MatrixWinGoSize =
    diff > 0.005 ? 'BIG' : diff < -0.005 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const chiBoost = Math.min(10, analysis.chiSquareDigit * 0.65);
  const confidence = clamp(Math.round(53 + Math.abs(diff) * 115 + chiBoost), 54, 95);
  const predictedDigit = pickBestDigitInPool(digitPressure, predictedSize, poolRotate);

  return { predictedSize, bigShare, predictedDigit, confidence };
}

/**
 * Dual-Horizon EMA / RSI Momentum oscillator over recent 50 draws.
 */
export function computeWaveletMomentumVote(
  digits: Uint8Array,
  sizes: Uint8Array,
  neutralTieBit: number,
  poolRotate: number
): AuxEngineVoteResult {
  const len = digits.length;
  const calcEma = (horizon: number): number => {
    const n = Math.min(len, horizon * 3);
    if (n === 0) return 4.5;
    const alpha = 2 / (horizon + 1);
    let ema = digits[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      ema = digits[i] * alpha + ema * (1 - alpha);
    }
    return ema;
  };

  const emaFast = calcEma(5);
  const emaMed = calcEma(14);
  const emaSlow = calcEma(40);

  // RSI-14 on digit deltas (newest is index 0)
  const rsiN = Math.min(14, Math.max(0, len - 1));
  let gains = 0;
  let losses = 0;
  for (let i = 0; i < rsiN; i++) {
    const delta = digits[i] - digits[i + 1];
    if (delta > 0) gains += delta;
    else losses -= delta;
  }
  const rsi = gains + losses > 0 ? (gains / (gains + losses)) * 100 : 50;

  // Crossover momentum with overbought (>72) / oversold (<28) dampening
  let signal = (emaFast - emaMed) * 0.055 + (emaMed - emaSlow) * 0.03;
  if (rsi >= 72) signal -= (rsi - 70) * 0.008;
  else if (rsi <= 28) signal += (30 - rsi) * 0.008;

  // Recent 8-draw size acceleration
  const win8 = Math.min(8, len);
  let big8 = 0;
  for (let i = 0; i < win8; i++) big8 += sizes[i];
  const ratio8 = win8 > 0 ? big8 / win8 : 0.5;
  if (ratio8 >= 0.85) signal -= 0.08;
  else if (ratio8 <= 0.15) signal += 0.08;

  const bigShare = clamp(0.5 + signal, 0.2, 0.8);
  const diff = bigShare - 0.5;
  const predictedSize: MatrixWinGoSize =
    diff > 0.006 ? 'BIG' : diff < -0.006 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const confidence = clamp(Math.round(54 + Math.abs(diff) * 110), 54, 94);

  const targetVal = clamp(Math.round(emaFast + (predictedSize === 'BIG' ? 1.5 : -1.5)), 0, 9);
  const pool = predictedSize === 'BIG' ? BIG_POOL : SMALL_POOL;
  const scores = new Float64Array(10);
  for (const d of pool) {
    scores[d] = 10 - Math.abs(d - targetVal);
  }
  const predictedDigit = pickBestDigitInPool(scores, predictedSize, poolRotate);

  return { predictedSize, bigShare, predictedDigit, confidence };
}

/**
 * Full 10x10 digit Markov matrix, 2x2 Big/Small transition matrix,
 * 3x3 Color->Size matrix, Parity×Size cross-matrix, and 30-cell Bead Road.
 */
export function computeMatrixEngineData(
  digits: Uint8Array,
  sizes: Uint8Array,
  rankedDigits: RankedDigitEntry[],
  neutralTieBit: number,
  poolRotate: number
): {
  matrix: MatrixEngineData;
  parityColorVote: AuxEngineVoteResult;
} {
  const len = digits.length;
  const anchorDigit = len > 0 ? digits[0] : 0;
  const anchorSize: MatrixWinGoSize = anchorDigit >= 5 ? 'BIG' : 'SMALL';
  const anchorColor = colorOf(anchorDigit);
  const anchorParity = anchorDigit & 1;

  let bb = 0;
  let bs = 0;
  let sb = 0;
  let ss = 0;

  // Color index: 0=GREEN, 1=RED, 2=VIOLET
  const colorNextBig = new Float64Array(3);
  const colorNextTotal = new Float64Array(3);
  const parityNextBig = new Float64Array(2);
  const parityNextTotal = new Float64Array(2);
  const crossDigitScores = new Float64Array(10);
  let crossBig = 0;
  let crossSmall = 0;

  const flat10x10 = new Array<number>(100).fill(0);

  // Transition is prev = t+1 -> next = t (since index 0 is newest)
  for (let t = 0; t + 1 < len; t++) {
    const prevD = digits[t + 1];
    const nextD = digits[t];
    const prevS = sizes[t + 1];
    const nextS = sizes[t];

    flat10x10[prevD * 10 + nextD]++;

    if (prevS === 1 && nextS === 1) bb++;
    else if (prevS === 1 && nextS === 0) bs++;
    else if (prevS === 0 && nextS === 1) sb++;
    else ss++;

    const cIdx = prevD === 0 || prevD === 5 ? 2 : prevD % 2 === 1 ? 0 : 1;
    colorNextTotal[cIdx]++;
    if (nextS === 1) colorNextBig[cIdx]++;

    const pIdx = prevD & 1;
    parityNextTotal[pIdx]++;
    if (nextS === 1) parityNextBig[pIdx]++;

    const prevColor = colorOf(prevD);
    if (prevColor === anchorColor || pIdx === anchorParity) {
      const recency = t < 80 ? 1.65 : t < 220 ? 1.2 : 0.9;
      const w = (prevColor === anchorColor && pIdx === anchorParity ? 1.6 : 0.7) * recency;
      if (nextS === 1) crossBig += w;
      else crossSmall += w;
      crossDigitScores[nextD] += w;
    }
  }

  const afterBigTotal = Math.max(1, bb + bs);
  const afterSmallTotal = Math.max(1, sb + ss);
  const pBigAfterBig = Math.round((bb / afterBigTotal) * 100);
  const pBigAfterSmall = Math.round((sb / afterSmallTotal) * 100);

  const colorLabels: readonly MatrixWinGoColor[] = ['GREEN', 'RED', 'VIOLET'];
  const colorTransition: ColorTransitionRow[] = colorLabels.map((color, idx) => {
    const total = colorNextTotal[idx];
    const nextBigPct = total > 0 ? Math.round((colorNextBig[idx] / total) * 100) : 50;
    return {
      color,
      total,
      nextBigPct,
      nextSmallPct: 100 - nextBigPct,
    };
  });

  const afterOdd =
    parityNextTotal[1] > 0 ? Math.round((parityNextBig[1] / parityNextTotal[1]) * 100) : 50;
  const afterEven =
    parityNextTotal[0] > 0 ? Math.round((parityNextBig[0] / parityNextTotal[0]) * 100) : 50;

  // Row probability percentages for the current anchor digit
  const rowOffset = anchorDigit * 10;
  let rowSum = 0;
  for (let c = 0; c < 10; c++) rowSum += flat10x10[rowOffset + c];
  const anchorDigitRowPct = Array.from({ length: 10 }, (_, c) =>
    rowSum > 0 ? Math.round((flat10x10[rowOffset + c] / rowSum) * 100) : 10
  );

  // Last 30 draws (newest first) for Bead Road display
  const beadLen = Math.min(30, len);
  const beadRoad: BeadRoadCell[] = new Array<BeadRoadCell>(beadLen);
  for (let i = 0; i < beadLen; i++) {
    const d = digits[i];
    beadRoad[i] = { number: d, size: sizeOf(d), color: colorOf(d) };
  }

  const crossTotal = Math.max(1, crossBig + crossSmall);
  const crossBigShare = clamp(crossBig / crossTotal, 0.2, 0.8);
  const crossDiff = crossBigShare - 0.5;
  const parityColorSize: MatrixWinGoSize =
    crossDiff > 0.005 ? 'BIG' : crossDiff < -0.005 ? 'SMALL' : neutralTieBit === 1 ? 'BIG' : 'SMALL';
  const parityColorConf = clamp(Math.round(54 + Math.abs(crossDiff) * 108), 54, 95);
  const parityColorDigit = pickBestDigitInPool(crossDigitScores, parityColorSize, poolRotate);

  return {
    matrix: {
      anchorDigit,
      anchorSize,
      sizeTransition: {
        bb,
        bs,
        sb,
        ss,
        pBigAfterBig,
        pSmallAfterBig: 100 - pBigAfterBig,
        pBigAfterSmall,
        pSmallAfterSmall: 100 - pBigAfterSmall,
      },
      colorTransition,
      parityBigPct: {
        afterOdd,
        afterEven,
      },
      digitTransition10x10: flat10x10,
      anchorDigitRowPct,
      topRankedDigits: rankedDigits,
      beadRoad,
    },
    parityColorVote: {
      predictedSize: parityColorSize,
      bigShare: crossBigShare,
      predictedDigit: parityColorDigit,
      confidence: parityColorConf,
    },
  };
}
