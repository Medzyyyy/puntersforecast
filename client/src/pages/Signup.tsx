import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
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

export default function Signup() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [generatedUsername, setGeneratedUsername] = useState<string | null>(null);
  const [usernameWasGenerated, setUsernameWasGenerated] = useState(false);
  const [referralCodeFromUrl, setReferralCodeFromUrl] = useState<string>("");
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

  // Check for referral code in URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refCode = params.get('ref');
    if (refCode) {
      setReferralCodeFromUrl(refCode.toUpperCase());
      form.setValue('referralCode', refCode.toUpperCase());
    }
  }, [form]);

  // Validate referral code when it changes
  const referralCode = form.watch('referralCode');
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
    const timeout = setTimeout(validateCode, 500); // Debounce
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
      const json = await response.json();
      console.log('[SIGNUP] Response:', json);
      return json;
    },
    onSuccess: (data: any) => {
      console.log('[SIGNUP] Success data:', data);
      
      if (!data || !data.user) {
        console.error('[SIGNUP] Invalid response structure:', data);
        toast({
          title: "Signup error",
          description: "Invalid server response",
          variant: "destructive",
        });
        return;
      }
      
      setGeneratedUsername(data.user.username);
      setUsernameWasGenerated(data.usernameGenerated || false);
      
      // Show referral bonus toast if applicable
      if (data.referralBonus) {
        toast({
          title: "Referral Bonus!",
          description: "You earned 1 bonus star for using a referral code!",
        });
      }
      
      toast({
        title: "Account created!",
        description: data.usernameGenerated 
          ? `Your AI-generated username is: ${data.user.username}`
          : `Welcome, ${data.user.username}!`,
      });
      
      // Redirect to home after 2 seconds
      setTimeout(() => {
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

  const onSubmit = (data: SignupForm) => {
    signupMutation.mutate(data);
  };

  if (generatedUsername) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle className="text-2xl font-mono">Welcome to PuntersForecast!</CardTitle>
            <CardDescription className="font-mono">
              Your account has been created
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-center space-y-2">
              <p className="text-muted-foreground font-mono">
                {usernameWasGenerated ? "Your AI-generated username:" : "Your username:"}
              </p>
              <p className="text-2xl font-mono font-bold text-primary" data-testid="text-generated-username">
                {generatedUsername}
              </p>
            </div>
            <p className="text-sm text-muted-foreground font-mono text-center">
              Redirecting you to start predicting...
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-background">
      <Card className="max-w-md w-full">
        <CardHeader>
          <CardTitle className="text-2xl font-mono">Create Account</CardTitle>
          <CardDescription className="font-mono">
            Join PuntersForecast and challenge The Machine
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="firstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-mono">First Name</FormLabel>
                    <FormControl>
                      <Input 
                        {...field} 
                        className="font-mono"
                        data-testid="input-firstname"
                      />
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
                      <Input 
                        {...field} 
                        className="font-mono"
                        data-testid="input-lastname"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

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
                        data-testid="input-email"
                      />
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
                    <FormLabel className="font-mono">Username (Optional)</FormLabel>
                    <FormControl>
                      <Input 
                        {...field} 
                        className="font-mono"
                        placeholder="Leave empty for AI-generated"
                        data-testid="input-username"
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
                        data-testid="input-password"
                      />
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
                      <Input 
                        {...field} 
                        type="password" 
                        className="font-mono"
                        data-testid="input-confirm-password"
                      />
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
                    <FormLabel className="font-mono">Referral Code (Optional)</FormLabel>
                    <FormControl>
                      <Input 
                        {...field} 
                        value={field.value?.toUpperCase() || ''}
                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                        placeholder="Enter friend's code for bonus star"
                        className="font-mono uppercase"
                        maxLength={8}
                        data-testid="input-referral-code"
                      />
                    </FormControl>
                    {referralCode && referralCode.length >= 4 && (
                      <p className={`text-xs font-mono ${referralValid ? 'text-green-600' : referralValid === false ? 'text-red-500' : 'text-muted-foreground'}`}>
                        {referralValid 
                          ? `Valid code! Referred by ${referrerName}` 
                          : referralValid === false 
                            ? 'Invalid referral code' 
                            : 'Checking...'}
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
                  data-testid="button-signup"
                >
                  {signupMutation.isPending ? "Creating account..." : "Sign Up"}
                </Button>

                <p className="text-sm text-center text-muted-foreground font-mono">
                  Already have an account?{" "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline font-mono"
                    onClick={() => navigate("/")}
                    data-testid="link-login"
                  >
                    Log in
                  </button>
                </p>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
