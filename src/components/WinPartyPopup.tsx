import React, { useEffect, useRef } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import type { WinGoSize } from '../utils/wingoEngine';

export interface WinCelebrationEvent {
  id: string;
  issueNumber: string;
  predictedSize: WinGoSize;
  actualDigit: number;
  actualSize: WinGoSize;
  consecutiveWins: number;
  totalWins: number;
}

interface WinPartyPopupProps {
  celebration: WinCelebrationEvent | null;
  onDismiss: () => void;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  color: string;
  shineColor: string;
  ribbon: boolean;
  alpha: number;
}

const CONFETTI_PALETTE: ReadonlyArray<{ main: string; shine: string; edge: string }> = [
  { main: '#fbbf24', shine: '#fef08a', edge: '#92400e' }, // Rich burnished gold
  { main: '#f59e0b', shine: '#fde68a', edge: '#78350f' }, // Amber gold foil
  { main: '#0ea5e9', shine: '#bae6fd', edge: '#075985' }, // Electric sapphire cyan
  { main: '#2563eb', shine: '#93c5fd', edge: '#1e3a8a' }, // Royal cobalt
  { main: '#f43f5e', shine: '#fecdd3', edge: '#9f1239' }, // Festive ruby foil
  { main: '#f8fafc', shine: '#ffffff', edge: '#334155' }, // Platinum silver foil
];

const PARTY_SHARDS = [
  { dx: -16, dy: -110, rot: -32, w: 12, h: 5.5, color: '#fbbf24', delay: 0.02 },
  { dx: 24, dy: -138, rot: 28, w: 13, h: 5.5, color: '#38bdf8', delay: 0.05 },
  { dx: -34, dy: -82, rot: -64, w: 11, h: 5, color: '#f43f5e', delay: 0.03 },
  { dx: 36, dy: -94, rot: 52, w: 11, h: 5, color: '#fef08a', delay: 0.06 },
  { dx: 8, dy: -158, rot: 105, w: 12, h: 5.5, color: '#f59e0b', delay: 0.04 },
  { dx: -26, dy: -124, rot: -75, w: 12, h: 6, color: '#60a5fa', delay: 0.07 },
];

