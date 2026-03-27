import { useEffect, useRef, useState } from "react";

interface WebSocketMessage {
  type: "chat" | "match_update" | "score_update" | "dm" | "user_count" | "online_count";
  data: any;
}

export function useWebSocket() {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);
  const [userCounts, setUserCounts] = useState<Record<string, number>>({});
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout>();

  useEffect(() => {
    function getWebSocketUrl(): string {
      const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || "";
      if (apiBaseUrl) {
        const wsProtocol = apiBaseUrl.startsWith("https://") ? "wss:" : "ws:";
        const host = apiBaseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
        return `${wsProtocol}//${host}/ws`;
      }
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${protocol}//${window.location.host}/ws`;
    }
    const wsUrl = getWebSocketUrl();

    function connect() {
      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        console.log("WebSocket connected");
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const message: WebSocketMessage = JSON.parse(event.data);
          
          // Handle per-match user count updates
          if (message.type === "user_count" && message.data?.matchId) {
            setUserCounts(prev => ({
              ...prev,
              [message.data.matchId]: message.data.count
            }));
          }

          // Handle global online count broadcast (data: { count: number })
          if (message.type === "online_count" && typeof message.data?.count === "number") {
            setOnlineCount(message.data.count);
          }
          
          setLastMessage(message);
        } catch (error) {
          console.error("Failed to parse WebSocket message:", error);
        }
      };

      ws.onclose = () => {
        console.log("WebSocket disconnected");
        setIsConnected(false);
        wsRef.current = null;
        
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log("Reconnecting WebSocket...");
          connect();
        }, 3000);
      };

      ws.onerror = (error) => {
        console.error("WebSocket error:", error);
      };

      wsRef.current = ws;
    }

    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const sendMessage = (message: WebSocketMessage) => {
    if (wsRef.current && isConnected) {
      wsRef.current.send(JSON.stringify(message));
    }
  };

  const joinChatRoom = (matchId: string) => {
    if (wsRef.current && isConnected) {
      wsRef.current.send(JSON.stringify({ type: "join_chat", matchId }));
    }
  };

  const leaveChatRoom = (matchId: string) => {
    if (wsRef.current && isConnected) {
      wsRef.current.send(JSON.stringify({ type: "leave_chat", matchId }));
    }
  };

  const getUserCount = (matchId: string): number => {
    return userCounts[matchId] || 0;
  };

  return { 
    isConnected, 
    lastMessage, 
    sendMessage, 
    joinChatRoom, 
    leaveChatRoom,
    getUserCount,
    userCounts,
    onlineCount,
  };
}
