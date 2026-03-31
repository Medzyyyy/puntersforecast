import { useState } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const REPORT_REASONS = ["Spam", "Harassment", "Misinformation", "Inappropriate", "Other"] as const;
type ReportReason = typeof REPORT_REASONS[number];

interface ReportButtonProps {
  contentType: "social_post" | "community_post" | "chat_message";
  contentId: string;
  matchId?: string;
  size?: "sm" | "default";
}

export function ReportButton({ contentType, contentId, matchId, size = "sm" }: ReportButtonProps) {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [selectedReason, setSelectedReason] = useState<ReportReason | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reported, setReported] = useState(false);

  const handleClick = () => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    if (reported) return;
    setOpen(true);
  };

  const handleSubmit = async () => {
    if (!selectedReason) {
      toast({ title: "Select a reason", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest("POST", "/api/reports", {
        contentType,
        contentId,
        matchId,
        reason: selectedReason,
      });
      if (res.status === 409) {
        toast({ title: "Already reported", description: "You have already reported this content." });
        setReported(true);
        setOpen(false);
        return;
      }
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to submit report");
      }
      toast({ title: "Report submitted", description: "Moderators will review it shortly." });
      setReported(true);
      setOpen(false);
      setSelectedReason(null);
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to submit report", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  if (reported) {
    return (
      <span
        className="font-mono text-xs text-muted-foreground/60 flex items-center gap-1 px-2 h-7 select-none"
        data-testid={`report-submitted-${contentType}-${contentId}`}
      >
        <Flag className="w-3 h-3" />
        Reported
      </span>
    );
  }

  return (
    <>
      <Button
        size={size}
        variant="ghost"
        className="h-7 px-2 text-muted-foreground hover:text-destructive"
        onClick={handleClick}
        title="Report this content"
        data-testid={`button-report-${contentType}-${contentId}`}
      >
        <Flag className="w-3.5 h-3.5" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">Report Content</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-mono text-muted-foreground">Why are you reporting this?</p>
            {REPORT_REASONS.map((reason) => (
              <button
                key={reason}
                className={`w-full text-left font-mono text-sm px-3 py-2 border transition-colors ${
                  selectedReason === reason
                    ? "border-foreground bg-muted"
                    : "border-border hover-elevate"
                }`}
                onClick={() => setSelectedReason(reason)}
                data-testid={`report-reason-${reason.toLowerCase()}`}
              >
                {reason}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => { setOpen(false); setSelectedReason(null); }}>Cancel</Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleSubmit}
              disabled={submitting || !selectedReason}
              data-testid="button-report-submit"
            >
              {submitting ? "Submitting..." : "Submit Report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
