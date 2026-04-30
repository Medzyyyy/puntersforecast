import { useState, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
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

const signupSchema = z
  .object({
    firstName: z.string().min(1, "First name is required"),
    lastName: z.string().min(1, "Last name is required"),
    email: z.string().email("Invalid email address"),
    username: z.string().optional(),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
    referralCode: z.string().optional(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

type SignupForm = z.infer<typeof signupSchema>;

export function SignupModal() {
  const { isSignupModalOpen, hideSignupModal, showLoginModal, signupModalReferralCode, returnTo, setReturnTo } =
    useAuthModal();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [success, setSuccess] = useState(false);
  const [referralCode, setReferralCode] = useState(signupModalReferralCode || "");
  const [referralValid, setReferralValid] = useState<boolean | null>(null);
  const [referrerName, setReferrerName] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!referralCode || referralCode.length < 4) {
      setReferralValid(null);
      setReferrerName(null);
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/referrals/validate/${referralCode}`);
        const data = await res.json();
        setReferralValid(data.valid);
        setReferrerName(data.referrerUsername || null);
      } catch {
        setReferralValid(null);
      }
    }, 500);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [referralCode]);

  const form = useForm<SignupForm>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      username: "",
      password: "",
      confirmPassword: "",
      referralCode: signupModalReferralCode || "",
    },
  });

  const signupMutation = useMutation({
    mutationFn: async (data: SignupForm) => {
      const res = await apiRequest("POST", "/api/auth/signup", {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        username: data.username || undefined,
        password: data.password,
        referralCode: data.referralCode || undefined,
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      if (!data?.user) {
        toast({ title: "Signup error", description: "Invalid server response", variant: "destructive" });
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      setSuccess(true);
      const destination = returnTo || "/";
      setTimeout(() => {
        hideSignupModal();
        setSuccess(false);
        form.reset();
        setReturnTo(null);
        navigate(destination);
      }, 1400);
    },
    onError: (error: any) => {
      toast({
        title: "Signup failed",
        description: error.message || "Failed to create account",
        variant: "destructive",
      });
    },
  });

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      hideSignupModal();
      setSuccess(false);
      setReferralCode("");
      setReferralValid(null);
      setReferrerName(null);
      setReturnTo(null);
      form.reset();
    }
  };

  const onSubmit = (data: SignupForm) => signupMutation.mutate(data);

  return (
    <Dialog open={isSignupModalOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        {success ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl" data-testid="text-signup-success-title">
                You're in — full access unlocked
              </DialogTitle>
              <DialogDescription className="font-mono" data-testid="text-signup-success-description">
                Welcome to PuntersForecast. The full analysis is yours.
              </DialogDescription>
            </DialogHeader>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl">Create Account</DialogTitle>
              <DialogDescription className="font-mono">
                Join PuntersForecast and forecast alongside the model
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-mono">First Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="font-mono" data-testid="input-modal-firstname" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-mono">Last Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="font-mono" data-testid="input-modal-lastname" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">Email</FormLabel>
                      <FormControl>
                        <Input {...field} type="email" className="font-mono" data-testid="input-modal-email" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">
                        Username{" "}
                        <span className="text-muted-foreground">(optional — AI picks one if blank)</span>
                      </FormLabel>
                      <FormControl>
                        <Input {...field} className="font-mono" data-testid="input-modal-username" />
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
                        <Input {...field} type="password" className="font-mono" data-testid="input-modal-password" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">Confirm Password</FormLabel>
                      <FormControl>
                        <Input {...field} type="password" className="font-mono" data-testid="input-modal-confirm-password" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="referralCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono">
                        Referral Code{" "}
                        <span className="text-muted-foreground">(optional)</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          value={(field.value ?? "").toUpperCase()}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            field.onChange(val);
                            setReferralCode(val);
                          }}
                          placeholder="Enter friend's code"
                          className="font-mono uppercase"
                          maxLength={8}
                          data-testid="input-modal-referral-code"
                        />
                      </FormControl>
                      {referralCode.length >= 4 && (
                        <p
                          className={`text-xs font-mono ${
                            referralValid === true
                              ? "text-green-600 dark:text-green-400"
                              : referralValid === false
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }`}
                        >
                          {referralValid === true
                            ? `Valid code — referred by ${referrerName}`
                            : referralValid === false
                            ? "Invalid referral code"
                            : "Checking…"}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-2">
                  <Button
                    type="submit"
                    className="w-full font-mono hover-elevate active-elevate-2"
                    disabled={signupMutation.isPending}
                    data-testid="button-modal-signup"
                  >
                    {signupMutation.isPending ? "Creating account…" : "Sign Up"}
                  </Button>

                  <p className="text-sm text-center text-muted-foreground font-mono">
                    Already have an account?{" "}
                    <button
                      type="button"
                      className="text-primary underline-offset-4 hover:underline font-mono"
                      onClick={showLoginModal}
                      data-testid="link-modal-login"
                    >
                      Log in
                    </button>
                  </p>
                </div>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
