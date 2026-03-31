import { useState } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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

interface ReportButtonProps {
  contentType: "social_post" | "community_post" | "chat_message";
  contentId: string;
  size?: "sm" | "default";
}

export function ReportButton({ contentType, contentId, size = "sm" }: ReportButtonProps) {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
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
    if (!reason.trim() || reason.trim().length < 3) {
      toast({ title: "Please enter a reason", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest("POST", "/api/reports", {
        contentType,
        contentId,
        reason: reason.trim(),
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
      setReason("");
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to submit report", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant="ghost"
        className={`h-7 px-2 ${reported ? "text-muted-foreground/40" : "text-muted-foreground hover:text-destructive"}`}
        onClick={handleClick}
        disabled={reported}
        title={reported ? "Already reported" : "Report this content"}
        data-testid={`button-report-${contentType}-${contentId}`}
      >
        <Flag className="w-3.5 h-3.5" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-mono">Report Content</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm font-mono text-muted-foreground">
              Briefly explain why this content violates community rules.
            </p>
            <Textarea
              placeholder="e.g. Spam, harassment, inappropriate content..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              className="resize-none font-mono text-sm"
              data-testid="textarea-report-reason"
            />
            <p className="text-xs font-mono text-muted-foreground text-right">{reason.length}/500</p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleSubmit}
              disabled={submitting || reason.trim().length < 3}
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
