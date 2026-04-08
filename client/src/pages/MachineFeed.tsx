import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { FormattedAnalysis } from "@/lib/formatAnalysis";
import { useTheme } from "@/contexts/ThemeContext";
import { getTeamColor } from "@/lib/teamColors";

interface FeedItem {
  prediction: {
    id: string;
    machinePick: string;
    confidencePct: number;
    fullAnalysis: string | null;
    rationaleBullets: string[];
  };
  match: {
    id: string;
    sport: string;
    league: string;
    startTime: Date;
    status: string;
    homeScore: number | null;
    awayScore: number | null;
  };
  homeTeam: {
    id: string;
    name: string;
  };
  awayTeam: {
    id: string;
    name: string;
  };
  grading: {
    isMachineCorrect: boolean;
    postMortemAnalysis: string | null;
  } | null;
}

export default function MachineFeed() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const { data: feedData, isLoading } = useQuery<FeedItem[]>({
    queryKey: ["/api/predictions/export-feed"],
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-8">
        <div className="max-w-4xl mx-auto">
          <p className="text-muted-foreground font-mono">Loading predictions...</p>
        </div>
      </div>
    );
  }

  if (!feedData || feedData.length === 0) {
    return (
      <div className="min-h-screen bg-background p-8">
        <div className="max-w-4xl mx-auto">
          <p className="text-muted-foreground font-mono">No predictions available yet.</p>
        </div>
      </div>
    );
  }

  // Group predictions by date
  const groupedByDate = feedData.reduce((acc, item) => {
    const dateKey = format(new Date(item.match.startTime), "yyyy-MM-dd");
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(item);
    return acc;
  }, {} as Record<string, FeedItem[]>);

  // Sort dates descending (newest first)
  const sortedDates = Object.keys(groupedByDate).sort((a, b) => b.localeCompare(a));

  const getSportEmoji = (sport: string) => {
    if (sport === "NBA") return "🏀";
    if (sport === "EPL" || sport === "Soccer") return "⚽";
    return "🎯";
  };

  const getPickDisplay = (machinePick: string, homeTeam: string, awayTeam: string) => {
    if (machinePick === "HOME") return homeTeam;
    if (machinePick === "AWAY") return awayTeam;
    return machinePick;
  };

  const extractKeyPoints = (fullAnalysis: string | null, rationaleBullets: string[]) => {
    // If we have fullAnalysis, extract some key sentences
    if (fullAnalysis) {
      const sentences = fullAnalysis.split(/[.!?]+/).filter(s => s.trim().length > 0);
      // Return first 3-4 key sentences that contain stats or names
      const keyPoints = sentences
        .filter(s => 
          s.match(/\d+\.\d+|\d+%|PPG|APG|RPG|averaging|OUT|QUESTIONABLE|won \d+/) 
        )
        .slice(0, 4)
        .map(s => s.trim());
      return keyPoints.length > 0 ? keyPoints : rationaleBullets.slice(0, 4);
    }
    return rationaleBullets.slice(0, 4);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-4xl mx-auto p-8 font-mono">
        <div className="mb-8 pb-4 border-b border-border">
          <h1 className="text-2xl font-bold mb-2">THE MACHINE'S PREDICTIONS</h1>
          <p className="text-sm text-muted-foreground">
            PuntersForecast AI - Reddit Export Feed
          </p>
        </div>

        {sortedDates.map((dateKey) => {
          const items = groupedByDate[dateKey];
          const displayDate = format(new Date(dateKey), "EEEE, MMMM d, yyyy").toUpperCase();

          return (
            <div key={dateKey} className="mb-12">
              <div className="mb-6 pb-2 border-b-2 border-primary">
                <h2 className="text-xl font-bold">
                  === {displayDate} ===
                </h2>
              </div>

              {items.map((item) => {
                const isGraded = item.grading !== null;
                const isCorrect = isGraded && item.grading?.isMachineCorrect === true;
                const pickedTeam = getPickDisplay(
                  item.prediction.machinePick,
                  item.homeTeam.name,
                  item.awayTeam.name
                );
                const homeColor = getTeamColor(item.homeTeam.name, isDark);
                const awayColor = getTeamColor(item.awayTeam.name, isDark);
                const pickedColor = item.prediction.machinePick === 'HOME' ? homeColor : item.prediction.machinePick === 'AWAY' ? awayColor : undefined;
                const keyPoints = extractKeyPoints(
                  item.prediction.fullAnalysis,
                  item.prediction.rationaleBullets
                );

                return (
                  <div key={item.prediction.id} className="mb-8 pb-6 border-b border-border">
                    <div className="mb-3">
                      <div className="text-lg font-bold">
                        {getSportEmoji(item.match.sport)} <span style={{ color: homeColor }}>{item.homeTeam.name}</span> vs <span style={{ color: awayColor }}>{item.awayTeam.name}</span>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {item.match.league} · {format(new Date(item.match.startTime), "h:mm a")}
                      </div>
                    </div>

                    <div className="mb-2">
                      <span className="font-bold">The Machine's Pick: </span>
                      <span className="font-bold" style={{ color: pickedColor }}>
                        {pickedTeam}
                        {isGraded && (
                          <span className={isCorrect ? "text-green-500" : "text-red-500"}>
                            {" "}{isCorrect ? "✓ CORRECT" : "✗ INCORRECT"}
                          </span>
                        )}
                      </span>
                    </div>

                    {isGraded && item.match.homeScore !== null && item.match.awayScore !== null && (
                      <div className="mb-2 text-sm">
                        <span className="font-bold">Final Score: </span>
                        <span style={{ color: homeColor }}>{item.homeTeam.name}</span> {item.match.homeScore} - <span style={{ color: awayColor }}>{item.awayTeam.name}</span> {item.match.awayScore}
                      </div>
                    )}

                    <div className="mb-2">
                      <span className="font-bold">Win %: </span>
                      {item.prediction.confidencePct}%
                    </div>

                    {keyPoints.length > 0 && (
                      <div className="mb-3">
                        <div className="font-bold mb-1">Key Analysis:</div>
                        {keyPoints.map((point, idx) => (
                          <div key={idx} className="text-sm ml-2">
                            • {point}
                          </div>
                        ))}
                      </div>
                    )}

                    {item.prediction.fullAnalysis && (
                      <div className="mb-3">
                        <div className="font-bold mb-1">Full Analysis:</div>
                        <div className="bg-muted p-3 rounded border border-border">
                          <FormattedAnalysis 
                            text={item.prediction.fullAnalysis}
                            className="text-sm leading-relaxed"
                          />
                        </div>
                      </div>
                    )}

                    {isGraded && item.grading?.postMortemAnalysis && (
                      <div>
                        <div className="font-bold mb-1">Post-Mortem Analysis:</div>
                        <div className="bg-muted p-3 rounded border border-border">
                          <FormattedAnalysis 
                            text={item.grading.postMortemAnalysis}
                            className="text-sm leading-relaxed"
                          />
                        </div>
                      </div>
                    )}

                    <div className="mt-4 pt-4 border-t border-border">
                      <div className="text-xs text-muted-foreground">
                        -------------------------------------------
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
