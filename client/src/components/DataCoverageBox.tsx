import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, AlertCircle, MinusCircle, Info } from "lucide-react";

type CoverageLevel = "live" | "partial" | "empty";

interface SportCoverage {
  slug: string;
  id: string;
  name: string;
  rosters: { level: CoverageLevel; player_count: number; last_updated_at: string | null };
  injuries: { level: CoverageLevel; flagged_count: number; last_updated_at: string | null };
  player_stats: { level: CoverageLevel; rows: number; last_game_date: string | null };
  player_props: { level: CoverageLevel; upcoming_count: number; last_generated_at: string | null };
  schedule: { level: CoverageLevel; upcoming_count: number };
  predictions: { level: CoverageLevel; upcoming_count: number };
}

interface CoverageResponse {
  sports: SportCoverage[];
  generated_at: string;
}

const COLUMNS: { key: keyof Omit<SportCoverage, "slug" | "id" | "name">; label: string; tooltip: string }[] = [
  { key: "schedule", label: "Schedule", tooltip: "Upcoming matches in next 14 days" },
  { key: "predictions", label: "Predictions", tooltip: "AI win-probability predictions for upcoming games" },
  { key: "rosters", label: "Rosters", tooltip: "Active player rosters per team" },
  { key: "injuries", label: "Injuries", tooltip: "Injury status updates" },
  { key: "player_stats", label: "Player Stats", tooltip: "Historical boxscore data" },
  { key: "player_props", label: "Player Props", tooltip: "Projected player stat lines for upcoming games" },
];

function StatusPill({ level, count }: { level: CoverageLevel; count?: number | null }) {
  if (level === "live") {
    return (
      <Badge variant="outline" className="border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400 font-mono text-[10px]" data-testid="pill-live">
        <CheckCircle2 className="w-3 h-3 mr-1" />
        Live{count != null ? ` · ${count}` : ""}
      </Badge>
    );
  }
  if (level === "partial") {
    return (
      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-mono text-[10px]" data-testid="pill-partial">
        <AlertCircle className="w-3 h-3 mr-1" />
        Partial{count != null ? ` · ${count}` : ""}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-muted-foreground/30 bg-muted/30 text-muted-foreground font-mono text-[10px]" data-testid="pill-empty">
      <MinusCircle className="w-3 h-3 mr-1" />
      Coming soon
    </Badge>
  );
}

function getCount(field: SportCoverage[keyof Omit<SportCoverage, "slug" | "id" | "name">]): number | null {
  if ("player_count" in field) return field.player_count;
  if ("rows" in field) return field.rows;
  if ("upcoming_count" in field) return field.upcoming_count;
  if ("flagged_count" in field) return field.flagged_count;
  return null;
}

export function DataCoverageBox() {
  const { data, isLoading, isError } = useQuery<CoverageResponse>({
    queryKey: ["/v1/data-coverage"],
    refetchInterval: 5 * 60 * 1000, // 5 min
  });

  if (isLoading) {
    return (
      <Card className="p-4 mb-6" data-testid="card-data-coverage-loading">
        <div className="font-mono text-xs text-muted-foreground">Loading data coverage…</div>
      </Card>
    );
  }

  if (isError || !data) {
    return null;
  }

  return (
    <Card className="p-4 mb-6" data-testid="card-data-coverage">
      <div className="flex items-start gap-2 mb-3">
        <Info className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
        <div>
          <h2 className="font-mono text-sm font-semibold tracking-tight" data-testid="text-coverage-title">
            DATA COVERAGE BY SPORT
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Live status of what data is currently available per sport. Player props are downstream of player-stats — sports without historical stats yet will show "Coming soon" until the nightly backfill catches up.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="table-coverage">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left font-mono font-semibold py-2 pr-3 text-muted-foreground">Sport</th>
              {COLUMNS.map((col) => (
                <th key={col.key} className="text-left font-mono font-semibold py-2 px-2 text-muted-foreground" title={col.tooltip}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.sports.map((sport) => (
              <tr key={sport.slug} className="border-b border-border/50 last:border-0" data-testid={`row-coverage-${sport.slug}`}>
                <td className="py-2 pr-3 font-mono font-semibold" data-testid={`text-sport-${sport.slug}`}>
                  {sport.id}
                </td>
                {COLUMNS.map((col) => {
                  const field = sport[col.key];
                  return (
                    <td key={col.key} className="py-2 px-2" data-testid={`cell-${sport.slug}-${col.key}`}>
                      <StatusPill level={field.level} count={getCount(field)} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] text-muted-foreground/70 mt-3 font-mono">
        Updated every 5 minutes · Nightly auto-sync runs 00:00 UTC
      </p>
    </Card>
  );
}
