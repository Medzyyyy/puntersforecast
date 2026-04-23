import { useState, useEffect, useRef, useCallback } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, buildUrl } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Button } from "@/components/ui/button";
import BasketballGame, { type GhostBall } from "@/components/BasketballGame";
import { useToast } from "@/hooks/use-toast";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Gamepad2, Trophy, Users, X, Copy, ArrowLeft, Play as PlayIcon, UserPlus } from "lucide-react";

type Screen =
  | "attract"
  | "playing-solo"
  | "game-over"
  | "rooms-menu"
  | "room-preview"
  | "join-room"
  | "lobby"
  | "playing-room"
  | "room-results";

interface LeaderboardEntry {
  user_id: string;
  username: string;
  best_score: string;
  rank?: string;
}

interface RoomEntry {
  user_id: string;
  username: string;
  score?: number;
  played_at?: string;
  playerStatus?: "joined" | "playing" | "done";
}

interface RoomData {
  id: string;
  room_code: string;
  creator_id: string;
  max_players: number;
  status: string;
  expires_at: string;
  game_mode?: string; // "classic" | "timed"
  creator_username?: string;
  entries?: RoomEntry[];
}

interface RoomPreview {
  room_code: string;
  status: string;
  host: string;
  player_count: number;
  max_players: number;
}

interface UserSearchResult {
  id: string;
  username: string;
}

interface InviteRoom {
  room_code: string;
  status: string;
  host: string;
  player_count: number;
  max_players: number;
  inviter?: string;
}

const TIMED_SECONDS = 60;

