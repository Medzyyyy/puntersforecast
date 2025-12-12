import { useEffect } from "react";
import { useLocation } from "wouter";
import { CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function SubscribeSuccess() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    document.title = "Subscription Successful | PuntersForecast";
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardHeader className="text-center">
          <div className="mx-auto w-16 h-16 rounded-full bg-green-500/10 flex items-center justify-center mb-4">
            <CheckCircle className="w-10 h-10 text-green-500" data-testid="icon-success" />
          </div>
          <CardTitle className="text-2xl font-mono" data-testid="text-title">
            SUBSCRIPTION SUCCESSFUL
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="text-center space-y-2">
            <p className="text-muted-foreground font-mono" data-testid="text-message">
              Welcome to Pro Punter! Your premium subscription is now active.
            </p>
            <div className="pt-4 space-y-2 text-sm text-muted-foreground">
              <p>You now have access to:</p>
              <ul className="list-disc list-inside space-y-1 text-left">
                <li>Early access to AI analysis</li>
                <li>Full analytics dashboard</li>
                <li>Blue verified badge</li>
                <li>Daily streak protection</li>
                <li>Prediction changes</li>
                <li>Live consensus meter</li>
                <li>Top punter tracker</li>
                <li>Weekly username changes</li>
              </ul>
            </div>
          </div>
          
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => setLocation("/")}
              className="w-full font-mono"
              data-testid="button-home"
            >
              GO TO HOME
            </Button>
            <Button
              onClick={() => setLocation("/analytics")}
              variant="outline"
              className="w-full font-mono"
              data-testid="button-analytics"
            >
              EXPLORE PUNTERS FORECAST
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
