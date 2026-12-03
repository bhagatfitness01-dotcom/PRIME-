import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVATION_DURATION_MS,
  GAME_EXTERNAL_URL,
  GAME_LOGIN_URL,
  GAME_REGISTER_URL,
  HUD_WINGO_INTERVALS,
  UNLOCKED_MEMBERS_STORAGE_KEY,
  computeCountdown,
  computeRemainingDeposit,
  formatActivationTimer,
  formatCountdownMmSs,
  formatDisplayPeriod,
  formatWalletInr,
  hasFundedLiveWallet,
  hasLiveGameTokenInStorage,
  isActivationActive,
  isAllowedAuthRoute,
  isMemberUnlocked,
  loadUnlockedMembers,
  markMemberUnlocked,
  normalizeHudWinGoInterval,
  resolveHudStage,
  shouldOpenMemberVerification,
  shouldTriggerInitialWalletCheck,
} from './hudState';

test('resolveHudStage unlocks result only after verified ₹500 deposit or active 2-day pass', () => {
  assert.equal(
    resolveHudStage({ isRegistered: false, depositAmount: 0, inWinGoPage: false }),
    'register'
  );
  assert.equal(
    resolveHudStage({ isRegistered: false, depositAmount: 500, inWinGoPage: true, hasUnlockedMember: true }),
    'register'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 0, inWinGoPage: false }),
    'add_balance'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 0, inWinGoPage: true, walletCheckPassed: true }),
    'add_balance'
  );
  assert.equal(
    resolveHudStage({ isRegistered: true, depositAmount: 200, inWinGoPage: true, walletCheckPassed: true }),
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
    resolveHudStage({ isRegistered: true, depositAmount: 650, inWinGoPage: false, walletCheckPassed: true }),
    'result'
  );
  // While 2-day activation pass is active, balance dropping later keeps result open
  assert.equal(
    resolveHudStage({
      isRegistered: true,
      depositAmount: 0,
      inWinGoPage: false,
      walletCheckPassed: false,
      hasUnlockedMember: true,
    }),
    'result'
  );
  // VIP AZX OWNER requires no ₹500 deposit once registered/logged in
  assert.equal(
    resolveHudStage({
      isRegistered: false,
      depositAmount: 0,
      inWinGoPage: false,
      vipNoDeposit: true,
    }),
    'register'
  );
  assert.equal(
    resolveHudStage({
      isRegistered: true,
      depositAmount: 0,
      inWinGoPage: false,
      walletCheckPassed: false,
      vipNoDeposit: true,
    }),
    'result'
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

test('one-time live wallet check runs once per account and requires >= ₹500 for unlock', () => {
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
  assert.equal(hasFundedLiveWallet(-1), false);
  assert.equal(hasFundedLiveWallet(0), false);
  assert.equal(hasFundedLiveWallet(200), false);
  assert.equal(hasFundedLiveWallet(499.99), false);
  assert.equal(hasFundedLiveWallet(500), true);
  assert.equal(hasFundedLiveWallet(1250), true);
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

test('formatWalletInr and computeRemainingDeposit reflect ₹500 minimum unlock threshold', () => {
  assert.equal(formatWalletInr(null), 'SYNCING…');
  assert.equal(formatWalletInr(0), '₹0.00');
  assert.equal(formatWalletInr(145.5), '₹145.50');
  assert.equal(formatWalletInr(500), '₹500.00');
  assert.equal(computeRemainingDeposit(null), 500);
  assert.equal(computeRemainingDeposit(0), 500);
  assert.equal(computeRemainingDeposit(200), 300);
  assert.equal(computeRemainingDeposit(450.25), 49.75);
  assert.equal(computeRemainingDeposit(500), 0);
  assert.equal(computeRemainingDeposit(850), 0);
});

test('computeCountdown and 2-day (48h) activation timer helpers tick and expire accurately', () => {
  assert.equal(computeCountdown('30s', 30_000), 30);
  assert.equal(computeCountdown('30s', 42_000), 18);
  assert.equal(computeCountdown('1m', 60_000), 60);
  assert.equal(computeCountdown('1m', 75_000), 45);
  assert.equal(computeCountdown('3m', 180_000), 180);
  assert.equal(computeCountdown('3m', 205_000), 155);
  assert.equal(computeCountdown('5m', 300_000), 300);
  assert.equal(computeCountdown('5m', 345_000), 255);
  assert.equal(formatCountdownMmSs(255), '04:15');
  assert.equal(formatCountdownMmSs(155), '02:35');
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

test('Prediction panel only exposes WinGo 1m (hiding 30s, 3m and 5m) and enforces Member Verification when unregistered', () => {
  assert.deepEqual([...HUD_WINGO_INTERVALS], ['1m']);
  assert.equal(normalizeHudWinGoInterval('30s'), '1m');
  assert.equal(normalizeHudWinGoInterval('1m'), '1m');
  assert.equal(normalizeHudWinGoInterval('3m'), '1m');
  assert.equal(normalizeHudWinGoInterval('5m'), '1m');

  assert.equal(
    shouldOpenMemberVerification({ isGameRegistered: false, hasSubmittedProfileThisPage: false }),
    true
  );
  assert.equal(
    shouldOpenMemberVerification({ isGameRegistered: false, hasSubmittedProfileThisPage: true }),
    false
  );
  assert.equal(
    shouldOpenMemberVerification({ isGameRegistered: true, hasSubmittedProfileThisPage: false }),
    false
  );
  assert.equal(
    shouldOpenMemberVerification({
      isGameRegistered: true,
      hasSubmittedProfileThisPage: false,
      isVipAzxOwner: true,
    }),
    true
  );
  assert.equal(
    shouldOpenMemberVerification({
      isGameRegistered: true,
      hasSubmittedProfileThisPage: true,
      isVipAzxOwner: true,
    }),
    false
  );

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
