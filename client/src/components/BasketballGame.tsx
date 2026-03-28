import { useEffect, useRef, useCallback } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import ballPngUrl from "@assets/12848-removebg-preview_1774693310025.png";

interface GameState {
  score: number;
  streak: number;
  misses: number;
  phase: "idle" | "playing" | "ended";
  hoopX: number;
  hoopDir: number;
  hoopSpeed: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  active: boolean;
  scored: boolean;
  missed: boolean;
  rotation: number;
}

interface HoopLayout {
  centerX: number;
  bbLeft: number;
  bbRight: number;
  bbTop: number;
  bbBottom: number;
  bbW: number;
  bbH: number;
  rimY: number;
  leftRimX: number;
  rightRimX: number;
  rimW: number;
}

interface Props {
  onGameEnd: (score: number) => void;
  roomMode?: boolean;
}

const GRAVITY       = 0.42;
const BALL_START_Y  = 0.79;
const RIM_THICKNESS = 8;
const MAX_MISSES    = 3;
const POWER_SCALE   = 0.022;
const NET_BASE_H    = 16;   // compact net height

// Backboard geometry (ratios of canvas size)
const BB_WIDTH_RATIO  = 0.72;
const BB_HEIGHT_RATIO = 0.22;
const BB_TOP_RATIO    = 0.06;
const RIM_INSET       = 18;

