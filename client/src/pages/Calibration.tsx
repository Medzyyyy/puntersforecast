import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ResponsiveContainer,
  ComposedChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Line,
  Bar,
  ReferenceLine,
  Legend,
} from "recharts";

interface BinPoint {
  band: string;
  midpoint: number;
  sampleSize: number;
  predicted: number;
  actual: number;
}

interface LeagueCalibration {
  sampleSize: number;
  hits: number;
  accuracy: number;
  brier: number | null;
  bins: BinPoint[];
}

interface CalibrationResponse {
  byLeague: Record<string, LeagueCalibration>;
  notes: {
    baseline: string;
    interpretation: string;
    minSample: string;
  };
}

const LEAGUE_LABEL: Record<string, string> = {
  NBA: "NBA",
  NFL: "NFL",
  MLB: "MLB",
  NHL: "NHL",
  EPL: "Premier League",
  AFL: "AFL",
  NRL: "NRL",
  MLS: "MLS",
  BUNDESLIGA: "Bundesliga",
  LA_LIGA: "La Liga",
  SERIE_A: "Serie A",
  LIGUE_1: "Ligue 1",
};

function brierLabel(brier: number | null): { text: string; tone: string } {
  if (brier == null) return { text: "—", tone: "text-muted-foreground" };
  if (brier <= 0.20) return { text: brier.toFixed(3), tone: "text-emerald-600 dark:text-emerald-400" };
  if (brier <= 0.245) return { text: brier.toFixed(3), tone: "text-foreground" };
  if (brier <= 0.26) return { text: brier.toFixed(3), tone: "text-amber-600 dark:text-amber-400" };
  return { text: brier.toFixed(3), tone: "text-red-600 dark:text-red-400" };
}

function accuracyLabel(pct: number): { text: string; tone: string } {
  if (pct >= 60) return { text: `${pct.toFixed(1)}%`, tone: "text-emerald-600 dark:text-emerald-400" };
  if (pct >= 55) return { text: `${pct.toFixed(1)}%`, tone: "text-foreground" };
  if (pct >= 50) return { text: `${pct.toFixed(1)}%`, tone: "text-amber-600 dark:text-amber-400" };
  return { text: `${pct.toFixed(1)}%`, tone: "text-red-600 dark:text-red-400" };
}

