import type { HudStage } from './hudState';
import type { WinGoInterval, WinGoPredictionResult } from './wingoEngine';

export const SPEAKER_PREF_STORAGE_KEY = 'prime_speaker_enabled_v1';

export interface BilingualMessage {
  english: string;
  hindi: string;
}

export interface VoiceLike {
  name: string;
  lang: string;
  default?: boolean;
}

const MALE_VOICE_RE =
  /\b(male|man|boy|david|mark|george|daniel|rishi|prabhat|madhur|hemant|ravi|alex|fred|aaron|arthur|oliver|ryan|guy|christopher|eric|andrew|brian|steffan|roger|tony|jason)\b/i;

const FEMALE_VOICE_RE =
  /\b(female|woman|girl|swara|heera|neerja|lekha|veena|kalpana|raveena|aditi|priya|kiran|aria|jenny|zira|samantha|victoria|karen|tessa|moira|fiona|sara|sonia|natasha|clara)\b/i;

export function pickSingleWomanVoice<T extends VoiceLike>(voices: readonly T[]): T | null {
  if (!voices || voices.length === 0) return null;

  const nonMale = voices.filter((v) => !MALE_VOICE_RE.test(v.name || ''));
  const pool = nonMale.length > 0 ? nonMale : [...voices];

  const scoreVoice = (v: T): number => {
    const name = (v.name || '').toLowerCase();
    const lang = (v.lang || '').toLowerCase();
    let score = 0;

    if (FEMALE_VOICE_RE.test(name) || name.includes('google हिन्दी')) score += 100;
    if (name.includes('google') && !MALE_VOICE_RE.test(name)) score += 25;
    if (name.includes('natural')) score += 15;
    if (lang === 'hi-in' || lang.startsWith('hi')) score += 40;
    else if (lang === 'en-in') score += 32;
    else if (lang.startsWith('en')) score += 20;

    if (MALE_VOICE_RE.test(name)) score -= 200;
    return score;
  };

  let best: T | null = null;
  let bestScore = -Infinity;
  for (const v of pool) {
    const s = scoreVoice(v);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return best;
}

export function buildSingleWomanSpeechText(
  message: BilingualMessage,
  selectedVoiceLang?: string | null
): string {
  const lang = (selectedVoiceLang || '').toLowerCase();
  const isSplash = message.english.toLowerCase().includes('welcome to az x core ai');

  if (lang.startsWith('hi')) {
    return isSplash ? `${message.english} ${message.hindi}` : message.hindi;
  }

  if (isSplash) {
    return `${message.english} AZ X CORE AI mein aapka swagat hai.`;
  }

  return message.english;
}

export function buildSplashWelcomeMessage(): BilingualMessage {
  return {
    english: 'Welcome to AZ X CORE AI.',
    hindi: 'ए जेड एक्स कोर एआई में आपका स्वागत है।',
  };
}

export function buildStageAnnouncement(
  stage: HudStage,
  options?: {
    interval?: WinGoInterval;
    walletBalance?: number | null;
    prediction?: WinGoPredictionResult | null;
    hasGeneratedPrediction?: boolean;
    numberUnlocked?: boolean;
    vipNoDeposit?: boolean;
  }
): BilingualMessage {
  if (stage === 'register') {
    if (options?.vipNoDeposit) {
      return {
        english: 'VIP access active. Log in or register on KhelV to unlock full predictions immediately.',
        hindi: 'वीआईपी एक्सेस सक्रिय है। तुरंत फुल प्रेडिक्शन अनलॉक करने के लिए KhelV पर लॉगिन या रजिस्टर करें।',
      };
    }
    return {
      english: 'Register on KhelV to open the deposit panel and unlock live predictions.',
      hindi: 'डिपॉजिट पैनल और लाइव प्रेडिक्शन खोलने के लिए KhelV पर रजिस्टर करें।',
    };
  }

  if (stage === 'add_balance') {
    const hasNum =
      typeof options?.walletBalance === 'number' &&
      Number.isFinite(options.walletBalance) &&
      options.walletBalance >= 0;
    const bal = hasNum ? Math.max(0, Math.round(options.walletBalance as number)) : 0;
    if (hasNum && bal >= 500) {
      return {
        english: `Deposit verified. Opening live prediction panel.`,
        hindi: `डिपॉजिट वेरिफाई हो गया। लाइव प्रेडिक्शन पैनल खुल रहा है।`,
      };
    }
    if (hasNum && bal > 0) {
      return {
        english: `Current balance is ${bal} rupees. Deposit 500 rupees for Big Small, or 1000 rupees for numbers.`,
        hindi: `बैलेंस ${bal} रुपये है। बिग स्मॉल के लिए 500 रुपये और नंबर के लिए 1000 रुपये डिपॉजिट करें।`,
      };
    }
    return {
      english: 'Deposit 500 rupees for Big Small predictions, or 1000 rupees to unlock numbers.',
      hindi: 'बिग स्मॉल के लिए 500 रुपये और नंबर अनलॉक करने के लिए 1000 रुपये डिपॉजिट करें।',
    };
  }

  const intervalLabel = '1 minute';
  const intervalHindi = '1 मिनट';
  const pred = options?.prediction;

  if (options?.hasGeneratedPrediction && pred) {
    const sizeHindi = pred.predictedSize === 'BIG' ? 'बिग' : 'स्मॉल';
    if (options?.numberUnlocked) {
      return {
        english: `WinGo ${intervalLabel}. Prediction ${pred.predictedSize}, number ${pred.predictedDigit}, ${pred.signalStrength} percent.`,
        hindi: `विन्गो ${intervalHindi}। प्रेडिक्शन ${sizeHindi}, नंबर ${pred.predictedDigit}।`,
      };
    }
    return {
      english: `WinGo ${intervalLabel}. Prediction ${pred.predictedSize}, ${pred.signalStrength} percent. Deposit 1000 rupees for numbers.`,
      hindi: `विन्गो ${intervalHindi}। प्रेडिक्शन ${sizeHindi}। नंबर अनलॉक करने के लिए 1000 रुपये डिपॉजिट करें।`,
    };
  }

  return {
    english: `WinGo ${intervalLabel} prediction panel is open. Tap GEN for live prediction.`,
    hindi: `विन्गो ${intervalHindi} प्रेडिक्शन पैनल खुल गया है। लाइव रिजल्ट के लिए GEN दबाएं।`,
  };
}

export function loadSpeakerPreference(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return true;
  try {
    const raw = target.getItem(SPEAKER_PREF_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveSpeakerPreference(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(SPEAKER_PREF_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
}

let activeSpeechSeq = 0;
let lockedWomanVoiceName: string | null = null;

function resolveLockedWomanVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    if (lockedWomanVoiceName) {
      const cached = voices.find((v) => v.name === lockedWomanVoiceName);
      if (cached) return cached;
    }
    const chosen = pickSingleWomanVoice(voices);
    if (chosen) {
      lockedWomanVoiceName = chosen.name;
    }
    return chosen;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    resolveLockedWomanVoice();
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      resolveLockedWomanVoice();
    });
  } catch {
    // ignore early voice query errors
  }
}

export function stopSpeaking(onSpeakingChange?: (speaking: boolean) => void): void {
  activeSpeechSeq += 1;
  onSpeakingChange?.(false);
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser speech cancel errors
  }
}

