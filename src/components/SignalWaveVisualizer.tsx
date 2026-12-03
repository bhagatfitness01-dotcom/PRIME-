import React from 'react';
import type { VerifiedHistoryEntry, WaveHarmonic, WinGoInterval } from '../utils/wingoEngine';

interface SignalWaveVisualizerProps {
  interval: WinGoInterval;
  countdown: number;
  signalStrength: number;
  harmonics: WaveHarmonic[];
  recentVerifiedDraws?: VerifiedHistoryEntry[];
}

const WAVE_BAR_COUNT = 22;

export const SignalWaveVisualizer: React.FC<SignalWaveVisualizerProps> = ({
  interval,
  countdown,
  signalStrength,
  harmonics,
  recentVerifiedDraws,
}) => {
  const h0 = harmonics[0] ?? { amplitude: 12, frequency: 0.032, speed: 2.6, phase: 0, opacity: 0.95 };
  const h1 = harmonics[1] ?? { amplitude: 8, frequency: 0.052, speed: 3.4, phase: 1.4, opacity: 0.65 };

  // Sync ribbon & equalizer velocity to WinGo 30s/1m/3m/5m interval tempo + countdown urgency
  const isUrgent = countdown > 0 && countdown <= 5;
  const intervalFactor =
    interval === '30s' ? 0.86 : interval === '1m' ? 1.05 : interval === '3m' ? 1.22 : 1.38;
  const speedA = Math.max(1.3, (4.4 - h0.speed * 0.45) * intervalFactor * (isUrgent ? 0.78 : 1)).toFixed(2);
  const speedB = Math.max(1.8, (5.8 - h1.speed * 0.42) * intervalFactor).toFixed(2);
  const barSpeed = Math.max(0.75, 1.55 * intervalFactor - (signalStrength - 70) * 0.012).toFixed(2);
  const fillPercent = Math.min(92, Math.max(42, Math.round(signalStrength * 0.86)));

  const strokePrimary = '#38bdf8';
  const fillPrimary = 'rgba(37, 99, 235, 0.34)';
  const accentGlow = 'text-amber-200';
  const barGradient =
    'from-blue-950/90 via-blue-500 to-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.5)]';

  return (
    <div
      data-testid="live-wingo-wave"
      data-wave-interval={interval}
      style={
        {
          '--wave-speed-a': `${speedA}s`,
          '--wave-speed-b': `${speedB}s`,
          '--bar-speed': `${barSpeed}s`,
        } as React.CSSProperties
      }
      className="dragon-glass-card relative w-full overflow-hidden rounded-xl border border-sky-400/45 bg-gradient-to-b from-[#0a1b42]/95 via-[#050f28]/95 to-[#020614]/98 px-2.5 py-2"
    >
      {/* Pure-CSS GPU-Composited Dual Sine Wave Ribbons synced to WinGo 30s–5m harmonics */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden"
        style={{ height: `${fillPercent}%` }}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 400 48"
          preserveAspectRatio="none"
          className="css-wave-ribbon-a absolute bottom-0 left-0 h-full w-[200%]"
        >
          <path
            d="M0,26 C33,10 66,42 100,26 C133,10 166,42 200,26 C233,10 266,42 300,26 C333,10 366,42 400,26 L400,48 L0,48 Z"
            fill={fillPrimary}
          />
          <path
            d="M0,26 C33,10 66,42 100,26 C133,10 166,42 200,26 C233,10 266,42 300,26 C333,10 366,42 400,26"
            fill="none"
            stroke={strokePrimary}
            strokeWidth="1.6"
            strokeOpacity="0.88"
          />
        </svg>

        <svg
          viewBox="0 0 400 48"
          preserveAspectRatio="none"
          className="css-wave-ribbon-b absolute bottom-0 left-0 h-[84%] w-[200%] opacity-75"
        >
          <path
            d="M0,28 C25,40 50,14 75,28 C100,40 125,14 150,28 C175,40 200,14 225,28 C250,40 275,14 300,28 C325,40 350,14 375,28 C388,35 394,31 400,28 L400,48 L0,48 Z"
            fill="rgba(29, 78, 216, 0.36)"
          />
          <path
            d="M0,28 C25,40 50,14 75,28 C100,40 125,14 150,28 C175,40 200,14 225,28 C250,40 275,14 300,28 C325,40 350,14 375,28 C388,35 394,31 400,28"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="1.15"
            strokeOpacity="0.58"
          />
        </svg>
      </div>

      {/* Header Row */}
      <div className="relative z-10 mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider">
        <span className="flex items-center gap-1.5 text-sky-100/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isUrgent ? 'animate-ping bg-amber-300' : 'animate-pulse bg-sky-300'
            }`}
          />
          <span>Live AI Signal</span>
          <span className="text-sky-300/45" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-[9px] font-bold text-amber-200/95">
            {interval.toUpperCase()}
          </span>
        </span>
        <span
          className={`font-mono-tabular font-bold drop-shadow-[0_0_8px_rgba(56,189,248,0.65)] ${accentGlow}`}
        >
          {signalStrength}%
        </span>
      </div>

      {/* Data-Synced CSS Harmonic Spectrum Bars */}
      <div
        className="relative z-10 flex h-6 w-full items-end justify-between gap-[2.5px]"
        aria-hidden="true"
      >
        {Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => {
          const norm = idx / (WAVE_BAR_COUNT - 1);
          const centerEnv = 1 - Math.abs(norm - 0.5) * 0.72;
          const harmonicMod =
            0.74 + 0.26 * Math.sin(idx * (h0.frequency * 18) + h0.phase);
          const recentEntry = recentVerifiedDraws?.[idx % (recentVerifiedDraws?.length || 1)];
          const matchBoost = recentEntry ? (recentEntry.patternMatch ? 1.08 : 0.84) : 1;
          const heightPct = Math.min(
            100,
            Math.max(24, Math.round(centerEnv * harmonicMod * matchBoost * signalStrength))
          );

          return (
            <span
              key={idx}
              className={`css-wave-bar flex-1 rounded-t-full bg-gradient-to-t ${barGradient}`}
              style={{
                height: `${heightPct}%`,
                animationDelay: `${(idx * (interval === '30s' ? 0.06 : 0.085)).toFixed(2)}s`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
