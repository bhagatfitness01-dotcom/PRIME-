import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVATION_DURATION_MS,
  GAME_EXTERNAL_URL,
  GAME_LOGIN_URL,
  GAME_REGISTER_URL,
  HUD_WINGO_INTERVALS,
  MIN_BIG_SMALL_UNLOCK,
  MIN_NUMBER_UNLOCK,
  SECRET_OWNER_TAP_TARGET,
  SECRET_OWNER_TAP_WINDOW_MS,
  UNLOCKED_MEMBERS_STORAGE_KEY,
  advanceSecretOwnerTap,
  computeCountdown,
  computeRemainingDeposit,
  formatActivationTimer,
  formatCountdownMmSs,
  formatDisplayPeriod,
  formatWalletInr,
  hasFundedLiveWallet,
  hasFundedNumberWallet,
  hasLiveGameTokenInStorage,
  isActivationActive,
  isAllowedAuthRoute,
  isMemberUnlocked,
  loadUnlockedMembers,
  markMemberUnlocked,
  normalizeHudWinGoInterval,
  resolveHudStage,
  resolvePredictionTier,
  shouldTriggerInitialWalletCheck,
} from './hudState';

test('resolveHudStage unlocks result at ₹500+ and resolvePredictionTier gates Big/Small at ₹500 and Numbers at ₹1,000', () => {
  assert.equal(MIN_BIG_SMALL_UNLOCK, 500);
  assert.equal(MIN_NUMBER_UNLOCK, 1000);

  assert.equal(
    resolveHudStage({ isRegistered: false, depositAmount: 0, inWinGoPage: false }),
    'register'
  );
  assert.equal(
    resolveHudStage({ isRegistered: false, depositAmount: 1000, inWinGoPage: true, hasUnlockedMember: true }),
    'register'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 0, inWinGoPage: false }),
    'add_balance'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 499, inWinGoPage: false, walletCheckPassed: true }),
    'add_balance'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 500, inWinGoPage: false, walletCheckPassed: false }),
    'add_balance'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 500, inWinGoPage: true }),
    'result'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 1000, inWinGoPage: false, walletCheckPassed: true }),
    'result'
  );

  // Two-tier prediction unlock validation:
  assert.equal(
    resolvePredictionTier({ isRegistered: false, depositAmount: 1500 }),
    'locked'
  );
  assert.equal(
    resolvePredictionTier({ isRegistered: true, depositAmount: 450, walletCheckPassed: true }),
    'locked'
  );
  assert.equal(
    resolvePredictionTier({ isRegistered: true, depositAmount: 500, walletCheckPassed: true }),
    'big_small'
  );
  assert.equal(
    resolvePredictionTier({ isRegistered: true, depositAmount: 999, walletCheckPassed: true, hasUnlockedMember: true }),
    'big_small'
  );
  assert.equal(
    resolvePredictionTier({ isRegistered: true, depositAmount: 1000, walletCheckPassed: true }),
    'full'
  );
  assert.equal(
    resolvePredictionTier({
      isRegistered: true,
      depositAmount: 100,
      walletCheckPassed: true,
      hasUnlockedMember: true,
      hasNumberUnlock: true,
    }),
    'full'
  );
});

test('persistent member unlock storage tracks accounts cleanly without cross-account leakage', () => {
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };

  let members = loadUnlockedMembers(mockStorage);
  assert.deepEqual(members, []);

  members = markMemberUnlocked('dm_972341', members, mockStorage);
  assert.equal(isMemberUnlocked('dm_972341', members), true);
  assert.equal(isMemberUnlocked('dm_other_user', members), false);

  const reloaded = loadUnlockedMembers(mockStorage);
  assert.equal(isMemberUnlocked('dm_972341', reloaded), true);
  assert.equal(isMemberUnlocked('dm_other_user', reloaded), false);
  assert.ok(backing.has(UNLOCKED_MEMBERS_STORAGE_KEY));
});

test('wallet checks distinguish ₹500 Big/Small and ₹1,000 Number thresholds cleanly', () => {
  assert.equal(
    shouldTriggerInitialWalletCheck({ hasTriggeredInitialCheck: false, accountChanged: false }),
    true
  );
  assert.equal(
    shouldTriggerInitialWalletCheck({ hasTriggeredInitialCheck: true, accountChanged: false }),
    false
  );
  assert.equal(
    shouldTriggerInitialWalletCheck({ hasTriggeredInitialCheck: true, accountChanged: true }),
    true
  );
  assert.equal(hasFundedLiveWallet(null), false);
  assert.equal(hasFundedLiveWallet(499.99), false);
  assert.equal(hasFundedLiveWallet(500), true);
  assert.equal(hasFundedNumberWallet(500), false);
  assert.equal(hasFundedNumberWallet(999.99), false);
  assert.equal(hasFundedNumberWallet(1000), true);
});

test('formatDisplayPeriod masks last two digits when locked and reveals full period when unlocked', () => {
  assert.equal(formatDisplayPeriod('20261125100051351', 'register'), '202611251000513XX');
  assert.equal(formatDisplayPeriod('20261125100051351', 'add_balance'), '202611251000513XX');
  assert.equal(formatDisplayPeriod('20261125100051351', 'result'), '20261125100051351');
});

