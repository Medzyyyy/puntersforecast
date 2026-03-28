import { useEffect, useRef } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useLocation } from "wouter";
import { useWebSocket } from "@/hooks/useWebSocket";

export function ArcadeInviteListener() {
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { lastMessage } = useWebSocket();
  const dismissRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !lastMessage) return;
    if (lastMessage.type === "arcade_invite") {
      const roomCode = lastMessage.roomCode as string;
      const inviterName = lastMessage.inviterName as string;

      // Dismiss any previous invite toast before showing a new one
      dismissRef.current?.();

      const { dismiss } = toast({
        title: `${inviterName} invited you to Hoop Shot!`,
        description: (
          <span className="flex items-center gap-3 font-mono text-xs">
            <span>Room {roomCode}</span>
            <button
              className="underline text-muted-foreground hover:text-foreground"
              onClick={() => dismiss()}
              data-testid="button-dismiss-invite"
            >
              Dismiss
            </button>
          </span>
        ),
        duration: 10000,
        action: (
          <ToastAction
            altText="Join room"
            onClick={() => {
              dismiss();
              setLocation(`/play?room=${roomCode}`);
            }}
            data-testid="button-accept-invite"
          >
            Join
          </ToastAction>
        ),
      });

      dismissRef.current = dismiss;

      // Auto-dismiss after 10s
      const timer = setTimeout(() => { dismiss(); dismissRef.current = null; }, 10000);
      return () => clearTimeout(timer);
    }
  }, [lastMessage, isAuthenticated, toast, setLocation]);

  return null;
}
