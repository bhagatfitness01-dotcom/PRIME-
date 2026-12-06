export interface PeacefulChimeNote {
  frequencyHz: number;
  delaySeconds: number;
  durationSeconds: number;
  peakGain: number;
  type: OscillatorType;
}

export interface PeacefulAmbientLayer {
  frequencyHz: number;
  gain: number;
  type: OscillatorType;
  detuneCents?: number;
}

export const PEACEFUL_SIGNAL_NOTES: readonly PeacefulChimeNote[] = [
  { frequencyHz: 261.63, delaySeconds: 0.0, durationSeconds: 1.2, peakGain: 0.025, type: 'sine' },
  { frequencyHz: 523.25, delaySeconds: 0.0, durationSeconds: 0.95, peakGain: 0.048, type: 'sine' },
  { frequencyHz: 659.25, delaySeconds: 0.09, durationSeconds: 0.95, peakGain: 0.042, type: 'sine' },
  { frequencyHz: 783.99, delaySeconds: 0.18, durationSeconds: 1.05, peakGain: 0.036, type: 'triangle' },
  { frequencyHz: 1046.5, delaySeconds: 0.27, durationSeconds: 1.15, peakGain: 0.024, type: 'sine' },
];

export const PEACEFUL_UNLOCK_NOTES: readonly PeacefulChimeNote[] = [
  { frequencyHz: 440.0, delaySeconds: 0.0, durationSeconds: 0.85, peakGain: 0.035, type: 'sine' },
  { frequencyHz: 659.25, delaySeconds: 0.11, durationSeconds: 1.0, peakGain: 0.032, type: 'sine' },
];

export const PEACEFUL_WIN_CELEBRATION_NOTES: readonly PeacefulChimeNote[] = [
  { frequencyHz: 110.0, delaySeconds: 0.0, durationSeconds: 0.12, peakGain: 0.05, type: 'triangle' },
  { frequencyHz: 523.25, delaySeconds: 0.02, durationSeconds: 0.65, peakGain: 0.048, type: 'sine' },
  { frequencyHz: 659.25, delaySeconds: 0.09, durationSeconds: 0.72, peakGain: 0.044, type: 'sine' },
  { frequencyHz: 783.99, delaySeconds: 0.16, durationSeconds: 0.85, peakGain: 0.042, type: 'triangle' },
  { frequencyHz: 987.77, delaySeconds: 0.23, durationSeconds: 0.95, peakGain: 0.036, type: 'sine' },
  { frequencyHz: 1046.5, delaySeconds: 0.3, durationSeconds: 1.1, peakGain: 0.045, type: 'sine' },
];

export const PEACEFUL_AMBIENT_LAYERS: readonly PeacefulAmbientLayer[] = [
  { frequencyHz: 130.81, gain: 0.013, type: 'sine', detuneCents: -3 },
  { frequencyHz: 196.0, gain: 0.011, type: 'sine', detuneCents: 2 },
  { frequencyHz: 293.66, gain: 0.008, type: 'sine', detuneCents: -2 },
  { frequencyHz: 329.63, gain: 0.007, type: 'sine', detuneCents: 3 },
];

let sharedAudioCtx: AudioContext | null = null;
let ambienceStarted = false;
let lastChimeTimestampMs = 0;

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    ambienceStarted = false;
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function isPeacefulAmbienceActive(): boolean {
  return Boolean(sharedAudioCtx && sharedAudioCtx.state === 'running' && ambienceStarted);
}

function buildAmbienceNodes(ctx: AudioContext): boolean {
  if (ambienceStarted || ctx.state !== 'running') return ambienceStarted;

  try {
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, ctx.currentTime);
    filter.Q.setValueAtTime(0.6, ctx.currentTime);

    const now = ctx.currentTime;
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.9, now + 1.8);

    // Subtle slow breathing modulation for continuous calming sound
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.08, now);
    lfoGain.gain.setValueAtTime(0.16, now);
    lfo.connect(lfoGain);
    lfoGain.connect(masterGain.gain);
    lfo.start(now);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    for (const layer of PEACEFUL_AMBIENT_LAYERS) {
      const osc = ctx.createOscillator();
      const layerGain = ctx.createGain();
      osc.type = layer.type;
      osc.frequency.setValueAtTime(layer.frequencyHz, now);
      if (typeof layer.detuneCents === 'number') {
        osc.detune.setValueAtTime(layer.detuneCents, now);
      }
      layerGain.gain.setValueAtTime(layer.gain, now);
      osc.connect(layerGain);
      layerGain.connect(filter);
      osc.start(now);
    }

    ambienceStarted = true;
    return true;
  } catch {
    ambienceStarted = false;
    return false;
  }
}

