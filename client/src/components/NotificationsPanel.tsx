import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { RankTag } from "./RankTag";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsPanel() {
  const { data: notifications, isLoading } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
  });

  return (
    <div className="flex flex-col gap-4 pt-6">
      <h2 className="text-xl font-mono font-bold">Notifications</h2>

      <div className="flex flex-col gap-2">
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
            className="flex flex-col gap-1 p-3 border border-border"
            data-testid={`notification-${notification.id}`}
          >
            <div className="text-sm text-muted-foreground">
              [{formatDistanceToNow(new Date(notification.createdAt), { addSuffix: true })}]
            </div>
            <div className="font-mono">{notification.message}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