test('isAllowedAuthRoute permits registration and blocks KhelV login routes', () => {
  assert.equal(isAllowedAuthRoute('#/login'), false);
  assert.equal(isAllowedAuthRoute('https://www.khelv5.com/#/login?redirect=home'), false);
  assert.equal(isAllowedAuthRoute(GAME_LOGIN_URL), false);
  assert.equal(isAllowedAuthRoute(GAME_EXTERNAL_URL), true);
  assert.equal(isAllowedAuthRoute(GAME_REGISTER_URL), true);
  assert.equal(isAllowedAuthRoute('#/home'), false);
  assert.ok(GAME_EXTERNAL_URL.includes('khelv5.com'));
  assert.ok(GAME_EXTERNAL_URL.includes('37492129439'));
  assert.ok(GAME_REGISTER_URL.startsWith('/khelv/'));
});

test('formatWalletInr and computeRemainingDeposit support ₹500 and ₹1,000 targets', () => {
  assert.equal(formatWalletInr(null), 'SYNCING…');
  assert.equal(formatWalletInr(0), '₹0.00');
  assert.equal(formatWalletInr(145.5), '₹145.50');
  assert.equal(formatWalletInr(500), '₹500.00');
  assert.equal(computeRemainingDeposit(null), 500);
  assert.equal(computeRemainingDeposit(0), 500);
  assert.equal(computeRemainingDeposit(200), 300);
  assert.equal(computeRemainingDeposit(450.25), 49.75);
  assert.equal(computeRemainingDeposit(500), 0);
  assert.equal(computeRemainingDeposit(500, MIN_NUMBER_UNLOCK), 500);
  assert.equal(computeRemainingDeposit(725.5, MIN_NUMBER_UNLOCK), 274.5);
  assert.equal(computeRemainingDeposit(1000, MIN_NUMBER_UNLOCK), 0);
});

test('computeCountdown and activation timer helpers tick and expire accurately', () => {
  assert.equal(computeCountdown('30s', 30_000), 30);
  assert.equal(computeCountdown('30s', 42_000), 18);
  assert.equal(computeCountdown('1m', 60_000), 60);
  assert.equal(computeCountdown('1m', 75_000), 45);
  assert.equal(formatCountdownMmSs(255), '04:15');
  assert.equal(formatCountdownMmSs(9), '00:09');

  const now = 1_700_000_000_000;
  assert.equal(ACTIVATION_DURATION_MS, 2 * 24 * 60 * 60 * 1000);
  const expiresAt = now + ACTIVATION_DURATION_MS;
  assert.equal(isActivationActive(expiresAt, now), true);
  assert.equal(formatActivationTimer(expiresAt, now), '48:00:00');
  assert.equal(formatActivationTimer(expiresAt, now + 3_661_000), '46:58:59');
  assert.equal(isActivationActive(expiresAt, expiresAt), false);
  assert.equal(formatActivationTimer(expiresAt, expiresAt), '00:00:00');
});

test('Prediction panel only exposes WinGo 1m and detects live KhelV tokens', () => {
  assert.deepEqual([...HUD_WINGO_INTERVALS], ['1m']);
  assert.equal(normalizeHudWinGoInterval('30s'), '1m');
  assert.equal(normalizeHudWinGoInterval('1m'), '1m');
  assert.equal(normalizeHudWinGoInterval('3m'), '1m');
  assert.equal(normalizeHudWinGoInterval('5m'), '1m');

  const emptyStorage = {
    length: 0,
    key: () => null,
    getItem: () => null,
  };
  assert.equal(hasLiveGameTokenInStorage(emptyStorage), false);

  const authEntries: [string, string][] = [
    ['token', JSON.stringify({ value: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload' })],
  ];
  const activeStorage = {
    length: authEntries.length,
    key: (i: number) => authEntries[i]?.[0] ?? null,
    getItem: (k: string) => authEntries.find(([key]) => key === k)?.[1] ?? null,
  };
  assert.equal(hasLiveGameTokenInStorage(activeStorage), true);
});

test('advanceSecretOwnerTap triggers hidden owner verification strictly on the 10th tap and VIP bypasses deposit', () => {
  assert.equal(SECRET_OWNER_TAP_TARGET, 10);
  let count = 0;
  let lastTap = 0;
  let now = 100_000;

  for (let i = 1; i <= 9; i++) {
    const res = advanceSecretOwnerTap({ currentCount: count, lastTapAtMs: lastTap, nowMs: now });
    assert.equal(res.triggered, false);
    assert.equal(res.nextCount, i);
    count = res.nextCount;
    lastTap = res.lastTapAtMs;
    now += 250;
  }

  // 10th tap triggers and resets counter
  const triggered = advanceSecretOwnerTap({ currentCount: count, lastTapAtMs: lastTap, nowMs: now });
  assert.equal(triggered.triggered, true);
  assert.equal(triggered.nextCount, 0);

  // Inactivity past window resets count cleanly
  const timedOut = advanceSecretOwnerTap({
    currentCount: 7,
    lastTapAtMs: 1000,
    nowMs: 1000 + SECRET_OWNER_TAP_WINDOW_MS + 1,
  });
  assert.equal(timedOut.triggered, false);
  assert.equal(timedOut.nextCount, 1);

  // VIP owner stays on register until game login/register, then unlocks full 0-9 predictions with 0 deposit
  assert.equal(
    resolveHudStage({ isRegistered: false, depositAmount: 0, inWinGoPage: false, vipNoDeposit: true }),
    'register'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 0, inWinGoPage: false, vipNoDeposit: true }),
    'result'
  );
  assert.equal(
    resolvePredictionTier({ isRegistered: true, depositAmount: 0, vipNoDeposit: true }),
    'full'
  );
});

