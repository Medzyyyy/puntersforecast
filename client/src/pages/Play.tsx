import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Button } from "@/components/ui/button";
import BasketballGame from "@/components/BasketballGame";
import { useToast } from "@/hooks/use-toast";
import { Gamepad2, Trophy, Users, X, Copy, ArrowLeft, Play as PlayIcon } from "lucide-react";

type Screen =
  | "attract"
  | "playing-solo"
  | "game-over"
  | "rooms-menu"
  | "create-room"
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
}

interface RoomData {
  id: string;
  room_code: string;
  creator_id: string;
  max_players: number;
  status: string;
  expires_at: string;
  creator_username?: string;
  entries?: RoomEntry[];
}

export default function Play() {
  const [screen, setScreen] = useState<Screen>("attract");
  const [leaderTab, setLeaderTab] = useState<"alltime" | "today">("alltime");
  const [finalScore, setFinalScore] = useState(0);
  const [roomCode, setRoomCode] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [joinError, setJoinError] = useState("");
  const [currentRoom, setCurrentRoom] = useState<RoomData | null>(null);
  const { user, isAuthenticated } = useAuth();
  const { showLoginModal: openLogin } = useAuthModal();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const wsRef = useRef<WebSocket | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [, setLocation] = useLocation();

  // Handle ?room= URL param — attempt direct join or pre-fill join form
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("room");
    if (!code) return;
    const upperCode = code.toUpperCase();
    if (isAuthenticated) {
      // Attempt direct join
      fetch(`/api/arcade/room/${upperCode}/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) })
        .then(r => r.json())
        .then((data: RoomData) => {
          if (data.id) {
            setCurrentRoom(data);
            setRoomCode(upperCode);
            setScreen("lobby");
            pollRoom(upperCode);
          } else {
            setJoinInput(upperCode);
            setScreen("join-room");
          }
        })
        .catch(() => { setJoinInput(upperCode); setScreen("join-room"); });
    } else {
      setJoinInput(upperCode);
      setScreen("join-room");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Leaderboard
  const { data: leaderboard = [], isLoading: lbLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: ["/api/arcade/leaderboard", leaderTab],
    queryFn: () => fetch(`/api/arcade/leaderboard?tab=${leaderTab}`).then(r => r.json()),
  });

  const { data: meData } = useQuery<{ best: number }>({
    queryKey: ["/api/arcade/me"],
    enabled: isAuthenticated,
  });

  // Poll room state while in lobby/playing-room
  const pollRoom = useCallback((code: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/arcade/room/${code}`);
        if (!res.ok) return;
        const data = await res.json() as RoomData;
        setCurrentRoom(data);
        if (data.status === "playing" && screen !== "playing-room") setScreen("playing-room");
        if (data.status === "complete") {
          setScreen("room-results");
          if (pollRef.current) clearInterval(pollRef.current);
        }
      } catch { /* network hiccup, retry next interval */ }
    }, 2500);
  }, [screen]);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  // WebSocket — listen for arcade room events (invites handled globally via ArcadeInviteListener)
  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onmessage = (e: MessageEvent) => {
      try {
        const msg = JSON.parse(e.data as string) as Record<string, unknown>;
        if (msg.type === "arcade_room_update") {
          setCurrentRoom(msg.room as RoomData);
          const room = msg.room as RoomData;
          if (room.status === "playing" && screen !== "playing-room") setScreen("playing-room");
          if (room.status === "complete") {
            setScreen("room-results");
            if (pollRef.current) clearInterval(pollRef.current);
          }
        }
        if (msg.type === "arcade_room_start") {
          setScreen("playing-room");
        }
      } catch { /* ignore */ }
    };

    return () => { ws.close(); wsRef.current = null; };
  }, [screen]);

  // Create room mutation
  const createRoomMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/arcade/room", { maxPlayers: 6 }),
    onSuccess: async (data) => {
      const room = await data.json() as RoomData;
      setCurrentRoom(room);
      setRoomCode(room.room_code);
      setScreen("lobby");
      wsRef.current?.send(JSON.stringify({ type: "join_arcade_room", roomCode: room.room_code }));
      pollRoom(room.room_code);
    },
    onError: () => toast({ title: "Failed to create room", variant: "destructive" }),
  });

  // Join room mutation
  const joinRoomMutation = useMutation({
    mutationFn: (code: string) => apiRequest("POST", `/api/arcade/room/${code}/join`, {}),
    onSuccess: async (data, code) => {
      const room = await data.json() as RoomData;
      setCurrentRoom(room);
      setRoomCode(code);
      setScreen("lobby");
      setJoinError("");
      wsRef.current?.send(JSON.stringify({ type: "join_arcade_room", roomCode: code }));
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

  // Submit room score
  const submitRoomScore = useMutation({
    mutationFn: ({ code, score }: { code: string; score: number }) =>
      apiRequest("POST", `/api/arcade/room/${code}/score`, { score }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/me"] });
      setScreen("room-results");
    },
    onError: () => toast({ title: "Failed to submit score", variant: "destructive" }),
  });

  // Submit solo score
  const submitSoloScore = useMutation({
    mutationFn: (score: number) => apiRequest("POST", "/api/arcade/score", { score, mode: "solo" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/arcade/me"] });
    },
  });

  const handleSoloGameEnd = (score: number) => {
    setFinalScore(score);
    setScreen("game-over");
    if (isAuthenticated) submitSoloScore.mutate(score);
  };

  const handleRoomGameEnd = (score: number) => {
    setFinalScore(score);
    if (currentRoom) submitRoomScore.mutate({ code: currentRoom.room_code, score });
    else setScreen("room-results");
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
      <div className="min-h-screen flex flex-col" data-testid="screen-playing-solo">
        <div className="flex items-center gap-3 px-4 py-3 border-b">
          <Button size="icon" variant="ghost" onClick={() => setScreen("attract")} data-testid="button-close-solo">
            <X className="w-4 h-4" />
          </Button>
          <span className="font-mono text-sm uppercase tracking-widest">Solo Game</span>
        </div>
        <div className="flex-1 flex items-center justify-center bg-background">
          <div className="w-full max-w-sm" style={{ height: "70vh" }}>
            <BasketballGame onGameEnd={handleSoloGameEnd} />
          </div>
        </div>
      </div>
    );
  }

  if (screen === "playing-room") {
    return (
      <div className="min-h-screen flex flex-col" data-testid="screen-playing-room">
        <div className="flex items-center gap-3 px-4 py-3 border-b">
          <span className="font-mono text-sm uppercase tracking-widest">Room · {roomCode}</span>
          <span className="ml-auto font-mono text-xs text-muted-foreground">Shoot your shot</span>
        </div>
        <div className="flex-1 flex items-center justify-center bg-background">
          <div className="w-full max-w-sm" style={{ height: "70vh" }}>
            <BasketballGame onGameEnd={handleRoomGameEnd} roomMode />
          </div>
        </div>
      </div>
    );
  }

  if (screen === "game-over") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-8 px-4" data-testid="screen-game-over">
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
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-rooms-menu">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Rooms</p>
          <p className="font-mono text-lg font-bold">Challenge friends</p>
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
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-join-room">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Enter Room Code</p>
        </div>
        <div className="w-full max-w-xs flex flex-col gap-3">
          <input
            className="w-full border bg-background font-mono text-center text-2xl tracking-widest uppercase px-4 py-3 focus:outline-none focus:ring-1 focus:ring-foreground"
            value={joinInput}
            maxLength={6}
            placeholder="XXXXXX"
            onChange={e => { setJoinInput(e.target.value.toUpperCase()); setJoinError(""); }}
            data-testid="input-room-code"
          />
          {joinError && <p className="font-mono text-xs text-destructive text-center">{joinError}</p>}
          <Button
            className="w-full font-mono"
            onClick={() => {
              if (!isAuthenticated) { openLogin(); return; }
              if (joinInput.length < 4) { setJoinError("Enter a valid code"); return; }
              joinRoomMutation.mutate(joinInput);
            }}
            disabled={joinRoomMutation.isPending}
            data-testid="button-confirm-join"
          >
            {joinRoomMutation.isPending ? "Joining…" : "Join Room"}
          </Button>
          <Button variant="ghost" className="w-full font-mono" onClick={() => setScreen("rooms-menu")} data-testid="button-back-join">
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
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-lobby">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Room Lobby</p>
          <p className="font-mono text-3xl font-bold tracking-widest">{roomCode}</p>
          <p className="font-mono text-xs text-muted-foreground mt-1">
            {entryCount} / {currentRoom?.max_players ?? 6} players
          </p>
        </div>
        <div className="w-full max-w-xs border">
          {entries.length === 0 && (
            <p className="font-mono text-xs text-muted-foreground text-center py-4">Waiting for players…</p>
          )}
          {entries.map((e, i) => (
            <div key={e.user_id} className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0">
              <span className="font-mono text-xs text-muted-foreground w-4">{i + 1}</span>
              <span className="font-mono text-sm flex-1">{e.username}</span>
              {e.user_id === currentRoom?.creator_id && (
                <span className="font-mono text-xs text-muted-foreground">HOST</span>
              )}
            </div>
          ))}
        </div>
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
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 px-4" data-testid="screen-room-results">
        <div className="text-center">
          <Trophy className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-1">Results · {roomCode}</p>
          <p className="font-mono text-lg font-bold">Your score: {finalScore}</p>
        </div>
        <div className="w-full max-w-xs border">
          {sortedEntries.map((e, i) => (
            <div key={e.user_id} className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0">
              <span className="font-mono text-xs w-4">{i + 1}</span>
              <span className="font-mono text-sm flex-1">{e.username}</span>
              <span className="font-mono text-sm font-bold">{e.score ?? "—"}</span>
              {!e.played_at && <span className="font-mono text-xs text-muted-foreground">playing…</span>}
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <Button
            className="w-full font-mono"
            onClick={() => { setScreen("attract"); setCurrentRoom(null); setRoomCode(""); }}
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
    <div className="min-h-screen flex flex-col" data-testid="screen-attract">
      <div className="border-b px-4 py-4">
        <div className="max-w-lg mx-auto flex items-center gap-3">
          <Gamepad2 className="w-5 h-5" />
          <span className="font-mono text-sm uppercase tracking-widest font-bold">Arcade</span>
        </div>
      </div>

      <div className="flex-1 max-w-lg mx-auto w-full px-4 py-6 flex flex-col gap-8">
        <div className="border p-6 text-center space-y-4">
          <div className="font-mono text-xs text-muted-foreground uppercase tracking-widest">PuntersForecast</div>
          <div className="font-mono text-3xl font-bold tracking-tight">HOOP SHOT</div>
          <div className="font-mono text-xs text-muted-foreground">
            Swipe up to shoot · streak = moving hoop · 3 misses = game over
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
              Start Game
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
          <div className="flex border-b">
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest border-r transition-colors ${leaderTab === "alltime" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setLeaderTab("alltime")}
              data-testid="tab-alltime"
            >
              All Time
            </button>
            <button
              className={`flex-1 py-2 font-mono text-xs uppercase tracking-widest transition-colors ${leaderTab === "today" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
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
