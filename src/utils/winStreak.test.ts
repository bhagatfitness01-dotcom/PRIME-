import test from 'node:test';
import assert from 'node:assert/strict';
import type { WinGoDraw } from './wingoEngine';
import {
  createInitialWinStreakState,
  evaluateWinStreakWithDraws,
  isHotWinStreak,
  loadWinStreakState,
  recordPendingPrediction,
  saveWinStreakState,
} from './winStreak';

function makeDraw(issueNumber: string, digit: number): WinGoDraw {
  return {
    issueNumber,
    number: digit,
    size: digit >= 5 ? 'BIG' : 'SMALL',
    colors: digit % 2 === 1 ? ['green'] : ['red'],
    primaryColor: digit === 0 || digit === 5 ? 'VIOLET' : digit % 2 === 1 ? 'GREEN' : 'RED',
  };
}

test('Win Streak increments on consecutive correct BIG/SMALL predictions and glows strictly above 3', () => {
  let state = createInitialWinStreakState();
  assert.equal(state.consecutiveWins, 0);
  assert.equal(isHotWinStreak(state.consecutiveWins), false);

  const issues = [
    { issue: '20261203100010001', predDigit: 7, predSize: 'BIG' as const, actualDigit: 8 },
    { issue: '20261203100010002', predDigit: 2, predSize: 'SMALL' as const, actualDigit: 1 },
    { issue: '20261203100010003', predDigit: 9, predSize: 'BIG' as const, actualDigit: 5 },
    { issue: '20261203100010004', predDigit: 0, predSize: 'SMALL' as const, actualDigit: 4 },
  ];

  const settledDraws: WinGoDraw[] = [];
  for (let i = 0; i < issues.length; i++) {
    const item = issues[i];
    state = recordPendingPrediction(state, {
      issueNumber: item.issue,
      predictedSize: item.predSize,
      predictedDigit: item.predDigit,
    });
    settledDraws.unshift(makeDraw(item.issue, item.actualDigit));
    state = evaluateWinStreakWithDraws(state, settledDraws);
    assert.equal(state.consecutiveWins, i + 1);
    assert.equal(state.lastOutcome, 'WIN');
    assert.equal(state.lastWinDetail?.issueNumber, item.issue);
    assert.equal(state.lastWinDetail?.actualDigit, item.actualDigit);
    assert.equal(state.lastWinDetail?.actualSize, item.predSize);
    assert.equal(isHotWinStreak(state.consecutiveWins), i + 1 > 3);
  }

  // Re-evaluating same draws does not double count
  const deduped = evaluateWinStreakWithDraws(state, settledDraws);
  assert.equal(deduped.consecutiveWins, 4);
  assert.equal(isHotWinStreak(deduped.consecutiveWins), true);

  // A loss resets consecutiveWins to 0 while retaining totalWins
  state = recordPendingPrediction(deduped, {
    issueNumber: '20261203100010005',
    predictedSize: 'BIG',
    predictedDigit: 8,
  });
  state = evaluateWinStreakWithDraws(state, [makeDraw('20261203100010005', 2), ...settledDraws]);
  assert.equal(state.consecutiveWins, 0);
  assert.equal(state.totalWins, 4);
  assert.equal(state.totalEvaluated, 5);
  assert.equal(state.lastOutcome, 'LOSS');
  assert.equal(isHotWinStreak(state.consecutiveWins), false);
});

test('Win Streak storage persists and restores cleanly', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  let s = createInitialWinStreakState();
  s = recordPendingPrediction(s, {
    issueNumber: '20261203100010010',
    predictedSize: 'BIG',
    predictedDigit: 6,
  });
  s = evaluateWinStreakWithDraws(s, [makeDraw('20261203100010010', 9)]);
  saveWinStreakState(s, mockStorage);

  const restored = loadWinStreakState(mockStorage);
  assert.equal(restored.consecutiveWins, 1);
  assert.equal(restored.totalWins, 1);
  assert.equal(restored.lastEvaluatedIssue, '20261203100010010');
});
