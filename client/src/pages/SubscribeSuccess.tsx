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
              Welcome to Pro Researcher! You now have full access to the analytics data centre.
            </p>
            <div className="pt-4 space-y-2 text-sm text-muted-foreground">
              <p>You now have access to:</p>
              <ul className="list-disc list-inside space-y-1 text-left">
                <li>Full ML dashboard with power rankings and Elo trends</li>
                <li>Calibration deep dive with reliability curves</li>
                <li>Full forecast archive with raw and calibrated confidence</li>
                <li>First access to new premium leagues as they are added</li>
                <li>Blue Pro Researcher badge on leaderboards and chat</li>
                <li>Streak protection and forecast edits before kickoff</li>
                <li>Live community consensus meter</li>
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
