import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { 
  Brain, 
  Target, 
  TrendingUp, 
  Shield, 
  Zap,
  BarChart3,
  Users,
  Trophy,
  Cpu,
  Database,
  LineChart,
  Activity
} from "lucide-react";

export default function Whitepaper() {
  return (
    <div className="container max-w-4xl mx-auto py-8 px-4 space-y-8">
      <div className="text-center space-y-4">
        <Badge variant="outline" className="font-mono">
          Technical Whitepaper v1.0
        </Badge>
        <h1 className="text-4xl font-mono font-bold tracking-tight">
          PuntersForecast
        </h1>
        <p className="text-xl text-muted-foreground font-mono">
          AI-Powered Sports Prediction Platform
        </p>
        <p className="text-sm text-muted-foreground font-mono">
          A Multi-Factor Analytics Engine for NBA, EPL, NFL & MLB
        </p>
      </div>

      <Separator />

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <Brain className="h-6 w-6" />
          Executive Summary
        </h2>
        <Card>
          <CardContent className="pt-6 font-mono text-sm leading-relaxed space-y-4">
            <p>
              PuntersForecast is an advanced sports prediction platform that leverages machine learning, 
              statistical modeling, and real-time data analytics to generate daily predictions across 
              four major sports leagues: NBA, EPL, NFL, and MLB.
            </p>
            <p>
              The platform's core prediction engine—referred to as "The Machine"—combines multiple 
              analytical factors including Elo ratings, rest differentials, travel fatigue, historical 
              performance, and real-time injury data to produce calibrated win probabilities.
            </p>
            <p>
              Unlike traditional betting platforms, PuntersForecast focuses on prediction accuracy 
              and user engagement through gamification, offering a transparent, analytics-driven 
              approach to sports forecasting.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <Cpu className="h-6 w-6" />
          The Prediction Engine
        </h2>
        <Card>
          <CardHeader>
            <CardTitle className="font-mono text-lg">Multi-Factor Analysis Model</CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-sm leading-relaxed space-y-6">
            <p>
              The Machine employs a weighted multi-factor model that synthesizes various predictive 
              signals into a unified confidence score. Each factor is dynamically weighted based on 
              machine learning optimization.
            </p>
            
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 p-4 border rounded-md">
                <div className="flex items-center gap-2 font-semibold">
                  <TrendingUp className="h-4 w-4" />
                  Elo Rating System
                </div>
                <p className="text-muted-foreground text-xs">
                  Custom Elo implementation with sport-specific K-factors and home-court adjustments. 
                  Ratings update after each game and serve as the foundation for power rankings.
                </p>
              </div>
              
              <div className="space-y-2 p-4 border rounded-md">
                <div className="flex items-center gap-2 font-semibold">
                  <Activity className="h-4 w-4" />
                  Rest Curve Analysis
                </div>
                <p className="text-muted-foreground text-xs">
                  Non-linear rest curve modeling that accounts for diminishing returns on extended rest 
                  and performance degradation from back-to-back games.
                </p>
              </div>
              
              <div className="space-y-2 p-4 border rounded-md">
                <div className="flex items-center gap-2 font-semibold">
                  <Zap className="h-4 w-4" />
                  Travel Fatigue Factor
                </div>
                <p className="text-muted-foreground text-xs">
                  Penalizes teams on consecutive away games, factoring in time zone changes and 
                  distance traveled to quantify road trip impact.
                </p>
              </div>
              
              <div className="space-y-2 p-4 border rounded-md">
                <div className="flex items-center gap-2 font-semibold">
                  <Shield className="h-4 w-4" />
                  Injury Adjustments
                </div>
                <p className="text-muted-foreground text-xs">
                  Player Plus/Minus Impact System that adjusts predictions based on injured players' 
                  historical contribution to team performance.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <LineChart className="h-6 w-6" />
          Calibration & Accuracy
        </h2>
        <Card>
          <CardHeader>
            <CardTitle className="font-mono text-lg">Statistical Rigor</CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-sm leading-relaxed space-y-4">
            <div className="space-y-4">
              <div>
                <h4 className="font-semibold mb-2">Bayesian Reliability Scoring</h4>
                <p className="text-muted-foreground text-xs">
                  Predictions are weighted by sample reliability, with early-season forecasts 
                  carrying appropriate uncertainty until sufficient data accumulates.
                </p>
              </div>
              
              <div>
                <h4 className="font-semibold mb-2">Isotonic Calibration</h4>
                <p className="text-muted-foreground text-xs">
                  Post-processing calibration ensures that when The Machine predicts a 70% win 
                  probability, approximately 70% of such predictions are correct over time.
                </p>
              </div>
              
              <div>
                <h4 className="font-semibold mb-2">Monte Carlo Uncertainty Quantification</h4>
                <p className="text-muted-foreground text-xs">
                  Simulation-based uncertainty estimation provides confidence intervals around 
                  projected scores, accounting for inherent game variance.
                </p>
              </div>
              
              <div>
                <h4 className="font-semibold mb-2">Automated ML Pipeline</h4>
                <p className="text-muted-foreground text-xs">
                  Daily model training and weight optimization ensures the prediction engine 
                  continuously improves as new data becomes available.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <Database className="h-6 w-6" />
          Data Sources
        </h2>
        <Card>
          <CardContent className="pt-6 font-mono text-sm leading-relaxed">
            <div className="grid gap-3">
              <div className="flex items-start gap-3 p-3 border rounded-md">
                <Badge variant="secondary" className="shrink-0">LIVE</Badge>
                <div>
                  <p className="font-semibold">Real-Time Score Feeds</p>
                  <p className="text-xs text-muted-foreground">
                    Live scores, play-by-play data, and in-game statistics updated every minute.
                  </p>
                </div>
              </div>
              
              <div className="flex items-start gap-3 p-3 border rounded-md">
                <Badge variant="secondary" className="shrink-0">STATS</Badge>
                <div>
                  <p className="font-semibold">Historical Performance Data</p>
                  <p className="text-xs text-muted-foreground">
                    Multi-season historical data including head-to-head records, venue performance, 
                    and situational statistics.
                  </p>
                </div>
              </div>
              
              <div className="flex items-start gap-3 p-3 border rounded-md">
                <Badge variant="secondary" className="shrink-0">INJURY</Badge>
                <div>
                  <p className="font-semibold">Injury Reports</p>
                  <p className="text-xs text-muted-foreground">
                    Real-time injury tracking with player impact quantification for roster adjustments.
                  </p>
                </div>
              </div>
              
              <div className="flex items-start gap-3 p-3 border rounded-md">
                <Badge variant="secondary" className="shrink-0">NEWS</Badge>
                <div>
                  <p className="font-semibold">Sports Intelligence</p>
                  <p className="text-xs text-muted-foreground">
                    Web search integration for breaking news, lineup changes, and contextual factors.
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <Users className="h-6 w-6" />
          Platform Features
        </h2>
        <Card>
          <CardContent className="pt-6 font-mono text-sm leading-relaxed">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Trophy className="h-4 w-4" />
                  Gamification System
                </h4>
                <ul className="text-xs text-muted-foreground space-y-1 ml-6 list-disc">
                  <li>Star-based progression system</li>
                  <li>Rank tiers with visual badges</li>
                  <li>Weekly/monthly competitions</li>
                  <li>Achievement unlocks</li>
                  <li>Streak tracking and rewards</li>
                </ul>
              </div>
              
              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Target className="h-4 w-4" />
                  Prediction Tracking
                </h4>
                <ul className="text-xs text-muted-foreground space-y-1 ml-6 list-disc">
                  <li>AGREE/DISAGREE reaction system</li>
                  <li>Personal accuracy tracking</li>
                  <li>Victory log with detailed history</li>
                  <li>Community consensus metrics</li>
                </ul>
              </div>
              
              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Analytics Dashboard
                </h4>
                <ul className="text-xs text-muted-foreground space-y-1 ml-6 list-disc">
                  <li>Team power rankings (Elo-based)</li>
                  <li>Historical performance trends</li>
                  <li>Factor weight transparency</li>
                  <li>Calibration curve monitoring</li>
                </ul>
              </div>
              
              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Zap className="h-4 w-4" />
                  Real-Time Features
                </h4>
                <ul className="text-xs text-muted-foreground space-y-1 ml-6 list-disc">
                  <li>Live match chat</li>
                  <li>In-game score updates</li>
                  <li>Play-by-play integration</li>
                  <li>Push notifications</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold flex items-center gap-2">
          <Shield className="h-6 w-6" />
          Philosophy & Ethics
        </h2>
        <Card>
          <CardContent className="pt-6 font-mono text-sm leading-relaxed space-y-4">
            <div className="p-4 border-l-4 border-primary bg-muted/30">
              <p className="italic">
                "The Machine predicts outcomes based on data and probability—not certainty. 
                Sports are inherently unpredictable, and that's what makes them exciting."
              </p>
            </div>
            
            <div className="space-y-3">
              <div>
                <h4 className="font-semibold">Transparency First</h4>
                <p className="text-xs text-muted-foreground">
                  All factor weights and methodology are visible to users. No black-box predictions—
                  users can understand why The Machine made each forecast.
                </p>
              </div>
              
              <div>
                <h4 className="font-semibold">No Pay-to-Win</h4>
                <p className="text-xs text-muted-foreground">
                  The gamification system is designed to be fair. Progression is based on prediction 
                  accuracy, not payment. All core features are accessible to all users.
                </p>
              </div>
              
              <div>
                <h4 className="font-semibold">Responsible Engagement</h4>
                <p className="text-xs text-muted-foreground">
                  PuntersForecast is an entertainment and analytics platform. Predictions are 
                  for informational purposes and should not be considered financial advice.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-mono font-semibold">Technical Architecture</h2>
        <Card>
          <CardContent className="pt-6 font-mono text-sm">
            <div className="grid gap-2 text-xs">
              <div className="flex justify-between p-2 border-b">
                <span className="text-muted-foreground">Frontend</span>
                <span>React 18 + TypeScript + Vite</span>
              </div>
              <div className="flex justify-between p-2 border-b">
                <span className="text-muted-foreground">Backend</span>
                <span>Node.js + Express.js</span>
              </div>
              <div className="flex justify-between p-2 border-b">
                <span className="text-muted-foreground">Database</span>
                <span>PostgreSQL + Drizzle ORM</span>
              </div>
              <div className="flex justify-between p-2 border-b">
                <span className="text-muted-foreground">AI/ML</span>
                <span>Groq LLM (Llama-3.3-70B)</span>
              </div>
              <div className="flex justify-between p-2 border-b">
                <span className="text-muted-foreground">Real-Time</span>
                <span>WebSocket Protocol</span>
              </div>
              <div className="flex justify-between p-2">
                <span className="text-muted-foreground">Authentication</span>
                <span>OIDC (OpenID Connect)</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <Separator />

      <div className="text-center py-8 space-y-2">
        <p className="font-mono text-sm text-muted-foreground">
          PuntersForecast Whitepaper v1.0
        </p>
        <p className="font-mono text-xs text-muted-foreground">
          For questions and inquiries, visit the platform or contact through official channels.
        </p>
      </div>
    </div>
  );
}
