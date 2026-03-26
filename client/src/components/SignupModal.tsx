import { useState, useEffect } from "react";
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
import emojiRegexLib from "emoji-regex";

function containsEmoji(text: string): boolean {
  const emojiRegex = emojiRegexLib();
  return emojiRegex.test(text);
}

const signupSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  email: z.string().email("Invalid email address"),
  username: z.string().optional().refine((val) => !val || !containsEmoji(val), {
    message: "Username cannot contain emojis",
  }),
  password: z.string().min(8, "Password must be at least 8 characters"),
  confirmPassword: z.string(),
  referralCode: z.string().optional(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ["confirmPassword"],
});

type SignupForm = z.infer<typeof signupSchema>;

export function SignupModal() {
  const { isSignupModalOpen, hideSignupModal, showLoginModal, signupModalReferralCode } = useAuthModal();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [generatedUsername, setGeneratedUsername] = useState<string | null>(null);
  const [usernameWasGenerated, setUsernameWasGenerated] = useState(false);
  const [referralValid, setReferralValid] = useState<boolean | null>(null);
  const [referrerName, setReferrerName] = useState<string | null>(null);

  const form = useForm<SignupForm>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      username: "",
      password: "",
      confirmPassword: "",
      referralCode: "",
    },
  });

  useEffect(() => {
    if (isSignupModalOpen && signupModalReferralCode) {
      form.setValue("referralCode", signupModalReferralCode.toUpperCase());
    }
  }, [isSignupModalOpen, signupModalReferralCode, form]);

  useEffect(() => {
    if (!isSignupModalOpen) {
      form.reset();
      setGeneratedUsername(null);
      setReferralValid(null);
      setReferrerName(null);
    }
  }, [isSignupModalOpen, form]);

  const referralCode = form.watch("referralCode");

  useEffect(() => {
    const validateCode = async () => {
      if (!referralCode || referralCode.length < 4) {
        setReferralValid(null);
        setReferrerName(null);
        return;
      }
      try {
        const response = await fetch(`/api/referrals/validate/${referralCode}`);
        const data = await response.json();
        setReferralValid(data.valid);
        setReferrerName(data.referrerUsername || null);
      } catch {
        setReferralValid(null);
      }
    };
    const timeout = setTimeout(validateCode, 500);
    return () => clearTimeout(timeout);
  }, [referralCode]);

  const signupMutation = useMutation({
    mutationFn: async (data: SignupForm) => {
      const response = await apiRequest("POST", "/api/auth/signup", {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        username: data.username,
        password: data.password,
        referralCode: data.referralCode || undefined,
      });
      return response.json();
    },
    onSuccess: (data: any) => {
      if (!data?.user) {
        toast({ title: "Signup error", description: "Invalid server response", variant: "destructive" });
        return;
      }

      setGeneratedUsername(data.user.username);
      setUsernameWasGenerated(data.usernameGenerated || false);

      if (data.referralBonus) {
        toast({ title: "Referral Bonus!", description: "You earned 1 bonus star for using a referral code!" });
      }

      toast({
        title: "Account created!",
        description: data.usernameGenerated
          ? `Your AI-generated username is: ${data.user.username}`
          : `Welcome, ${data.user.username}!`,
      });

      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });

      setTimeout(() => {
        hideSignupModal();
        navigate("/");
      }, 2000);
    },
    onError: (error: any) => {
      toast({
        title: "Signup failed",
        description: error.message || "Failed to create account",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: SignupForm) => signupMutation.mutate(data);

  const handleOpenChange = (open: boolean) => {
    if (!open) hideSignupModal();
  };

  return (
    <Dialog open={isSignupModalOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        {generatedUsername ? (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl">Welcome to PuntersForecast!</DialogTitle>
              <DialogDescription className="font-mono">Your account has been created</DialogDescription>
            </DialogHeader>
            <div className="text-center space-y-2 py-4">
              <p className="text-muted-foreground font-mono">
                {usernameWasGenerated ? "Your AI-generated username:" : "Your username:"}
              </p>
              <p className="text-2xl font-mono font-bold" data-testid="text-generated-username-modal">
                {generatedUsername}
              </p>
              <p className="text-sm text-muted-foreground font-mono">
                Redirecting you to start predicting...
              </p>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-2xl">Create Account</DialogTitle>
              <DialogDescription className="font-mono">
                Join PuntersForecast and challenge The Machine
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
                      <FormLabel className="font-mono">Username <span className="text-muted-foreground">(Optional)</span></FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          className="font-mono"
                          placeholder="Leave empty for AI-generated"
                          data-testid="input-modal-username"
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
                      <FormLabel className="font-mono">Referral Code <span className="text-muted-foreground">(Optional)</span></FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          value={field.value?.toUpperCase() || ""}
                          onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                          placeholder="Enter friend's code"
                          className="font-mono uppercase"
                          maxLength={8}
                          data-testid="input-modal-referral-code"
                        />
                      </FormControl>
                      {referralCode && referralCode.length >= 4 && (
                        <p className={`text-xs font-mono ${referralValid ? "text-green-600" : referralValid === false ? "text-red-500" : "text-muted-foreground"}`}>
                          {referralValid
                            ? `Valid code! Referred by ${referrerName}`
                            : referralValid === false
                              ? "Invalid referral code"
                              : "Checking..."}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-2">
                  <Button
                    type="submit"
                    className="w-full font-mono"
                    disabled={signupMutation.isPending}
                    data-testid="button-modal-signup"
                  >
                    {signupMutation.isPending ? "Creating account..." : "Sign Up"}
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
