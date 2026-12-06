import React, { useEffect, useRef } from 'react';
import {
  DEFAULT_UI_CONFIG,
  hexToRgba,
  resolveThemePalette,
  type AppUiConfig,
} from '../utils/adminConfig';

interface ElectricEmberCanvasProps {
  panelRef?: React.RefObject<HTMLDivElement | null>;
  hidden?: boolean;
  uiConfig?: AppUiConfig;
}

interface BurstSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  colorIdx: number;
}

interface ShockWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  speed: number;
}

interface LightningBranch {
  x: number;
  y: number;
  tx: number;
  ty: number;
  life: number;
  color: string;
}

interface AmbientEmber {
  x: number;
  y: number;
  size: number;
  vx: number;
  vy: number;
  alpha: number;
  fade: number;
}

// Pre-render soft radial glow sprite once per theme so 2D canvas never runs per-frame CPU shadowBlur
function createGlowSprite(color: string): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 24;
  sprite.height = 24;
  const sctx = sprite.getContext('2d');
  if (sctx) {
    const grad = sctx.createRadialGradient(12, 12, 1, 12, 12, 11);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.3, color);
    grad.addColorStop(1, hexToRgba(color, 0));
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 24, 24);
  }
  return sprite;
}

export const ElectricEmberCanvas: React.FC<ElectricEmberCanvasProps> = ({
  panelRef,
  hidden = false,
  uiConfig = DEFAULT_UI_CONFIG,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themePalette = resolveThemePalette(uiConfig);
  const themeKey = `${themePalette.left}|${themePalette.right}|${themePalette.accent}`;

  useEffect(() => {
    if (hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const colors = [
      themePalette.left,
      themePalette.right,
      themePalette.accent,
      themePalette.leftSoft,
      themePalette.rightSoft,
    ];
    const sprites = colors.map(createGlowSprite);

    let animId = 0;
    let sparks: BurstSpark[] = [];
    let shockwaves: ShockWave[] = [];
    let arcs: LightningBranch[] = [];
    const embers: AmbientEmber[] = [];

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    for (let i = 0; i < 20; i++) {
      embers.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        size: Math.random() * 6 + 6,
        vx: (Math.random() - 0.5) * 0.85,
        vy: -Math.random() * 0.85 - 0.3,
        alpha: Math.random() * 0.65 + 0.18,
        fade: Math.random() * 0.018 + 0.008,
      });
    }

    const triggerBurst = (x: number, y: number, count = 14) => {
      if (prefersReducedMotion) return;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const speed = Math.random() * 6 + 2.4;
        sparks.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          size: Math.random() * 6 + 6,
          alpha: 1,
          decay: Math.random() * 0.045 + 0.025,
          colorIdx: Math.floor(Math.random() * sprites.length),
        });
      }
      shockwaves.push({
        x,
        y,
        radius: 4,
        maxRadius: 52 + Math.random() * 24,
        alpha: 0.9,
        speed: 4.5,
      });
      for (let j = 0; j < 2; j++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * 65 + 35;
        arcs.push({
          x,
          y,
          tx: x + Math.cos(ang) * dist,
          ty: y + Math.sin(ang) * dist,
          life: 1,
          color: Math.random() > 0.5 ? themePalette.left : Math.random() > 0.5 ? themePalette.right : themePalette.accent,
        });
      }
      if (sparks.length > 72) sparks = sparks.slice(-72);
    };

    const onPointerDown = (e: PointerEvent) => {
      triggerBurst(e.clientX, e.clientY, 14);
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    let tick = 0;
    let lastFrame = 0;
    const render = (now: number) => {
      animId = requestAnimationFrame(render);
      if (document.hidden || now - lastFrame < 34) return;
      lastFrame = now;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        e.x += e.vx;
        e.y += e.vy;
        e.alpha += e.fade;
        if (e.alpha > 0.85 || e.alpha < 0.12) e.fade = -e.fade;
        if (e.x < 0 || e.x > canvas.width || e.y < 0 || e.y > canvas.height) {
          e.x = Math.random() * canvas.width;
          e.y = canvas.height + 6;
        }
        ctx.globalAlpha = Math.max(0, e.alpha * 0.72);
        ctx.drawImage(sprites[i % 3], e.x - e.size * 0.5, e.y - e.size * 0.5, e.size, e.size);
      }

      if (!prefersReducedMotion) {
        tick++;
        if (tick % 32 === 0 && panelRef?.current) {
          const r = panelRef.current.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            const ox = r.left + r.width / 2;
            const oy = r.top + r.height / 2;
            const ang = Math.random() * Math.PI * 2;
            const len = Math.random() * 80 + 45;
            arcs.push({
              x: ox,
              y: oy,
              tx: ox + Math.cos(ang) * len,
              ty: oy + Math.sin(ang) * len,
              life: 1,
              color: Math.random() > 0.5 ? themePalette.left : themePalette.right,
            });
          }
        }
      }

      sparks = sparks.filter((s) => s.alpha > 0.04);
      for (const s of sparks) {
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.93;
        s.vy *= 0.93;
        s.alpha -= s.decay;
        ctx.globalAlpha = Math.max(0, s.alpha);
        ctx.drawImage(sprites[s.colorIdx], s.x - s.size * 0.5, s.y - s.size * 0.5, s.size, s.size);
      }

      shockwaves = shockwaves.filter((w) => w.alpha > 0.04);
      ctx.strokeStyle = themePalette.left;
      ctx.lineWidth = 2;
      for (const w of shockwaves) {
        w.radius += w.speed;
        w.alpha = 1 - w.radius / w.maxRadius;
        ctx.globalAlpha = Math.max(0, w.alpha);
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      arcs = arcs.filter((a) => a.life > 0.06);
      ctx.lineWidth = 1.8;
      for (const a of arcs) {
        a.life -= 0.16;
        ctx.globalAlpha = Math.max(0, a.life);
        ctx.strokeStyle = a.color;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        const steps = 6;
        for (let i = 1; i <= steps; i++) {
          const p = i / steps;
          ctx.lineTo(
            a.x + (a.tx - a.x) * p + (Math.random() - 0.5) * 22,
            a.y + (a.ty - a.y) * p + (Math.random() - 0.5) * 22
          );
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [panelRef, hidden, themeKey]);

  if (hidden) return null;

  return (
    <canvas
      ref={canvasRef}
      data-testid="ember-canvas"
      className="pointer-events-none fixed inset-0 z-10 h-full w-full"
    />
  );
};
