export const WINGO_BALL_IMAGES: Readonly<Record<number, string>> = {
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

export function normalizeWinGoDigit(digit: number): number {
  if (!Number.isFinite(digit)) return 0;
  const floored = Math.trunc(digit);
  return ((floored % 10) + 10) % 10;
}

export function getWinGoBallImage(digit: number): string {
  return WINGO_BALL_IMAGES[normalizeWinGoDigit(digit)] ?? WINGO_BALL_IMAGES[0];
}

let hasPreloadedBalls = false;

export function preloadWinGoBallImages(): void {
  if (hasPreloadedBalls || typeof Image === 'undefined') return;
  hasPreloadedBalls = true;
  for (let digit = 0; digit <= 9; digit++) {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.src = WINGO_BALL_IMAGES[digit];
  }
}
