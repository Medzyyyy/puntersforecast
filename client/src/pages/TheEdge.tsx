import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "wouter";
import { Gem, TrendingUp, TrendingDown, Clock, RefreshCw, ChevronRight } from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";
import heroBg from "@assets/images_1776167078160.jpeg";

const GOLD = "#C9A84C";
const GOLD_DIM = "rgba(201, 168, 76, 0.18)";
const GOLD_BORDER = "rgba(201, 168, 76, 0.35)";

interface TradingSignal {
  signal_id: string;
  game: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  league: string;
  pick: "HOME" | "AWAY" | "DRAW";
  pick_name: string;
  model_probability: number;
  edge_pct: number;
  kelly_fraction: number;
  signal_strength: number;
  fair_odds_decimal: number;
  ats_trend: string | null;
  top_prop: {
    player_name: string;
    market: string;
    line: number;
    pick: "OVER" | "UNDER";
    confidence: number;
  } | null;
  key_factors: string[] | null;
  minutes_to_start: number;
  raw_home_prob: number;
  raw_away_prob: number;
}

const LEAGUE_LABELS: Record<string, string> = {
  NBA: "NBA",
  EPL: "EPL",
  NFL: "NFL",
  AFL: "AFL",
  MLB: "MLB",
  NHL: "NHL",
  NRL: "NRL",
};

