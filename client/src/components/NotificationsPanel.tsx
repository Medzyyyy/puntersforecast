import { useQuery, useMutation } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Button } from "./ui/button";
import { Check, CheckCheck } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsPanel() {
  const { toast } = useToast();
  
  const { data: notifications, isLoading } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
  });

  const markAsReadMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest("PATCH", `/api/notifications/${id}/read`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/unread-count"] });
    },
  });

  const markAllAsReadMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest("POST", "/api/notifications/mark-all-read", {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/unread-count"] });
      toast({
        title: "All notifications marked as read",
      });
    },
  });

  const unreadCount = notifications?.filter(n => !n.isRead).length || 0;

  return (
    <div className="flex flex-col h-full pt-6">
      <div className="flex items-center justify-between mb-4 flex-shrink-0">
        <h2 className="text-xl font-mono font-bold">Notifications</h2>
        {unreadCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => markAllAsReadMutation.mutate()}
            disabled={markAllAsReadMutation.isPending}
            data-testid="button-mark-all-read"
            className="hover-elevate active-elevate-2"
          >
            <CheckCheck className="h-4 w-4 mr-2" />
            Mark All Read
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2 overflow-y-auto flex-1 min-h-0">
        {isLoading && (
          <div className="text-sm text-muted-foreground p-4 text-center">
            Loading...
          </div>
        )}

        {!isLoading && (!notifications || notifications.length === 0) && (
          <div className="text-sm text-muted-foreground p-4 text-center">
            No notifications
          </div>
        )}

        {notifications?.map((notification) => (
          <div
            key={notification.id}
            className={`flex items-start gap-3 p-3 border ${
              notification.isRead 
                ? "border-border bg-background opacity-60" 
                : "border-border bg-accent/10"
            }`}
            data-testid={`notification-${notification.id}`}
          >
            <div className="flex-1 flex flex-col gap-1">
              <div className="text-sm text-muted-foreground">
                [{formatDistanceToNow(new Date(notification.createdAt), { addSuffix: true })}]
              </div>
              <div className="font-mono">{notification.message}</div>
            </div>
            {!notification.isRead && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => markAsReadMutation.mutate(notification.id)}
                disabled={markAsReadMutation.isPending}
                data-testid={`button-mark-read-${notification.id}`}
                className="hover-elevate active-elevate-2 flex-shrink-0"
              >
                <Check className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
