import { useQuery } from "@tanstack/react-query";
import { DollarSign, TrendingUp, Target, Trophy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useState } from "react";

interface BettingLabData {
  bankroll: {
    starting: number;
    current: number;
    peak: number;
    netProfit: number;
    netProfitDollars: string;
  };
  stats: {
    totalBets: number;
    wins: number;
    losses: number;
    pushes: number;
    winRate: string;
    totalStaked: string;
    totalProfit: string;
  };
  valueBets: Array<{
    id: string;
    matchId: string;
    league: string;
    betType: string;
    selection: string;
    matchup: string;
    homeTeam: string;
    awayTeam: string;
    odds: number;
    line?: number;
    confidence: number;
    stake: string;
    outcome: string | null;
    payout: string;
    createdAt: Date;
    gradedAt: Date | null;
  }>;
  parlays: Array<{
    id: string;
    name: string;
    legsCount: number;
    totalOdds: number;
    stake: string;
    outcome: string | null;
    payout: string;
    createdAt: Date;
    gradedAt: Date | null;
  }>;
  betTypeAnalysis: Array<{
    betType: string;
    total: number;
    wins: number;
    losses: number;
    winRate: string;
    profit: string;
  }>;
  leagues: string[];
  recentBets: Array<any>;
  bankrollHistory: Array<{
    balance: string;
    change: string;
    betType: string;
    description: string;
    createdAt: Date;
  }>;
}

