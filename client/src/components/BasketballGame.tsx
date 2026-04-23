import { useEffect, useRef, useCallback, memo } from "react";
import type { RefObject } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import ballPngUrl  from "@assets/12848-removebg-preview_1774775961464.png";

const AUDIO_FILES = {
  swish:  "/swish.mp3",
  rim:    "/hit_the_rim.mp3",
  bounce: "/bounce.mp3",
} as const;

interface GameState {
  score: number;
  streak: number;
  misses: number;
  phase: "idle" | "playing" | "ended";
  hoopX: number;
  hoopDir: number;
  hoopSpeed: number;
  timeLeft?: number; // ms remaining in timed mode (updated each frame)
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
  bounces: number;   // floor-bounce counter
  peakY: number;          // highest point reached (min y during flight)
  launchY: number;        // y at launch — fixed reference for size calc
  peakYEstimate: number;  // kinematic peak estimate at launch: launchY - vy²/(2×g)
  sizeLockedY: number | null; // null = free; y value frozen at first rim/floor contact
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

export interface GhostBall {
  userId: string;
  x: number;
  y: number;
  rotation: number;
  active: boolean;
  // Client-side interpolated render positions — mutated each frame by the game loop
  renderX?: number;
  renderY?: number;
  renderRotation?: number;
  // Velocity extrapolation state (set by network handler in Play.tsx)
  // prev* + recvTime let the render loop estimate velocity and predict where
  // the ball should be *right now* between packets, instead of always lagging
  // one update behind the last known position.
  prevX?: number;
  prevY?: number;
  prevRotation?: number;
  prevRecvTime?: number;
  recvTime?: number;
}

interface Props {
  onGameEnd: (score: number) => void;
  roomMode?: boolean;
  ghostBallsRef?: RefObject<GhostBall[]>;
  onBallUpdate?: (x: number, y: number, rotation: number, active: boolean, score: number) => void;
  gameMode?: "classic" | "timed";
  timeLimitSeconds?: number;
}

const GRAVITY         = 0.42;
const PHYSICS_STEP_MS = 1000 / 60; // cap physics to 60fps — prevents speedup on 90/120Hz displays
const RIM_THICKNESS   = 8;
const MAX_MISSES      = 3;
const POWER_SCALE     = 0.014;
const NET_BASE_H      = 48;     // doubled net length
const RIM_COLOR       = "#e63c3c"; // red rim
const FLOOR_Y_RATIO   = 0.91;   // floor at 91% of the court reference height
const COURT_H_RATIO   = 1.4;    // court reference height = width × 1.4 (anchors court to bottom, extra height = sky)

// Hoop geometry — board is derived from rim, not the other way around
const RIM_W_RATIO       = 0.18;  // rim opening = 18% of canvas width (widened so ball fits cleanly)
const BOARD_TO_RIM_RATIO = 3.0;  // board is 3× the rim width (proportional)
const BB_HEIGHT_RATIO   = 0.22;
const BB_TOP_RATIO      = 0.06;

const BasketballGame = memo(function BasketballGame({ onGameEnd, ghostBallsRef, onBallUpdate, gameMode = "classic", timeLimitSeconds = 60 }: Props) {
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const stateRef    = useRef<GameState>({
    score: 0, streak: 0, misses: 0,
    phase: "idle",
    hoopX: 0.5, hoopDir: 1, hoopSpeed: 0,
  });
  const ballRef           = useRef<Ball | null>(null);
  const ballImgRef        = useRef<HTMLImageElement | null>(null);
  const dragRef           = useRef({ startX: 0, startY: 0, active: false });
  const currentPointerRef = useRef({ x: 0, y: 0 }); // current finger position during drag (for guide)
  const rafRef            = useRef<number>(0);
  const flashRef          = useRef<{ color: string; alpha: number } | null>(null);
  const netSwishRef       = useRef<number>(0);
  // Difficulty scaling — shrinks hoop + ball by 20% every 10 points (multiplicative, unbounded)
  const hoopScaleRef          = useRef<number>(1.0);
  const lastScaleMilestoneRef = useRef<number>(0); // last 10-pt milestone that triggered a shrink
  const pendingScaleRef       = useRef<number | null>(null); // deferred scale — applied on next ball spawn
  const levelUpLabelRef       = useRef<{ text: string; alpha: number } | null>(null);
  const cssSizeRef        = useRef({ w: 320, h: 480 });
  const lastBallEmitRef       = useRef<number>(0); // throttle onBallUpdate to ~15fps
  const lastPhysicsTimestamp  = useRef<number>(0); // fixed-timestep: cap physics to 60fps
  // Audio — Web Audio API
  const audioCtxRef       = useRef<AudioContext | null>(null);
  const swishBufRef       = useRef<AudioBuffer | null>(null);
  const rimBufRef         = useRef<AudioBuffer | null>(null);
  const bounceBufRef      = useRef<AudioBuffer | null>(null);
  const rimCooldownRef    = useRef<[number, number]>([0, 0]); // per-post: [left, right]
  const bounceCooldownRef = useRef<number>(0);
  // Stable refs so gameLoop never needs to recreate when parent re-renders with new callbacks
  const onGameEndRef    = useRef(onGameEnd);
  const onBallUpdateRef = useRef(onBallUpdate);
  useEffect(() => { onGameEndRef.current    = onGameEnd;    }, [onGameEnd]);
  useEffect(() => { onBallUpdateRef.current = onBallUpdate; }, [onBallUpdate]);
  // Timed mode refs — stored as refs to avoid gameLoop recreation on prop change
  const gameModeRef      = useRef<"classic" | "timed">(gameMode);
  const timeLimitSecRef  = useRef<number>(timeLimitSeconds);
  const gameStartMsRef   = useRef<number>(0);
  const timeLeftMsRef    = useRef<number>(timeLimitSeconds * 1000);
  useEffect(() => { gameModeRef.current     = gameMode;         }, [gameMode]);
  useEffect(() => { timeLimitSecRef.current = timeLimitSeconds; }, [timeLimitSeconds]);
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

  // ── Web Audio API: create context + decode buffers ───────────────────────────
  useEffect(() => {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    audioCtxRef.current = ctx;
    const load = (url: string) =>
      fetch(url)
        .then(r => r.arrayBuffer())
        .then(ab => ctx.decodeAudioData(ab))
        .catch(() => null);
    load(AUDIO_FILES.swish).then(b  => { swishBufRef.current  = b; });
    load(AUDIO_FILES.rim).then(b    => { rimBufRef.current    = b; });
    load(AUDIO_FILES.bounce).then(b => { bounceBufRef.current = b; });
    return () => { ctx.close(); };
  }, []);

  const playSound = useCallback((buf: AudioBuffer | null) => {
    const ctx = audioCtxRef.current;
    if (!ctx || !buf) return;
    const doPlay = () => {
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (_) { /* ignore */ }
    };
    if (ctx.state === "suspended") {
      ctx.resume().then(doPlay).catch(() => {});
    } else {
      doPlay();
    }
  }, []);

  // ── helpers ───────────────────────────────────────────────────────────────────

  const getSize = () => cssSizeRef.current;

  const getHoopLayout = useCallback((): HoopLayout => {
    const { w, h } = getSize();
    const courtH    = w * COURT_H_RATIO;
    const centerX   = stateRef.current.hoopX * w;
    const scale     = hoopScaleRef.current;              // difficulty shrink factor (1.0 → 0.8 → 0.64 …)
    const rimW      = w * RIM_W_RATIO * scale;           // rim drives everything
    const bbW       = rimW * BOARD_TO_RIM_RATIO;         // board proportional to rim
    const bbH       = courtH * BB_HEIGHT_RATIO * scale;  // board height also scales
    // Board stays at the same fixed vertical anchor — it shrinks in place
    const bbTop     = h - courtH * (1 - BB_TOP_RATIO);
    const bbBottom  = bbTop + bbH;
    const bbLeft    = centerX - bbW / 2;
    const bbRight   = centerX + bbW / 2;
    const leftRimX  = centerX - rimW / 2;
    const rightRimX = centerX + rimW / 2;
    const rimY      = bbBottom;
    return { centerX, bbLeft, bbRight, bbTop, bbBottom, bbW, bbH, rimY, leftRimX, rightRimX, rimW };
  }, []);

  const getBallRadius = useCallback(() => {
    const { w } = getSize();
    // Ball radius derived from the UNSCALED rim width — ball stays the same size in player's hand
    // regardless of how much the hoop has shrunk. Clamped 12-20px.
    return Math.max(12, Math.min(20, Math.round(w * RIM_W_RATIO * 0.38)));
  }, []);

  // Fixed floor — ball spawn, physics collisions, and shot power always use this.
  // Never changes with difficulty so the ball always sits at the same screen position.
  const getBaseFloorY = useCallback(() => {
    const { w, h } = getSize();
    const courtH = w * COURT_H_RATIO;
    return Math.floor(h - courtH * (1 - FLOOR_Y_RATIO));
  }, []);

  // Visual floor line only — rises toward the rim 20% per scale step.
  // Nothing physics-related should use this.
  const getFloorY = useCallback(() => {
    const { w, h } = getSize();
    const courtH    = w * COURT_H_RATIO;
    const scale     = hoopScaleRef.current;
    const baseFloorY = h - courtH * (1 - FLOOR_Y_RATIO);
    const rimYBase  = h - courtH * (1 - BB_TOP_RATIO) + courtH * BB_HEIGHT_RATIO;
    return Math.floor(rimYBase + (baseFloorY - rimYBase) * scale);
  }, []);

  const resetBall = useCallback(() => {
    // Apply any scale change that was deferred from the last milestone score
    if (pendingScaleRef.current !== null) {
      hoopScaleRef.current    = pendingScaleRef.current;
      pendingScaleRef.current = null;
    }
    const { w } = getSize();
    const r      = getBallRadius();
    const baseFloorY = getBaseFloorY(); // always fixed — ball spawn never rises with difficulty
    ballRef.current = {
      x: w / 2, y: baseFloorY - r,
      vx: 0, vy: 0,
      radius: r,
      active: false, scored: false, missed: false,
      rotation: 0, bounces: 0, peakY: baseFloorY - r, launchY: baseFloorY - r, peakYEstimate: baseFloorY - r, sizeLockedY: null,
    };
  }, [getBallRadius, getBaseFloorY]);

  // ── draw helpers ──────────────────────────────────────────────────────────────

  const drawBall = useCallback((ctx: CanvasRenderingContext2D, bx: number, by: number, r: number, rot: number) => {
    const img = ballImgRef.current;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(rot);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -r, -r, r * 2, r * 2);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = "#E87722";
      ctx.fill();
      ctx.strokeStyle = "#7A3500";
      ctx.lineWidth = Math.max(1, r * 0.09);
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.6, -r * 0.1); ctx.bezierCurveTo(-r * 0.3, -r * 0.7, r * 0.3, -r * 0.7, r * 0.6, -r * 0.1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.6,  r * 0.1); ctx.bezierCurveTo(-r * 0.3,  r * 0.7, r * 0.3,  r * 0.7, r * 0.6,  r * 0.1); ctx.stroke();
    }
    ctx.restore();
  }, []);

  const drawFloor = useCallback((ctx: CanvasRenderingContext2D, w: number, floorY: number) => {
    ctx.strokeStyle = MONO;
    ctx.lineWidth   = 1.5;
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }, [MONO]);

  const drawBackboard = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout) => {
    const { bbLeft, bbTop, bbW, bbH, centerX } = l;

    ctx.fillStyle = BG;
    ctx.fillRect(bbLeft, bbTop, bbW, bbH);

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
    ctx.strokeStyle = MONO;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(centerX, l.bbBottom);
    ctx.lineTo(centerX, l.bbBottom + 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(centerX - 10, l.bbBottom + 10);
    ctx.lineTo(centerX + 10, l.bbBottom + 10);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }, [BG, MONO]);

  const drawRimBack = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout) => {
    const { leftRimX, rightRimX, rimY, rimW } = l;
    const scale = hoopScaleRef.current;
    const rimThickness = Math.max(2, RIM_THICKNESS * scale); // scales with hoop, min 2px so it stays visible

    // Depth oval — sits behind ball
    ctx.beginPath();
    ctx.ellipse(l.centerX, rimY + 4 * scale, rimW / 2, Math.max(1, 3 * scale), 0, 0, Math.PI * 2);
    ctx.fillStyle = RIM_COLOR;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Full rim bar — drawn before ball so ball passes "through" it
    ctx.strokeStyle = RIM_COLOR;
    ctx.lineWidth = rimThickness;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(leftRimX, rimY);
    ctx.lineTo(rightRimX, rimY);
    ctx.stroke();
  }, []);

  const drawRimFront = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout) => {
    const { leftRimX, rightRimX, rimY } = l;
    const scale = hoopScaleRef.current;
    const rimThickness = Math.max(2, RIM_THICKNESS * scale);
    const tipR = rimThickness / 2;

    // Front rim bar — drawn on top of ball so ball appears to go through the hoop
    ctx.strokeStyle = RIM_COLOR;
    ctx.lineWidth   = rimThickness;
    ctx.lineCap     = "butt";
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(leftRimX, rimY);
    ctx.lineTo(rightRimX, rimY);
    ctx.stroke();

    // Tip caps at each end
    ctx.fillStyle = RIM_COLOR;
    ctx.beginPath();
    ctx.arc(leftRimX, rimY, tipR, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(rightRimX, rimY, tipR, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  const drawNet = useCallback((ctx: CanvasRenderingContext2D, l: HoopLayout, swish: number) => {
    const { leftRimX, rightRimX, rimY, rimW, centerX } = l;
    const scale    = hoopScaleRef.current;
    const netH     = NET_BASE_H * scale + swish * 8 * scale; // net length scales with hoop
    const topHalfW = rimW / 2;
    const botHalfW = rimW * 0.22;
    const strands  = 7;

    ctx.strokeStyle = MONO;
    ctx.lineWidth   = 1.8;
    ctx.globalAlpha = 0.45;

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

    const bands = 5;
    for (let i = 1; i <= bands; i++) {
      const tV    = i / (bands + 1);
      const yRow  = rimY + tV * netH * (1 + swish * 0.3);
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
    const { w, h } = getSize();                             // CSS pixel dimensions
    const dpr   = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);                // crisp on retina each frame
    const state  = stateRef.current;
    const ball   = ballRef.current;
    const L      = getHoopLayout();
    const swish  = netSwishRef.current;
    const courtH     = w * COURT_H_RATIO;
    const floorY     = getFloorY();     // visual floor line (rises with difficulty)
    const baseFloorY = getBaseFloorY(); // fixed physics floor (ball always sits here)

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

    drawBackboard(ctx, L);
    drawRimBack(ctx, L);

    // Decay swish each frame
    if (netSwishRef.current > 0) {
      netSwishRef.current = Math.max(0, netSwishRef.current - 0.035);
    }

    // Floor line
    drawFloor(ctx, w, floorY);

    // ── Trajectory guide — dotted arc while player is dragging ───────────────
    // Shown when: drag is active, ball is not yet in flight, game is active/idle.
    // Dots are computed using the same velocity formula as shoot() so the guide
    // matches actual ball flight exactly. Opacity and count grow with swipe distance.
    if (dragRef.current.active && ball && !ball.active &&
        (state.phase === "playing" || state.phase === "idle")) {
      const { startX, startY } = dragRef.current;
      const ex = currentPointerRef.current.x;
      const ey = currentPointerRef.current.y;
      const gdx = ex - startX;
      const gdy = startY - ey; // positive = swiped upward

      if (Math.abs(gdy) >= 15) {
        const rimY_     = L.rimY; // use actual scaled rim position so guide matches shot power
        const distToRim = Math.max(10, baseFloorY - rimY_); // baseFloorY matches shoot() — ball always spawns here regardless of visual floor
        const gMinVy    = Math.sqrt(2 * GRAVITY * distToRim);
        const gSwipeFrac = Math.min(1, Math.max(0, Math.abs(gdy) / (courtH * 0.5)));
        const gPower    = 1.05 + gSwipeFrac * 0.35;

        let sx  = ball.x;
        let sy  = ball.y;
        let svx = gdx * POWER_SCALE * 0.9;
        let svy = -(gMinVy * gPower);

        // Dot count grows with swipe power: 15 dots (soft tap) → 18 dots (full power)
        const DOT_COUNT  = Math.round(15 + 3 * gSwipeFrac);
        const STEP_FRAMES = 4; // physics frames per dot
        const maxAlpha  = 0.6 * Math.min(1, gSwipeFrac * 2); // fade in with swipe size
        // Base radius also scales with power so harder shots = bigger, more visible dots
        const baseRadius = 2.5 + 1.5 * gSwipeFrac;

        ctx.fillStyle = FG;
        for (let i = 0; i < DOT_COUNT; i++) {
          for (let s = 0; s < STEP_FRAMES; s++) {
            svy += GRAVITY;
            sx  += svx;
            sy  += svy;
          }
          if (sy > baseFloorY || sx < -20 || sx > w + 20) break;
          // Dots fade out and shrink towards the end of the arc
          const t = i / (DOT_COUNT - 1);
          const alpha = maxAlpha * (1 - t * 0.65);
          const radius = Math.max(1.5, baseRadius * (1 - t * 0.4));
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

    // ── Ghost balls (other players in room mode) ──────────────────────────────
    if (ghostBallsRef) {
      const ghosts = ghostBallsRef.current;
      if (ghosts && ghosts.length > 0) {
        const ghostR = Math.max(12, Math.min(20, Math.round(L.rimW * 0.38)));
        // Higher lerp factor (0.4) + velocity extrapolation = no perceptible
        // lag while still smoothing out network jitter.  Without extrapolation,
        // the render always trails the latest packet by ~1 update interval.
        const GHOST_LERP = 0.4;
        // Cap how far we'll extrapolate forward (in ms) so a dropped packet
        // doesn't fling the ghost across the court.
        const MAX_EXTRAP_MS = 100;
        const nowMs = performance.now();
        for (const ghost of ghosts) {
          // Snap render position on first appearance OR when ball resets to idle
          if (ghost.renderX === undefined || !ghost.active) {
            ghost.renderX = ghost.x;
            ghost.renderY = ghost.y;
            ghost.renderRotation = ghost.rotation;
          } else {
            // Estimate velocity from the last two received packets and predict
            // where the ball *should be* right now.  This eliminates the
            // constant 1-packet lag the lerp-toward-last-known approach has.
            let targetX = ghost.x;
            let targetY = ghost.y;
            let targetRot = ghost.rotation;
            if (
              ghost.prevX !== undefined &&
              ghost.prevY !== undefined &&
              ghost.prevRotation !== undefined &&
              ghost.prevRecvTime !== undefined &&
              ghost.recvTime !== undefined
            ) {
              const packetDt = ghost.recvTime - ghost.prevRecvTime;
              if (packetDt > 0) {
                const ahead = Math.min(MAX_EXTRAP_MS, nowMs - ghost.recvTime);
                const k = ahead / packetDt;
                targetX = ghost.x + (ghost.x - ghost.prevX) * k;
                targetY = ghost.y + (ghost.y - ghost.prevY) * k;
                let drot = ghost.rotation - ghost.prevRotation;
                while (drot >  Math.PI) drot -= 2 * Math.PI;
                while (drot < -Math.PI) drot += 2 * Math.PI;
                targetRot = ghost.rotation + drot * k;
              }
            }
            ghost.renderX = ghost.renderX + (targetX - ghost.renderX) * GHOST_LERP;
            ghost.renderY = ghost.renderY + (targetY - (ghost.renderY ?? targetY)) * GHOST_LERP;
            // Lerp rotation via shortest angular path toward extrapolated target
            let dr = targetRot - ghost.renderRotation!;
            while (dr >  Math.PI) dr -= 2 * Math.PI;
            while (dr < -Math.PI) dr += 2 * Math.PI;
            ghost.renderRotation = ghost.renderRotation! + dr * GHOST_LERP;
          }
          ctx.globalAlpha = 0.65;
          // Use interpolated position for smooth rendering.
          // Y is stored as (ball.y - rimY) / w so we invert: rimY + renderY * w
          drawBall(ctx, ghost.renderX * w, L.rimY + ghost.renderY! * w, ghostR, ghost.renderRotation!);
        }
        ctx.globalAlpha = 1;
      }
    }

    // Ball perspective + conditional layer switch
    //
    // SIZE — single continuous S-curve, no phase boundaries:
    //   p=0 (hand/launch) → p=0.5 (peak) → p=1 (rim on descent)
    //   renderR = rimR × (2.5 − 1.5 × smoothstep(p))
    //   Ascending uses peakYEstimate (computed at launch from vy).
    //   Descending uses ball.peakY (actual tracked peak).
    //   Locks at first rim/floor contact so size doesn't drift after bounce.
    //
    // LAYER ORDER:
    //   Ball going UP   (vy≤0) → ball drawn AFTER rim tips — ball in FRONT of ring
    //   Ball going DOWN (vy>0) → ball drawn BEFORE rim tips — ring tips in FRONT of ball (swallow illusion)
    if (ball) {
      // Two reference radii:
      //   unscaledRimR — fixed (difficulty=1.0) reference; anchors the "in hand" size
      //   scaledRimR   — current difficulty-scaled rim radius; anchors the "at rim" size
      // Ball in hand is ALWAYS 2× the unscaled rim (feels the same every level).
      // Ball at rim plane is ALWAYS 1× the scaled rim (fits through the current ring).
      // Midpoints interpolate between these two live endpoints, so as the rim shrinks
      // the perspective curve compresses: at scale=0.8 stops become [2.0, 1.4, 1.1, 0.8].
      const unscaledRimR = (w * RIM_W_RATIO) / 2;
      const scaledRimR   = L.rimW / 2;
      const diffScale    = hoopScaleRef.current;
      let renderR: number;

      if (ball.scored) {
        renderR = scaledRimR;
      } else {
        const refY = ball.sizeLockedY ?? ball.y;
        // Single continuous S-curve: p=0 at hand, p=0.5 at peak, p=1 at rim on descent.
        const ease = (t: number) => t * t * (3 - 2 * t);
        let p: number;
        if (ball.vy <= 0 && ball.sizeLockedY === null) {
          // Ascending: p 0→0.5 using estimated peak distance
          const dAsc = ball.launchY - ball.peakYEstimate;
          const tAsc = dAsc > 0
            ? Math.min(1, Math.max(0, (ball.launchY - refY) / dAsc))
            : 0;
          p = 0.5 * tAsc;
        } else {
          // Descending or locked: p 0.5→1 using actual tracked peak
          const dDesc = L.rimY - ball.peakY;
          const tDesc = dDesc > 0
            ? Math.min(1, Math.max(0, (refY - ball.peakY) / dDesc))
            : 1;
          p = 0.5 + 0.5 * tDesc;
        }
        // Dynamic stops — hand fixed at 2.0, rim end tracks diffScale, midpoints interpolated:
        //   peak      = midpoint(hand, rim) = (2.0 + diffScale) / 2
        //   mid-desc  = midpoint(peak, rim) = (2.0 + 3×diffScale) / 4
        // At diffScale=1.0: [2.0, 1.5, 1.25, 1.0]  ← original
        // At diffScale=0.8: [2.0, 1.4, 1.1,  0.8]
        const stops = [
          2.0,
          (2.0 + diffScale) / 2,
          (2.0 + 3 * diffScale) / 4,
          diffScale,
        ];
        const seg = Math.min(2, Math.floor(p * 3));
        const t   = ease(p * 3 - seg);
        renderR   = unscaledRimR * (stops[seg] * (1 - t) + stops[seg + 1] * t);
      }

      // Layering: ball rising → in front of rim; ball falling → rim tips in front (swallow illusion)
      const inHoopZone = ball.vy > 0;

      if (inHoopZone || (ball.scored && ball.active)) {
        // Ball going down — net and rim front appear in front of ball
        drawBall(ctx, ball.x, ball.y, renderR, ball.rotation);
        drawNet(ctx, L, swish);
        drawRimFront(ctx, L);
      } else {
        // Ball going up — net and rim front sit behind ball
        drawNet(ctx, L, swish);
        drawRimFront(ctx, L);
        drawBall(ctx, ball.x, ball.y, renderR, ball.rotation);
      }
    } else {
      // No ball in play — draw net and rim front in front (idle hoop)
      drawNet(ctx, L, swish);
      drawRimFront(ctx, L);
    }

    // Swipe hint — sits in the gap between bottom-of-net and top-of-ball
    if (state.phase === "idle" && ball && !ball.active) {
      const ballR     = getBallRadius(L);
      const gapTop    = L.rimY + NET_BASE_H * hoopScaleRef.current + 4;
      const gapBottom = baseFloorY - ballR * 2 - 4;
      const gapH      = gapBottom - gapTop;
      const cx        = w / 2;

      // Text size scales with available gap height, capped so it always fits width
      const textSize  = Math.min(Math.round(gapH * 0.18), Math.round(w * 0.065));
      const lineGap   = textSize * 1.35;

      ctx.globalAlpha = 0.85;
      ctx.fillStyle   = FG;

      // Text centered in gap
      const textY1 = gapTop + gapH * 0.45;
      ctx.font        = `bold ${textSize}px 'Courier New', monospace`;
      ctx.textAlign   = "center";
      ctx.fillText("HOLD & SWIPE UP", cx, textY1);
      ctx.fillText("TO SHOOT", cx, textY1 + lineGap);

      ctx.globalAlpha = 1;
    }

    // Streak badge — only once playing
    if (state.phase !== "idle" && state.streak > 0) {
      ctx.fillStyle   = FG;
      ctx.globalAlpha = 0.6;
      ctx.font        = `bold 11px 'Courier New', monospace`;
      ctx.textAlign   = "left";
      ctx.fillText(`STREAK x${state.streak}`, 12, 26);
      ctx.globalAlpha = 1;
    }

    // Timed mode: countdown clock instead of miss dots
    if (gameModeRef.current === "timed") {
      const secsLeft = Math.ceil(timeLeftMsRef.current / 1000);
      const urgent   = secsLeft <= 10;
      ctx.fillStyle   = urgent ? "#e63c3c" : FG;
      ctx.globalAlpha = urgent ? 1.0 : 0.85;
      ctx.font        = `bold 13px 'Courier New', monospace`;
      ctx.textAlign   = "right";
      ctx.fillText(`${secsLeft}s`, w - 10, 24);
      ctx.globalAlpha = 1;
    } else {
      // Classic mode: miss indicators (top-right)
      for (let i = 0; i < MAX_MISSES; i++) {
        const filled = i < state.misses;
        ctx.strokeStyle = FG;
        ctx.lineWidth   = 1.5;
        ctx.globalAlpha = filled ? 0.9 : 0.22;
        ctx.strokeRect(w - 18 - i * 16, 12, 10, 10);
        if (filled) { ctx.fillStyle = FG; ctx.fillRect(w - 17 - i * 16, 13, 8, 8); }
      }
      ctx.globalAlpha = 1;
    }

    // Score display — only once playing
    if (state.phase !== "idle") {
      const scoreY = L.bbBottom + (baseFloorY - L.bbBottom) * 0.35;
      ctx.fillStyle = FG;
      ctx.font      = `bold 44px 'Courier New', monospace`;
      ctx.textAlign = "center";
      ctx.fillText(String(state.score), w / 2, scoreY);
    }

    // Level-up "FURTHER" label — fades out over ~80 frames after each 10-pt milestone
    if (levelUpLabelRef.current && levelUpLabelRef.current.alpha > 0) {
      const lbl  = levelUpLabelRef.current;
      const size = Math.max(12, Math.round(w * 0.08));
      ctx.font        = `bold ${size}px 'Courier New', monospace`;
      ctx.textAlign   = "center";
      ctx.fillStyle   = "#e67e00";
      ctx.globalAlpha = lbl.alpha;
      ctx.fillText(lbl.text, w / 2, h * 0.44);
      ctx.globalAlpha = 1;
      lbl.alpha = Math.max(0, lbl.alpha - 0.012); // ~80 frame fade
    }

  }, [isDark, BG, FG, getHoopLayout, getFloorY, getBaseFloorY, drawBackboard, drawNet, drawRimBack, drawRimFront, drawBall, drawFloor, ghostBallsRef]);

  // ── game loop ─────────────────────────────────────────────────────────────────

  const gameLoop = useCallback((timestamp: number) => {
    // Fixed-timestep guard: on 90/120Hz displays RAF fires faster than 60fps.
    // Only advance physics when at least one 60fps step has elapsed; always draw.
    const elapsed = timestamp - lastPhysicsTimestamp.current;
    const runPhysics = elapsed >= PHYSICS_STEP_MS;
    if (runPhysics) {
      lastPhysicsTimestamp.current = timestamp - (elapsed % PHYSICS_STEP_MS);
    }

    const state  = stateRef.current;
    const ball   = ballRef.current;
    const { w, h } = getSize();
    const courtH = w * COURT_H_RATIO;
    const floorY = getFloorY(); // physics bounce at the visual floor line

    if (runPhysics && state.phase === "playing") {

      // ── Timed mode: update countdown and end game when it hits zero ──────────
      if (gameModeRef.current === "timed") {
        const elapsed = performance.now() - gameStartMsRef.current;
        timeLeftMsRef.current = Math.max(0, timeLimitSecRef.current * 1000 - elapsed);
        if (timeLeftMsRef.current === 0) {
          state.phase = "ended";
          draw();
          onGameEndRef.current(state.score);
          return;
        }
      }

      if (ball && ball.active) {
        ball.vy       += GRAVITY;
        ball.x        += ball.vx;
        ball.y        += ball.vy;
        ball.rotation += ball.vx * 0.06;
        // Track highest point reached while going up
        if (ball.vy < 0) ball.peakY = Math.min(ball.peakY, ball.y);

        const L = getHoopLayout();
        const { leftRimX, rightRimX, rimY, centerX, rimW } = L;

        if (!ball.scored && !ball.missed) {

          // ── Scoring: ball crosses rim plane downward (precise plane-crossing check) ─
          // prevBallY = ball centre position last frame (before this frame's vy was applied).
          // Score triggers only the exact frame the centre crosses rimY while descending
          // and while horizontally inside the hoop opening. Eliminates net-graze scores.
          const prevBallY = ball.y - ball.vy;
          if (ball.vy > 0 && prevBallY < rimY && ball.y >= rimY) {
            // Clearance scales with the hoop so the score window stays the same
            // *fraction* of the rim opening at every difficulty level. Without
            // the * scale factor, ball.radius stays fixed in pixels while rimW
            // shrinks 20% per milestone, so by score 20 the score zone is
            // ~17% of the rim and by score 30 it's mathematically negative —
            // i.e. the ball physically cannot score even with a perfect throw.
            const clearance = ball.radius * 0.7 * hoopScaleRef.current;
            if (ball.x > leftRimX + clearance && ball.x < rightRimX - clearance) {
              ball.scored = true;
              if (ball.sizeLockedY === null) ball.sizeLockedY = ball.y; // lock at hoop depth
              const prevScore = state.score;
              state.score  += 1;
              state.streak += 1;
              netSwishRef.current = 1.0;
              // Play swish sound
              playSound(swishBufRef.current);
              if (state.streak >= 3) {
                state.hoopSpeed = Math.min(0.005, 0.0015 + (state.streak - 3) * 0.0007);
              }
              // Difficulty scaling: every 10 pts the hoop + ball shrink by 20% (unbounded multiplicative).
              // Scale is deferred to the next ball spawn so the ball mid-net isn't
              // suddenly inside a different-sized hoop, which caused a glitch at score 10.
              const newMilestone = Math.floor(state.score / 10);
              if (newMilestone > lastScaleMilestoneRef.current) {
                lastScaleMilestoneRef.current = newMilestone;
                pendingScaleRef.current       = hoopScaleRef.current * 0.80; // apply on next resetBall
                levelUpLabelRef.current       = { text: "FURTHER", alpha: 1.0 };
                flashRef.current = { color: "#e67e00", alpha: 0.22 }; // orange flash on level-up
              } else {
                flashRef.current = { color: isDark ? "#ffffff" : "#000000", alpha: 0.10 };
              }
            }
          }

          // ── Rim tip collisions — downward only (no bottom collision going up) ─
          // Guard !ball.scored: if scoring fired this same frame (outer if-block entered while
          // ball.scored was false, then set to true inside), we must NOT also bounce the velocity
          // off the rim — that would teleport the ball out of the net mid-score animation.
          if (!ball.scored && ball.vy > 0) {
            const rimPosts = [{ x: leftRimX, y: rimY }, { x: rightRimX, y: rimY }];
            const rimHalf  = Math.max(2, RIM_THICKNESS * hoopScaleRef.current) / 2; // matches visual rim thickness
            // Effective ball radius for rim-post collision must scale with the
            // hoop, otherwise the ball's *fixed* physics radius is wider than
            // the shrunken rim opening and it slams into both posts at once
            // (the "ball hovers on top of the rim" bug at score 20+).
            // The 0.85 multiplier guarantees the ball is always a touch
            // smaller than the rim opening so a centred shot can drop through
            // cleanly at every difficulty level.
            const effectiveBallR = ball.radius * hoopScaleRef.current * 0.85;
            for (let ri = 0; ri < rimPosts.length; ri++) {
              const rim  = rimPosts[ri];
              const dx   = ball.x - rim.x;
              const dy   = ball.y - rim.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist < effectiveBallR + rimHalf) {
                const nx  = dx / dist, ny = dy / dist;
                const dot = ball.vx * nx + ball.vy * ny;
                ball.vx   = (ball.vx - 2 * dot * nx) * 0.55;
                ball.vy   = (ball.vy - 2 * dot * ny) * 0.55;
                ball.x    = rim.x + nx * (effectiveBallR + rimHalf + 1);
                ball.y    = rim.y + ny * (effectiveBallR + rimHalf + 1);
                // Freeze visual size at first rim contact
                if (ball.sizeLockedY === null) ball.sizeLockedY = ball.y;
                // Each rim post has its own cooldown so left→right bounces both sound.
                // Threshold > 1.5 prevents spam when ball rests on the rim at near-zero velocity.
                const nowRim = performance.now();
                if (Math.abs(dot) > 1.5 && nowRim - rimCooldownRef.current[ri] > 150) {
                  rimCooldownRef.current[ri] = nowRim;
                  playSound(rimBufRef.current);
                }
              }
            }
          }

          // ── Side exit: miss (classic ends on MAX_MISSES; timed just resets) ──
          if (ball.x < -50 || ball.x > w + 50) {
            ball.missed  = true;
            ball.active  = false;
            state.streak = 0;
            if (gameModeRef.current !== "timed") {
              state.misses += 1;
              if (state.misses >= MAX_MISSES) {
                state.phase = "ended";
                draw();
                onGameEndRef.current(state.score);
                return;
              }
            }
            setTimeout(() => resetBall(), 350);
          }

          // ── Floor contact: miss + small bounce ───────────────────────────────
          // Only on the way DOWN (vy > 0) — avoids false triggers when ball
          // spawns below the risen visual floor and travels up through it.
          // Timed mode: no miss count, no game-over — just bounce and reset.
          if (!ball.missed && ball.vy > 0 && ball.y + ball.radius >= floorY) {
            if (ball.sizeLockedY === null) ball.sizeLockedY = ball.y;
            ball.missed  = true;
            state.streak = 0;
            // Play bounce sound
            const nowBnc = performance.now();
            if (nowBnc - bounceCooldownRef.current > 150) {
              bounceCooldownRef.current = nowBnc;
              playSound(bounceBufRef.current);
            }
            if (gameModeRef.current !== "timed") {
              state.misses += 1;
            }
            const isLastMiss = gameModeRef.current !== "timed" && state.misses >= MAX_MISSES;
            if (isLastMiss) {
              // Let ball settle briefly then end game
              ball.vy  = -Math.abs(ball.vy) * 0.25;
              ball.vx *= 0.5;
              ball.y   = floorY - ball.radius;
              ball.bounces = 1;
              setTimeout(() => {
                state.phase = "ended";
                onGameEndRef.current(state.score);
              }, 500);
            } else {
              // Small bounce, then reset
              ball.vy  = -Math.abs(ball.vy) * 0.32;
              ball.vx *= 0.55;
              ball.y   = floorY - ball.radius;
              ball.bounces = 1;
              setTimeout(() => resetBall(), 550);
            }
          }

          // Missed ball settles on floor — only when falling back down (vy > 0) after bounce
          if (ball.missed && ball.bounces >= 1 && ball.vy > 0 && ball.y + ball.radius >= floorY) {
            ball.vy = 0; ball.vx = 0;
            ball.y  = floorY - ball.radius;
          }

        } else if (ball.scored && ball.active) {
          // ── Invisible net side-walls: tapered tube matching visual net ────────
          // Net narrows from full rim width (top) to rimW*0.44 (bottom) over scaled net length.
          // At each ball Y inside the net, compute the wall positions and deflect if needed.
          const netLen = NET_BASE_H * hoopScaleRef.current; // matches drawNet so physics tracks visuals
          if (ball.y > rimY && ball.y < rimY + netLen) {
            const tNet     = Math.min(1, (ball.y - rimY) / netLen);
            const halfW    = rimW * (0.5 - tNet * (0.5 - 0.22)); // lerp topHalf→botHalf
            const leftWall  = centerX - halfW;
            const rightWall = centerX + halfW;
            if (ball.x - ball.radius < leftWall) {
              ball.x  = leftWall + ball.radius;
              ball.vx = Math.abs(ball.vx) * 0.3;
            } else if (ball.x + ball.radius > rightWall) {
              ball.x  = rightWall - ball.radius;
              ball.vx = -Math.abs(ball.vx) * 0.3;
            }
          }

          // ── Net floor: horizontal wall at net bottom, slows the fall ────────
          const netFloorY  = rimY + netLen;
          const netHalfW   = rimW * 0.22 + ball.radius;
          const inNetCol   = ball.x > centerX - netHalfW && ball.x < centerX + netHalfW;
          if (ball.bounces === 0 && ball.vy > 0 && inNetCol && ball.y + ball.radius >= netFloorY) {
            ball.vy      = -Math.abs(ball.vy) * 0.22;
            ball.vx     *= 0.6;
            ball.y       = netFloorY - ball.radius;
            ball.bounces = 1;
          }

          // ── Scored ball: floor bounce then settle ────────────────────────────
          if (ball.y + ball.radius >= floorY) {
            if (ball.bounces === 0) {
              // First floor contact — damped bounce
              ball.vy      = -Math.abs(ball.vy) * 0.45;
              ball.vx     *= 0.65;
              ball.y       = floorY - ball.radius;
              ball.bounces = 1;
              // Play bounce sound on real floor hit
              const nowFF = performance.now();
              if (nowFF - bounceCooldownRef.current > 150) {
                bounceCooldownRef.current = nowFF;
                playSound(bounceBufRef.current);
              }
            } else if (ball.vy > 0) {
              // Second contact falling back down — settle and spawn next ball
              ball.vy = 0; ball.vx = 0;
              ball.active = false;
              resetBall();
            }
          }
          // Horizontal soft walls for scored ball
          if (ball.x < ball.radius) { ball.x = ball.radius; ball.vx = Math.abs(ball.vx) * 0.5; }
          if (ball.x > w - ball.radius) { ball.x = w - ball.radius; ball.vx = -Math.abs(ball.vx) * 0.5; }
          // Safety exit (if ball somehow goes far off-screen)
          if (ball.y > h + ball.radius * 2) { ball.active = false; resetBall(); }
        }
      }

      // ── Hoop movement — runs continuously, not gated by ball.active ──────────
      if (state.hoopSpeed > 0) {
        state.hoopX += state.hoopDir * state.hoopSpeed;
        // Bounds: keep backboard (half-width = rimW*1.5/w) just inside each wall
        const { w: cw } = getSize();
        const halfBB = (cw * RIM_W_RATIO * hoopScaleRef.current * BOARD_TO_RIM_RATIO) / 2 / cw; // fraction
        const minX = halfBB + 0.01;
        const maxX = 1 - halfBB - 0.01;
        if (state.hoopX > maxX || state.hoopX < minX) {
          state.hoopDir *= -1;
          state.hoopX = Math.max(minX, Math.min(maxX, state.hoopX));
        }
      }
    }

    // ── Emit ball position to room (throttled to ~20fps) ─────────────────────
    // X is normalised by width (0-1).  Y is stored as (ball.y - rimY) / w so ghost
    // receivers can reconstruct it as rimY + y * w, making it canvas-size-independent.
    if (onBallUpdateRef.current && ball) {
      const now = performance.now();
      // 33ms = ~30Hz updates.  Combined with velocity extrapolation on the
      // receiver, this gives glassy-smooth ghost balls without much extra
      // bandwidth (was 50ms / ~20Hz).
      if (now - lastBallEmitRef.current >= 33) {
        lastBallEmitRef.current = now;
        const emitLayout = getHoopLayout();
        onBallUpdateRef.current(ball.x / w, (ball.y - emitLayout.rimY) / w, ball.rotation, ball.active, stateRef.current.score);
      }
    }

    draw();
    rafRef.current = requestAnimationFrame(gameLoop);
  }, [draw, getHoopLayout, getFloorY, isDark, resetBall, playSound]);

  // ── controls ─────────────────────────────────────────────────────────────────

  const startGame = useCallback(() => {
    // Reset timed-mode refs before entering "playing" so the first physics frame
    // reads a valid start time instead of 0 (which would compute a huge elapsed).
    gameStartMsRef.current  = performance.now();
    timeLeftMsRef.current   = timeLimitSecRef.current * 1000;
    // Reset difficulty scaling — each new game starts at full hoop size
    hoopScaleRef.current          = 1.0;
    lastScaleMilestoneRef.current = 0;
    levelUpLabelRef.current       = null;
    stateRef.current = { score: 0, streak: 0, misses: 0, phase: "playing", hoopX: 0.5, hoopDir: 1, hoopSpeed: 0 };
    resetBall();
  }, [resetBall]);

  const shoot = useCallback((endX: number, endY: number) => {
    const ball  = ballRef.current;
    const state = stateRef.current;
    if (!ball || ball.active || state.phase !== "playing") return;
    const { startX, startY } = dragRef.current;
    const dx = endX - startX;
    const dy = startY - endY;
    if (Math.abs(dy) < 15) return;

    // Screen-height-aware launch power so ball always arcs above the rim.
    // minVy = exact speed needed to reach rim height from floor (continuous kinematics).
    // swipeFrac normalises swipe distance to [0,1] over half the screen height.
    // power range 1.05..1.40 — gentle tap peaks ~64px above rim, hard swipe ~370px above.
    // Floor raised from 0.85 so every shot visibly clears the hoop before descending.
    const { w, h } = getSize();
    const courtH    = w * COURT_H_RATIO;
    const floorY    = getBaseFloorY(); // power calc from fixed base floor (matches ball spawn)
    const rimY      = getHoopLayout().rimY; // use actual scaled rim so power scales with hoop
    const distToRim = Math.max(10, floorY - rimY);
    const minVy     = Math.sqrt(2 * GRAVITY * distToRim);
    const swipeFrac = Math.min(1, Math.max(0, Math.abs(dy) / (courtH * 0.5)));
    const power     = 1.05 + swipeFrac * 0.35;

    ball.active        = true;
    ball.launchY       = ball.y;
    ball.vx            = dx * POWER_SCALE * 0.9; // reduced from 1.25×1.15 — less wild on sideways nudges
    ball.vy            = -(minVy * power);
    // Estimate peak from kinematics so the size formula can use a single continuous curve
    ball.peakYEstimate = ball.launchY - (ball.vy * ball.vy) / (2 * GRAVITY);
  }, [getSize, getHoopLayout, getBaseFloorY]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    // Game uses CSS pixel coords — no DPR scaling needed here
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    dragRef.current = { startX: x, startY: y, active: true };
    currentPointerRef.current = { x, y };
    // Resume AudioContext on first user gesture (browsers suspend it until interaction)
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    currentPointerRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    const rect = canvasRef.current!.getBoundingClientRect();
    const endX = e.clientX - rect.left;
    const endY = e.clientY - rect.top;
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
      const rect  = canvas.parentElement!.getBoundingClientRect();
      const dpr   = window.devicePixelRatio || 1;
      const cssW  = Math.floor(rect.width);
      const cssH  = Math.floor(rect.height);
      cssSizeRef.current       = { w: cssW, h: cssH };
      canvas.width             = cssW * dpr;
      canvas.height            = cssH * dpr;
      canvas.style.width       = cssW + "px";
      canvas.style.height      = cssH + "px";
      stateRef.current.hoopX   = 0.5;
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
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      data-testid="canvas-basketball-game"
    />
  );
// memo() wraps here — prevents parent re-renders from disrupting canvas pointer events
});

export default BasketballGame;
