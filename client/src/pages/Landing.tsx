import { Button } from "@/components/ui/button";

export default function Landing() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full px-6">

        {/* Hero */}
        <div className="flex-1 flex flex-col justify-center py-20">
          <div className="mb-3">
            <span className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground">
              PUNTERSFORECAST · INTELLIGENCE PLATFORM
            </span>
          </div>
          <h1
            className="font-mono font-bold text-5xl sm:text-6xl md:text-7xl leading-none tracking-tight mb-6"
            data-testid="text-hero-title"
          >
            THE MACHINE
          </h1>
          <p className="font-mono text-base sm:text-lg text-muted-foreground max-w-lg mb-10 leading-relaxed">
            Daily predictions across NBA, EPL, NFL, MLB and AFL — powered by AI analytics. Agree or disagree. Climb the ranks.
          </p>

          <div>
            <Button
              asChild
              size="lg"
              className="font-mono"
              data-testid="button-get-started"
            >
              <a href="/api/login">GET STARTED</a>
            </Button>
          </div>
        </div>

        {/* Feature list */}
        <div className="border-t border-border">
          {[
            {
              num: "01",
              title: "DAILY PREDICTIONS",
              desc: "The Machine analyses upcoming games and posts picks. Agree or disagree — every vote is tracked.",
            },
            {
              num: "02",
              title: "RANK UP",
              desc: "Win stars. Build streaks. Progress from Rookie to Oracle through consistent prediction accuracy.",
            },
            {
              num: "03",
              title: "COMPETE",
              desc: "Climb weekly and monthly leaderboards. Challenge The Machine's track record with your own.",
            },
          ].map((item, i) => (
            <div
              key={item.num}
              className={`flex items-start gap-6 py-6 ${i < 2 ? "border-b border-border" : ""}`}
            >
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0 pt-0.5">
                {item.num}
              </span>
              <div>
                <div className="font-mono font-bold text-sm mb-1">{item.title}</div>
                <p className="font-mono text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Tagline */}
        <div className="border-t border-border py-6">
          <span className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground">
            TERMINAL AESTHETIC · TEXT-FIRST · NO NOISE
          </span>
        </div>

      </div>

      <footer className="border-t border-border px-6 py-5 max-w-3xl mx-auto w-full">
        <p className="font-mono text-[10px] tracking-widest text-muted-foreground">
          PUNTERSFORECAST © 2025
        </p>
      </footer>
    </div>
  );
}