export default function Play() {
  usePageMeta(
    "Hoop Shot Arcade",
    "Play Hoop Shot — the in-app basketball arcade game. Challenge friends and earn bonus stars.",
    "/play"
  );
  const [screen, setScreen] = useState<Screen>("attract");
  const [leaderTab, setLeaderTab] = useState<"alltime" | "today">("alltime");
  const [modeTab, setModeTab] = useState<"classic" | "timed">("classic");
  const [soloGameMode, setSoloGameMode] = useState<"classic" | "timed">("classic");
  const [finalScore, setFinalScore] = useState(0);
  const [roomSubmitted, setRoomSubmitted] = useState(false);
  const roomSubmittedRef = useRef(false);
  const [roomCode, setRoomCode] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [joinError, setJoinError] = useState("");
  const [roomPreview, setRoomPreview] = useState<RoomPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [currentRoom, setCurrentRoom] = useState<RoomData | null>(null);
  const [liveScores, setLiveScores] = useState<Record<string, number>>({});
  const liveScoresRef = useRef<Map<string, number>>(new Map());
  const [inviteSearch, setInviteSearch] = useState("");
  const [inviteResults, setInviteResults] = useState<UserSearchResult[]>([]);
  const [inviteSearchOpen, setInviteSearchOpen] = useState(false);
  const { user, isAuthenticated } = useAuth();
  const { showLoginModal: openLogin } = useAuthModal();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [, setLocation] = useLocation();
  const { lastMessage, joinArcadeRoom, leaveArcadeRoom, sendMessage, addBallUpdateListener, removeBallUpdateListener, isConnected } = useWebSocket();

  // Ghost balls: other players' ball positions received via WS (never causes re-renders)
  const ghostBallsMapRef = useRef<Map<string, GhostBall>>(new Map());
  const ghostBallsRef = useRef<GhostBall[]>([]);
  // Track previous WS connection state to detect false→true reconnect edges
  const prevIsConnectedRef = useRef<boolean>(isConnected);

  // screenRef lets the poll interval read the current screen without being in its dep-array,
  // preventing a stale closure while also not recreating the interval on every render.
  const screenRef = useRef<Screen>("attract");
  useEffect(() => { screenRef.current = screen; }, [screen]);

  // Poll room state while in lobby / results.
  // Paused during active gameplay so canvas pointer events are never interrupted by a re-render.
  // Resumes once the user submits their score (Game Over overlay is covering the canvas).
  const pollRoom = useCallback((code: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    let lastFingerprint = "";
    pollRef.current = setInterval(async () => {
      try {
        if (screenRef.current === "playing-room" && !roomSubmittedRef.current) return;
        const res = await fetch(buildUrl(`/api/arcade/room/${code}`), { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json() as RoomData;
        const fingerprint = data.status + (data.entries ?? []).map(e => `${e.user_id}:${e.score}`).join(",");
        if (fingerprint !== lastFingerprint) {
          lastFingerprint = fingerprint;
          setCurrentRoom(data);
        }
        if (data.status === "playing" && !roomSubmittedRef.current) {
          setScreen(prev => prev !== "playing-room" ? "playing-room" : prev);
        }
        if (data.status === "complete") {
          setScreen("room-results");
          if (pollRef.current) clearInterval(pollRef.current);
        }
      } catch { /* network hiccup, retry next interval */ }
    }, 2500);
  }, []);

  // Handle arcade room updates via shared WS
  useEffect(() => {
    if (!lastMessage) return;
    if (lastMessage.type === "arcade_room_update") {
      const room = lastMessage.room as RoomData;
      // Ignore updates that don't belong to the room we're currently in
      const inRoomScreen = ["lobby", "playing-room", "room-results"].includes(screen);
      if (!inRoomScreen) return;
      // Ignore stale broadcasts from a different room (e.g. a previous completed room
      // firing its "complete" event after the user has already created a new one).
      if (roomCode && room.room_code !== roomCode) return;
      setCurrentRoom(room);
      // Only move to playing-room if the user hasn't submitted their score yet
      if (room.status === "playing" && screen !== "playing-room" && !roomSubmitted) setScreen("playing-room");
      if (room.status === "complete" && screen !== "attract" && screen !== "rooms-menu") {
        setScreen("room-results");
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      }
    }
    if (lastMessage.type === "arcade_room_start" && screen === "lobby") {
      // Guard: only react to the start signal for the room we're actually in
      if (lastMessage.roomCode && lastMessage.roomCode !== roomCode) return;
      setScreen("playing-room");
    }
    // Host triggered rematch — bring everyone back to lobby with reset room state
    if (lastMessage.type === "arcade_rematch") {
      const room = lastMessage.room as RoomData;
      setCurrentRoom(room);
      setRoomCode(room.room_code);
      setRoomSubmitted(false);
      roomSubmittedRef.current = false;
      setFinalScore(0);
      setScreen("lobby");
      // Re-subscribe to the room on the WS so ghost balls work in round 2
      joinArcadeRoom(room.room_code);
      // Restart polling for the room
      pollRoom(room.room_code);
    }
  }, [lastMessage, screen, roomSubmitted, pollRoom, joinArcadeRoom]);

  // Re-subscribe to the arcade room when the WebSocket reconnects (false→true edge only).
  // Mobile networks and screen lock can silently drop and re-establish the WS connection,
  // wiping the server's arcadeRoomCode for this client.  The host is most affected
  // (long lobby wait = more reconnect windows) — without this they receive no ghost
  // ball updates from other players once the game starts.
  useEffect(() => {
    const wasDisconnected = !prevIsConnectedRef.current;
    prevIsConnectedRef.current = isConnected;
    if (!isConnected || !wasDisconnected || !roomCode) return;
    const inRoom = ["lobby", "playing-room", "room-results"].includes(screen);
    if (inRoom) joinArcadeRoom(roomCode);
  }, [isConnected, roomCode, screen, joinArcadeRoom]);

  // Receive ghost ball positions + live scores from other players (high-frequency, bypasses React state)
  useEffect(() => {
    if (screen !== "playing-room") {
      // Clear ghost balls and live scores when not in a room game
      ghostBallsMapRef.current.clear();
      ghostBallsRef.current = [];
      liveScoresRef.current.clear();
      setLiveScores({});
      return;
    }
    const handler = (msg: { userId?: string; x?: number; y?: number; rotation?: number; active?: boolean; score?: number }) => {
      const { userId, x, y, rotation, active, score } = msg;
      if (!userId || userId === user?.id) return;
      // Always update live score — decoupled from position so it works even if coords are missing
      if (score !== undefined && liveScoresRef.current.get(userId) !== score) {
        liveScoresRef.current.set(userId, score);
        setLiveScores(Object.fromEntries(liveScoresRef.current));
      }
      // Only update ghost ball position when full coordinates are present
      if (x === undefined || y === undefined || rotation === undefined) return;
      // Preserve renderX/Y/renderRotation from the existing object so the lerp in
      // BasketballGame can interpolate smoothly between frames.  Creating a brand-new
      // object on every WS message reset those fields to undefined, causing the ball
      // to snap on every update and making the 3rd+ player's ghost invisible during
      // rapid interleaved updates.
      const existing = ghostBallsMapRef.current.get(userId);
      const now = performance.now();
      ghostBallsMapRef.current.set(userId, {
        userId, x, y, rotation, active: active ?? false,
        renderX: existing?.renderX,
        renderY: existing?.renderY,
        renderRotation: existing?.renderRotation,
        // Roll the previous packet forward so the render loop can estimate
        // velocity from (current - prev) / (recvTime - prevRecvTime) and
        // extrapolate where the ball *should be right now* between packets.
        prevX: existing?.x,
        prevY: existing?.y,
        prevRotation: existing?.rotation,
        prevRecvTime: existing?.recvTime,
        recvTime: now,
      });
      ghostBallsRef.current = Array.from(ghostBallsMapRef.current.values());
    };
    addBallUpdateListener(handler as Parameters<typeof addBallUpdateListener>[0]);
    return () => removeBallUpdateListener(handler as Parameters<typeof removeBallUpdateListener>[0]);
  }, [screen, user?.id, addBallUpdateListener, removeBallUpdateListener]);

  // Send this player's ball position + live score to the room (called by BasketballGame ~15fps)
  const handleBallUpdate = useCallback((x: number, y: number, rotation: number, active: boolean, score: number) => {
    sendMessage({ type: "arcade_ball_update", x, y, rotation, active, score });
    // Track own live score locally so the mini scoreboard includes the current player
    if (user?.id) {
      if (liveScoresRef.current.get(user.id) !== score) {
        liveScoresRef.current.set(user.id, score);
        setLiveScores(Object.fromEntries(liveScoresRef.current));
      }
    }
  }, [sendMessage, user?.id]);

  // Handle ?room= URL param — attempt direct join or pre-fill join form
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("room");
    if (!code) return;
    const upperCode = code.toUpperCase();
    if (isAuthenticated) {
      fetch(buildUrl(`/api/arcade/room/${upperCode}/join`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}), credentials: "include" })
        .then(r => {
          if (r.status === 409) return Promise.reject("playing");
          if (r.status === 410) return Promise.reject("expired");
          if (!r.ok) return Promise.reject("error");
          return r.json();
        })
        .then((data: RoomData) => {
          if (data.id) {
            setCurrentRoom(data);
            setRoomCode(upperCode);
            setScreen("lobby");
            joinArcadeRoom(upperCode);
            pollRoom(upperCode);
          } else {
            setJoinInput(upperCode);
            setScreen("join-room");
          }
        })
        .catch((reason) => {
          setJoinInput(upperCode);
          if (reason === "playing") toast({ title: "Game already in progress for this room" });
          else if (reason === "expired") toast({ title: "This room has expired", variant: "destructive" });
          setScreen("join-room");
        });
    } else {
      setJoinInput(upperCode);
      setScreen("join-room");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Leaderboard — filtered by mode (classic vs timed) and time tab (all time vs today)
  const { data: leaderboard = [], isLoading: lbLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: ["/api/arcade/leaderboard", leaderTab, modeTab],
    queryFn: () => fetch(buildUrl(`/api/arcade/leaderboard?tab=${leaderTab}&mode=${modeTab}`), { credentials: "include" }).then(r => r.json()),
  });

  const { data: meData } = useQuery<{ best: number }>({
    queryKey: ["/api/arcade/me", modeTab],
    queryFn: () => fetch(buildUrl(`/api/arcade/me?mode=${modeTab}`), { credentials: "include" }).then(r => r.json()),
    enabled: isAuthenticated,
  });

  const { data: invitedRooms = [], refetch: refetchInvites } = useQuery<InviteRoom[]>({
    queryKey: ["/api/arcade/invites"],
    queryFn: () => fetch(buildUrl("/api/arcade/invites"), { credentials: "include" }).then(r => r.json()),
    enabled: isAuthenticated,
    refetchInterval: screen === "rooms-menu" ? 8000 : false,
  });

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
    leaveArcadeRoom();
  }, [leaveArcadeRoom]);

  // Refresh invite list every time the user lands on the rooms menu
  useEffect(() => {
    if (screen === "rooms-menu" && isAuthenticated) refetchInvites();
  }, [screen, isAuthenticated, refetchInvites]);

  // Invite player search with debounce
  useEffect(() => {
    if (inviteSearch.length < 2) { setInviteResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(buildUrl(`/api/users/search?q=${encodeURIComponent(inviteSearch)}`), { credentials: "include" });
        if (res.ok) {
          const data = await res.json() as UserSearchResult[];
          setInviteResults(data.filter(u => u.id !== user?.id).slice(0, 8));
        }
      } catch { /* ignore */ }
    }, 300);
    return () => clearTimeout(t);
  }, [inviteSearch, user?.id]);

  const sendInviteMutation = useMutation({
    mutationFn: ({ code, targetUserId }: { code: string; targetUserId: string }) =>
      apiRequest("POST", `/api/arcade/room/${code}/invite`, { targetUserId }),
    onSuccess: (_, vars) => {
      const target = inviteResults.find(u => u.id === vars.targetUserId);
      toast({ title: `Invite sent to ${target?.username ?? "player"}` });
      setInviteSearch("");
      setInviteResults([]);
      setInviteSearchOpen(false);
    },
    onError: () => toast({ title: "Failed to send invite", variant: "destructive" }),
  });

  // Fetch room preview before joining
  const fetchPreview = async (code: string) => {
    if (code.length < 4) { setPreviewError("Enter a valid code"); return; }
    setPreviewLoading(true);
    setPreviewError("");
    setRoomPreview(null);
    try {
      const res = await fetch(buildUrl(`/api/arcade/room/${code}/preview`), { credentials: "include" });
      if (res.status === 404) { setPreviewError("Room not found"); setPreviewLoading(false); return; }
      if (res.status === 410) { setPreviewError("Room has expired"); setPreviewLoading(false); return; }
      if (!res.ok) { setPreviewError("Could not load room info"); setPreviewLoading(false); return; }
      const data = await res.json() as RoomPreview;
      setRoomPreview(data);
      setScreen("room-preview");
    } catch {
      setPreviewError("Network error");
    } finally {
      setPreviewLoading(false);
    }
  };

  // Create room mutation — uses the same mode that was selected on the attract screen
  const createRoomMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/arcade/room", { maxPlayers: 6, gameMode: soloGameMode }),
    onSuccess: async (data) => {
      const room = await data.json() as RoomData;
      setRoomSubmitted(false);
      roomSubmittedRef.current = false;
      setCurrentRoom(room);
      setRoomCode(room.room_code);
      setScreen("lobby");
      joinArcadeRoom(room.room_code);
      pollRoom(room.room_code);
    },
    onError: () => toast({ title: "Failed to create room", variant: "destructive" }),
  });

  // Join room mutation
  const joinRoomMutation = useMutation({
    mutationFn: (code: string) => apiRequest("POST", `/api/arcade/room/${code}/join`, {}),
    onSuccess: async (data, code) => {
      const room = await data.json() as RoomData;
      setRoomSubmitted(false);
      roomSubmittedRef.current = false;
      setCurrentRoom(room);
      setRoomCode(code);
      setScreen("lobby");
      setJoinError("");
      setRoomPreview(null);
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/invites"] });
      joinArcadeRoom(code);
      pollRoom(code);
    },
    onError: (err: Error) => setJoinError(err?.message || "Room not found or full"),
  });

  // Start room mutation (creator)
  const startRoomMutation = useMutation({
    mutationFn: (code: string) => apiRequest("POST", `/api/arcade/room/${code}/start`, {}),
    onSuccess: () => setScreen("playing-room"),
    onError: (err: Error) => toast({ title: err?.message || "Failed to start room", variant: "destructive" }),
  });

  // Submit room score — do NOT immediately go to room-results; wait for WS/poll to signal completion
  const submitRoomScore = useMutation({
    mutationFn: ({ code, score }: { code: string; score: number }) =>
      apiRequest("POST", `/api/arcade/room/${code}/score`, { score }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/me"] });
      // Score submitted — transition to results is handled by WS/poll when room status = complete
    },
    onError: () => toast({ title: "Failed to submit score", variant: "destructive" }),
  });

  // Rematch — host resets the room so everyone plays again
  const rematchMutation = useMutation({
    mutationFn: (code: string) => apiRequest("POST", `/api/arcade/room/${code}/rematch`, {}),
    onSuccess: async (data) => {
      const { room } = await data.json() as { room: RoomData };
      // WS broadcast handles moving everyone to lobby — just ensure host state is reset
      setCurrentRoom(room);
      setRoomCode(room.room_code);
      setRoomSubmitted(false);
      roomSubmittedRef.current = false;
      setFinalScore(0);
      setScreen("lobby");
      pollRoom(room.room_code);
    },
    onError: () => toast({ title: "Failed to restart room", variant: "destructive" }),
  });

  // Submit solo score — mode mirrors the game mode the user just played
  const submitSoloScore = useMutation({
    mutationFn: ({ score, mode }: { score: number; mode: "classic" | "timed" }) =>
      apiRequest("POST", "/api/arcade/score", { score, mode: mode === "timed" ? "timed" : "solo" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/me"] });
    },
  });

  // soloGameModeRef so handleSoloGameEnd always reads the mode the user actually played
  const soloGameModeRef = useRef<"classic" | "timed">("classic");
  useEffect(() => { soloGameModeRef.current = soloGameMode; }, [soloGameMode]);

  const handleSoloGameEnd = (score: number) => {
    setFinalScore(score);
    setScreen("game-over");
    if (isAuthenticated) submitSoloScore.mutate({ score, mode: soloGameModeRef.current });
  };

  const handleRoomGameEnd = (score: number) => {
    setFinalScore(score);
    // Mark as submitted so the poll won't push the user back to playing-room
    setRoomSubmitted(true);
    roomSubmittedRef.current = true;
    if (currentRoom) {
      submitRoomScore.mutate({ code: currentRoom.room_code, score });
    }
    // Stay on playing-room — the Game Over overlay will show.
    // WS/poll will transition to room-results once the room is complete.
  };

  // Fully exit a room — stops polling, leaves WS, resets all room state
  const exitRoom = (destination: Screen) => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    leaveArcadeRoom();
    setRoomSubmitted(false);
    roomSubmittedRef.current = false;
    setCurrentRoom(null);
    setRoomCode("");
    setFinalScore(0);
    setScreen(destination);
  };

  const copyRoomLink = () => {
    const link = `https://www.puntersforecast.com/play?room=${roomCode}`;
    navigator.clipboard.writeText(link);
    toast({ title: "Room link copied!" });
  };

  const isCreator = currentRoom?.creator_id === user?.id;
  const sortedEntries = [...(currentRoom?.entries ?? [])].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const entryCount = currentRoom?.entries?.length ?? 0;

  // ==================== SCREENS ====================

  if (screen === "playing-solo") {
    return (
      <div className="h-full flex justify-center" data-testid="screen-playing-solo">
        <div className="h-full w-full md:max-w-sm flex flex-col md:border-x">
          <div className="flex items-center gap-3 px-4 py-3 border-b flex-shrink-0">
            <Button size="icon" variant="ghost" onClick={() => setScreen("attract")} data-testid="button-close-solo">
              <X className="w-4 h-4" />
            </Button>
            <span className="font-mono text-sm uppercase tracking-widest">Solo Game</span>
            <span className="ml-auto font-mono text-xs border px-2 py-0.5 uppercase tracking-widest" data-testid="badge-solo-mode">
              {soloGameMode === "timed" ? `${TIMED_SECONDS}s` : "Classic"}
            </span>
          </div>
          <div className="flex-1 overflow-hidden">
            <BasketballGame
              onGameEnd={handleSoloGameEnd}
              gameMode={soloGameMode}
              timeLimitSeconds={TIMED_SECONDS}
            />
          </div>
        </div>
      </div>
    );
  }

  if (screen === "playing-room") {
    return (
      <div className="h-full flex justify-center" data-testid="screen-playing-room">
        <div className="h-full w-full md:max-w-sm flex flex-col md:border-x">
        <div className="flex items-center gap-3 px-4 py-3 border-b flex-shrink-0">
          <span className="font-mono text-sm uppercase tracking-widest">Room · {roomCode}</span>
          <span className="ml-auto font-mono text-xs text-muted-foreground">Shoot your shot</span>
        </div>
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 relative overflow-hidden">
            <BasketballGame
              onGameEnd={handleRoomGameEnd}
              roomMode
              ghostBallsRef={ghostBallsRef}
              onBallUpdate={handleBallUpdate}
              gameMode={(currentRoom?.game_mode === "timed" ? "timed" : "classic")}
              timeLimitSeconds={TIMED_SECONDS}
            />

            {/* Mini scoreboard — top-left corner, live points during room play */}
            {!roomSubmitted && (
              <div className="absolute top-2 left-2 z-10 font-mono text-xs bg-background/60 border border-border/30 px-2 py-1.5 space-y-0.5 min-w-[96px]" data-testid="overlay-mini-scoreboard">
                {(currentRoom?.entries ?? [])
                  .map((e) => ({
                    userId: e.user_id,
                    label: e.user_id === user?.id ? "You" : e.username,
                    isMe: e.user_id === user?.id,
                    pts: liveScores[e.user_id] ?? 0,
                  }))
                  .sort((a, b) => b.pts - a.pts)
                  .map((entry) => (
                    <div key={entry.userId} className="flex items-center gap-2">
                      <span className={`truncate max-w-[58px] ${entry.isMe ? "text-foreground" : "text-muted-foreground"}`}>
                        {entry.label}
                      </span>
                      <span className="ml-auto tabular-nums text-foreground/80 font-semibold">
                        {entry.pts}
                      </span>
                    </div>
                  ))
                }
              </div>
            )}

            {/* Game Over overlay — shown after the user strikes out */}
            {roomSubmitted && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background/90" data-testid="overlay-room-game-over">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Game Over</p>
                <p className="font-mono text-7xl font-bold">{finalScore}</p>
                <p className="font-mono text-xs text-muted-foreground">Score submitted — waiting for others…</p>
              </div>
            )}
          </div>

        </div>
        </div>
      </div>
    );
  }

  if (screen === "game-over") {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-8 px-4" data-testid="screen-game-over">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-2">Game Over</p>
          <p className="font-mono text-7xl font-bold">{finalScore}</p>
          {meData ? (
            <p className="font-mono text-sm text-muted-foreground mt-2">
              {finalScore >= meData.best ? "New Personal Best!" : `Personal Best: ${meData.best}`}
            </p>
          ) : (
            <p className="font-mono text-xs text-muted-foreground mt-1">Log in to save your score</p>
          )}
        </div>
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <Button className="w-full font-mono" onClick={() => setScreen("playing-solo")} data-testid="button-play-again">
            Play Again
          </Button>
          <Button variant="outline" className="w-full font-mono" onClick={() => setScreen("attract")} data-testid="button-back-attract">
            Back
          </Button>
        </div>
      </div>
    );
  }

  if (screen === "rooms-menu") {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-rooms-menu">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Rooms</p>
          <p className="font-mono text-lg font-bold">Challenge friends</p>
        </div>

        {/* Invited rooms */}
        {isAuthenticated && invitedRooms.filter(r => r.status === "waiting").length > 0 && (
          <div className="w-full max-w-xs" data-testid="section-invites">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-2">Your Invites</p>
            <div className="border">
              {invitedRooms.filter(r => r.status === "waiting").map((room) => (
                <div
                  key={room.room_code}
                  className="flex items-center gap-3 px-3 py-3 border-b last:border-b-0"
                  data-testid={`invite-row-${room.room_code}`}
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-sm font-bold tracking-widest">{room.room_code}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {room.inviter ? `from ${room.inviter}` : `host: ${room.host}`}
                      {" · "}{room.player_count}/{room.max_players} players
                    </p>
                  </div>
                  <Button
                    size="sm"
                    className="font-mono shrink-0"
                    disabled={room.status === "complete" || room.player_count >= room.max_players || joinRoomMutation.isPending}
                    onClick={() => {
                      if (!isAuthenticated) { openLogin(); return; }
                      joinRoomMutation.mutate(room.room_code);
                    }}
                    data-testid={`button-join-invite-${room.room_code}`}
                  >
                    {room.player_count >= room.max_players ? "Full" : "Join"}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mode indicator — mirrors the mode selected on the attract screen */}
        <div className="w-full max-w-xs flex items-center justify-between gap-2 px-1" data-testid="section-room-mode-indicator">
          <span className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Room Mode</span>
          <span className="font-mono text-xs font-bold uppercase tracking-widest" data-testid="text-room-create-mode">
            {soloGameMode === "timed" ? `${TIMED_SECONDS}s Timed` : "Classic"}
          </span>
        </div>

        <div className="flex flex-col gap-3 w-full max-w-xs">
          <Button
            className="w-full font-mono"
            onClick={() => {
              if (!isAuthenticated) { openLogin(); return; }
              createRoomMutation.mutate();
            }}
            disabled={createRoomMutation.isPending}
            data-testid="button-create-room"
          >
            {createRoomMutation.isPending ? "Creating…" : "Create Room"}
          </Button>
          <Button variant="outline" className="w-full font-mono" onClick={() => setScreen("join-room")} data-testid="button-join-room">
            Search Room
          </Button>
          <Button variant="ghost" className="w-full font-mono" onClick={() => setScreen("attract")} data-testid="button-back-from-rooms">
            <ArrowLeft className="w-3 h-3 mr-1" /> Back
          </Button>
        </div>
      </div>
    );
  }

  if (screen === "join-room") {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-join-room">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Enter Room Code</p>
        </div>
        <div className="w-full max-w-xs flex flex-col gap-3">
          <input
            className="w-full border bg-background font-mono text-center text-2xl tracking-widest uppercase px-4 py-3 focus:outline-none focus:ring-1 focus:ring-foreground"
            value={joinInput}
            maxLength={6}
            placeholder="XXXXXX"
            onChange={e => { setJoinInput(e.target.value.toUpperCase()); setPreviewError(""); setRoomPreview(null); }}
            data-testid="input-room-code"
          />
          {previewError && <p className="font-mono text-xs text-destructive text-center">{previewError}</p>}
          <Button
            className="w-full font-mono"
            onClick={() => {
              if (!isAuthenticated) { openLogin(); return; }
              fetchPreview(joinInput);
            }}
            disabled={previewLoading}
            data-testid="button-confirm-join"
          >
            {previewLoading ? "Looking up…" : "Search Room"}
          </Button>
          <Button variant="ghost" className="w-full font-mono" onClick={() => { setScreen("rooms-menu"); setRoomPreview(null); setPreviewError(""); }} data-testid="button-back-join">
            <ArrowLeft className="w-3 h-3 mr-1" /> Back
          </Button>
        </div>
      </div>
    );
  }

  if (screen === "room-preview") {
    const preview = roomPreview;
    const isFull = (preview?.player_count ?? 0) >= (preview?.max_players ?? 6);
    const isPlaying = preview?.status === "playing" || preview?.status === "complete";
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-room-preview">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Room Found</p>
          <p className="font-mono text-3xl font-bold tracking-widest">{preview?.room_code}</p>
        </div>
        {preview && (
          <div className="w-full max-w-xs border p-4 space-y-2">
            <div className="flex justify-between font-mono text-sm">
              <span className="text-muted-foreground">Host</span>
              <span className="font-bold">{preview.host}</span>
            </div>
            <div className="flex justify-between font-mono text-sm">
              <span className="text-muted-foreground">Players</span>
              <span className="font-bold">{preview.player_count} / {preview.max_players}</span>
            </div>
            <div className="flex justify-between font-mono text-sm">
              <span className="text-muted-foreground">Status</span>
              <span className="font-bold uppercase">{preview.status}</span>
            </div>
          </div>
        )}
        {joinError && <p className="font-mono text-xs text-destructive text-center">{joinError}</p>}
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <Button
            className="w-full font-mono"
            onClick={() => { if (preview) joinRoomMutation.mutate(preview.room_code); }}
            disabled={joinRoomMutation.isPending || isFull || isPlaying}
            data-testid="button-confirm-join-preview"
          >
            {joinRoomMutation.isPending ? "Joining…" : isFull ? "Room Full" : isPlaying ? "Game in progress" : "Join Room"}
          </Button>
          <Button variant="ghost" className="w-full font-mono" onClick={() => { setScreen("join-room"); setRoomPreview(null); setJoinError(""); }} data-testid="button-back-preview">
            <ArrowLeft className="w-3 h-3 mr-1" /> Back
          </Button>
        </div>
      </div>
    );
  }

  if (screen === "lobby") {
    const entries = currentRoom?.entries ?? [];
    const canStart = isCreator && entryCount >= 2;
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-lobby">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Room Lobby</p>
          <p className="font-mono text-3xl font-bold tracking-widest">{roomCode}</p>
          <div className="flex items-center justify-center gap-2 mt-1">
            <p className="font-mono text-xs text-muted-foreground">
              {entryCount} / {currentRoom?.max_players ?? 6} players
            </p>
            <span className="font-mono text-xs border px-2 py-0.5 uppercase tracking-widest" data-testid="badge-room-mode">
              {currentRoom?.game_mode === "timed" ? `${TIMED_SECONDS}s Timed` : "Classic"}
            </span>
          </div>
        </div>
        <div className="w-full max-w-xs border">
          {entries.length === 0 && (
            <p className="font-mono text-xs text-muted-foreground text-center py-4">Waiting for players…</p>
          )}
          {entries.map((e, i) => (
            <div key={e.user_id} className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0" data-testid={`lobby-player-${i}`}>
              <span className="font-mono text-xs text-muted-foreground w-4">{i + 1}</span>
              <span className="font-mono text-sm flex-1">{e.username}</span>
              {e.user_id === currentRoom?.creator_id && (
                <span className="font-mono text-xs text-muted-foreground">HOST</span>
              )}
              {e.playerStatus === "playing" && <span className="font-mono text-xs text-muted-foreground">playing…</span>}
              {e.playerStatus === "done" && <span className="font-mono text-xs text-muted-foreground">done</span>}
            </div>
          ))}
        </div>

        {/* Invite player search */}
        {isAuthenticated && entryCount < (currentRoom?.max_players ?? 6) && (
          <div className="w-full max-w-xs">
            {!inviteSearchOpen ? (
              <Button variant="outline" className="w-full font-mono" onClick={() => setInviteSearchOpen(true)} data-testid="button-open-invite">
                <UserPlus className="w-3 h-3 mr-2" /> Invite Player
              </Button>
            ) : (
              <div className="border p-3 space-y-2">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Search player to invite</p>
                <input
                  className="w-full border bg-background font-mono text-sm px-3 py-2 focus:outline-none focus:ring-1 focus:ring-foreground"
                  placeholder="Username…"
                  value={inviteSearch}
                  onChange={e => setInviteSearch(e.target.value)}
                  autoFocus
                  data-testid="input-invite-search"
                />
                {inviteResults.length > 0 && (
                  <div className="border divide-y max-h-40 overflow-y-auto">
                    {inviteResults.map(u => (
                      <button
                        key={u.id}
                        className="w-full flex items-center gap-2 px-3 py-2 font-mono text-sm hover-elevate text-left"
                        onClick={() => sendInviteMutation.mutate({ code: roomCode, targetUserId: u.id })}
                        disabled={sendInviteMutation.isPending}
                        data-testid={`button-invite-user-${u.id}`}
                      >
                        <UserPlus className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                        {u.username}
                      </button>
                    ))}
                  </div>
                )}
                {inviteSearch.length >= 2 && inviteResults.length === 0 && (
                  <p className="font-mono text-xs text-muted-foreground text-center">No users found</p>
                )}
                <Button variant="ghost" className="w-full font-mono" onClick={() => { setInviteSearchOpen(false); setInviteSearch(""); setInviteResults([]); }} data-testid="button-close-invite">
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3 w-full max-w-xs">
          <Button variant="outline" className="w-full font-mono" onClick={copyRoomLink} data-testid="button-copy-link">
            <Copy className="w-3 h-3 mr-2" /> Copy Invite Link
          </Button>
          {isCreator && (
            <Button
              className="w-full font-mono"
              onClick={() => startRoomMutation.mutate(roomCode)}
              disabled={startRoomMutation.isPending || !canStart}
              data-testid="button-start-room"
            >
              {startRoomMutation.isPending
                ? "Starting…"
                : canStart
                  ? "Start Game"
                  : "Need 2+ players"}
            </Button>
          )}
          {!isCreator && (
            <p className="font-mono text-xs text-muted-foreground text-center">Waiting for host to start…</p>
          )}
        </div>
      </div>
    );
  }

  if (screen === "room-results") {
    const allDone = sortedEntries.length > 0 && sortedEntries.every(e => e.playerStatus === "done" || e.score != null);
    const isRoomComplete = currentRoom?.status === "complete" || allDone;
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-room-results">
        <div className="text-center">
          <Trophy className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
          {isRoomComplete ? (
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Final Results · {roomCode}</p>
          ) : (
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Waiting for other players · {roomCode}</p>
          )}
          <p className="font-mono text-lg font-bold">Your score: {finalScore}</p>
        </div>
        <div className="w-full max-w-xs border">
          {sortedEntries.map((e, i) => {
            const isWinner = isRoomComplete && i === 0 && e.score != null;
            return (
              <div key={e.user_id} className={`flex items-center gap-2 px-3 py-2 border-b last:border-b-0${isWinner ? " bg-foreground/5" : ""}`}>
                <span className="font-mono text-xs w-4 font-bold">{e.score != null ? i + 1 : "—"}</span>
                <span className={`font-mono text-sm flex-1${isWinner ? " font-bold" : ""}`}>{e.username}</span>
                {isWinner && <Trophy className="w-3 h-3 text-muted-foreground" />}
                <span className="font-mono text-sm font-bold">{e.score ?? "—"}</span>
                {e.playerStatus === "playing" && <span className="font-mono text-xs text-muted-foreground">playing…</span>}
                {e.playerStatus === "joined" && <span className="font-mono text-xs text-muted-foreground">waiting</span>}
              </div>
            );
          })}
        </div>
        <div className="flex flex-col gap-3 w-full max-w-xs">
          {isCreator && currentRoom ? (
            <Button
              className="w-full font-mono"
              onClick={() => rematchMutation.mutate(currentRoom.room_code)}
              disabled={rematchMutation.isPending}
              data-testid="button-play-again-room"
            >
              {rematchMutation.isPending ? "Restarting…" : "Play Again (Same Room)"}
            </Button>
          ) : (
            <p className="font-mono text-xs text-muted-foreground text-center" data-testid="text-waiting-rematch">
              Waiting for host to start again…
            </p>
          )}
          <Button
            variant="outline"
            className="w-full font-mono"
            onClick={() => exitRoom("attract")}
            data-testid="button-back-home"
          >
            Back to Arcade
          </Button>
        </div>
      </div>
    );
  }

  // ==================== ATTRACT SCREEN ====================
  return (
    <div className="h-full flex flex-col" data-testid="screen-attract">
      <div className="px-4 sm:px-8 pt-8 pb-6 border-b border-border">
        <div className="max-w-lg mx-auto">
          <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
            PUNTERSFORECAST · ARCADE
          </div>
          <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight">
            HOOP SHOT
          </h1>
        </div>
      </div>

      <div className="flex-1 max-w-lg mx-auto w-full px-4 py-6 flex flex-col gap-8">
        <div className="border p-6 text-center space-y-4">

          {/* Mode selection */}
          <div className="flex border">
            <button
              className={`flex-1 py-1.5 font-mono text-xs uppercase tracking-widest border-r transition-colors ${soloGameMode === "classic" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              onClick={() => { setSoloGameMode("classic"); setModeTab("classic"); }}
              data-testid="button-mode-classic"
            >Classic</button>
            <button
              className={`flex-1 py-1.5 font-mono text-xs uppercase tracking-widest transition-colors ${soloGameMode === "timed" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              onClick={() => { setSoloGameMode("timed"); setModeTab("timed"); }}
              data-testid="button-mode-timed"
            >{TIMED_SECONDS}s Timed</button>
          </div>

          <div className="font-mono text-xs text-muted-foreground">
            {soloGameMode === "timed"
              ? `Score as many as you can in ${TIMED_SECONDS} seconds`
              : "Swipe up to shoot · streak = moving hoop · 3 misses = game over"}
          </div>
          {meData && (
            <div className="font-mono text-xs text-muted-foreground">
              Your Best: <span className="font-bold">{meData.best}</span>
            </div>
          )}
          <div className="flex flex-col gap-2 pt-2">
            <Button
              className="w-full font-mono"
              onClick={() => setScreen("playing-solo")}
              data-testid="button-start-game"
            >
              <PlayIcon className="w-4 h-4 mr-2" />
              {soloGameMode === "timed" ? `Start (${TIMED_SECONDS}s)` : "Start Game"}
            </Button>
            <Button
              variant="outline"
              className="w-full font-mono"
              onClick={() => setScreen("rooms-menu")}
              data-testid="button-rooms"
            >
              <Users className="w-4 h-4 mr-2" />
              Rooms
            </Button>
          </div>
        </div>

        <div className="border">
          {/* Mode tabs (Classic / Timed) */}
          <div className="flex border-b">
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest border-r transition-colors ${modeTab === "classic" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              onClick={() => setModeTab("classic")}
              data-testid="tab-mode-classic"
            >Classic</button>
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest transition-colors ${modeTab === "timed" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              onClick={() => setModeTab("timed")}
              data-testid="tab-mode-timed"
            >Timed</button>
          </div>
          {/* Time tabs (All Time / Today) */}
          <div className="flex border-b">
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest border-r transition-colors ${leaderTab === "alltime" ? "bg-foreground/80 text-background" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setLeaderTab("alltime")}
              data-testid="tab-alltime"
            >
              All Time
            </button>
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest transition-colors ${leaderTab === "today" ? "bg-foreground/80 text-background" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setLeaderTab("today")}
              data-testid="tab-today"
            >
              Today
            </button>
          </div>
          {lbLoading ? (
            <div className="py-8 text-center font-mono text-xs text-muted-foreground">Loading…</div>
          ) : leaderboard.length === 0 ? (
            <div className="py-8 text-center font-mono text-xs text-muted-foreground">No scores yet. Be the first!</div>
          ) : (
            <div>
              {leaderboard.map((entry, i) => (
                <div
                  key={entry.user_id}
                  className={`flex items-center gap-3 px-4 py-2 border-b last:border-b-0 ${entry.user_id === user?.id ? "bg-muted/40" : ""}`}
                  data-testid={`leaderboard-row-${i}`}
                >
                  <span className="font-mono text-xs text-muted-foreground w-5">{i + 1}</span>
                  <span className="font-mono text-sm flex-1">{entry.username || "—"}</span>
                  {entry.rank && (
                    <span className="font-mono text-xs text-muted-foreground">{entry.rank}</span>
                  )}
                  <span className="font-mono text-sm font-bold">{entry.best_score}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
