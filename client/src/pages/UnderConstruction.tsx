import { useState, useEffect } from "react";
import { differenceInDays, differenceInHours, differenceInMinutes, differenceInSeconds } from "date-fns";
import { Terminal, Calendar, Clock, Wrench } from "lucide-react";

export default function UnderConstruction() {
  const launchDate = new Date("2025-11-24T00:00:00-05:00"); // November 24, 2025 at midnight ET
  const [countdown, setCountdown] = useState<string>("");

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      
      const days = differenceInDays(launchDate, now);
      const hours = differenceInHours(launchDate, now) % 24;
      const minutes = differenceInMinutes(launchDate, now) % 60;
      const seconds = differenceInSeconds(launchDate, now) % 60;

      if (days < 0) {
        setCountdown("LAUNCHING NOW...");
      } else if (days > 0) {
        setCountdown(`${days}d ${hours}h ${minutes}m ${seconds}s`);
      } else {
        setCountdown(`${hours}h ${minutes}m ${seconds}s`);
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4">
      <div className="max-w-2xl w-full">
        {/* Terminal Header */}
        <div className="border-2 border-green-500 bg-black/50 p-1 mb-2 font-mono text-xs text-green-500">
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              <div className="w-3 h-3 bg-red-500"></div>
              <div className="w-3 h-3 bg-yellow-500"></div>
              <div className="w-3 h-3 bg-green-500"></div>
            </div>
            <span>terminal@puntersforecast</span>
          </div>
        </div>

        {/* Main Terminal Content */}
        <div className="border-2 border-green-500 bg-black/90 p-8 sm:p-12 font-mono">
          <div className="space-y-8">
            {/* Title */}
            <div className="text-center space-y-4">
              <div className="flex items-center justify-center gap-3 text-green-500">
                <Terminal className="w-8 h-8 animate-pulse" />
                <h1 className="text-3xl sm:text-4xl font-bold">PUNTERSFORECAST</h1>
              </div>
              
              <div className="flex items-center justify-center gap-2 text-yellow-500 text-lg">
                <Wrench className="w-5 h-5" />
                <span>UNDER CONSTRUCTION</span>
              </div>
            </div>

            {/* Status Message */}
            <div className="text-green-400 text-sm sm:text-base space-y-2">
              <p className="text-center">
                <span className="text-green-500">$</span> ./status.sh
              </p>
              <div className="pl-4 space-y-1 text-green-400/80">
                <p>→ Building ML prediction engine...</p>
                <p>→ Calibrating confidence models...</p>
                <p>→ Implementing gamification system...</p>
                <p>→ Setting up real-time analytics...</p>
              </div>
            </div>

            {/* Launch Date */}
            <div className="border border-green-500/30 bg-green-500/5 p-6 text-center space-y-3">
              <div className="flex items-center justify-center gap-2 text-green-500 font-bold">
                <Calendar className="w-5 h-5" />
                <span className="text-lg">SCHEDULED LAUNCH</span>
              </div>
              <div className="text-2xl sm:text-3xl text-green-400 font-bold">
                NOVEMBER 24, 2025
              </div>
              <div className="text-sm text-green-500/60">12:00 AM ET</div>
            </div>

            {/* Countdown */}
            {countdown && (
              <div className="border border-yellow-500/30 bg-yellow-500/5 p-6 text-center space-y-3">
                <div className="flex items-center justify-center gap-2 text-yellow-500 font-bold">
                  <Clock className="w-5 h-5 animate-pulse" />
                  <span>TIME UNTIL LAUNCH</span>
                </div>
                <div className="text-3xl sm:text-4xl text-yellow-400 font-bold tabular-nums">
                  {countdown}
                </div>
              </div>
            )}

            {/* Features Preview */}
            <div className="text-green-400/70 text-xs sm:text-sm space-y-2 pt-4">
              <p className="text-green-500 font-bold">COMING SOON:</p>
              <div className="pl-4 space-y-1">
                <p>→ AI-Powered NBA & EPL Predictions</p>
                <p>→ Confidence-Based Picking System</p>
                <p>→ $20 Weekly + $50 Monthly Competitions</p>
                <p>→ 24-Tier Rank Progression</p>
                <p>→ Real-Time Analytics Dashboard</p>
                <p>→ Premium Power-Ups & Features</p>
              </div>
            </div>

            {/* Footer */}
            <div className="pt-4 border-t border-green-500/20 text-center">
              <p className="text-green-500/60 text-xs sm:text-sm font-mono">
                Stay tuned. The Machine is waking up.
              </p>
            </div>
          </div>
        </div>

        {/* Terminal Footer */}
        <div className="border-2 border-t-0 border-green-500 bg-black/50 p-2 font-mono text-xs text-green-500/60 text-center">
          © 2025 PuntersForecast - Terminal-Style Sports Prediction Platform
        </div>
      </div>
    </div>
  );
}