const PartyPopperSvg: React.FC<{ side: 'left' | 'right' }> = ({ side }) => {
  const isRight = side === 'right';
  const uid = isRight ? 'popperCornerRight' : 'popperCornerLeft';
  return (
    <motion.div
      aria-hidden="true"
      initial={{ scale: 0.72, opacity: 1, rotate: isRight ? 14 : -14, y: 12 }}
      animate={{
        scale: [0.72, 1.14, 1],
        opacity: 1,
        rotate: isRight ? [14, 2, 6] : [-14, -2, -6],
        y: 0,
      }}
      exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.25 } }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className={`pointer-events-none fixed bottom-3 z-20 h-28 w-28 select-none sm:bottom-5 sm:h-36 sm:w-36 ${
        isRight ? 'right-3 sm:right-6' : 'left-3 sm:left-6'
      }`}
    >
      {/* Metallic foil shards bursting directly from the popper muzzle */}
      {PARTY_SHARDS.map((shard, idx) => (
        <motion.span
          key={idx}
          initial={{ x: 0, y: 0, scale: 0.5, opacity: 0, rotate: 0 }}
          animate={{
            x: (isRight ? -1 : 1) * shard.dx,
            y: shard.dy,
            scale: [0.5, 1.25, 0.95],
            opacity: [0, 1, 0],
            rotate: shard.rot,
          }}
          transition={{ duration: 1.25, delay: shard.delay, ease: [0.16, 1, 0.3, 1] }}
          style={{
            width: `${shard.w}px`,
            height: `${shard.h}px`,
            backgroundColor: shard.color,
            boxShadow: `0 2px 8px rgba(2,6,20,0.45), 0 0 10px ${shard.color}`,
            border: '1px solid rgba(2,6,20,0.28)',
            left: isRight ? '18%' : '64%',
            top: '26%',
          }}
          className="pointer-events-none absolute rounded-[1.5px]"
        />
      ))}

      <svg
        viewBox="0 0 120 120"
        className={`h-full w-full drop-shadow-[0_10px_22px_rgba(2,6,20,0.78)] ${
          isRight ? 'scale-x-[-1]' : ''
        }`}
      >
        <defs>
          <linearGradient id={`${uid}-cone`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#050d26" />
            <stop offset="48%" stopColor="#1e3a8a" />
            <stop offset="84%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id={`${uid}-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef9c3" />
            <stop offset="32%" stopColor="#fbbf24" />
            <stop offset="72%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#78350f" />
          </linearGradient>
          <radialGradient id={`${uid}-flare`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fef08a" stopOpacity="0.88" />
            <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="76" cy="34" r="22" fill={`url(#${uid}-flare)`} />
        <g stroke="#fbbf24" strokeWidth="2.8" strokeLinecap="round">
          <line x1="74" y1="34" x2="100" y2="10" />
          <line x1="78" y1="38" x2="112" y2="26" />
          <line x1="70" y1="28" x2="76" y2="3" />
          <line x1="80" y1="44" x2="108" y2="54" stroke="#0ea5e9" />
        </g>

        <path
          d="M16 104 L47 33 L83 65 Z"
          fill={`url(#${uid}-cone)`}
          stroke="#fbbf24"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M27 79 L59 44 L68 52 L33 88 Z" fill={`url(#${uid}-gold)`} />
        <path d="M38 62 L51 37 L57 42 L42 66 Z" fill="#38bdf8" opacity="0.68" />
        <path d="M21 93 L41 70 L47 76 L26 98 Z" fill="#f43f5e" opacity="0.88" />

        <ellipse
          cx="65"
          cy="49"
          rx="23.5"
          ry="9"
          transform="rotate(41 65 49)"
          fill={`url(#${uid}-gold)`}
          stroke="#78350f"
          strokeWidth="1.5"
        />
        <ellipse
          cx="65"
          cy="49"
          rx="18"
          ry="5.4"
          transform="rotate(41 65 49)"
          fill="#020614"
        />

        <polygon
          points="88,14 90.5,20.5 97,23 90.5,25.5 88,32 85.5,25.5 79,23 85.5,20.5"
          fill="#fef08a"
          stroke="#b45309"
          strokeWidth="0.9"
        />
        <circle cx="104" cy="18" r="3.4" fill="#fbbf24" stroke="#78350f" strokeWidth="0.8" />
        <circle cx="62" cy="16" r="2.8" fill="#0ea5e9" stroke="#0c4a6e" strokeWidth="0.8" />
        <circle cx="108" cy="40" r="2.6" fill="#f43f5e" />
        <path
          d="M72 34 C82 20, 92 26, 102 16"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M76 42 C88 38, 96 46, 110 37"
          fill="none"
          stroke="#0ea5e9"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
};

export const WinPartyPopup: React.FC<WinPartyPopupProps> = ({
  celebration,
  onDismiss,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  // Auto-clear pure party popper overlay after 4.8 seconds (unaffected by 1Hz HUD countdown ticks)
  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, 4800);
    return () => window.clearTimeout(timer);
  }, [celebration]);

  // Realistic 60fps dual corner cannon confetti burst (pointer-events-none)
  useEffect(() => {
    if (!celebration) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const leftOrigin = { x: Math.min(88, w * 0.16), y: h - 84 };
    const rightOrigin = { x: Math.max(w - 88, w * 0.84), y: h - 84 };

    type DelayedConfettiPiece = ConfettiPiece & { edgeColor: string; delayMs: number };
    const pieces: DelayedConfettiPiece[] = [];
    const totalCount = reducedMotion ? 48 : 220;

    for (let i = 0; i < totalCount; i++) {
      const fromRight = i % 2 === 1;
      const isSecondWave = !reducedMotion && i >= 140;
      const origin = fromRight ? rightOrigin : leftOrigin;
      // Aim diagonally upward and inward so confetti arcs across the entire center & upper viewport
      const baseAngle = fromRight ? -Math.PI * 0.68 : -Math.PI * 0.32;
      const spread = (Math.random() - 0.5) * 0.68;
      const angle = baseAngle + spread;
      const speedScale = Math.max(0.82, Math.min(1.32, h / 780));
      const speed = reducedMotion ? 0 : (14 + Math.random() * 14) * speedScale;
      const palette = CONFETTI_PALETTE[i % CONFETTI_PALETTE.length];
      const isRibbon = i % 4 === 0;
      pieces.push({
        x: reducedMotion ? Math.random() * w : origin.x,
        y: reducedMotion ? Math.random() * (h * 0.72) : origin.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - Math.random() * 5,
        w: isRibbon ? 7 : 10 + Math.random() * 7,
        h: isRibbon ? 22 + Math.random() * 11 : 6.5 + Math.random() * 5.5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.08 + Math.random() * 0.14,
        color: palette.main,
        shineColor: palette.shine,
        edgeColor: palette.edge,
        ribbon: isRibbon,
        alpha: 1,
        delayMs: isSecondWave ? 220 + (i - 140) * 2 : 0,
      });
    }

    let rafId = 0;
    const startAt = performance.now() - 120;

    const drawFrame = (now: number) => {
      const elapsed = Math.max(0, now - startAt);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let alive = 0;
      for (const p of pieces) {
        if (elapsed < p.delayMs) {
          alive++;
          continue;
        }
        if (!reducedMotion) {
          p.vx *= 0.985;
          p.vy = p.vy * 0.985 + 0.24;
          p.x += p.vx + Math.sin(elapsed * 0.004 + p.tilt) * 0.5;
          p.y += p.vy;
          p.rot += p.vRot;
          p.tilt += p.vTilt;
        }
        if (elapsed > 3350) {
          p.alpha = Math.max(0, 1 - (elapsed - 3350) / 1400);
        }
        if (p.alpha <= 0.01 || p.y > window.innerHeight + 48) continue;
        alive++;

        const flipScale = Math.cos(p.tilt);
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.max(0.22, Math.abs(flipScale)));
        ctx.fillStyle = flipScale > 0 ? p.color : p.shineColor;
        ctx.strokeStyle = p.edgeColor;
        ctx.lineWidth = 0.9;
        if (p.ribbon) {
          ctx.beginPath();
          ctx.moveTo(-p.w * 0.5, -p.h * 0.5);
          ctx.quadraticCurveTo(p.w * 0.8, 0, -p.w * 0.3, p.h * 0.5);
          ctx.lineTo(p.w * 0.5, p.h * 0.5);
          ctx.quadraticCurveTo(p.w * 1.3, 0, p.w * 0.4, -p.h * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }

      if (!reducedMotion && alive > 0 && elapsed < 4750) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [celebration]);

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {celebration && (
          <div
            key={celebration.id}
            data-testid="win-party-popup"
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
          >
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-10 h-full w-full"
            />
            <PartyPopperSvg side="left" />
            <PartyPopperSvg side="right" />
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};