function ReliabilityChart({ bins }: { bins: BinPoint[] }) {
  const data = bins.map((b) => ({
    midpoint: b.midpoint,
    predicted: b.predicted,
    actual: b.actual,
    sampleSize: b.sampleSize,
    perfect: b.midpoint,
  }));
  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center font-mono text-xs text-muted-foreground" data-testid="chart-empty">
        Not enough graded forecasts in this league yet to draw a reliability curve.
      </div>
    );
  }
  return (
    <div className="h-64 w-full" data-testid="chart-reliability">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 10 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
          <XAxis
            dataKey="midpoint"
            type="number"
            domain={[35, 85]}
            ticks={[35, 45, 55, 65, 75, 85]}
            tickFormatter={(v) => `${v}%`}
            label={{ value: "Predicted confidence", position: "insideBottom", offset: -5, fontSize: 10 }}
            className="text-[10px]"
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(v) => `${v}%`}
            label={{ value: "Actual win rate", angle: -90, position: "insideLeft", fontSize: 10 }}
            className="text-[10px]"
          />
          <Tooltip
            contentStyle={{ fontSize: 11, fontFamily: "monospace" }}
            formatter={(value: any, name: string, props: any) => {
              if (name === "Predicted") return [`${Number(value).toFixed(1)}%`, name];
              if (name === "Actual") return [`${Number(value).toFixed(1)}% (n=${props?.payload?.sampleSize})`, name];
              return [value, name];
            }}
            labelFormatter={(v: any) => `Band midpoint: ${v}%`}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <ReferenceLine
            segment={[
              { x: 35, y: 35 },
              { x: 85, y: 85 },
            ]}
            stroke="hsl(var(--muted-foreground))"
            strokeDasharray="4 4"
            label={{ value: "Perfect calibration", position: "insideTopRight", fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
          />
          <Bar dataKey="actual" fill="hsl(var(--primary) / 0.4)" name="Actual" />
          <Line
            type="monotone"
            dataKey="actual"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            dot={{ r: 4 }}
            name="Actual"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Calibration() {
  const { data, isLoading, isError } = useQuery<CalibrationResponse>({
    queryKey: ["/api/analytics/calibration"],
    staleTime: 5 * 60 * 1000,
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5" data-testid="page-calibration">
      <header className="space-y-2">
        <div className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground" data-testid="text-page-eyebrow">
          PUNTERSFORECAST · MODEL TRANSPARENCY
        </div>
        <h1 className="font-mono font-black text-2xl sm:text-3xl tracking-tight" data-testid="text-page-title">
          Calibration
        </h1>
        <p className="text-sm text-muted-foreground max-w-3xl" data-testid="text-page-blurb">
          When the model says it's 70% confident, does the pick actually win 70% of the time?
          This page answers that for every league we cover. We publish it because we'd
          rather you trust the methodology than the marketing. Forecasts are research
          outputs &mdash; not betting advice.
        </p>
      </header>

      <Card data-testid="card-how-to-read">
        <CardHeader className="pb-3">
          <CardTitle className="font-mono text-sm tracking-wide">How to read these charts</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-2 font-mono">
          <p>
            Each chart bins our published forecasts by the confidence the model assigned
            (35-45%, 45-55%, &hellip;), then shows the actual win rate of the picks in that bin.
          </p>
          <p>
            The dashed diagonal is perfect calibration. Bars below the diagonal mean the model
            is overconfident in that band. Bars above the diagonal mean it&apos;s underconfident.
          </p>
          <p>
            <span className="text-foreground">Brier score</span> measures total calibration error;
            lower is better. A coin flip scores about 0.250.
            Bins with fewer than 10 samples are noisy &mdash; treat them as preliminary.
          </p>
        </CardContent>
      </Card>

      {isLoading && (
        <div className="space-y-3" data-testid="skeleton-loading">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      )}

      {isError && (
        <Card data-testid="card-error">
          <CardContent className="py-6 text-sm text-muted-foreground">
            Could not load calibration data right now. Try refreshing the page.
          </CardContent>
        </Card>
      )}

      {data && Object.keys(data.byLeague).length === 0 && (
        <Card data-testid="card-empty">
          <CardContent className="py-6 text-sm text-muted-foreground">
            No graded forecasts yet.
          </CardContent>
        </Card>
      )}

      {data && Object.entries(data.byLeague)
        .sort(([, a], [, b]) => b.sampleSize - a.sampleSize)
        .map(([league, cal]) => {
          const acc = accuracyLabel(cal.accuracy);
          const brier = brierLabel(cal.brier);
          const lowSample = cal.sampleSize < 30;
          return (
            <Card key={league} data-testid={`card-league-${league}`}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <CardTitle className="font-mono text-base tracking-wide" data-testid={`text-league-${league}`}>
                      {LEAGUE_LABEL[league] ?? league}
                    </CardTitle>
                    <CardDescription className="font-mono text-[10px] tracking-wider">
                      {cal.sampleSize} graded forecast{cal.sampleSize === 1 ? "" : "s"}
                      {lowSample && (
                        <Badge variant="outline" className="ml-2 font-mono text-[9px] tracking-wider" data-testid={`badge-low-sample-${league}`}>
                          LOW SAMPLE
                        </Badge>
                      )}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-[10px] tracking-wider">
                    <div className="flex flex-col items-end" data-testid={`stat-accuracy-${league}`}>
                      <span className="text-muted-foreground">ACCURACY</span>
                      <span className={`font-bold text-base ${acc.tone}`}>{acc.text}</span>
                    </div>
                    <div className="flex flex-col items-end" data-testid={`stat-brier-${league}`}>
                      <span className="text-muted-foreground">BRIER</span>
                      <span className={`font-bold text-base ${brier.tone}`}>{brier.text}</span>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <ReliabilityChart bins={cal.bins} />
                {cal.bins.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[10px]" data-testid={`bins-${league}`}>
                    {cal.bins.map((b) => {
                      const gap = b.actual - b.predicted;
                      const tone =
                        Math.abs(gap) <= 5 ? "text-emerald-600 dark:text-emerald-400" :
                        Math.abs(gap) <= 12 ? "text-amber-600 dark:text-amber-400" :
                        "text-red-600 dark:text-red-400";
                      return (
                        <div key={b.band} className="border border-border p-2" data-testid={`bin-${league}-${b.band}`}>
                          <div className="text-muted-foreground tracking-wider">{b.band}%</div>
                          <div className="text-foreground">said {b.predicted.toFixed(0)}%</div>
                          <div className={tone}>hit {b.actual.toFixed(1)}%</div>
                          <div className="text-muted-foreground">n={b.sampleSize}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}

      <Card data-testid="card-footer">
        <CardContent className="py-4 text-xs text-muted-foreground space-y-2 font-mono">
          <p>
            Calibration data updates as new matches finalize. The model retrains daily on
            graded outcomes &mdash; so this curve will shift over time.
          </p>
          <p>
            See the <Link href="/whitepaper" className="underline underline-offset-2 hover:no-underline" data-testid="link-whitepaper">whitepaper</Link> for the full methodology.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