function timeLabel(commenceTime: string, minutesToStart: number): string {
  if (minutesToStart <= 0) return "LIVE";
  if (minutesToStart < 60) return `${minutesToStart}m`;
  const h = Math.floor(minutesToStart / 60);
  const m = minutesToStart % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function strengthLabel(s: number): string {
  if (s >= 75) return "STRONG";
  if (s >= 55) return "MODERATE";
  return "WEAK";
}

function strengthColor(s: number): string {
  if (s >= 75) return GOLD;
  if (s >= 55) return "#9ca3af";
  return "#6b7280";
}

function SignalCard({ signal }: { signal: TradingSignal }) {
  const isHome = signal.pick === "HOME";
  const isAway = signal.pick === "AWAY";
  const edgePositive = signal.edge_pct >= 0;
  const minToStart = signal.minutes_to_start;
  const isLive = minToStart <= 0;

  return (
    <div
      className="relative flex flex-col gap-0 rounded-md overflow-hidden"
      style={{
        background: "#111111",
        border: `1px solid ${GOLD_BORDER}`,
      }}
      data-testid={`card-signal-${signal.signal_id}`}
    >
      {/* Top bar — league + time */}
      <div
        className="flex items-center justify-between px-4 py-2"
        style={{ borderBottom: `1px solid ${GOLD_BORDER}`, background: "#0d0d0d" }}
      >
        <span
          className="font-mono text-[10px] font-bold tracking-widest"
          style={{ color: GOLD }}
          data-testid={`text-signal-league-${signal.signal_id}`}
        >
          {signal.league}
        </span>
        <span className="font-mono text-[10px] text-zinc-500 flex items-center gap-1.5">
          {isLive ? (
            <span className="text-red-400 font-bold tracking-widest">LIVE</span>
          ) : (
            <>
              <Clock className="h-3 w-3" />
              <span data-testid={`text-signal-time-${signal.signal_id}`}>
                {timeLabel(signal.commence_time, minToStart)} TO START
              </span>
            </>
          )}
        </span>
      </div>

      {/* Teams */}
      <div className="px-4 pt-4 pb-2">
        <div className="font-mono text-[10px] text-zinc-500 tracking-widest mb-1.5">MATCHUP</div>
        <div
          className="font-mono font-bold text-sm text-white leading-tight"
          data-testid={`text-signal-matchup-${signal.signal_id}`}
        >
          {signal.home_team}
          <span className="text-zinc-600 mx-2 font-normal">vs</span>
          {signal.away_team}
        </div>
      </div>

      {/* Gold divider */}
      <div className="mx-4 my-3" style={{ height: "1px", background: `linear-gradient(to right, ${GOLD_BORDER}, transparent)` }} />

      {/* Pick */}
      <div className="px-4 pb-3">
        <div className="font-mono text-[10px] text-zinc-500 tracking-widest mb-2">SIGNAL PICK</div>
        <div className="flex items-center gap-3">
          <span
            className="font-mono text-[10px] font-black tracking-widest px-2 py-1 rounded-sm"
            style={{
              color: GOLD,
              background: GOLD_DIM,
              border: `1px solid ${GOLD_BORDER}`,
            }}
            data-testid={`text-signal-direction-${signal.signal_id}`}
          >
            {signal.pick}
          </span>
          <span
            className="font-mono font-black text-white text-base"
            data-testid={`text-signal-pick-name-${signal.signal_id}`}
          >
            {signal.pick_name}
          </span>
        </div>
      </div>

      {/* Stats row */}
      <div
        className="grid grid-cols-3 mx-4 mb-3 rounded-sm overflow-hidden"
        style={{ border: `1px solid ${GOLD_BORDER}` }}
      >
        <div className="flex flex-col items-center py-2.5 px-2" style={{ borderRight: `1px solid ${GOLD_BORDER}` }}>
          <span
            className="font-mono font-black text-base"
            style={{ color: edgePositive ? GOLD : "#ef4444" }}
            data-testid={`text-signal-edge-${signal.signal_id}`}
          >
            {edgePositive ? "+" : ""}{(signal.edge_pct * 100).toFixed(1)}%
          </span>
          <span className="font-mono text-[9px] text-zinc-600 tracking-widest mt-0.5">EDGE</span>
        </div>
        <div className="flex flex-col items-center py-2.5 px-2" style={{ borderRight: `1px solid ${GOLD_BORDER}` }}>
          <span
            className="font-mono font-black text-base text-white"
            data-testid={`text-signal-kelly-${signal.signal_id}`}
          >
            {(signal.kelly_fraction * 100).toFixed(1)}%
          </span>
          <span className="font-mono text-[9px] text-zinc-600 tracking-widest mt-0.5">KELLY</span>
        </div>
        <div className="flex flex-col items-center py-2.5 px-2">
          <span
            className="font-mono font-black text-base"
            style={{ color: strengthColor(signal.signal_strength) }}
            data-testid={`text-signal-strength-${signal.signal_id}`}
          >
            {Math.round(signal.signal_strength)}
          </span>
          <span className="font-mono text-[9px] text-zinc-600 tracking-widest mt-0.5">STRENGTH</span>
        </div>
      </div>

      {/* Strength bar */}
      <div className="px-4 mb-3">
        <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${Math.min(100, Math.round(signal.signal_strength))}%`,
              background: signal.signal_strength >= 75
                ? `linear-gradient(to right, ${GOLD}, #e8c97a)`
                : signal.signal_strength >= 55
                ? "#6b7280"
                : "#374151",
            }}
            data-testid={`bar-signal-strength-${signal.signal_id}`}
          />
        </div>
        <div className="flex justify-between mt-1">
          <span className="font-mono text-[9px]" style={{ color: strengthColor(signal.signal_strength) }}>
            {strengthLabel(signal.signal_strength)}
          </span>
          <span className="font-mono text-[9px] text-zinc-600">
            {(signal.model_probability * 100).toFixed(1)}% prob · {signal.fair_odds_decimal.toFixed(2)} fair
          </span>
        </div>
      </div>

      {/* ATS trend */}
      {signal.ats_trend && (
        <div
          className="mx-4 mb-3 px-3 py-1.5 rounded-sm flex items-center gap-2"
          style={{ background: "#1a1a1a", border: `1px solid ${GOLD_BORDER}` }}
        >
          <TrendingUp className="h-3 w-3 shrink-0" style={{ color: GOLD }} />
          <span
            className="font-mono text-[10px] text-zinc-400"
            data-testid={`text-signal-ats-${signal.signal_id}`}
          >
            {signal.ats_trend}
          </span>
        </div>
      )}

      {/* Top prop */}
      {signal.top_prop && (
        <div
          className="mx-4 mb-4 px-3 py-2 rounded-sm"
          style={{ background: "#1a1a1a", border: `1px solid ${GOLD_BORDER}` }}
        >
          <div className="font-mono text-[9px] text-zinc-600 tracking-widest mb-1">TOP PROP</div>
          <div className="font-mono text-[11px] text-zinc-300">
            <span className="text-white font-bold">{signal.top_prop.player_name}</span>
            {" — "}
            {signal.top_prop.market} {signal.top_prop.pick} {signal.top_prop.line}
          </div>
        </div>
      )}

      {/* View match link */}
      {signal.signal_id && (
        <Link href={`/match/${signal.signal_id}`}>
          <div
            className="flex items-center justify-end gap-1 px-4 pb-3 cursor-pointer"
            style={{ color: GOLD }}
          >
            <span className="font-mono text-[10px] tracking-widest">VIEW MATCH</span>
            <ChevronRight className="h-3 w-3" />
          </div>
        </Link>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <Gem className="h-12 w-12" style={{ color: GOLD_BORDER }} />
      <div className="text-center">
        <div className="font-mono text-sm text-zinc-500 tracking-widest">NO ACTIVE SIGNALS</div>
        <div className="font-mono text-xs text-zinc-700 mt-1">Check back when the next round of matches approaches</div>
      </div>
    </div>
  );
}

export default function TheEdge() {
  const { isPremium, isAdmin, isModerator } = useAuth();
  const canAccess = isPremium || isAdmin || isModerator;
  const [activeLeague, setActiveLeague] = useState<string>("ALL");

  const { data, isLoading, refetch, dataUpdatedAt } = useQuery<{ signals: TradingSignal[] }>({
    queryKey: ["/api/signals/all"],
    enabled: canAccess,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const signals = data?.signals ?? [];
  const leagues = ["ALL", ...Array.from(new Set(signals.map(s => s.league))).sort()];
  const filtered = activeLeague === "ALL" ? signals : signals.filter(s => s.league === activeLeague);

  const lastUpdated = dataUpdatedAt
    ? formatDistanceToNow(new Date(dataUpdatedAt), { addSuffix: true })
    : null;

  return (
    <div
      className="min-h-screen"
      style={{ background: "#0a0a0a" }}
    >
      {/* Hero banner */}
      <div
        className="relative w-full overflow-hidden"
        style={{ minHeight: "220px" }}
      >
        <img
          src={heroBg}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center"
          style={{ filter: "brightness(0.75)" }}
        />
        {/* Dark wash — bottom-heavy so text below stays legible */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to bottom, rgba(10,10,10,0.35) 0%, rgba(10,10,10,0.65) 60%, rgba(10,10,10,1) 100%)",
          }}
        />
        {/* Hero content */}
        <div className="relative z-10 flex flex-col justify-end h-full px-5 pt-12 pb-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2.5 mb-1.5">
                <Gem className="h-5 w-5" style={{ color: GOLD }} />
                <h1
                  className="font-mono font-black text-3xl tracking-[0.18em] text-white drop-shadow"
                  data-testid="heading-the-edge"
                >
                  THE EDGE
                </h1>
              </div>
              <div className="font-mono text-[10px] tracking-[0.35em]" style={{ color: GOLD }}>
                PREMIUM INTELLIGENCE
                {signals.length > 0 && (
                  <span className="ml-3" style={{ color: "rgba(201,168,76,0.55)" }}>
                    · {signals.length} ACTIVE SIGNAL{signals.length !== 1 ? "S" : ""}
                  </span>
                )}
              </div>
            </div>

            <button
              onClick={() => refetch()}
              className="flex items-center gap-1.5 font-mono text-[10px] tracking-widest mt-1"
              style={{ color: GOLD }}
              data-testid="button-refresh-signals"
            >
              <RefreshCw className="h-3 w-3" />
              {lastUpdated ? `UPDATED ${lastUpdated.toUpperCase()}` : "REFRESH"}
            </button>
          </div>
        </div>
      </div>

      {/* Sticky league filter bar */}
      <div
        className="sticky top-0 z-50 px-5 py-3"
        style={{
          background: "#0a0a0a",
          borderBottom: `1px solid ${GOLD_BORDER}`,
        }}
      >
        {signals.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar flex-wrap">
            {leagues.map(league => (
              <button
                key={league}
                onClick={() => setActiveLeague(league)}
                className="font-mono text-[10px] tracking-widest px-3 py-1.5 rounded-sm shrink-0 transition-colors"
                style={
                  activeLeague === league
                    ? { color: "#0a0a0a", background: GOLD, border: `1px solid ${GOLD}` }
                    : { color: GOLD, background: "transparent", border: `1px solid ${GOLD_BORDER}` }
                }
                data-testid={`filter-league-${league.toLowerCase()}`}
              >
                {league}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2" style={{ color: GOLD }}>
            <Gem className="h-3.5 w-3.5" />
            <span className="font-mono text-[10px] tracking-[0.3em]">THE EDGE · PREMIUM INTELLIGENCE</span>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-5 max-w-2xl mx-auto">
        {isLoading && (
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map(i => (
              <div
                key={i}
                className="h-52 rounded-md animate-pulse"
                style={{ background: "#111111", border: `1px solid ${GOLD_BORDER}` }}
              />
            ))}
          </div>
        )}

        {!isLoading && filtered.length === 0 && <EmptyState />}

        {!isLoading && filtered.length > 0 && (
          <div className="flex flex-col gap-3">
            {filtered.map(signal => (
              <SignalCard key={signal.signal_id} signal={signal} />
            ))}
          </div>
        )}

        {/* Disclaimer */}
        {!isLoading && signals.length > 0 && (
          <p
            className="font-mono text-[9px] text-zinc-700 text-center mt-8 tracking-wide leading-relaxed"
            data-testid="text-disclaimer"
          >
            SIGNALS ARE GENERATED BY STATISTICAL MODELS AND ARE FOR INFORMATIONAL PURPOSES ONLY.
            GAMBLE RESPONSIBLY. NOT FINANCIAL ADVICE.
          </p>
        )}
      </div>
    </div>
  );
}
