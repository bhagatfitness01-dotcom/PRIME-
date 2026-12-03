import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  WINGO_BALL_IMAGES,
  getWinGoBallImage,
  normalizeWinGoDigit,
} from './wingoAssets';

test('all 10 WinGo digits (0-9) map to distinct existing public PNG assets', () => {
  const seen = new Set<string>();
  for (let digit = 0; digit <= 9; digit++) {
    const assetPath = WINGO_BALL_IMAGES[digit];
    assert.ok(assetPath, `Missing asset mapping for digit ${digit}`);
    assert.match(assetPath, /^\/assets\/aistudio\/[0-9]_[a-f0-9]+\.png$/);
    assert.ok(
      assetPath.startsWith(`/assets/aistudio/${digit}_`),
      `Digit ${digit} mapped to mismatched file ${assetPath}`
    );
    assert.equal(seen.has(assetPath), false, `Duplicate asset path ${assetPath}`);
    seen.add(assetPath);

    const diskPath = path.join(process.cwd(), 'public', assetPath);
    assert.equal(fs.existsSync(diskPath), true, `Missing asset file on disk: ${diskPath}`);
    const stats = fs.statSync(diskPath);
    assert.ok(stats.size > 1000, `Asset file looks too small: ${diskPath}`);
  }
  assert.equal(seen.size, 10);
});

test('getWinGoBallImage normalizes negative, out-of-range, and non-finite digits safely', () => {
  assert.equal(normalizeWinGoDigit(0), 0);
  assert.equal(normalizeWinGoDigit(9), 9);
  assert.equal(normalizeWinGoDigit(14), 4);
  assert.equal(normalizeWinGoDigit(-1), 9);
  assert.equal(normalizeWinGoDigit(Number.NaN), 0);

  assert.equal(getWinGoBallImage(7), WINGO_BALL_IMAGES[7]);
  assert.equal(getWinGoBallImage(25), WINGO_BALL_IMAGES[5]);
  assert.equal(getWinGoBallImage(Number.POSITIVE_INFINITY), WINGO_BALL_IMAGES[0]);
});