export function speakBilingual(
  message: BilingualMessage,
  options?: {
    enabled?: boolean;
    onSpeakingChange?: (speaking: boolean) => void;
    onBlocked?: () => void;
  }
): boolean {
  if (options?.enabled === false) return false;
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  const seq = ++activeSpeechSeq;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const womanVoice = resolveLockedWomanVoice();
    const speechText = buildSingleWomanSpeechText(message, womanVoice?.lang);
    const utter = new window.SpeechSynthesisUtterance(speechText);
    utter.lang = womanVoice?.lang || 'en-IN';
    utter.rate = 0.96;
    utter.pitch = 1.15;
    if (womanVoice) {
      utter.voice = womanVoice;
    }

    utter.onstart = () => {
      if (seq === activeSpeechSeq) {
        options?.onSpeakingChange?.(true);
      }
    };
    utter.onend = () => {
      if (seq === activeSpeechSeq) {
        options?.onSpeakingChange?.(false);
      }
    };
    utter.onerror = (ev) => {
      if (seq === activeSpeechSeq) {
        options?.onSpeakingChange?.(false);
        const errCode = (ev as { error?: string } | undefined)?.error;
        if (errCode === 'not-allowed') {
          options?.onBlocked?.();
        }
      }
    };

    synth.speak(utter);
    return true;
  } catch {
    options?.onSpeakingChange?.(false);
    return false;
  }
}
