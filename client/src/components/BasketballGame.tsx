import { useEffect, useRef, useCallback } from "react";
import { useTheme } from "@/contexts/ThemeContext";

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

interface Props {
  onGameEnd: (score: number) => void;
  roomMode?: boolean;
}

const GRAVITY = 0.45;
const HOOP_HEIGHT_RATIO = 0.30;
const BALL_START_Y_RATIO = 0.78;
const BALL_RADIUS = 14;
const HOOP_WIDTH = 52;
const RIM_THICKNESS = 5;
const MAX_MISSES = 3;
const POWER_SCALE = 0.022;

// Basketball orange — consistent regardless of theme
const BALL_ORANGE = "#E87722";
const BALL_SEAM = "rgba(0,0,0,0.55)";

export default function BasketballGame({ onGameEnd, roomMode }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState>({
    score: 0,
    streak: 0,
    misses: 0,
    phase: "idle",
    hoopX: 0.5,
    hoopDir: 1,
    hoopSpeed: 0,
  });
  const ballRef = useRef<Ball | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; active: boolean }>({ startX: 0, startY: 0, active: false });
  const rafRef = useRef<number>(0);
  const flashRef = useRef<{ color: string; alpha: number } | null>(null);
  // Net swish animation: 0 = still, 1 = full swish, decays to 0
  const netSwishRef = useRef<number>(0);
  const { theme } = useTheme();

  const isDark = theme === "dark";
  const FG = isDark ? "#ffffff" : "#000000";
  const BG = isDark ? "#0a0a0a" : "#fafafa";
  const HOOP_COLOR = isDark ? "#ffffff" : "#000000";

  const getCanvasSize = () => {
    const canvas = canvasRef.current;
    if (!canvas) return { w: 320, h: 480 };
    return { w: canvas.width, h: canvas.height };
  };

  const getHoopPos = useCallback(() => {
    const { w, h } = getCanvasSize();
    const state = stateRef.current;
    return {
      x: state.hoopX * w,
      y: h * HOOP_HEIGHT_RATIO,
    };
  }, []);

  const getBallStart = useCallback(() => {
    const { w, h } = getCanvasSize();
    return { x: w / 2, y: h * BALL_START_Y_RATIO };
  }, []);

  const resetBall = useCallback(() => {
    const { x, y } = getBallStart();
    ballRef.current = {
      x, y, vx: 0, vy: 0,
      radius: BALL_RADIUS,
      active: false,
      scored: false,
      missed: false,
      rotation: 0,
    };
  }, [getBallStart]);

  // Draw a proper basketball: orange circle + curved seam lines
  const drawBall = (ctx: CanvasRenderingContext2D, bx: number, by: number, r: number, rot: number) => {
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(rot);

    // Main orange body
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.05, 0, 0, r);
    grad.addColorStop(0, "#F5983A");
    grad.addColorStop(0.6, BALL_ORANGE);
    grad.addColorStop(1, "#C0520A");
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Seam lines — drawn as arcs to look 3D
    ctx.strokeStyle = BALL_SEAM;
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";

    // Horizontal seam (equator curve)
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.bezierCurveTo(-r * 0.5, -r * 0.25, r * 0.5, -r * 0.25, r, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.bezierCurveTo(-r * 0.5, r * 0.25, r * 0.5, r * 0.25, r, 0);
    ctx.stroke();

    // Vertical seam
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.25, -r * 0.5, r * 0.25, r * 0.5, 0, r);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(-r * 0.25, -r * 0.5, -r * 0.25, r * 0.5, 0, r);
    ctx.stroke();

    // Thin highlight
    ctx.beginPath();
    ctx.arc(-r * 0.28, -r * 0.28, r * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fill();

    ctx.restore();
  };

  // Draw net with optional swish animation (swish 0=still, 1=full bow)
  const drawNet = (ctx: CanvasRenderingContext2D, hoopX: number, hoopY: number, swish: number) => {
    const netTop = hoopY + 2;
    const netHeight = 28;
    const halfW = (HOOP_WIDTH - 16) / 2;
    const segments = 6;

    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.5;

    // Vertical strands — bow outward/downward based on swish
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const xTop = hoopX + (t - 0.5) * (HOOP_WIDTH - 16);
      const xBot = hoopX + (t - 0.5) * (HOOP_WIDTH - 16) * 0.45;
      const yBot = netTop + netHeight + swish * 10;
      // Mid control point dips down during swish
      const midX = (xTop + xBot) / 2 + (t - 0.5) * swish * 6;
      const midY = netTop + netHeight * 0.5 + swish * 14;
      ctx.beginPath();
      ctx.moveTo(xTop, netTop);
      ctx.quadraticCurveTo(midX, midY, xBot, yBot);
      ctx.stroke();
    }

    // Horizontal strands — 4 bands, compress spacing during swish
    const bands = 4;
    for (let i = 1; i <= bands; i++) {
      const tV = i / (bands + 1);
      const compress = 1 + swish * 0.4; // strands bunch toward bottom during swish
      const y = netTop + tV * netHeight * compress;
      const xSpread = halfW * (1 - tV * 0.5);
      ctx.beginPath();
      ctx.moveTo(hoopX - xSpread, y);
      ctx.lineTo(hoopX + xSpread, y);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  };

  // Draw square backboard with classic inner target box
  const drawBackboard = (ctx: CanvasRenderingContext2D, hoopX: number, hoopY: number) => {
    const rightRimX = hoopX + HOOP_WIDTH / 2;
    // Backboard: rectangle to the right of the right rim, mounted via arm
    const bbLeft = rightRimX + 6;
    const bbWidth = 14;
    const bbHeight = 52;
    const bbTop = hoopY - 36;

    // Board fill (slightly translucent of BG)
    ctx.fillStyle = BG;
    ctx.fillRect(bbLeft, bbTop, bbWidth, bbHeight);

    // Board border
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.85;
    ctx.strokeRect(bbLeft, bbTop, bbWidth, bbHeight);

    // Inner target box — the classic square marker on real backboards
    const boxPad = 3;
    const boxH = 20;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.strokeRect(
      bbLeft + boxPad,
      hoopY - boxH * 0.6,
      bbWidth - boxPad * 2,
      boxH
    );
    ctx.globalAlpha = 1;

    // Horizontal arm connecting rim to board
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(rightRimX, hoopY);
    ctx.lineTo(bbLeft, hoopY);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const { w, h } = { w: canvas.width, h: canvas.height };
    const state = stateRef.current;
    const ball = ballRef.current;
    const hoop = getHoopPos();
    const swish = netSwishRef.current;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    // Flash overlay
    if (flashRef.current && flashRef.current.alpha > 0) {
      ctx.globalAlpha = flashRef.current.alpha;
      ctx.fillStyle = flashRef.current.color;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      flashRef.current.alpha = Math.max(0, flashRef.current.alpha - 0.06);
    }

    // Backboard (draw before rims so rims appear on top)
    drawBackboard(ctx, hoop.x, hoop.y);

    // Left rim
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = RIM_THICKNESS;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(hoop.x - HOOP_WIDTH / 2, hoop.y);
    ctx.lineTo(hoop.x - HOOP_WIDTH / 2 + 8, hoop.y);
    ctx.stroke();

    // Right rim
    ctx.beginPath();
    ctx.moveTo(hoop.x + HOOP_WIDTH / 2, hoop.y);
    ctx.lineTo(hoop.x + HOOP_WIDTH / 2 - 8, hoop.y);
    ctx.stroke();

    // Net with swish animation
    drawNet(ctx, hoop.x, hoop.y, swish);

    // Decay swish animation
    if (netSwishRef.current > 0) {
      netSwishRef.current = Math.max(0, netSwishRef.current - 0.04);
    }

    // Ball — draw AFTER net so it appears in front while falling through
    if (ball) {
      drawBall(ctx, ball.x, ball.y, ball.radius, ball.rotation ?? 0);
    }

    // Swipe hint (idle)
    if (state.phase === "idle" && ball && !ball.active) {
      ctx.fillStyle = FG;
      ctx.globalAlpha = 0.35;
      ctx.font = `13px 'Courier New', monospace`;
      ctx.textAlign = "center";
      ctx.fillText("SWIPE UP TO SHOOT", w / 2, h * BALL_START_Y_RATIO + 34);
      ctx.globalAlpha = 1;
    }

    // Streak indicator
    if (state.streak > 0) {
      ctx.fillStyle = FG;
      ctx.globalAlpha = 0.6;
      ctx.font = `bold 12px 'Courier New', monospace`;
      ctx.textAlign = "left";
      ctx.fillText(`STREAK x${state.streak}`, 12, 28);
      ctx.globalAlpha = 1;
    }

    // Miss indicators
    for (let i = 0; i < MAX_MISSES; i++) {
      const filled = i < state.misses;
      ctx.strokeStyle = FG;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = filled ? 0.9 : 0.25;
      ctx.strokeRect(w - 18 - i * 16, 12, 10, 10);
      if (filled) {
        ctx.fillStyle = FG;
        ctx.fillRect(w - 17 - i * 16, 13, 8, 8);
      }
    }
    ctx.globalAlpha = 1;

    // Score
    ctx.fillStyle = FG;
    ctx.font = `bold 38px 'Courier New', monospace`;
    ctx.textAlign = "center";
    ctx.fillText(String(state.score), w / 2, h * 0.16);

  }, [isDark, BG, FG, HOOP_COLOR, getHoopPos]);

  const gameLoop = useCallback(() => {
    const state = stateRef.current;
    const ball = ballRef.current;
    const { w, h } = getCanvasSize();

    if (state.phase === "playing" && ball && ball.active) {
      ball.vy += GRAVITY;
      ball.x += ball.vx;
      ball.y += ball.vy;
      // Rotate ball as it travels
      ball.rotation = (ball.rotation ?? 0) + ball.vx * 0.07;

      const hoop = getHoopPos();
      const leftRimX = hoop.x - HOOP_WIDTH / 2;
      const rightRimX = hoop.x + HOOP_WIDTH / 2;
      const rimY = hoop.y;

      // Check scoring — ball passes through hoop center
      if (!ball.scored && !ball.missed) {
        if (ball.y >= rimY - 4 && ball.y <= rimY + 16 && ball.vy > 0) {
          if (ball.x > leftRimX + 8 && ball.x < rightRimX - 8) {
            ball.scored = true;
            ball.active = false;
            state.score += 1;
            state.streak += 1;
            // Trigger swish animation
            netSwishRef.current = 1.0;
            // Increase hoop speed on streak
            if (state.streak >= 3) {
              state.hoopSpeed = Math.min(0.006, 0.002 + (state.streak - 3) * 0.0008);
            }
            flashRef.current = { color: isDark ? "#ffffff" : "#000000", alpha: 0.10 };
            setTimeout(() => resetBall(), 380);
          }
        }

        // Rim collision (treat each rim tip as a point obstacle)
        const rimLeft = { x: leftRimX, y: rimY };
        const rimRight = { x: rightRimX, y: rimY };
        for (const rim of [rimLeft, rimRight]) {
          const dx = ball.x - rim.x;
          const dy = ball.y - rim.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < ball.radius + RIM_THICKNESS) {
            const nx = dx / dist;
            const ny = dy / dist;
            const dot = ball.vx * nx + ball.vy * ny;
            ball.vx = (ball.vx - 2 * dot * nx) * 0.55;
            ball.vy = (ball.vy - 2 * dot * ny) * 0.55;
            ball.x = rim.x + nx * (ball.radius + RIM_THICKNESS + 1);
            ball.y = rim.y + ny * (ball.radius + RIM_THICKNESS + 1);
          }
        }

        // Backboard collision — vertical face of the rectangular backboard
        const bbLeft = rightRimX + 6;
        const bbFace = bbLeft; // left face of board
        const bbTop = rimY - 36;
        const bbBottom = bbTop + 52;
        if (
          ball.x + ball.radius >= bbFace &&
          ball.x - ball.radius <= bbFace + 14 &&
          ball.y >= bbTop - ball.radius &&
          ball.y <= bbBottom + ball.radius
        ) {
          ball.vx = -Math.abs(ball.vx) * 0.6;
          ball.x = bbFace - ball.radius - 1;
        }

        // Ball out of bounds = miss
        if (ball.y > h + ball.radius * 2 || ball.x < -40 || ball.x > w + 40) {
          ball.missed = true;
          ball.active = false;
          state.streak = 0;
          state.misses += 1;
          if (state.misses >= MAX_MISSES) {
            state.phase = "ended";
            onGameEnd(state.score);
            return;
          }
          setTimeout(() => resetBall(), 400);
        }
      }

      // Hoop movement
      if (state.hoopSpeed > 0) {
        state.hoopX += state.hoopDir * state.hoopSpeed;
        if (state.hoopX > 0.82 || state.hoopX < 0.18) {
          state.hoopDir *= -1;
        }
      }
    }

    draw();
    rafRef.current = requestAnimationFrame(gameLoop);
  }, [draw, getHoopPos, isDark, onGameEnd, resetBall]);

  const startGame = useCallback(() => {
    stateRef.current = {
      score: 0,
      streak: 0,
      misses: 0,
      phase: "playing",
      hoopX: 0.5,
      hoopDir: 1,
      hoopSpeed: 0,
    };
    resetBall();
  }, [resetBall]);

  const shoot = useCallback((endX: number, endY: number) => {
    const ball = ballRef.current;
    const state = stateRef.current;
    if (!ball || ball.active || state.phase !== "playing") return;
    const { startX, startY } = dragRef.current;
    const dx = startX - endX;
    const dy = startY - endY;
    if (Math.abs(dy) < 5) return;
    ball.active = true;
    ball.vx = dx * POWER_SCALE;
    ball.vy = -Math.sqrt(Math.abs(dy)) * 0.95;
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const scaleX = canvasRef.current!.width / rect.width;
    const scaleY = canvasRef.current!.height / rect.height;
    dragRef.current = {
      startX: (e.clientX - rect.left) * scaleX,
      startY: (e.clientY - rect.top) * scaleY,
      active: true,
    };
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    const rect = canvasRef.current!.getBoundingClientRect();
    const scaleX = canvasRef.current!.width / rect.width;
    const scaleY = canvasRef.current!.height / rect.height;
    const endX = (e.clientX - rect.left) * scaleX;
    const endY = (e.clientY - rect.top) * scaleY;
    if (stateRef.current.phase === "idle") {
      startGame();
    }
    shoot(endX, endY);
  }, [shoot, startGame]);

  useEffect(() => {
    resetBall();
    rafRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [gameLoop, resetBall]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.parentElement!.getBoundingClientRect();
      canvas.width = Math.floor(rect.width);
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
