import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuthModal } from "@/contexts/AuthModalContext";

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginModal() {
  const { isLoginModalOpen, hideLoginModal, showSignupModal } = useAuthModal();
  const { toast } = useToast();
  const { identifyUser } = useWebSocket();

  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [pendingUserId, setPendingUserId] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState("");

  const form = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  function handleClose(open: boolean) {
    if (!open) {
      hideLoginModal();
      form.reset();
      setStep("credentials");
      setPendingUserId(null);
      setOtpCode("");
    }
  }

  function onLoginSuccess() {
    toast({ title: "Welcome back!", description: "You're now logged in" });
    queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    hideLoginModal();
    form.reset();
    setStep("credentials");
    setPendingUserId(null);
    setOtpCode("");
    setTimeout(identifyUser, 200);
  }

  const loginMutation = useMutation({
    mutationFn: async (data: LoginForm) => {
      const res = await apiRequest("POST", "/api/auth/login", data);
      return res.json();
    },
    onSuccess: (data: { requiresOtp?: boolean; pendingUserId?: number; user?: unknown }) => {
      if (data.requiresOtp && data.pendingUserId) {
        setPendingUserId(data.pendingUserId);
        setStep("otp");
        toast({ title: "Check your email", description: "We sent a 6-digit code. Enter it to continue." });
      } else {
        onLoginSuccess();
      }
    },
    onError: (error: Error) => {
      toast({ title: "Login failed", description: error.message || "Invalid email or password", variant: "destructive" });
    },
  });

  const otpMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/verify-otp", { pendingUserId, code: otpCode });
      return res.json();
    },
    onSuccess: () => {
      onLoginSuccess();
    },
    onError: (error: Error) => {
      toast({ title: "Verification failed", description: error.message || "Incorrect or expired code", variant: "destructive" });
    },
  });

  const onSubmit = (data: LoginForm) => loginMutation.mutate(data);

  return (
    <Dialog open={isLoginModalOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        {step === "credentials" ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl">Log In</DialogTitle>
              <DialogDescription className="font-mono">
                Enter your credentials to access PuntersForecast
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">Email</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="email"
                          className="font-mono"
                          data-testid="input-login-email"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">Password</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="password"
                          className="font-mono"
                          data-testid="input-login-password"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-2">
                  <Button
                    type="submit"
                    className="w-full font-mono"
                    disabled={loginMutation.isPending}
                    data-testid="button-login-submit"
                  >
                    {loginMutation.isPending ? "Logging in..." : "Log In"}
                  </Button>

                  <div className="space-y-2">
                    <div className="text-center">
                      <Button
                        asChild
                        variant="ghost"
                        className="font-mono text-sm"
                        data-testid="link-forgot-password"
                      >
                        <a href="/forgot-password">Forgot password?</a>
                      </Button>
                    </div>

                    <p className="text-sm text-center text-muted-foreground font-mono">
                      Don't have an account?{" "}
                      <button
                        type="button"
                        className="text-primary underline-offset-4 hover:underline font-mono"
                        onClick={showSignupModal}
                        data-testid="link-signup"
                      >
                        Sign up
                      </button>
                    </p>
                  </div>
                </div>
              </form>
            </Form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl">Two-Factor Authentication</DialogTitle>
              <DialogDescription className="font-mono">
                Enter the 6-digit code we sent to your email address.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="font-mono text-sm font-medium">Verification Code</label>
                <Input
                  value={otpCode}
                  onChange={e => setOtpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  className="font-mono text-center text-lg tracking-widest"
                  data-testid="input-otp-code"
                  onKeyDown={e => { if (e.key === "Enter") otpMutation.mutate(); }}
                />
              </div>

              <Button
                className="w-full font-mono"
                onClick={() => otpMutation.mutate()}
                disabled={otpMutation.isPending || otpCode.length < 6}
                data-testid="button-verify-otp"
              >
                {otpMutation.isPending ? "Verifying..." : "Verify"}
              </Button>

              <Button
                variant="ghost"
                className="w-full font-mono text-sm"
                onClick={() => { setStep("credentials"); setPendingUserId(null); setOtpCode(""); }}
                data-testid="button-otp-back"
              >
                Back to login
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
