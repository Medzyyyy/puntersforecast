import { useEffect, useRef, useCallback, useState } from "react";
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
  const { theme } = useTheme();

  const isDark = theme === "dark";
  const FG = isDark ? "#ffffff" : "#000000";
  const BG = isDark ? "#0a0a0a" : "#fafafa";
  const HOOP_COLOR = isDark ? "#ffffff" : "#000000";
  const BALL_FILL = isDark ? "#ffffff" : "#1a1a1a";
  const TRAIL_COLOR = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";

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
    };
  }, [getBallStart]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const { w, h } = { w: canvas.width, h: canvas.height };
    const state = stateRef.current;
    const ball = ballRef.current;
    const hoop = getHoopPos();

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

    // Hoop — backboard (thick vertical board behind right rim)
    const bbX = hoop.x + HOOP_WIDTH / 2 + 6;
    const bbTop = hoop.y - 22;
    const bbBottom = hoop.y + 10;
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = 5;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(bbX, bbTop);
    ctx.lineTo(bbX, bbBottom);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Hoop — left rim
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = RIM_THICKNESS;
    ctx.beginPath();
    ctx.moveTo(hoop.x - HOOP_WIDTH / 2, hoop.y);
    ctx.lineTo(hoop.x - HOOP_WIDTH / 2 + 8, hoop.y);
    ctx.stroke();

    // Hoop — right rim
    ctx.beginPath();
    ctx.moveTo(hoop.x + HOOP_WIDTH / 2, hoop.y);
    ctx.lineTo(hoop.x + HOOP_WIDTH / 2 - 8, hoop.y);
    ctx.stroke();

    // Hoop — net lines
    ctx.strokeStyle = HOOP_COLOR;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.4;
    const netTop = hoop.y + 2;
    const netBottom = hoop.y + 26;
    const segments = 5;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const xOffset = (t - 0.5) * (HOOP_WIDTH - 16);
      ctx.beginPath();
      ctx.moveTo(hoop.x + xOffset, netTop);
      ctx.lineTo(hoop.x + xOffset * 0.6, netBottom);
      ctx.stroke();
    }
    // Horizontal net strands
    for (let i = 0; i < 3; i++) {
      const t = (i + 1) / 4;
      const y = netTop + t * (netBottom - netTop);
      const xSpread = ((HOOP_WIDTH - 16) / 2) * (1 - t * 0.35);
      ctx.beginPath();
      ctx.moveTo(hoop.x - xSpread, y);
      ctx.lineTo(hoop.x + xSpread, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Ball
    if (ball) {
      ctx.fillStyle = BALL_FILL;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
      ctx.fill();
      // Crosshatch on ball
      ctx.strokeStyle = isDark ? "rgba(0,0,0,0.4)" : "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.radius, 0.2, Math.PI + 0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.radius - 4, Math.PI * 0.8, Math.PI * 1.8);
      ctx.stroke();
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

    // Drag arrow
    if (dragRef.current.active && ball && !ball.active) {
      const { startX, startY } = dragRef.current;
      ctx.strokeStyle = FG;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(ball.x, ball.y);
      ctx.lineTo(startX, startY);
      ctx.stroke();
      ctx.setLineDash([]);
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
    const missMaxWidth = 60;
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

  }, [isDark, BG, FG, HOOP_COLOR, BALL_FILL, TRAIL_COLOR, getHoopPos]);

  const gameLoop = useCallback(() => {
    const state = stateRef.current;
    const ball = ballRef.current;
    const { w, h } = getCanvasSize();

    if (state.phase === "playing" && ball && ball.active) {
      ball.vy += GRAVITY;
      ball.x += ball.vx;
      ball.y += ball.vy;

      const hoop = getHoopPos();
      const leftRimX = hoop.x - HOOP_WIDTH / 2;
      const rightRimX = hoop.x + HOOP_WIDTH / 2;
      const rimY = hoop.y;

      // Check scoring — ball passes through hoop center
      if (!ball.scored && !ball.missed) {
        if (ball.y >= rimY - 4 && ball.y <= rimY + 16 && ball.vy > 0) {
          if (ball.x > leftRimX + 8 && ball.x < rightRimX - 8) {
            // SCORE
            ball.scored = true;
            ball.active = false;
            state.score += 1;
            state.streak += 1;
            // Increase hoop speed based on streak
            if (state.streak >= 3) {
              state.hoopSpeed = Math.min(0.006, 0.002 + (state.streak - 3) * 0.0008);
            }
            flashRef.current = { color: isDark ? "#ffffff" : "#000000", alpha: 0.12 };
            setTimeout(() => resetBall(), 350);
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

        // Backboard collision — vertical surface to the right of right rim
        const bbX = rightRimX + 6; // matches draw: hoop.x + HOOP_WIDTH/2 + 6
        const bbTop = rimY - 22;
        const bbBottom = rimY + 10;
        const bbThickness = 4;
        if (
          ball.x + ball.radius >= bbX - bbThickness &&
          ball.x - ball.radius <= bbX + bbThickness &&
          ball.y >= bbTop - ball.radius &&
          ball.y <= bbBottom + ball.radius
        ) {
          // Reflect horizontal velocity (bounce off the board face)
          ball.vx = -Math.abs(ball.vx) * 0.6;
          ball.x = bbX - bbThickness - ball.radius - 1;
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
    const { w } = getCanvasSize();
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

  // Pointer events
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

  // Resize canvas to container
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.parentElement!.getBoundingClientRect();
      canvas.width = Math.floor(rect.width);
      canvas.height = Math.floor(Math.min(rect.height, window.innerHeight * 0.65));
      // Re-center ball and hoop after resize
      const state = stateRef.current;
      state.hoopX = 0.5;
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
