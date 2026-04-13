import { useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Mail, RefreshCw } from "lucide-react";

export default function VerifyEmail() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  // If user is already verified, send them home immediately
  useEffect(() => {
    if (user?.emailVerified) {
      navigate("/");
    }
  }, [user?.emailVerified, navigate]);

  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/verify-email", { code });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Verification failed");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Email verified!", description: "Your account is now active." });
      setTimeout(() => navigate("/"), 500);
    },
    onError: (err: any) => {
      toast({
        title: "Invalid code",
        description: err.message || "Please check the code and try again.",
        variant: "destructive",
      });
    },
  });

  const resendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/resend-verification", {});
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to resend");
      }
      return res.json();
    },
    onSuccess: () => {
      setResent(true);
      setCode("");
      toast({ title: "Code sent", description: "A new verification code has been sent to your email." });
    },
    onError: (err: any) => {
      toast({
        title: "Failed to resend",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length === 6) verifyMutation.mutate();
  };

  return (
    <div className="flex items-center justify-center min-h-[80vh] px-4">
      <Card className="max-w-md w-full">
        <CardHeader className="text-center space-y-3">
          <div className="flex justify-center">
            <div className="flex items-center justify-center w-14 h-14 rounded-md bg-primary/10 text-primary">
              <Mail className="w-6 h-6" />
            </div>
          </div>
          <CardTitle className="text-2xl font-mono">Check your email</CardTitle>
          <CardDescription className="font-mono">
            We sent a 6-digit code to{" "}
            <span className="font-semibold text-foreground">{user?.email}</span>.
            Enter it below to activate your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                inputMode="numeric"
                maxLength={6}
                className="font-mono text-center text-2xl tracking-widest h-14"
                data-testid="input-verification-code"
                autoFocus
              />
            </div>
            <Button
              type="submit"
              className="w-full font-mono"
              disabled={code.length !== 6 || verifyMutation.isPending}
              data-testid="button-verify"
            >
              {verifyMutation.isPending ? "Verifying..." : "Verify Email"}
            </Button>
          </form>

          <div className="text-center">
            <p className="text-sm text-muted-foreground font-mono mb-2">
              Didn't receive it?{resent ? " Another code was sent." : ""}
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="font-mono gap-2"
              onClick={() => resendMutation.mutate()}
              disabled={resendMutation.isPending}
              data-testid="button-resend-code"
            >
              <RefreshCw className={`h-3 w-3 ${resendMutation.isPending ? "animate-spin" : ""}`} />
              {resendMutation.isPending ? "Sending..." : "Resend code"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
