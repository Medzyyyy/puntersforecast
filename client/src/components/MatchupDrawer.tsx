import { useQuery } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AlertTriangle, TrendingUp } from "lucide-react";
import { format } from "date-fns";
import { useTheme } from "@/contexts/ThemeContext";
import { getTeamColor } from "@/lib/teamColors";

interface OverviewData {
  match: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    startTime: string;
    status: string;
    scoreHome: number | null;
    scoreAway: number | null;
  };
  comparison: {
    home: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
    };
    away: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
    };
    eloDelta: number;
  };
  headToHead: {
    homeWins: number;
    awayWins: number;
    draws: number;
    matches: Array<{
      date: string;
      homeTeam: string;
      awayTeam: string;
      homeScore: number;
      awayScore: number;
      winner: string;
    }>;
  } | null;
  injuries: {
    home: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW' }>;
    away: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW' }>;
  };
}

function SplitBar({ homeValue, awayValue, homeLabel, awayLabel, homeColor = '#F59E0B', awayColor = '#0EA5E9' }: {
  homeValue: number;
  awayValue: number;
  homeLabel: string;
  awayLabel: string;
  homeColor?: string;
  awayColor?: string;
}) {
  const total = homeValue + awayValue;
  if (total === 0) return null;
  const homePct = Math.round((homeValue / total) * 100);
  const awayPct = 100 - homePct;

  return (
    <div className="w-full">
      <div className="flex items-center gap-0 h-4 w-full overflow-hidden">
        <div
          className="h-full transition-all"
          style={{ width: `${homePct}%`, backgroundColor: homeColor }}
        />
        <div className="w-px h-full bg-background shrink-0" />
        <div
          className="h-full transition-all"
          style={{ width: `${awayPct}%`, backgroundColor: awayColor }}
        />
      </div>
      {(homeLabel || awayLabel) && (
        <div className="flex justify-between mt-1">
          <span className="font-mono text-xs text-muted-foreground">{homeLabel}</span>
          <span className="font-mono text-xs text-muted-foreground">{awayLabel}</span>
        </div>
      )}
    </div>
  );
}

function FormDot({ result }: { result: string }) {
  const color =
    result === 'W' ? 'bg-foreground' :
    result === 'L' ? 'bg-muted-foreground/30' :
    'bg-muted-foreground/50';
  return (
    <div className={`w-5 h-5 rounded-none flex items-center justify-center ${color}`}>
      <span className={`font-mono text-[10px] font-bold ${result === 'W' ? 'text-background' : 'text-muted-foreground'}`}>
        {result}
      </span>
    </div>
  );
}

interface MatchupDrawerProps {
  matchId: string;
  open: boolean;
  onClose: () => void;
}