export default function BettingLab() {
  const [selectedLeague, setSelectedLeague] = useState<string>("ALL");

  const { data: bettingLab, isLoading } = useQuery<BettingLabData>({
    queryKey: ['/api/betting-lab'],
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING BETTING LAB...
          </div>
        </div>
      </div>
    );
  }

  if (!bettingLab) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground">
            NO BETTING DATA AVAILABLE
          </div>
        </div>
      </div>
    );
  }

  // Filter bets by league
  const filteredValueBets = selectedLeague === "ALL" 
    ? bettingLab.valueBets 
    : bettingLab.valueBets.filter(b => b.league === selectedLeague);

  return (
    <div className="min-h-screen bg-background p-3 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">
        <div className="border-2 border-foreground p-4 sm:p-6 rounded-none bg-background">
          <h1 className="text-xl sm:text-3xl font-mono font-bold mb-2" data-testid="text-title">
            ══════ BETTING LAB ══════
          </h1>
          <p className="text-xs sm:text-sm font-mono text-muted-foreground">
            EXPERIMENTAL BETTING SIMULATION • $5 FLAT BETS • 70%+ CONFIDENCE THRESHOLD
          </p>
        </div>

        {/* League Filter */}
        {bettingLab.leagues.length > 1 && (
          <div className="flex flex-wrap gap-2 font-mono">
            <button
              onClick={() => setSelectedLeague("ALL")}
              className={`px-3 sm:px-4 py-2 border-2 border-foreground rounded-none hover-elevate active-elevate-2 text-xs sm:text-sm ${
                selectedLeague === "ALL" ? "bg-foreground text-background" : "bg-background"
              }`}
              data-testid="button-filter-all"
            >
              ALL LEAGUES
            </button>
            {bettingLab.leagues.map(league => (
              <button
                key={league}
                onClick={() => setSelectedLeague(league)}
                className={`px-3 sm:px-4 py-2 border-2 border-foreground rounded-none hover-elevate active-elevate-2 text-xs sm:text-sm ${
                  selectedLeague === league ? "bg-foreground text-background" : "bg-background"
                }`}
                data-testid={`button-filter-${league.toLowerCase()}`}
              >
                {league}
              </button>
            ))}
          </div>
        )}

        {/* Bankroll Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="rounded-none border-2 border-foreground" data-testid="card-bankroll">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-mono font-bold">CURRENT BANKROLL</CardTitle>
              <DollarSign className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono font-bold" data-testid="text-current-bankroll">
                ${(bettingLab.bankroll.current / 100).toFixed(2)}
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                Started with $100.00
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-peak">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-mono font-bold">PEAK BANKROLL</CardTitle>
              <Trophy className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono font-bold" data-testid="text-peak-bankroll">
                ${(bettingLab.bankroll.peak / 100).toFixed(2)}
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                Highest balance reached
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-profit">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-mono font-bold">NET PROFIT</CardTitle>
              <TrendingUp className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div 
                className={`text-2xl font-mono font-bold ${
                  bettingLab.bankroll.netProfit >= 0 ? "text-green-500" : "text-red-500"
                }`}
                data-testid="text-net-profit"
              >
                {bettingLab.bankroll.netProfit >= 0 ? "+" : ""}${bettingLab.bankroll.netProfitDollars}
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                Total profit/loss
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-winrate">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-mono font-bold">WIN RATE</CardTitle>
              <Target className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono font-bold" data-testid="text-win-rate">
                {bettingLab.stats.winRate}%
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                {bettingLab.stats.wins}W-{bettingLab.stats.losses}L-{bettingLab.stats.pushes}P
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Bet Type Analysis */}
        <Card className="rounded-none border-2 border-foreground" data-testid="card-bet-types">
          <CardHeader>
            <CardTitle className="font-mono font-bold">═══ BET TYPE ANALYSIS ═══</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 font-mono">
              {bettingLab.betTypeAnalysis.map(type => (
                <div key={type.betType} className="flex justify-between items-center p-3 border border-foreground rounded-none" data-testid={`row-bet-type-${type.betType}`}>
                  <div className="flex items-center gap-4">
                    <span className="font-bold uppercase">{type.betType}</span>
                    <span className="text-sm text-muted-foreground">
                      {type.wins}W-{type.losses}L ({type.winRate}%)
                    </span>
                  </div>
                  <div className={`font-bold ${parseFloat(type.profit) >= 0 ? "text-green-500" : "text-red-500"}`}>
                    {parseFloat(type.profit) >= 0 ? "+" : ""}${type.profit}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Value Bets Table */}
        <Card className="rounded-none border-2 border-foreground" data-testid="card-value-bets">
          <CardHeader>
            <CardTitle className="font-mono font-bold text-sm sm:text-base">═══ VALUE BETS ═══</CardTitle>
          </CardHeader>
          <CardContent>
            {filteredValueBets.length === 0 ? (
              <div className="p-8 text-center font-mono text-muted-foreground text-xs sm:text-sm">
                NO VALUE BETS FOUND
              </div>
            ) : (
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <table className="w-full font-mono text-xs sm:text-sm min-w-[800px]">
                  <thead>
                    <tr className="border-b-2 border-foreground">
                      <th className="text-left p-2">MATCHUP</th>
                      <th className="text-left p-2 hidden sm:table-cell">LEAGUE</th>
                      <th className="text-left p-2">PICK</th>
                      <th className="text-right p-2 hidden sm:table-cell">ODDS</th>
                      <th className="text-right p-2 hidden md:table-cell">CONF</th>
                      <th className="text-center p-2">RESULT</th>
                      <th className="text-right p-2">PAYOUT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredValueBets.map(bet => (
                      <tr key={bet.id} className="border-b border-foreground/30" data-testid={`row-value-bet-${bet.id}`}>
                        <td className="p-2">
                          <div className="font-bold">{bet.matchup}</div>
                          <div className="text-muted-foreground text-xs sm:hidden">{bet.league}</div>
                        </td>
                        <td className="p-2 hidden sm:table-cell">{bet.league}</td>
                        <td className="p-2">
                          <div className="font-bold">{bet.selection}</div>
                          <div className="text-muted-foreground text-xs uppercase">{bet.betType}</div>
                        </td>
                        <td className="text-right p-2 hidden sm:table-cell">{bet.odds > 0 ? `+${bet.odds}` : bet.odds}</td>
                        <td className="text-right p-2 hidden md:table-cell">{bet.confidence}%</td>
                        <td className="text-center p-2">
                          {bet.outcome === 'won' && <span className="text-green-500 font-bold">W</span>}
                          {bet.outcome === 'lost' && <span className="text-red-500 font-bold">L</span>}
                          {bet.outcome === 'push' && <span className="text-yellow-500 font-bold">P</span>}
                          {!bet.outcome && <span className="text-muted-foreground">-</span>}
                        </td>
                        <td className={`text-right p-2 font-bold ${
                          bet.outcome === 'won' ? 'text-green-500' : 
                          bet.outcome === 'lost' ? 'text-red-500' : 
                          ''
                        }`}>
                          {bet.outcome ? `${parseFloat(bet.payout) >= 0 ? '+' : ''}$${bet.payout}` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Parlays Table */}
        <Card className="rounded-none border-2 border-foreground" data-testid="card-parlays">
          <CardHeader>
            <CardTitle className="font-mono font-bold text-sm sm:text-base">═══ PARLAYS ═══</CardTitle>
          </CardHeader>
          <CardContent>
            {bettingLab.parlays.length === 0 ? (
              <div className="p-8 text-center font-mono text-muted-foreground text-xs sm:text-sm">
                NO PARLAYS FOUND
              </div>
            ) : (
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <table className="w-full font-mono text-xs sm:text-sm min-w-[600px]">
                  <thead>
                    <tr className="border-b-2 border-foreground">
                      <th className="text-left p-2">NAME</th>
                      <th className="text-center p-2">LEGS</th>
                      <th className="text-right p-2 hidden sm:table-cell">ODDS</th>
                      <th className="text-center p-2">RESULT</th>
                      <th className="text-right p-2">PAYOUT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bettingLab.parlays.map(parlay => (
                      <tr key={parlay.id} className="border-b border-foreground/30" data-testid={`row-parlay-${parlay.id}`}>
                        <td className="p-2 font-bold">{parlay.name}</td>
                        <td className="text-center p-2">{parlay.legsCount}</td>
                        <td className="text-right p-2 hidden sm:table-cell">{parlay.totalOdds > 0 ? `+${parlay.totalOdds}` : parlay.totalOdds}</td>
                        <td className="text-center p-2">
                          {parlay.outcome === 'won' && <span className="text-green-500 font-bold">W</span>}
                          {parlay.outcome === 'lost' && <span className="text-red-500 font-bold">L</span>}
                          {parlay.outcome === 'push' && <span className="text-yellow-500 font-bold">P</span>}
                          {!parlay.outcome && <span className="text-muted-foreground">-</span>}
                        </td>
                        <td className={`text-right p-2 font-bold ${
                          parlay.outcome === 'won' ? 'text-green-500' : 
                          parlay.outcome === 'lost' ? 'text-red-500' : 
                          ''
                        }`}>
                          {parlay.outcome ? `${parseFloat(parlay.payout) >= 0 ? '+' : ''}$${parlay.payout}` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