export function startPeacefulAmbience(): boolean {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'running') {
    return buildAmbienceNodes(ctx);
  }

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        buildAmbienceNodes(ctx);
      })
      .catch(() => {});
  }
  return ambienceStarted;
}

export function primePeacefulAudio(): void {
  startPeacefulAmbience();
}

function scheduleNotes(ctx: AudioContext, notes: readonly PeacefulChimeNote[]): boolean {
  try {
    const startAt = ctx.currentTime + 0.015;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const noteStart = startAt + note.delaySeconds;
      const attackEnd = noteStart + 0.03;
      const noteEnd = noteStart + note.durationSeconds;

      osc.type = note.type;
      osc.frequency.setValueAtTime(note.frequencyHz, noteStart);

      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.linearRampToValueAtTime(note.peakGain, attackEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(noteStart);
      osc.stop(noteEnd + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export function playPeacefulNotes(notes: readonly PeacefulChimeNote[]): boolean {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'running') {
    buildAmbienceNodes(ctx);
    return scheduleNotes(ctx, notes);
  }

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        buildAmbienceNodes(ctx);
        scheduleNotes(ctx, notes);
      })
      .catch(() => {});
  }
  return false;
}

export function playPeacefulSignalChime(): boolean {
  const now = Date.now();
  if (now - lastChimeTimestampMs < 180) return false;
  lastChimeTimestampMs = now;
  return playPeacefulNotes(PEACEFUL_SIGNAL_NOTES);
}

export function playPeacefulUnlockChime(): boolean {
  return playPeacefulNotes(PEACEFUL_UNLOCK_NOTES);
}

let lastWinCelebrationMs = 0;

export function playWinCelebrationSound(): boolean {
  const now = Date.now();
  if (now - lastWinCelebrationMs < 600) return false;
  lastWinCelebrationMs = now;
  return playPeacefulNotes(PEACEFUL_WIN_CELEBRATION_NOTES);
}

export type HapticFeedbackKind = 'prediction' | 'countdown';

export interface HapticPulseSpec {
  frequencyHz: number;
  endFrequencyHz: number;
  delaySeconds: number;
  durationSeconds: number;
  peakGain: number;
  type: OscillatorType;
}

export const HAPTIC_PULSE_SPECS: Record<HapticFeedbackKind, readonly HapticPulseSpec[]> = {
  prediction: [
    {
      frequencyHz: 72,
      endFrequencyHz: 46,
      delaySeconds: 0.0,
      durationSeconds: 0.085,
      peakGain: 0.065,
      type: 'sine',
    },
    {
      frequencyHz: 88,
      endFrequencyHz: 54,
      delaySeconds: 0.068,
      durationSeconds: 0.072,
      peakGain: 0.048,
      type: 'triangle',
    },
  ],
  countdown: [
    {
      frequencyHz: 58,
      endFrequencyHz: 42,
      delaySeconds: 0.0,
      durationSeconds: 0.065,
      peakGain: 0.055,
      type: 'sine',
    },
  ],
};

let lastPredictionHapticMs = 0;
let lastCountdownHapticMs = 0;

function scheduleHapticPulses(ctx: AudioContext, pulses: readonly HapticPulseSpec[]): boolean {
  try {
    const startAt = ctx.currentTime + 0.008;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(155, startAt);
    lowpass.Q.setValueAtTime(0.7, startAt);
    lowpass.connect(ctx.destination);

    for (const pulse of pulses) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const pStart = startAt + pulse.delaySeconds;
      const pAttack = pStart + 0.012;
      const pEnd = pStart + pulse.durationSeconds;

      osc.type = pulse.type;
      osc.frequency.setValueAtTime(pulse.frequencyHz, pStart);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, pulse.endFrequencyHz), pEnd);

      gain.gain.setValueAtTime(0.0001, pStart);
      gain.gain.linearRampToValueAtTime(pulse.peakGain, pAttack);
      gain.gain.exponentialRampToValueAtTime(0.0001, pEnd);

      osc.connect(gain);
      gain.connect(lowpass);

      osc.start(pStart);
      osc.stop(pEnd + 0.015);
    }
    return true;
  } catch {
    return false;
  }
}

export function playHapticFeedback(kind: HapticFeedbackKind): boolean {
  const now = Date.now();
  if (kind === 'prediction') {
    if (now - lastPredictionHapticMs < 150) return false;
    lastPredictionHapticMs = now;
  } else {
    if (now - lastCountdownHapticMs < 350) return false;
    lastCountdownHapticMs = now;
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const pulses = HAPTIC_PULSE_SPECS[kind];
  if (ctx.state === 'running') {
    return scheduleHapticPulses(ctx, pulses);
  }

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        scheduleHapticPulses(ctx, pulses);
      })
      .catch(() => {});
  }
  return false;
}

