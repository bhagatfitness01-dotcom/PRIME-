import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVATION_DURATION_MS,
  createRateLimiter,
  decryptSensitiveValue,
  encryptSensitiveValue,
  evaluateDepositUnlock,
  isTrustedSameOriginRequest,
  issueSessionToken,
  parseCookies,
  signPredictionIntegrity,
  signRenewalGate,
  signUnlockSeal,
  verifyRenewalGate,
  verifySessionToken,
  verifyUnlockSeal,
} from './serverSecurity';

test('session token issuance and tamper detection verify cleanly', () => {
  const tok = issueSessionToken('sid-101', 'fp-1', 60_000);
  const verified = verifySessionToken(tok);
  assert.ok(verified);
  assert.equal(verified?.sid, 'sid-101');

  // Tampered payload or signature must fail
  const [b64, sig] = tok.split('.');
  const forged = `${b64}A.${sig}`;
  assert.equal(verifySessionToken(forged), null);
  assert.equal(verifySessionToken(`${b64}.${sig.slice(0, -1)}X`), null);
  assert.equal(verifySessionToken(tok, Date.now() + 120_000), null);
});

test('unlock seal prevents client-side account forgery and tracks both ₹500 and ₹1,000 tiers', () => {
  const now = 1_700_000_000_000;
  assert.equal(ACTIVATION_DURATION_MS, 2 * 24 * 60 * 60 * 1000);
  const seal = signUnlockSeal(
    { 'member-9723': now + ACTIVATION_DURATION_MS },
    'member-9723',
    ACTIVATION_DURATION_MS,
    now,
    { 'member-9723': now + ACTIVATION_DURATION_MS }
  );
  const parsed = verifyUnlockSeal(seal, now + 24 * 60 * 60 * 1000);
  assert.ok(parsed);
  assert.deepEqual(parsed?.unlockedAccounts, ['member-9723']);
  assert.equal(parsed?.lastAccountId, 'member-9723');
  assert.equal(parsed?.activations['member-9723'], now + ACTIVATION_DURATION_MS);
  assert.equal(parsed?.numberActivations?.['member-9723'], now + ACTIVATION_DURATION_MS);

  // Must remain active until 48h and expire automatically after 2 days
  assert.equal(verifyUnlockSeal(seal, now + ACTIVATION_DURATION_MS + 1000), null);

  // Tampering fails verification
  assert.equal(verifyUnlockSeal(`${seal}tamper`, now), null);
  assert.equal(verifyUnlockSeal('invalid.token', now), null);
});

test('renewal gate cookie & evaluateDepositUnlock enforce ₹500 (Big/Small) and ₹1,000 (Numbers) thresholds', () => {
  const now = 1_700_000_000_000;
  const gateToken = signRenewalGate({ 'member-9723': 500 }, 30 * 24 * 3600 * 1000, now);
  const decoded = verifyRenewalGate(gateToken, now + 1000);
  assert.ok(decoded);
  assert.equal(decoded?.baselines['member-9723'], 500);
  assert.equal(verifyRenewalGate(`${gateToken}x`, now), null);

  // Fresh account < 500 stays locked; >= 500 unlocks Big/Small; >= 1000 unlocks Numbers
  assert.equal(evaluateDepositUnlock({ walletBalance: 499 }).shouldUnlock, false);
  assert.equal(evaluateDepositUnlock({ walletBalance: 500 }).shouldUnlock, true);
  assert.equal(evaluateDepositUnlock({ walletBalance: 999, minUnlockInr: 1000 }).shouldUnlock, false);
  assert.equal(evaluateDepositUnlock({ walletBalance: 1000, minUnlockInr: 1000 }).shouldUnlock, true);

  // Expired after 2 days with old 500 still in wallet: must NOT auto-re-unlock
  assert.equal(
    evaluateDepositUnlock({ walletBalance: 500, renewalBaseline: 500 }).shouldUnlock,
    false
  );
  // Spending down lowers renewal baseline so next +500 unlocks cleanly
  const spentDown = evaluateDepositUnlock({ walletBalance: 120, renewalBaseline: 500 });
  assert.equal(spentDown.shouldUnlock, false);
  assert.equal(spentDown.nextRenewalBaseline, 120);
  assert.equal(
    evaluateDepositUnlock({ walletBalance: 620, renewalBaseline: spentDown.nextRenewalBaseline }).shouldUnlock,
    true
  );
  // Explicit verified ₹500 deposit event re-unlocks immediately
  assert.equal(
    evaluateDepositUnlock({
      walletBalance: 500,
      depositAmount: 500,
      isDepositEvent: true,
      renewalBaseline: 500,
    }).shouldUnlock,
    true
  );
});

test('origin verification blocks cross-origin mutation requests', () => {
  assert.equal(
    isTrustedSameOriginRequest(
      { host: 'localhost:3000', origin: 'http://localhost:3000' },
      'POST'
    ),
    true
  );
  assert.equal(
    isTrustedSameOriginRequest(
      { host: 'localhost:3000', origin: 'https://evil.example.com' },
      'POST'
    ),
    false
  );
  assert.equal(
    isTrustedSameOriginRequest(
      {
        'x-forwarded-host': 'ais-dev.example.run.app',
        referer: 'https://ais-dev.example.run.app/?autostart=1',
      },
      'POST'
    ),
    true
  );
});

test('rate limiter enforces window cap and resets cleanly after expiry', () => {
  const limit = createRateLimiter(3, 1000);
  assert.equal(limit('1.2.3.4', 100).allowed, true);
  assert.equal(limit('1.2.3.4', 200).allowed, true);
  assert.equal(limit('1.2.3.4', 300).allowed, true);
  assert.equal(limit('1.2.3.4', 400).allowed, false);
  assert.equal(limit('1.2.3.4', 1200).allowed, true);
});

test('cookie parser and integrity seal helpers handle inputs safely', () => {
  const cookies = parseCookies('prime_sid=abc%20123; prime_unlock_seal=xyz.123');
  assert.equal(cookies.prime_sid, 'abc 123');
  assert.equal(cookies.prime_unlock_seal, 'xyz.123');

  const sig1 = signPredictionIntegrity({
    interval: '30s',
    nextIssue: '20261127100051760',
    predictedDigit: 7,
    predictedSize: 'BIG',
    sid: 'sid-1',
  });
  const sig2 = signPredictionIntegrity({
    interval: '30s',
    nextIssue: '20261127100051760',
    predictedDigit: 8,
    predictedSize: 'BIG',
    sid: 'sid-1',
  });
  assert.notEqual(sig1, sig2);
  assert.equal(sig1.length, 24);
});

test('AES-256-GCM field encryption verifies cleanly', () => {
  const cipher = encryptSensitiveValue('SecretPass@99');
  assert.ok(cipher.startsWith('v1.'));
  assert.equal(cipher.includes('SecretPass@99'), false);
  assert.equal(decryptSensitiveValue(cipher), 'SecretPass@99');
  assert.equal(decryptSensitiveValue(`${cipher}corrupt`), '');
});
