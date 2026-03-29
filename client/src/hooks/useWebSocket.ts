import { useEffect, useState, useRef, useCallback } from "react";

type WebSocketMessageType =
  | "chat"
  | "match_update"
  | "score_update"
  | "dm"
  | "user_count"
  | "online_count"
  | "arcade_invite"
  | "arcade_room_update"
  | "arcade_room_start"
  | "arcade_rematch"
  | "arcade_ball_update";

export interface WebSocketMessage {
  type: WebSocketMessageType;
  data?: unknown;
  // arcade fields
  roomCode?: string;
  inviterName?: string;
  room?: unknown;
  // ball position fields (arcade_ball_update)
  userId?: string;
  x?: number;
  y?: number;
  rotation?: number;
  active?: boolean;
  score?: number;
}

type Listener = (msg: WebSocketMessage) => void;

function getWebSocketUrl(): string {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";
  if (apiBaseUrl) {
    const wsProtocol = apiBaseUrl.startsWith("https://") ? "wss:" : "ws:";
    const host = apiBaseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
    return `${wsProtocol}//${host}/ws`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

// Module-level singleton — one WS connection shared across all hook instances
let sharedWs: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();
// High-frequency listeners for ball position updates — bypass React state to avoid re-renders
const ballUpdateListeners = new Set<Listener>();
let connectedCallbacks = new Set<(connected: boolean) => void>();
let onlineCountCallbacks = new Set<(count: number) => void>();
let userCountCallbacks = new Set<(matchId: string, count: number) => void>();

function notifyListeners(msg: WebSocketMessage) {
  listeners.forEach(fn => fn(msg));
}

function notifyBallUpdate(msg: WebSocketMessage) {
  ballUpdateListeners.forEach(fn => fn(msg));
}

function notifyConnected(connected: boolean) {
  connectedCallbacks.forEach(fn => fn(connected));
}

function notifyOnlineCount(count: number) {
  onlineCountCallbacks.forEach(fn => fn(count));
}

function notifyUserCount(matchId: string, count: number) {
  userCountCallbacks.forEach(fn => fn(matchId, count));
}

function connectSingleton() {
  if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const wsUrl = getWebSocketUrl();
  const ws = new WebSocket(wsUrl);
  sharedWs = ws;

  ws.onopen = () => {
    console.log("WebSocket connected (shared)");
    notifyConnected(true);
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  };

  ws.onmessage = (event: MessageEvent) => {
    try {
      const msg = JSON.parse(event.data as string) as WebSocketMessage;
      // Ball position updates are high-frequency — route to dedicated listeners only
      // to avoid triggering React state updates (which would cause re-renders at 15fps)
      if (msg.type === "arcade_ball_update") {
        notifyBallUpdate(msg);
        return;
      }
      if (msg.type === "user_count" && msg.data && typeof (msg.data as Record<string, unknown>).matchId === "string") {
        const d = msg.data as { matchId: string; count: number };
        notifyUserCount(d.matchId, d.count);
      }
      if (msg.type === "online_count" && msg.data && typeof (msg.data as Record<string, unknown>).count === "number") {
        notifyOnlineCount((msg.data as { count: number }).count);
      }
      notifyListeners(msg);
    } catch {
      // ignore parse errors
    }
  };

  ws.onclose = () => {
    console.log("WebSocket disconnected (shared)");
    notifyConnected(false);
    sharedWs = null;
    reconnectTimer = setTimeout(() => {
      console.log("Reconnecting shared WebSocket…");
      connectSingleton();
    }, 3000);
  };

  ws.onerror = () => {
    // onclose will fire after onerror, so reconnect is handled there
  };
}

// Ensure connection when hook is first used
connectSingleton();

export function useWebSocket() {
  const [isConnected, setIsConnected] = useState<boolean>(
    !!(sharedWs && sharedWs.readyState === WebSocket.OPEN)
  );
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [userCounts, setUserCounts] = useState<Record<string, number>>({});

  const listenerRef = useRef<Listener | null>(null);

  useEffect(() => {
    const handleConnected = (connected: boolean) => setIsConnected(connected);
    const handleOnlineCount = (count: number) => setOnlineCount(count);
    const handleUserCount = (matchId: string, count: number) =>
      setUserCounts(prev => ({ ...prev, [matchId]: count }));

    const handleMessage: Listener = (msg) => setLastMessage(msg);
    listenerRef.current = handleMessage;

    connectedCallbacks.add(handleConnected);
    onlineCountCallbacks.add(handleOnlineCount);
    userCountCallbacks.add(handleUserCount);
    listeners.add(handleMessage);

    // Ensure connection is alive
    connectSingleton();

    return () => {
      connectedCallbacks.delete(handleConnected);
      onlineCountCallbacks.delete(handleOnlineCount);
      userCountCallbacks.delete(handleUserCount);
      listeners.delete(handleMessage);
    };
  }, []);

  const sendRaw = useCallback((data: object) => {
    if (sharedWs && sharedWs.readyState === WebSocket.OPEN) {
      sharedWs.send(JSON.stringify(data));
    }
  }, []);

  const sendMessage = useCallback((message: WebSocketMessage) => {
    sendRaw(message);
  }, [sendRaw]);

  const joinChatRoom = useCallback((matchId: string) => {
    sendRaw({ type: "join_chat", matchId });
  }, [sendRaw]);

  const leaveChatRoom = useCallback((matchId: string) => {
    sendRaw({ type: "leave_chat", matchId });
  }, [sendRaw]);

  const joinArcadeRoom = useCallback((roomCode: string) => {
    sendRaw({ type: "join_arcade_room", roomCode });
  }, [sendRaw]);

  const leaveArcadeRoom = useCallback(() => {
    sendRaw({ type: "leave_arcade_room" });
  }, [sendRaw]);

  const addBallUpdateListener = useCallback((fn: Listener) => {
    ballUpdateListeners.add(fn);
  }, []);

  const removeBallUpdateListener = useCallback((fn: Listener) => {
    ballUpdateListeners.delete(fn);
  }, []);

  // Call after login to rebind userId on the existing socket
  const identifyUser = useCallback(() => {
    sendRaw({ type: "identify" });
  }, [sendRaw]);

  const getUserCount = useCallback((matchId: string): number => {
    return userCounts[matchId] ?? 0;
  }, [userCounts]);

  return {
    isConnected,
    lastMessage,
    sendMessage,
    joinChatRoom,
    leaveChatRoom,
    joinArcadeRoom,
    leaveArcadeRoom,
    identifyUser,
    getUserCount,
    userCounts,
    onlineCount,
    addBallUpdateListener,
    removeBallUpdateListener,
  };
}
