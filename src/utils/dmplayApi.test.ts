import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDmPlayWinGoTypeId,
  parseDmPlayDateTimeIstMs,
  resolveDmPlayEndTimeMs,
  signDmPlayPayload,
} from './dmplayApi';

test('getDmPlayWinGoTypeId maps 30s, 1m, 3m, and 5m intervals to DmPlay20 typeIds', () => {
  assert.equal(getDmPlayWinGoTypeId('30s'), 30);
  assert.equal(getDmPlayWinGoTypeId('1m'), 1);
  assert.equal(getDmPlayWinGoTypeId('3m'), 2);
  assert.equal(getDmPlayWinGoTypeId('5m'), 3);
});

test('signDmPlayPayload produces deterministic 32-char uppercase MD5 signature', () => {
  const signedA = signDmPlayPayload(
    { typeId: 30, pageSize: 10, pageNo: 1, track: 'skip-me', signature: 'old' },
    { random: '1234567890abcdef1234567890abcdef', timestampSec: 1795877000, language: 0 }
  );
  const signedB = signDmPlayPayload(
    { pageNo: 1, pageSize: 10, typeId: 30 },
    { random: '1234567890abcdef1234567890abcdef', timestampSec: 1795877000, language: 0 }
  );

  assert.equal(typeof signedA.signature, 'string');
  assert.match(String(signedA.signature), /^[A-F0-9]{32}$/);
  assert.equal(signedA.signature, signedB.signature);
  assert.equal(signedA.timestamp, 1795877000);
});

test('parseDmPlayDateTimeIstMs and resolveDmPlayEndTimeMs normalize IST server clocks accurately', () => {
  const endMs = parseDmPlayDateTimeIstMs('2026-11-28 20:16:00');
  const serviceMs = parseDmPlayDateTimeIstMs('2026-11-28 20:15:37');
  assert.ok(endMs !== undefined && serviceMs !== undefined);
  assert.equal(endMs - serviceMs, 23_000);

  const localNow = 1_795_877_100_000;
  const resolved = resolveDmPlayEndTimeMs('2026-11-28 20:16:00', '2026-11-28 20:15:37', localNow);
  assert.equal(resolved, localNow + 23_000);

  // 5-minute cycle (300s) must normalize properly within the 420s tolerance window
  const resolved5m = resolveDmPlayEndTimeMs('2026-11-28 20:20:00', '2026-11-28 20:15:37', localNow);
  assert.equal(resolved5m, localNow + 263_000);
});
