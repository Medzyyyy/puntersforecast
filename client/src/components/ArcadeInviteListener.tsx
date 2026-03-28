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
        description: `Room ${roomCode} · Auto-dismisses in 10s`,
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

      // Explicit auto-dismiss after 10s (toast duration already handles this,
      // but we keep a ref so it can be dismissed early by a follow-up invite)
      const timer = setTimeout(() => { dismiss(); dismissRef.current = null; }, 10000);
      return () => clearTimeout(timer);
    }
  }, [lastMessage, isAuthenticated, toast, setLocation]);

  return null;
}
