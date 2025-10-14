import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface ConsentDialogProps {
  open: boolean;
  onConsent: () => void;
}

export function ConsentDialog({ open, onConsent }: ConsentDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const { toast } = useToast();

  const consentMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/auth/user/consent", {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      onConsent();
      toast({
        title: "Consent recorded",
        description: "Thank you for accepting our terms and privacy policy.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleAccept = () => {
    if (!agreed) {
      toast({
        title: "Agreement required",
        description: "Please check the box to agree to the terms and privacy policy.",
        variant: "destructive",
      });
      return;
    }
    consentMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent className="max-w-2xl" data-testid="dialog-consent">
        <DialogHeader>
          <DialogTitle className="text-2xl font-mono">
            Welcome to PuntersForecast
          </DialogTitle>
          <DialogDescription className="text-base mt-4">
            Before you begin, please review and accept our terms and privacy policy.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 my-4">
          <div className="border rounded-md p-4 max-h-60 overflow-y-auto space-y-3 text-sm text-muted-foreground">
            <p>
              <strong className="text-foreground">Data We Collect:</strong> We collect your email, name, predictions, chat messages, and activity data to provide our service.
            </p>
            <p>
              <strong className="text-foreground">How We Use It:</strong> Your data powers the platform features including predictions, social interactions, achievements, and AI improvements.
            </p>
            <p>
              <strong className="text-foreground">Your Rights:</strong> You can access, download, or delete your data at any time through Privacy Settings.
            </p>
            <p>
              <strong className="text-foreground">No Selling:</strong> We never sell your personal data to third parties.
            </p>
            <p>
              <strong className="text-foreground">Security:</strong> We use encryption, secure authentication, and industry-standard security practices.
            </p>
          </div>

          <div className="flex items-start space-x-3">
            <Checkbox
              id="agree"
              checked={agreed}
              onCheckedChange={(checked) => setAgreed(checked as boolean)}
              data-testid="checkbox-consent-agree"
            />
            <label
              htmlFor="agree"
              className="text-sm leading-relaxed cursor-pointer"
            >
              I have read and agree to the{" "}
              <Link href="/terms" className="text-primary underline" data-testid="link-terms">
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="text-primary underline" data-testid="link-privacy">
                Privacy Policy
              </Link>
              . I understand that my data will be processed as described.
            </label>
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={handleAccept}
            disabled={!agreed || consentMutation.isPending}
            className="w-full sm:w-auto"
            data-testid="button-accept-consent"
          >
            {consentMutation.isPending ? "Accepting..." : "Accept & Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
