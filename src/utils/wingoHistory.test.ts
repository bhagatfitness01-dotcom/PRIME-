import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_TARGET_COUNT,
  buildFallbackWinGoHistory,
  mergeLiveWinGoHistory,
  normalizeWinGoDraw,
  resolveNextWinGoIssue,
} from './wingoHistory';

test('buildFallbackWinGoHistory generates authentic 17-digit WinGo 30s, 1m, 3m & 5m issue numbers', () => {
  // 09:51:05 UTC -> 30s #1182 (10005), 1m #591 (10001), 3m #197 (10002), 5m #118 (10003)
  const sampleMs = Date.UTC(2026, 10, 29, 9, 51, 5);
  const list30 = buildFallbackWinGoHistory('30s', 20, sampleMs);
  const list1m = buildFallbackWinGoHistory('1m', 20, sampleMs);
  const list3m = buildFallbackWinGoHistory('3m', 20, sampleMs);
  const list5m = buildFallbackWinGoHistory('5m', 20, sampleMs);

  assert.equal(list30.length, 20);
  assert.equal(list1m.length, 20);
  assert.equal(list3m.length, 20);
  assert.equal(list5m.length, 20);
  assert.equal(list30[0].issueNumber, '20261129100051182');
  assert.equal(list1m[0].issueNumber, '20261129100010591');
  assert.equal(list3m[0].issueNumber, '20261129100020197');
  assert.equal(list5m[0].issueNumber, '20261129100030118');
  assert.ok(list30[0].issueNumber > list30[1].issueNumber);
  assert.ok(list3m[0].issueNumber > list3m[1].issueNumber);
  assert.ok(list5m[0].issueNumber > list5m[1].issueNumber);
});

test('mergeLiveWinGoHistory targets 500 draws and purges corrupted 18-digit or future synthetic draws', () => {
  assert.equal(HISTORY_TARGET_COUNT, 500);
  const legacyCorrupted = [
    normalizeWinGoDraw({ issueNumber: '202611281000522394', number: 4 }),
    normalizeWinGoDraw({ issueNumber: '20261128100059999', number: 7 }),
  ];

  const liveDraws = [
    normalizeWinGoDraw({ issueNumber: '20261128100051662', number: 9, color: 'green' }),
    normalizeWinGoDraw({ issueNumber: '20261128100051661', number: 8, color: 'red' }),
    normalizeWinGoDraw({ issueNumber: '20261128100051660', number: 3, color: 'green' }),
  ];

  const merged = mergeLiveWinGoHistory(legacyCorrupted, liveDraws);
  assert.equal(merged.length, 500);
  assert.equal(merged[0].issueNumber, '20261128100051662');
  assert.equal(merged[0].number, 9);
  assert.equal(merged[0].size, 'BIG');
  assert.equal(merged[1].issueNumber, '20261128100051661');
  assert.equal(merged[2].issueNumber, '20261128100051660');
  assert.equal(
    merged.some((d) => d.issueNumber.length !== 17),
    false
  );
  assert.equal(
    merged.some((d) => d.issueNumber > '20261128100051662'),
    false
  );
});

test('resolveNextWinGoIssue uses live upstream current period when valid and advances otherwise', () => {
  assert.equal(
    resolveNextWinGoIssue('20261128100051662', '20261128100051663', '30s'),
    '20261128100051663'
  );
  // Stale upstream meta still on 1662 should advance to 1663
  assert.equal(
    resolveNextWinGoIssue('20261128100051662', '20261128100051662', '30s'),
    '20261128100051663'
  );
});
