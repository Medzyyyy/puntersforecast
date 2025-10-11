import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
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
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useState } from "react";

const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

type ForgotPasswordForm = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPassword() {
  const { toast } = useToast();
  const [emailSent, setEmailSent] = useState(false);

  const form = useForm<ForgotPasswordForm>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: "",
    },
  });

  const forgotPasswordMutation = useMutation({
    mutationFn: async (data: ForgotPasswordForm) => {
      return await apiRequest("POST", "/api/auth/forgot-password", data);
    },
    onSuccess: () => {
      setEmailSent(true);
      toast({
        title: "Email sent",
        description: "Check your inbox for password reset instructions",
      });
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to send reset email",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: ForgotPasswordForm) => {
    forgotPasswordMutation.mutate(data);
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <h1 className="font-mono text-3xl font-bold tracking-tight">
            ▸ FORGOT PASSWORD
          </h1>
          <p className="mt-2 font-mono text-sm text-muted-foreground">
            Enter your email to receive a password reset link
          </p>
        </div>

        {emailSent ? (
          <div className="space-y-4 text-center">
            <div className="border border-border bg-card p-6 rounded-md">
              <p className="font-mono text-sm">
                If that email exists in our system, we've sent password reset instructions.
              </p>
              <p className="font-mono text-sm text-muted-foreground mt-4">
                Check your inbox and spam folder.
              </p>
            </div>
            <Button
              asChild
              variant="outline"
              className="w-full font-mono"
              data-testid="button-back-to-login"
            >
              <Link href="/">Back to Home</Link>
            </Button>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-mono">Email Address</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="email"
                        placeholder="your.email@example.com"
                        className="font-mono"
                        data-testid="input-forgot-password-email"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button
                type="submit"
                className="w-full font-mono"
                disabled={forgotPasswordMutation.isPending}
                data-testid="button-send-reset-link"
              >
                {forgotPasswordMutation.isPending ? "SENDING..." : "SEND RESET LINK"}
              </Button>

              <div className="text-center">
                <Button
                  asChild
                  variant="ghost"
                  className="font-mono text-sm"
                  data-testid="link-back-to-home"
                >
                  <Link href="/">← Back to Home</Link>
                </Button>
              </div>
            </form>
          </Form>
        )}
      </div>
    </div>
  );
}
