import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";

interface LeagueAccuracyResponse {
  byLeague: Record<string, {
    total: number;
    hits: number;
    pct: number;
    recentTotal: number;
    recentHits: number;
    recentPct: number | null;
  }>;
}

const LEAGUE_LABEL: Record<string, string> = {
  NBA: "NBA",
  NFL: "NFL",
  MLB: "MLB",
  NHL: "NHL",
  EPL: "EPL",
  AFL: "AFL",
  NRL: "NRL",
  MLS: "MLS",
  BUNDESLIGA: "Bundesliga",
  LA_LIGA: "La Liga",
  SERIE_A: "Serie A",
  LIGUE_1: "Ligue 1",
};

function toneFor(pct: number): string {
  if (pct >= 60) return "text-emerald-600 dark:text-emerald-400";
  if (pct >= 55) return "text-foreground";
  if (pct >= 50) return "text-amber-600 dark:text-amber-400";
  return "text-red-600 dark:text-red-400";
}

interface Props {
  league: string;
  className?: string;
}

export function LeagueModelBadge({ league, className }: Props) {
  const { data, isLoading } = useQuery<LeagueAccuracyResponse>({
    queryKey: ["/api/analytics/league-accuracy"],
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) return null;
  const entry = data?.byLeague?.[league];
  if (!entry || entry.total < 10) return null;

  const label = LEAGUE_LABEL[league] ?? league;
  const tone = toneFor(entry.pct);

  return (
    <Link
      href="/calibration"
      className={`inline-flex items-center gap-2 font-mono text-[10px] tracking-wider hover-elevate px-2 py-1 -mx-2 ${className ?? ""}`}
      data-testid={`badge-league-model-accuracy-${league}`}
    >
      <span className="text-muted-foreground">MODEL · {label.toUpperCase()}</span>
      <span className={`font-bold ${tone}`} data-testid={`text-league-model-pct-${league}`}>
        {entry.pct.toFixed(1)}%
      </span>
      <span className="text-muted-foreground/60" data-testid={`text-league-model-sample-${league}`}>
        over {entry.total} graded
      </span>
      {entry.recentPct != null && entry.recentTotal >= 10 && (
        <span className="text-muted-foreground/60 hidden sm:inline" data-testid={`text-league-model-recent-${league}`}>
          · 30d {entry.recentPct.toFixed(1)}%
        </span>
      )}
    </Link>
  );
}