export default function BasketballGame({ onGameEnd }: Props) {
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const stateRef    = useRef<GameState>({
    score: 0, streak: 0, misses: 0,
    phase: "idle",
    hoopX: 0.5, hoopDir: 1, hoopSpeed: 0,
  });
  const ballRef     = useRef<Ball | null>(null);
  const ballImgRef  = useRef<HTMLImageElement | null>(null);
  const dragRef     = useRef({ startX: 0, startY: 0, active: false });
  const rafRef      = useRef<number>(0);
  const flashRef    = useRef<{ color: string; alpha: number } | null>(null);
  const netSwishRef = useRef<number>(0);
  const { theme }   = useTheme();

  const isDark = theme === "dark";
  const FG     = isDark ? "#ffffff" : "#000000";
  const BG     = isDark ? "#0a0a0a" : "#fafafa";
  const MONO   = isDark ? "#ffffff" : "#000000";

  // ── preload ball image ────────────────────────────────────────────────────────
  useEffect(() => {
    const img = new Image();
    img.src = ballPngUrl;
    ballImgRef.current = img;
  }, []);

  // ── helpers ──────────────────────────────────────────────────────────────────

  const getSize = () => {
    const c = canvasRef.current;
    return c ? { w: c.width, h: c.height } : { w: 320, h: 480 };
  };

  const getHoopLayout = useCallback((): HoopLayout => {
    const { w, h } = getSize();
    const centerX   = stateRef.current.hoopX * w;
    const bbW       = w * BB_WIDTH_RATIO;
    const bbH       = h * BB_HEIGHT_RATIO;
    const bbTop     = h * BB_TOP_RATIO;
    const bbBottom  = bbTop + bbH;
    const bbLeft    = centerX - bbW / 2;
    const bbRight   = centerX + bbW / 2;
    const rimW      = bbW - RIM_INSET * 2;
    const leftRimX  = centerX - rimW / 2;
    const rightRimX = centerX + rimW / 2;
    const rimY      = bbBottom;
    return { centerX, bbLeft, bbRight, bbTop, bbBottom, bbW, bbH, rimY, leftRimX, rightRimX, rimW };
  }, []);

  const getBallRadius = useCallback(() => {
    const L = getHoopLayout();
    // Ball diameter ≈ 18% of rim opening, clamped to reasonable px range
    return Math.max(13, Math.min(24, Math.round(L.rimW * 0.09)));
  }, [getHoopLayout]);

  const getBallStart = useCallback(() => {
    const { w, h } = getSize();
    return { x: w / 2, y: h * BALL_START_Y };
  }, []);

  const resetBall = useCallback(() => {
    const { x, y } = getBallStart();
    const r = getBallRadius();
    ballRef.current = { x, y, vx: 0, vy: 0, radius: r, active: false, scored: false, missed: false, rotation: 0 };
  }, [getBallStart, getBallRadius]);

  // ── draw helpers ─────────────────────────────────────────────────────────────

  const drawBall = useCallback((ctx: CanvasRenderingContext2D, bx: number, by: number, r: number, rot: number) => {
    const img = ballImgRef.current;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(rot);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -r, -r, r * 2, r * 2);
    } else {
      // Fallback while image loads
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = "#E87722";
      ctx.fill();
    }
    ctx.restore();
  }, []);

  const drawBackboard = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout) => {
    const { bbLeft, bbTop, bbW, bbH, centerX } = l;

    // Fill with BG so ball appears cleanly against board area
    ctx.fillStyle = BG;
    ctx.fillRect(bbLeft, bbTop, bbW, bbH);

    // Board border
    ctx.strokeStyle = MONO;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.9;
    ctx.strokeRect(bbLeft, bbTop, bbW, bbH);
    ctx.globalAlpha = 1;

    // Inner target box
    const boxW    = bbW * 0.38;
    const boxH    = bbH * 0.42;
    const boxLeft = centerX - boxW / 2;
    const boxTop  = bbTop + bbH * 0.30;
    ctx.strokeStyle = MONO;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.45;
    ctx.strokeRect(boxLeft, boxTop, boxW, boxH);
    ctx.globalAlpha = 1;

    // Support bracket
    const bracketH = 10;
    ctx.strokeStyle = MONO;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(centerX, l.bbBottom);
    ctx.lineTo(centerX, l.bbBottom + bracketH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(centerX - 10, l.bbBottom + bracketH);
    ctx.lineTo(centerX + 10, l.bbBottom + bracketH);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }, [BG, MONO]);

  const drawRim = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout) => {
    const { leftRimX, rightRimX, rimY, rimW } = l;

    // Depth oval
    ctx.beginPath();
    ctx.ellipse(l.centerX, rimY + 4, rimW / 2, 3, 0, 0, Math.PI * 2);
    ctx.fillStyle = MONO;
    ctx.globalAlpha = 0.1;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Rim bar
    ctx.strokeStyle = MONO;
    ctx.lineWidth = RIM_THICKNESS;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(leftRimX, rimY);
    ctx.lineTo(rightRimX, rimY);
    ctx.stroke();
  }, [MONO]);

  const drawNet = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout, swish: number) => {
    const { leftRimX, rightRimX, rimY, rimW, centerX } = l;
    // Compact net: 16px base, bows +8px on swish
    const netH     = NET_BASE_H + swish * 8;
    const topHalfW = rimW / 2;
    const botHalfW = rimW * 0.22;
    const strands  = 7;

    ctx.strokeStyle = MONO;
    ctx.lineWidth   = 1.0;
    ctx.globalAlpha = 0.45;

    // Vertical strands
    for (let i = 0; i <= strands; i++) {
      const t    = i / strands;
      const xTop = leftRimX + t * (rightRimX - leftRimX);
      const xBot = centerX + (t - 0.5) * botHalfW * 2;
      const midX = xTop + (xBot - xTop) * 0.5 + (t - 0.5) * swish * 4;
      const midY = rimY + netH * 0.55 + swish * 5;
      ctx.beginPath();
      ctx.moveTo(xTop, rimY);
      ctx.quadraticCurveTo(midX, midY, xBot, rimY + netH);
      ctx.stroke();
    }

    // Horizontal bands — 3 rows for compact height
    const bands = 3;
    for (let i = 1; i <= bands; i++) {
      const tV   = i / (bands + 1);
      const yRow = rimY + tV * netH * (1 + swish * 0.3);
      const xSpan = topHalfW * (1 - tV * 0.65);
      ctx.beginPath();
      ctx.moveTo(centerX - xSpan, yRow);
      ctx.lineTo(centerX + xSpan, yRow);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }, [MONO]);

  // ── main draw ─────────────────────────────────────────────────────────────────

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx   = canvas.getContext("2d")!;
    const { w, h } = { w: canvas.width, h: canvas.height };
    const state = stateRef.current;
    const ball  = ballRef.current;
    const L     = getHoopLayout();
    const swish = netSwishRef.current;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    // Flash overlay
    if (flashRef.current && flashRef.current.alpha > 0) {
      ctx.globalAlpha = flashRef.current.alpha;
      ctx.fillStyle   = flashRef.current.color;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      flashRef.current.alpha = Math.max(0, flashRef.current.alpha - 0.055);
    }

    // Backboard (fills with BG so scored ball visible against it)
    drawBackboard(ctx, L);

    // Net behind rim
    drawNet(ctx, L, swish);

    // Rim on top of net
    drawRim(ctx, L);

    // Decay swish
    if (netSwishRef.current > 0) {
      netSwishRef.current = Math.max(0, netSwishRef.current - 0.035);
    }

    // Ball always drawn on top
    if (ball) {
      drawBall(ctx, ball.x, ball.y, ball.radius, ball.rotation);
    }

    // Swipe hint
    if (state.phase === "idle" && ball && !ball.active) {
      ctx.fillStyle   = FG;
      ctx.globalAlpha = 0.32;
      ctx.font        = `12px 'Courier New', monospace`;
      ctx.textAlign   = "center";
      ctx.fillText("SWIPE UP TO SHOOT", w / 2, h * BALL_START_Y + 34);
      ctx.globalAlpha = 1;
    }

    // Streak badge
    if (state.streak > 0) {
      ctx.fillStyle   = FG;
      ctx.globalAlpha = 0.6;
      ctx.font        = `bold 11px 'Courier New', monospace`;
      ctx.textAlign   = "left";
      ctx.fillText(`STREAK x${state.streak}`, 12, 26);
      ctx.globalAlpha = 1;
    }

    // Miss indicators (top-right squares)
    for (let i = 0; i < MAX_MISSES; i++) {
      const filled = i < state.misses;
      ctx.strokeStyle = FG;
      ctx.lineWidth   = 1.5;
      ctx.globalAlpha = filled ? 0.9 : 0.22;
      ctx.strokeRect(w - 18 - i * 16, 12, 10, 10);
      if (filled) { ctx.fillStyle = FG; ctx.fillRect(w - 17 - i * 16, 13, 8, 8); }
    }
    ctx.globalAlpha = 1;

    // Score
    const scoreY = L.bbBottom + (h * BALL_START_Y - L.bbBottom) * 0.38;
    ctx.fillStyle = FG;
    ctx.font      = `bold 44px 'Courier New', monospace`;
    ctx.textAlign = "center";
    ctx.fillText(String(state.score), w / 2, scoreY);

  }, [isDark, BG, FG, getHoopLayout, drawBackboard, drawNet, drawRim, drawBall]);

  // ── game loop ─────────────────────────────────────────────────────────────────

  const gameLoop = useCallback(() => {
    const state = stateRef.current;
    const ball  = ballRef.current;
    const { h, w } = getSize();

    if (state.phase === "playing" && ball && ball.active) {
      ball.vy       += GRAVITY;
      ball.x        += ball.vx;
      ball.y        += ball.vy;
      ball.rotation += ball.vx * 0.06;

      const L = getHoopLayout();
      const { leftRimX, rightRimX, rimY } = L;

      // ── Backboard top ceiling (applies always — scored or not) ─────────────
      if (ball.vy < 0 && ball.y - ball.radius <= L.bbTop) {
        ball.vy  = Math.abs(ball.vy) * 0.55;
        ball.vx *= 0.7;
        ball.y   = L.bbTop + ball.radius + 1;
      }

      if (!ball.scored && !ball.missed) {

        // ── Scoring: ball passes through rim opening going UPWARD ────────────
        if (ball.vy < 0 && ball.y >= rimY - ball.radius * 1.5 && ball.y <= rimY + ball.radius) {
          if (ball.x > leftRimX + ball.radius && ball.x < rightRimX - ball.radius) {
            ball.scored = true;
            // Keep ball.active = true so it continues through the hoop visually
            state.score  += 1;
            state.streak += 1;
            netSwishRef.current = 1.0;
            if (state.streak >= 3) {
              state.hoopSpeed = Math.min(0.005, 0.0015 + (state.streak - 3) * 0.0007);
            }
            flashRef.current = { color: isDark ? "#ffffff" : "#000000", alpha: 0.10 };
          }
        }

        // ── Rim tip collisions ───────────────────────────────────────────────
        for (const rim of [{ x: leftRimX, y: rimY }, { x: rightRimX, y: rimY }]) {
          const dx   = ball.x - rim.x;
          const dy   = ball.y - rim.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < ball.radius + RIM_THICKNESS / 2) {
            const nx  = dx / dist, ny = dy / dist;
            const dot = ball.vx * nx + ball.vy * ny;
            ball.vx   = (ball.vx - 2 * dot * nx) * 0.5;
            ball.vy   = (ball.vy - 2 * dot * ny) * 0.5;
            ball.x    = rim.x + nx * (ball.radius + RIM_THICKNESS / 2 + 1);
            ball.y    = rim.y + ny * (ball.radius + RIM_THICKNESS / 2 + 1);
          }
        }

        // ── Miss: ball exits below or off sides ──────────────────────────────
        if (ball.y > h + ball.radius * 2 || ball.x < -50 || ball.x > w + 50) {
          ball.missed  = true;
          ball.active  = false;
          state.streak = 0;
          state.misses += 1;
          if (state.misses >= MAX_MISSES) {
            state.phase = "ended";
            onGameEnd(state.score);
            return;
          }
          setTimeout(() => resetBall(), 400);
        }

      } else if (ball.scored && ball.active) {
        // ── Scored ball: travels through hoop, bounces off board, falls off-screen
        // Exit via bottom only — guarantees full down-through-net visual
        if (ball.y > h + ball.radius * 2) {
          ball.active = false;
          resetBall();
        }
        // Keep ball within horizontal canvas bounds so it doesn't stray off sides
        if (ball.x < ball.radius) { ball.x = ball.radius; ball.vx = Math.abs(ball.vx) * 0.5; }
        if (ball.x > w - ball.radius) { ball.x = w - ball.radius; ball.vx = -Math.abs(ball.vx) * 0.5; }
      }

      // ── Hoop movement on streak ────────────────────────────────────────────
      if (state.hoopSpeed > 0) {
        state.hoopX += state.hoopDir * state.hoopSpeed;
        if (state.hoopX > 0.62 || state.hoopX < 0.38) {
          state.hoopDir *= -1;
        }
      }
    }

    draw();
    rafRef.current = requestAnimationFrame(gameLoop);
  }, [draw, getHoopLayout, isDark, onGameEnd, resetBall]);

  // ── controls ──────────────────────────────────────────────────────────────────

  const startGame = useCallback(() => {
    stateRef.current = { score: 0, streak: 0, misses: 0, phase: "playing", hoopX: 0.5, hoopDir: 1, hoopSpeed: 0 };
    resetBall();
  }, [resetBall]);

  const shoot = useCallback((endX: number, endY: number) => {
    const ball  = ballRef.current;
    const state = stateRef.current;
    if (!ball || ball.active || state.phase !== "playing") return;
    const { startX, startY } = dragRef.current;
    const dx = startX - endX;
    const dy = startY - endY;
    if (Math.abs(dy) < 5) return;
    ball.active = true;
    ball.vx     = dx * POWER_SCALE;
    ball.vy     = -Math.sqrt(Math.abs(dy)) * 0.96;
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect   = canvasRef.current!.getBoundingClientRect();
    const scaleX = canvasRef.current!.width  / rect.width;
    const scaleY = canvasRef.current!.height / rect.height;
    dragRef.current = {
      startX: (e.clientX - rect.left) * scaleX,
      startY: (e.clientY - rect.top)  * scaleY,
      active: true,
    };
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    const rect   = canvasRef.current!.getBoundingClientRect();
    const scaleX = canvasRef.current!.width  / rect.width;
    const scaleY = canvasRef.current!.height / rect.height;
    const endX   = (e.clientX - rect.left) * scaleX;
    const endY   = (e.clientY - rect.top)  * scaleY;
    if (stateRef.current.phase === "idle") startGame();
    shoot(endX, endY);
  }, [shoot, startGame]);

  // ── lifecycle ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    resetBall();
    rafRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [gameLoop, resetBall]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect    = canvas.parentElement!.getBoundingClientRect();
      canvas.width  = Math.floor(rect.width);
      canvas.height = Math.floor(Math.min(rect.height, window.innerHeight * 0.65));
      stateRef.current.hoopX = 0.5;
      resetBall();
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resetBall]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full touch-none cursor-crosshair select-none"
      style={{ display: "block" }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      data-testid="canvas-basketball-game"
    />
  );
}
