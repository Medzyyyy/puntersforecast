import { useEffect } from "react";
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

  useEffect(() => {
    if (!isAuthenticated || !lastMessage) return;
    if (lastMessage.type === "arcade_invite") {
      const roomCode = lastMessage.roomCode as string;
      const inviterName = lastMessage.inviterName as string;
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
  }, [lastMessage, isAuthenticated, toast, setLocation]);

  return null;
}
