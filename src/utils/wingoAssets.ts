export const WINGO_BALL_IMAGES: Readonly<Record<number, string>> = {
  0: '/assets/aistudio/0_4df7a1a1.png',
  1: '/assets/aistudio/1_49176bf8.png',
  2: '/assets/aistudio/2_f01dfc7b.png',
  3: '/assets/aistudio/3_4222b83e.png',
  4: '/assets/aistudio/4_d2fd005e.png',
  5: '/assets/aistudio/5_a3bed5e3.png',
  6: '/assets/aistudio/6_d0758045.png',
  7: '/assets/aistudio/7_4e868eee.png',
  8: '/assets/aistudio/8_7023c2d1.png',
  9: '/assets/aistudio/9_697126e4.png',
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
    img.decoding = 'async';
    img.src = WINGO_BALL_IMAGES[digit];
  }
}
