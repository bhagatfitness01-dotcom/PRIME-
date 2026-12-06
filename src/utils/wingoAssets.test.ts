import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WINGO_BALL_IMAGES,
  getWinGoBallImage,
  normalizeWinGoDigit,
} from './wingoAssets';

const EXPECTED_URLS: Record<number, string> = {
  0: 'https://i.ibb.co/0RHW04jF/file-00000000bfac720890107b7a8580742e-removebg-preview.png',
  1: 'https://i.ibb.co/gMNdsGY0/file-00000000af34720882f8606465a346e9-removebg-preview.png',
  2: 'https://i.ibb.co/tPZ6VjwV/file-00000000415872089e02b68e4f732ac9-removebg-preview.png',
  3: 'https://i.ibb.co/wTwv7j1/file-0000000030b87208af4d2c8d579e2241-removebg-preview.png',
  4: 'https://i.ibb.co/SwPcbJWs/file-00000000be807208942326be1ff60345-removebg-preview.png',
  5: 'https://i.ibb.co/nMkYcLRr/file-00000000af787208a0eac3c38bbdd84a-removebg-preview.png',
  6: 'https://i.ibb.co/6cxK5syg/file-00000000e0e0720889416b11b4946333-removebg-preview.png',
  7: 'https://i.ibb.co/1YVxnymd/file-00000000ab8472089276dfdcae21360e-removebg-preview.png',
  8: 'https://i.ibb.co/qYjkLt80/file-00000000b7d47208bb8145a4582ed00e-removebg-preview.png',
  9: 'https://i.ibb.co.com/jkChC1XQ/file-0000000008a471fba67287cf1f22ffbc.png',
};

test('all 10 WinGo digits (0-9) map to the distinct user-supplied HTTPS image URLs', () => {
  const seen = new Set<string>();
  for (let digit = 0; digit <= 9; digit++) {
    const assetUrl = WINGO_BALL_IMAGES[digit];
    assert.equal(assetUrl, EXPECTED_URLS[digit], `Mismatch for digit ${digit}`);
    assert.match(assetUrl, /^https:\/\/i\.ibb\.co(?:\.com)?\/.+\.png$/);
    assert.equal(seen.has(assetUrl), false, `Duplicate URL for digit ${digit}: ${assetUrl}`);
    seen.add(assetUrl);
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
