import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, Grid3X3, BarChart3, Lock } from 'lucide-react';
import type { WinGoPredictionResult } from '../utils/wingoEngine';

interface WinGoMatrixDrawerProps {
  prediction: WinGoPredictionResult;
  numberUnlocked: boolean;
}

type MatrixTab = 'engines' | 'last500' | 'matrix';

export const WinGoMatrixDrawer: React.FC<WinGoMatrixDrawerProps> = ({
  prediction,
  numberUnlocked,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<MatrixTab>('engines');

  const votes = prediction.systemVotes ?? [];
  const totalSys = prediction.totalSystems ?? votes.length;
  const agreedSys = prediction.systemAgreementCount ?? 0;
  const modal = prediction.matrixModal;
  const adv = prediction.advancedPattern;
  const stats = prediction.analysis500;
  const mat = prediction.matrixEngine;

  if (!modal) return null;

  // Compute max count in 10x10 transition matrix for intensity scaling
  let maxCell = 1;
  if (mat) {
    for (let i = 0; i < mat.digitTransition10x10.length; i++) {
      if (mat.digitTransition10x10[i] > maxCell) maxCell = mat.digitTransition10x10[i];
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        data-testid="hud-matrix-modal-row"
        aria-expanded={expanded}
        aria-controls="wingo-matrix-console"
        onClick={() => setExpanded((prev) => !prev)}
        className="font-mono-tabular flex w-full items-center justify-between gap-1.5 rounded-md border border-sky-400/35 bg-[#030b20]/90 px-2 py-1 text-[8px] font-bold tracking-wider text-sky-200 transition hover:border-sky-300/70 hover:bg-[#071538]/95"
      >
        <span className="min-w-0 truncate text-amber-200/95">
          {adv && adv.code !== 'MIXED-FLOW' ? adv.code : modal.regimeLabel}
        </span>
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-sky-300">
          <span>
            {agreedSys}/{totalSys} SYS · {modal.convergencePct}%
          </span>
          {expanded ? (
            <ChevronUp className="h-3 w-3 text-amber-200" />
          ) : (
            <ChevronDown className="h-3 w-3 text-sky-300" />
          )}
        </span>
      </button>

      {expanded && (
        <div
          id="wingo-matrix-console"
          data-testid="wingo-matrix-console"
          className="mt-1.5 w-full overflow-hidden rounded-lg border border-sky-400/35 bg-[#02081a]/95 p-1.5 text-white shadow-[inset_0_0_18px_rgba(56,189,248,0.1)]"
        >
          {/* Compact Interactive Tab Bar */}
          <div
            role="tablist"
            aria-label="WinGo 1m analysis tabs"
            className="mb-1.5 grid grid-cols-3 gap-1 rounded-md bg-[#040e29] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'engines'}
              data-testid="matrix-tab-engines"
              onClick={() => setActiveTab('engines')}
              className={`font-mono-tabular flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[7.5px] font-extrabold tracking-wider whitespace-nowrap transition ${
                activeTab === 'engines'
                  ? 'bg-sky-500/25 text-amber-200 ring-1 ring-sky-300/60'
                  : 'text-sky-200/70 hover:text-white'
              }`}
            >
              <Cpu className="h-2.5 w-2.5 shrink-0" />
              <span>{totalSys} SYS</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'last500'}
              data-testid="matrix-tab-500"
              onClick={() => setActiveTab('last500')}
              className={`font-mono-tabular flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[7.5px] font-extrabold tracking-wider whitespace-nowrap transition ${
                activeTab === 'last500'
                  ? 'bg-sky-500/25 text-amber-200 ring-1 ring-sky-300/60'
                  : 'text-sky-200/70 hover:text-white'
              }`}
            >
              <BarChart3 className="h-2.5 w-2.5 shrink-0" />
              <span>LAST {prediction.analyzedDrawCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'matrix'}
              data-testid="matrix-tab-grid"
              onClick={() => setActiveTab('matrix')}
              className={`font-mono-tabular flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[7.5px] font-extrabold tracking-wider whitespace-nowrap transition ${
                activeTab === 'matrix'
                  ? 'bg-sky-500/25 text-amber-200 ring-1 ring-sky-300/60'
                  : 'text-sky-200/70 hover:text-white'
              }`}
            >
              <Grid3X3 className="h-2.5 w-2.5 shrink-0" />
              <span>MATRIX</span>
            </button>
          </div>

          <div className="max-h-[192px] overflow-y-auto pr-0.5 [scrollbar-width:thin]">
            {/* TAB 1: 12 QUANTITATIVE ENGINES & PATTERN MATCH */}
            {activeTab === 'engines' && (
              <div className="flex flex-col gap-1.5">
                {/* Big / Small Probability Split */}
                <div className="font-mono-tabular text-[7.5px]">
                  <div className="mb-0.5 flex items-center justify-between font-bold">
                    <span className="text-amber-200">BIG {prediction.bigProbabilityPct}%</span>
                    <span className="text-sky-200/75">
                      {prediction.totalPatternsEvaluated} PAT · {prediction.familyAgreementCount}/{prediction.totalFamilies} FAM
                    </span>
                    <span className="text-sky-300">SMALL {prediction.smallProbabilityPct}%</span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] duration-300"
                      style={{ width: `${prediction.bigProbabilityPct}%` }}
                    />
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-blue-400 transition-[width] duration-300"
                      style={{ width: `${prediction.smallProbabilityPct}%` }}
                    />
                  </div>
                </div>

                {/* Engine Vote List */}
                <div className="divide-y divide-sky-400/15 rounded border border-sky-400/20 bg-[#040d26]/85">
                  {votes.map((v) => {
                    const isAgreed = v.predictedSize === prediction.predictedSize;
                    return (
                      <div
                        key={v.id}
                        className="font-mono-tabular flex items-center justify-between gap-1 px-1.5 py-1 text-[7.5px]"
                      >
                        <span className="min-w-0 truncate text-sky-100/90">{v.label}</span>
                        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                          <span
                            className={`font-extrabold ${
                              v.predictedSize === 'BIG' ? 'text-amber-200' : 'text-sky-300'
                            } ${isAgreed ? 'opacity-100' : 'opacity-55'}`}
                          >
                            {v.predictedSize}
                          </span>
                          {numberUnlocked && v.predictedDigit >= 0 ? (
                            <span className="w-3 text-center font-extrabold text-white">
                              {v.predictedDigit}
                            </span>
                          ) : (
                            <Lock className="h-2.5 w-2.5 text-amber-300/60" aria-hidden="true" />
                          )}
                          <span className="w-6 text-right text-sky-200/80">{v.confidence}%</span>
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Top Verified Pattern Match & Timing */}
                <div className="font-mono-tabular flex items-center justify-between text-[7px] text-sky-200/80">
                  <span className="truncate">
                    TOP {prediction.matchedPattern.code} · {prediction.matchedPattern.verifiedHitRate}%
                  </span>
                  <span className="shrink-0 text-emerald-300/90">
                    {prediction.calcDurationMs.toFixed(1)}ms · H={modal.entropyIndex}
                  </span>
                </div>
              </div>
            )}

            {/* TAB 2: LAST 500 RESULTS ANALYSIS */}
            {activeTab === 'last500' && stats && (
              <div className="flex flex-col gap-1.5 font-mono-tabular text-[7.5px]">
                {/* Multi-window Ratios */}
                <div className="grid grid-cols-5 gap-1 text-center">
                  {stats.windows.map((w) => (
                    <div
                      key={w.window}
                      className="rounded border border-sky-400/20 bg-[#05102d] px-0.5 py-1"
                    >
                      <div className="text-[6.5px] font-bold text-sky-300/80">L{w.window}</div>
                      <div className="text-[8px] font-extrabold text-amber-200">{w.bigPct}%</div>
                      <div className="text-[6.5px] text-sky-200/70">
                        z{w.zScore >= 0 ? '+' : ''}{w.zScore.toFixed(1)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* 0-9 Frequency Bar Grid across 500 draws */}
                <div className="rounded border border-sky-400/20 bg-[#040d26]/90 p-1.5">
                  <div className="mb-1 flex items-center justify-between text-[6.5px] text-sky-200/80">
                    <span>0–9 FREQ ({stats.sampleSize})</span>
                    <span>χ²={stats.chiSquareDigit.toFixed(1)}</span>
                  </div>
                  <div className="grid grid-cols-10 items-end gap-0.5 pt-1">
                    {stats.digitStats.map((ds) => {
                      const barH = Math.max(14, Math.min(100, Math.round(ds.pct500 * 6.8)));
                      const barColor =
                        ds.status === 'HOT'
                          ? 'bg-amber-300'
                          : ds.status === 'OVERDUE'
                            ? 'bg-emerald-300'
                            : ds.status === 'COLD'
                              ? 'bg-blue-400/70'
                              : 'bg-sky-400/80';
                      return (
                        <div key={ds.digit} className="flex flex-col items-center gap-0.5">
                          <div className="flex h-9 w-full items-end justify-center rounded-sm bg-slate-950/70">
                            <div
                              className={`w-full rounded-t-sm ${barColor}`}
                              style={{ height: `${barH}%` }}
                              title={`Digit ${ds.digit}: ${ds.count500} (${ds.pct500}%), gap ${ds.gap}`}
                            />
                          </div>
                          <span className="text-[7px] font-extrabold text-white">{ds.digit}</span>
                          <span className="text-[6px] text-sky-200/65">{ds.count500}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Hot / Cold / Overdue Summary */}
                <div className="flex items-center justify-between border-t border-sky-400/15 pt-1 text-[7px]">
                  <span className="text-amber-200">HOT {stats.hotDigits.join('·')}</span>
                  <span className="text-sky-300/45" aria-hidden="true">/</span>
                  <span className="text-sky-300">COLD {stats.coldDigits.join('·')}</span>
                  <span className="text-sky-300/45" aria-hidden="true">/</span>
                  <span className="text-emerald-300">DUE {stats.overdueDigits.join('·')}</span>
                </div>

                {/* Color, Parity & Max Streaks */}
                <div className="flex items-center justify-between text-[6.8px] text-sky-200/80">
                  <span>
                    G:{stats.greenCount} · R:{stats.redCount} · V:{stats.violetCount}
                  </span>
                  <span>
                    MAX B×{stats.maxBigStreak} · S×{stats.maxSmallStreak}
                  </span>
                </div>
              </div>
            )}

            {/* TAB 3: MARKOV & 10x10 MATRIX ENGINE + ROAD PATTERN */}
            {activeTab === 'matrix' && mat && (
              <div className="flex flex-col gap-1.5 font-mono-tabular text-[7.5px]">
                {/* Advanced Road Pattern Detector */}
                {adv && (
                  <div className="rounded border border-sky-400/20 bg-[#05102d] px-1.5 py-1">
                    <div className="flex items-center justify-between text-[7px] font-bold">
                      <span className="text-amber-200">{adv.label}</span>
                      <span className="text-sky-300">
                        {adv.historicalMatches} HITS · LAG-{adv.dominantLag}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[6.8px] text-sky-100/85">
                      <span className="tracking-widest">{adv.recentSequence}</span>
                      <span>
                        CONT {adv.continuationPct}% · REV {adv.reversalPct}%
                      </span>
                    </div>
                  </div>
                )}

                {/* 2x2 Big/Small Markov Transition Matrix */}
                <div className="grid grid-cols-2 gap-1 text-center text-[7px]">
                  <div className="rounded border border-sky-400/20 bg-[#040d26] p-1">
                    <div className="text-[6.5px] text-amber-200/90">AFTER BIG</div>
                    <div className="mt-0.5 font-bold text-white">
                      B {mat.sizeTransition.pBigAfterBig}% · S {mat.sizeTransition.pSmallAfterBig}%
                    </div>
                  </div>
                  <div className="rounded border border-sky-400/20 bg-[#040d26] p-1">
                    <div className="text-[6.5px] text-sky-300/90">AFTER SMALL</div>
                    <div className="mt-0.5 font-bold text-white">
                      B {mat.sizeTransition.pBigAfterSmall}% · S {mat.sizeTransition.pSmallAfterSmall}%
                    </div>
                  </div>
                </div>

                {/* 10x10 Digit Transition Heatmap (Anchor Row Highlighted) */}
                <div className="rounded border border-sky-400/20 bg-[#040d26] p-1">
                  <div className="mb-0.5 flex items-center justify-between text-[6.5px] text-sky-200/80">
                    <span>10×10 MARKOV MATRIX</span>
                    <span className="text-amber-200">ROW {mat.anchorDigit} ACTIVE</span>
                  </div>
                  <div className="grid grid-cols-11 gap-[1px] text-center text-[5.8px]">
                    <span className="text-sky-300/60">→</span>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (
                      <span key={`h-${c}`} className="font-bold text-sky-300/80">
                        {c}
                      </span>
                    ))}
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((r) => {
                      const isAnchor = r === mat.anchorDigit;
                      return (
                        <React.Fragment key={`r-${r}`}>
                          <span
                            className={`font-bold ${
                              isAnchor ? 'text-amber-200' : 'text-sky-300/70'
                            }`}
                          >
                            {r}
                          </span>
                          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => {
                            const val = mat.digitTransition10x10[r * 10 + c] ?? 0;
                            const intensity = val / maxCell;
                            const bgStyle = isAnchor
                              ? `rgba(251, 191, 36, ${Math.max(0.14, intensity * 0.85).toFixed(2)})`
                              : `rgba(56, 189, 248, ${Math.max(0.05, intensity * 0.62).toFixed(2)})`;
                            return (
                              <span
                                key={`c-${r}-${c}`}
                                style={{ backgroundColor: bgStyle }}
                                className={`rounded-[1px] py-[1px] leading-none ${
                                  isAnchor ? 'font-bold text-white' : 'text-sky-100/80'
                                }`}
                                title={`${r} → ${c}: ${val}×`}
                              >
                                {val}
                              </span>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* Compact 30-Draw Bead Road */}
                <div className="rounded border border-sky-400/20 bg-[#040d26] p-1">
                  <div className="mb-0.5 text-[6.5px] text-sky-200/80">BEAD ROAD · LAST 30</div>
                  <div className="grid grid-cols-10 gap-0.5">
                    {mat.beadRoad.map((cell, idx) => (
                      <span
                        key={idx}
                        className={`flex h-3.5 items-center justify-center rounded-sm text-[6.5px] font-extrabold ${
                          cell.color === 'VIOLET'
                            ? 'bg-violet-500/45 text-violet-100'
                            : cell.color === 'GREEN'
                              ? 'bg-emerald-500/40 text-emerald-100'
                              : 'bg-rose-500/40 text-rose-100'
                        } ${idx === 0 ? 'ring-1 ring-amber-200' : ''}`}
                        title={`#${idx + 1}: ${cell.number} (${cell.size})`}
                      >
                        {cell.number}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