export function MatchupDrawer({ matchId, open, onClose }: MatchupDrawerProps) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ['/api/matches', matchId, 'overview'],
    queryFn: () => fetch(`/api/matches/${matchId}/overview`).then(r => {
      if (!r.ok) throw new Error(`Failed: ${r.status}`);
      return r.json() as Promise<OverviewData>;
    }),
    enabled: open && !!matchId,
    staleTime: 5 * 60 * 1000,
  });

  const homeElo = data?.comparison.home.eloRating ?? 1500;
  const awayElo = data?.comparison.away.eloRating ?? 1500;
  const homeColor = data ? getTeamColor(data.match.homeTeam, isDark) : '#F59E0B';
  const awayColor = data ? getTeamColor(data.match.awayTeam, isDark) : '#0EA5E9';

  const highImpactHome = data?.injuries.home.filter(i => i.tier === 'HIGH') ?? [];
  const highImpactAway = data?.injuries.away.filter(i => i.tier === 'HIGH') ?? [];
  const medImpactHome = data?.injuries.home.filter(i => i.tier === 'MEDIUM') ?? [];
  const medImpactAway = data?.injuries.away.filter(i => i.tier === 'MEDIUM') ?? [];

  const hasInjuries = highImpactHome.length > 0 || highImpactAway.length > 0 ||
    medImpactHome.length > 0 || medImpactAway.length > 0;

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto font-mono rounded-none p-0">
        <SheetHeader className="px-4 pt-5 pb-3 border-b border-border">
          <SheetTitle className="font-mono text-sm tracking-widest text-muted-foreground">
            MATCHUP OVERVIEW
          </SheetTitle>
          {data && (
            <div className="font-mono text-base font-bold text-foreground">
              {data.match.awayTeam} @ {data.match.homeTeam}
            </div>
          )}
        </SheetHeader>

        <div className="px-4 py-4 space-y-6">
          {isLoading && (
            <div className="animate-pulse space-y-4">
              <div className="h-16 bg-muted" />
              <div className="h-16 bg-muted" />
              <div className="h-24 bg-muted" />
            </div>
          )}

          {error && !isLoading && (
            <p className="font-mono text-xs text-muted-foreground">
              Failed to load matchup overview.
            </p>
          )}

          {data && (
            <>
              {/* ── Team Comparison ── */}
              <div className="space-y-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
                  <TrendingUp className="w-3 h-3" />
                  TEAM COMPARISON
                </div>

                <div className="flex justify-between items-center">
                  <span className="font-mono font-bold text-sm" style={{ color: awayColor }}>{data.match.awayTeam}</span>
                  <span className="font-mono text-xs text-muted-foreground">vs</span>
                  <span className="font-mono font-bold text-sm" style={{ color: homeColor }}>{data.match.homeTeam}</span>
                </div>

                {/* ELO Rating */}
                {(data.comparison.home.eloRating || data.comparison.away.eloRating) && (
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="font-mono text-xs font-bold">{awayElo}</span>
                      <span className="font-mono text-[10px] text-muted-foreground tracking-widest">ELO RATING</span>
                      <span className="font-mono text-xs font-bold">{homeElo}</span>
                    </div>
                    <SplitBar
                      homeValue={homeElo}
                      awayValue={awayElo}
                      homeLabel={homeElo > awayElo ? `+${Math.abs(data.comparison.eloDelta)}` : ''}
                      awayLabel={awayElo > homeElo ? `+${Math.abs(data.comparison.eloDelta)}` : ''}
                      homeColor={homeColor} awayColor={awayColor}
                    />
                  </div>
                )}

                {/* Win Record */}
                {(data.comparison.home.winPct !== null || data.comparison.away.winPct !== null) && (
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="font-mono text-xs font-bold">
                        {data.comparison.away.wins}W–{data.comparison.away.losses}L
                      </span>
                      <span className="font-mono text-[10px] text-muted-foreground tracking-widest">WIN RECORD</span>
                      <span className="font-mono text-xs font-bold">
                        {data.comparison.home.wins}W–{data.comparison.home.losses}L
                      </span>
                    </div>
                    <SplitBar
                      homeValue={data.comparison.home.wins || 0}
                      awayValue={data.comparison.away.wins || 0}
                      homeLabel={data.comparison.home.winPct !== null ? `${Math.round(data.comparison.home.winPct * 100)}%` : ''}
                      awayLabel={data.comparison.away.winPct !== null ? `${Math.round(data.comparison.away.winPct * 100)}%` : ''}
                      homeColor={homeColor} awayColor={awayColor}
                    />
                  </div>
                )}

                {/* Recent Form */}
                {(data.comparison.home.recentForm.length > 0 || data.comparison.away.recentForm.length > 0) && (
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <div className="flex gap-0.5">
                        {data.comparison.away.recentForm.slice(0, 5).map((r, i) => (
                          <FormDot key={i} result={r} />
                        ))}
                        {data.comparison.away.recentForm.length === 0 && (
                          <span className="font-mono text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground tracking-widest">LAST 5</span>
                      <div className="flex gap-0.5">
                        {data.comparison.home.recentForm.slice(0, 5).map((r, i) => (
                          <FormDot key={i} result={r} />
                        ))}
                        {data.comparison.home.recentForm.length === 0 && (
                          <span className="font-mono text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </div>
                    {data.comparison.home.recentForm.length > 0 && data.comparison.away.recentForm.length > 0 && (
                      <SplitBar
                        homeValue={data.comparison.home.recentForm.filter(r => r === 'W').length}
                        awayValue={data.comparison.away.recentForm.filter(r => r === 'W').length}
                        homeLabel={`${data.comparison.home.recentForm.filter(r => r === 'W').length}/${data.comparison.home.recentForm.length} W`}
                        awayLabel={`${data.comparison.away.recentForm.filter(r => r === 'W').length}/${data.comparison.away.recentForm.length} W`}
                        homeColor={homeColor} awayColor={awayColor}
                      />
                    )}
                  </div>
                )}
              </div>

              {/* ── Head-to-Head ── */}
              {data.headToHead && (
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground">HEAD-TO-HEAD</div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="text-center">
                      <div className="font-mono text-2xl font-bold" style={{ color: awayColor }}>{data.headToHead.awayWins}</div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate max-w-16">
                        {data.match.awayTeam.split(' ').pop()}
                      </div>
                    </div>
                    {data.headToHead.draws > 0 && (
                      <div className="text-center">
                        <div className="font-mono text-2xl font-bold text-muted-foreground">{data.headToHead.draws}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">DRAWS</div>
                      </div>
                    )}
                    <div className="font-mono text-xs text-muted-foreground">
                      LAST {data.headToHead.matches?.length ?? 0}
                    </div>
                    <div className="text-center">
                      <div className="font-mono text-2xl font-bold" style={{ color: homeColor }}>{data.headToHead.homeWins}</div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate max-w-16">
                        {data.match.homeTeam.split(' ').pop()}
                      </div>
                    </div>
                  </div>

                  {(data.headToHead.homeWins + data.headToHead.awayWins) > 0 && (
                    <SplitBar
                      homeValue={data.headToHead.homeWins}
                      awayValue={data.headToHead.awayWins}
                      homeLabel=""
                      awayLabel=""
                      homeColor={homeColor} awayColor={awayColor}
                    />
                  )}

                  {data.headToHead.matches?.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-2">RECENT MEETINGS</div>
                      {data.headToHead.matches.slice(0, 4).map((m, i) => (
                        <div key={i} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                          <span className="font-mono text-xs text-muted-foreground w-14 shrink-0">
                            {format(new Date(m.date), 'MMM d')}
                          </span>
                          <span className="font-mono text-xs font-bold flex-1 text-center">
                            {m.awayTeam?.split(' ').pop()} {m.awayScore} – {m.homeScore} {m.homeTeam?.split(' ').pop()}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground w-14 text-right shrink-0">
                            {m.winner?.split(' ').pop()} W
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── Injuries (HIGH + MED only) ── */}
              {hasInjuries && (
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
                    <AlertTriangle className="w-3 h-3" />
                    INJURY REPORT
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="font-mono text-[10px] text-muted-foreground mb-2 truncate">
                        {data.match.awayTeam}
                      </div>
                      {highImpactAway.length === 0 && medImpactAway.length === 0 ? (
                        <span className="font-mono text-xs text-muted-foreground">None</span>
                      ) : (
                        <ul className="space-y-1.5">
                          {[...highImpactAway, ...medImpactAway].slice(0, 4).map((inj, i) => (
                            <li key={i} className="font-mono text-xs">
                              <span className={`font-bold ${inj.tier === 'HIGH' ? 'text-red-500' : ''}`}>
                                {inj.playerName}
                              </span>
                              {inj.tier === 'HIGH' && (
                                <span className="ml-1 font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">
                                  HIGH
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-muted-foreground mb-2 truncate">
                        {data.match.homeTeam}
                      </div>
                      {highImpactHome.length === 0 && medImpactHome.length === 0 ? (
                        <span className="font-mono text-xs text-muted-foreground">None</span>
                      ) : (
                        <ul className="space-y-1.5">
                          {[...highImpactHome, ...medImpactHome].slice(0, 4).map((inj, i) => (
                            <li key={i} className="font-mono text-xs">
                              <span className={`font-bold ${inj.tier === 'HIGH' ? 'text-red-500' : ''}`}>
                                {inj.playerName}
                              </span>
                              {inj.tier === 'HIGH' && (
                                <span className="ml-1 font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">
                                  HIGH
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
