import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEAKER_PREF_STORAGE_KEY,
  buildSingleWomanSpeechText,
  buildSplashWelcomeMessage,
  buildStageAnnouncement,
  loadSpeakerPreference,
  pickSingleWomanVoice,
  saveSpeakerPreference,
  speakBilingual,
  stopSpeaking,
} from './speakerVoice';

test('buildSplashWelcomeMessage returns English and Hindi AZ X CORE AI welcome', () => {
  const msg = buildSplashWelcomeMessage();
  assert.ok(msg.english.toLowerCase().includes('welcome to az x core ai'));
  assert.ok(msg.hindi.includes('स्वागत'));
});

test('pickSingleWomanVoice selects one female voice and rejects male voices', () => {
  const chosen = pickSingleWomanVoice([
    { name: 'Microsoft Prabhat - Hindi (India)', lang: 'hi-IN' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
    { name: 'Google US English', lang: 'en-US' },
  ]);
  assert.equal(chosen?.name, 'Microsoft Swara Online (Natural) - Hindi (India)');

  const englishFallback = pickSingleWomanVoice([
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
  ]);
  assert.equal(englishFallback?.name, 'Microsoft Heera - English (India)');
});

test('buildSingleWomanSpeechText delivers splash English + Hindi cleanly in one utterance', () => {
  const splash = buildSplashWelcomeMessage();
  const hiText = buildSingleWomanSpeechText(splash, 'hi-IN');
  assert.ok(hiText.includes('Welcome to AZ X CORE AI.'));
  assert.ok(hiText.includes('स्वागत'));

  const enText = buildSingleWomanSpeechText(splash, 'en-IN');
  assert.ok(enText.includes('Welcome to AZ X CORE AI.'));
  assert.ok(enText.includes('swagat hai'));
});

test('buildStageAnnouncement covers register, ₹500/₹1,000 two-tier deposit gates, and prediction states', () => {
  const reg = buildStageAnnouncement('register');
  assert.ok(reg.english.toLowerCase().includes('khelv'));
  assert.ok(reg.english.toLowerCase().includes('deposit'));
  assert.equal(reg.english.toLowerCase().includes('login'), false);

  const vipReg = buildStageAnnouncement('register', { vipNoDeposit: true });
  assert.ok(vipReg.english.toLowerCase().includes('vip'));
  assert.ok(vipReg.english.toLowerCase().includes('log in'));

  const depNull = buildStageAnnouncement('add_balance', { walletBalance: null });
  assert.ok(depNull.english.includes('500'));
  assert.ok(depNull.english.includes('1000'));
  assert.equal(depNull.english.toLowerCase().includes('2 days'), false);
  assert.ok(depNull.hindi.includes('500'));
  assert.ok(depNull.hindi.includes('1000'));

  const depLow = buildStageAnnouncement('add_balance', { walletBalance: 120 });
  assert.ok(depLow.english.includes('120'));
  assert.ok(depLow.english.includes('500'));
  assert.ok(depLow.hindi.includes('120'));

  const depFunded = buildStageAnnouncement('add_balance', { walletBalance: 500 });
  assert.ok(depFunded.english.toLowerCase().includes('verified'));

  const standby = buildStageAnnouncement('result', {
    interval: '1m',
    hasGeneratedPrediction: false,
  });
  assert.ok(standby.english.includes('1 minute'));
  assert.ok(standby.hindi.includes('1 मिनट'));

  const samplePred = {
    interval: '1m' as const,
    latestIssue: '100',
    nextIssue: '101',
    predictedDigit: 7,
    predictedSize: 'BIG' as const,
    predictedColor: 'GREEN' as const,
    signalStrength: 92,
    confidenceLabel: 'APEX LOCK' as const,
    matchedPattern: {
      id: 'P-1',
      code: '#P-001',
      family: 'StreakReversal' as const,
      name: 'Test',
      verifiedHitRate: 88,
    },
    topPatterns: [],
    analyzedDrawCount: 500,
    bigCount500: 255,
    smallCount500: 245,
    bigRatio500: 51,
    totalPatternsEvaluated: 558,
    verifiedActiveCount: 558,
    averageVerifiedAccuracy: 74,
    calcDurationMs: 4,
    recentVerifiedDraws: [],
    waveHarmonics: [],
    calculatedAt: 0,
    bigProbabilityPct: 68,
    smallProbabilityPct: 32,
    secondaryDigit: 9,
    familyAgreementCount: 8,
    totalFamilies: 9,
    currentStreak: { count: 2, size: 'BIG' as const },
  };

  const sizeOnly = buildStageAnnouncement('result', {
    interval: '1m',
    hasGeneratedPrediction: true,
    numberUnlocked: false,
    prediction: samplePred,
  });
  assert.ok(sizeOnly.english.includes('BIG'));
  assert.equal(sizeOnly.english.includes('number 7'), false);
  assert.ok(sizeOnly.english.includes('1000'));

  const fullActive = buildStageAnnouncement('result', {
    interval: '1m',
    hasGeneratedPrediction: true,
    numberUnlocked: true,
    prediction: samplePred,
  });
  assert.ok(fullActive.english.includes('BIG'));
  assert.ok(fullActive.english.includes('7'));
  assert.ok(fullActive.hindi.includes('बिग'));
  assert.ok(fullActive.hindi.includes('7'));
});

test('speaker preference persists cleanly and speech helpers no-op safely outside browser', () => {
  const backing = new Map<string, string>();
  const storage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };

  assert.equal(loadSpeakerPreference(storage), true);
  saveSpeakerPreference(false, storage);
  assert.equal(backing.get(SPEAKER_PREF_STORAGE_KEY), '0');
  assert.equal(loadSpeakerPreference(storage), false);
  saveSpeakerPreference(true, storage);
  assert.equal(loadSpeakerPreference(storage), true);

  assert.equal(speakBilingual(buildSplashWelcomeMessage()), false);
  assert.doesNotThrow(() => stopSpeaking());
});
