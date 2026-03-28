import { useEffect, useRef } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useLocation } from "wouter";

export function ArcadeInviteListener() {
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onmessage = (e: MessageEvent) => {
      try {
        const msg = JSON.parse(e.data as string) as Record<string, unknown>;
        if (msg.type === "arcade_invite") {
          const roomCode = msg.roomCode as string;
          const inviterName = msg.inviterName as string;
          toast({
            title: `${inviterName} invited you to play Hoop Shot!`,
            description: `Room code: ${roomCode}`,
            duration: 12000,
            action: (
              <ToastAction
                altText="Join room"
                onClick={() => setLocation(`/play?room=${roomCode}`)}
                data-testid="button-accept-invite"
              >
                Join
              </ToastAction>
            ),
          });
        }
      } catch {
        // ignore parse errors
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [isAuthenticated, toast, setLocation]);

  return null;
}
