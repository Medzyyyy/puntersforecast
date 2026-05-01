import { useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { PremiumTease } from "@/components/PremiumTease";
import { MachineCallsign } from "@/components/MachineCallsign";
import { LeagueModelBadge } from "@/components/LeagueModelBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft, ChevronDown, ChevronUp, Flame, Wind, Activity,
  TrendingUp, AlertTriangle, Users, Zap, History, Target,
  ChevronRight, BarChart2, Shield, RefreshCw, Info, Clock, Lock, Cpu, Check, X
} from "lucide-react";
import { format } from "date-fns";
import { getEdgeThreshold } from "@shared/prop-thresholds";

interface KeyPlayer {
  playerName: string;
  position: string | null;
  rating: number | null;
  status: string;
}

interface EdgePart {
  type: string;
  label: string;
  description: string;
  side: 'home' | 'away' | 'neutral';
}

interface OverviewData {
  match: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    sport: string;
    startTime: string;
    status: string;
    scoreHome: number | null;
    scoreAway: number | null;
    pickChangeAllowedUntil: string | null;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    analyticsWinProb: number | null;
    confidenceV3Pct: number | null;
    rationaleBullets: string[] | null;
    fullAnalysis: string | null;
    projectedHomeScore: number | null;
    projectedAwayScore: number | null;
    historicalSampleSize: number | null;
    factorWeights?: { elo: number; teamStats: number; injuries: number; h2hRestHome: number; isLive: boolean };
  } | null;
  comparison: {
    home: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
      ppg: number | null;
      oppPpg: number | null;
      homeWins: number;
      homeLosses: number;
      awayWins: number;
      awayLosses: number;
      streak: { type: 'W' | 'L' | 'D' | 'T'; count: number } | null;
      machineAccuracy: { correct: number; total: number; pct: number } | null;
      patternAvgHome: number | null;
      patternAvgAway: number | null;
      patternConfidence: number | null;
      patternError: number | null;
    };
    away: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
      ppg: number | null;
      oppPpg: number | null;
      homeWins: number;
      homeLosses: number;
      awayWins: number;
      awayLosses: number;
      streak: { type: 'W' | 'L' | 'D' | 'T'; count: number } | null;
      machineAccuracy: { correct: number; total: number; pct: number } | null;
      patternAvgHome: number | null;
      patternAvgAway: number | null;
      patternConfidence: number | null;
      patternError: number | null;
    };
    eloDelta: number;
    eloMin: number | null;
    eloMax: number | null;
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
    home: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW'; returnDate?: string }>;
    away: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW'; returnDate?: string }>;
  };
  community: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  } | null;
  userPick: { choice: string } | null;
  edge: string;
  edgeParts?: EdgePart[];
  keyPlayers?: { home: KeyPlayer[]; away: KeyPlayer[] };
  mlbEnrichment: {
    probablePitchers: {
      home: { id: string; name: string; stats: { era: number | null; whip: number | null; wins: number | null; losses: number | null; strikeouts: number | null; inningsPitched: number | null } | null } | null;
      away: { id: string; name: string; stats: { era: number | null; whip: number | null; wins: number | null; losses: number | null; strikeouts: number | null; inningsPitched: number | null } | null } | null;
    } | null;
    teamStats: {
      home: { wins: number; losses: number; homeWins: number; homeLosses: number; roadWins: number; roadLosses: number; avgRunsFor: number; avgRunsAgainst: number; winPercent: number } | null;
      away: { wins: number; losses: number; homeWins: number; homeLosses: number; roadWins: number; roadLosses: number; avgRunsFor: number; avgRunsAgainst: number; winPercent: number } | null;
    };
    savant: {
      home: { teamName: string; pitcherXEra: number; pitcherXwOba: number; batterXwOba: number; barrelPct: number; pitcherSampleSize: number; batterSampleSize: number } | null;
      away: { teamName: string; pitcherXEra: number; pitcherXwOba: number; batterXwOba: number; barrelPct: number; pitcherSampleSize: number; batterSampleSize: number } | null;
    };
  } | null;
  aflEnrichment: {
    homeStanding: { rank: number; wins: number; losses: number; draws: number; played: number; pts: number; percentage: number; goalsFor: number; goalsAgainst: number } | null;
    awayStanding: { rank: number; wins: number; losses: number; draws: number; played: number; pts: number; percentage: number; goalsFor: number; goalsAgainst: number } | null;
    round: number | null;
    roundName: string | null;
    venue: string | null;
    consensusHomeConfidence: number | null;
    consensusTipTeam: string | null;
    predictedHomeMargin: number | null;
    tips: Array<{ source: string; tip: string; confidence: number; margin: number | null }>;
    h2h: { homeWins: number; awayWins: number; draws: number; homeAvgScore: number; awayAvgScore: number; gamesConsidered: number } | null;
  } | null;
  nbaEnrichment: {
    homeStanding: { conference: 'East' | 'West'; conferenceRank: number; wins: number; losses: number; winPct: number; gamesBehind: number; ppg: number; oppPpg: number; differential: number; streak: string; last10: string; homeRecord: string; awayRecord: string } | null;
    awayStanding: { conference: 'East' | 'West'; conferenceRank: number; wins: number; losses: number; winPct: number; gamesBehind: number; ppg: number; oppPpg: number; differential: number; streak: string; last10: string; homeRecord: string; awayRecord: string } | null;
    h2h: {
      homeWins: number;
      awayWins: number;
      totalMeetings: number;
      homeAvgScore: number | null;
      awayAvgScore: number | null;
      lastMeeting: { date: string; homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; season: number } | null;
    } | null;
    homeRecentForm: Array<{ date: string; opponent: string; venue: 'home' | 'away'; teamScore: number; oppScore: number; result: 'W' | 'L' }>;
    awayRecentForm: Array<{ date: string; opponent: string; venue: 'home' | 'away'; teamScore: number; oppScore: number; result: 'W' | 'L' }>;
  } | null;
  propTip: {
    playerName: string;
    market: string;
    line: number;
    pick: string;
    odds: number;
    confidence: number;
    rawConfidence: number | null;
    calibrationScope: 'league' | 'raw' | null;
    rationale: string;
    playerRecentAvg: number | null;
    predictedValue: number | null; // model's raw projection — used to evaluate user-entered book lines
    result: string | null;
    actualValue: number | null;
  } | null;
}

interface MatchSignal {
  pick: 'HOME' | 'AWAY' | 'DRAW';
  pick_name: string;
  edge_pct: number;
  kelly_fraction: number;
  signal_strength: number;
  ats_trend: string | null;
  model_probability: number;
  fair_odds_decimal: number;
  raw_home_prob: number;
  raw_away_prob: number;
  home_moneyline: number | null;
  away_moneyline: number | null;
  odds_at: number | null;
}

interface SpreadPredictionData {
  id: string;
  matchId: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictedSpread: number;
  predictedTotal: number;
  spreadConfidence: number | null;
  totalConfidence: number | null;
  marketTotalLine: number | null;
  marketSpreadLine: number | null;
  aiTotalPick: string | null;
  spreadResult: string | null;
  totalResult: string | null;
}

interface PropSignal {
  playerName: string;
  teamSide: 'home' | 'away';
  statType: string;
  patternType: string;
  seasonAvg: number;
  contextAvg: number;
  pctChange: number;
  sampleSize: number;
  patternLabel: string;
  tonightNote: string;
  direction: 'helps_home' | 'helps_away';
  recencyScore: number;
}

interface PlayerPropsData {
  league: string;
  hasData: boolean;
  message?: string;
  activeSignals: PropSignal[];
  homePatterns: PropSignal[];
  awayPatterns: PropSignal[];
}

// ── SplitBar ─────────────────────────────────────────────────────────────────

function SplitBar({ homeValue, awayValue, homeLabel, awayLabel, independent = false }: {
  homeValue: number;
  awayValue: number;
  homeLabel: string;
  awayLabel: string;
  independent?: boolean;
}) {
  let homePct: number;
  let awayPct: number;

  if (independent) {
    homePct = Math.min(Math.max(Math.round(homeValue), 0), 100);
    awayPct = Math.min(Math.max(Math.round(awayValue), 0), 100);
  } else {
    const total = homeValue + awayValue;
    if (total === 0) return null;
    homePct = Math.round((homeValue / total) * 100);
    awayPct = 100 - homePct;
  }

  return (
    <div className="w-full">
      <div className="w-1/2 mx-auto h-3 flex">
        <div className="relative w-1/2 h-full overflow-hidden">
          <div
            className="absolute inset-y-0 right-0 h-full bg-team-away transition-all"
            style={{ width: `${awayPct}%` }}
            data-testid="split-bar-away"
          />
        </div>
        <div className="w-px h-full flex-shrink-0 bg-border z-10" />
        <div className="relative w-1/2 h-full overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 h-full bg-team-home transition-all"
            style={{ width: `${homePct}%` }}
            data-testid="split-bar-home"
          />
        </div>
      </div>
      {(homeLabel || awayLabel) && (
        <div className="w-1/2 mx-auto flex justify-between mt-1">
          <span className="font-mono text-[10px] text-muted-foreground">{awayLabel}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{homeLabel}</span>
        </div>
      )}
    </div>
  );
}

// ── FormDot ───────────────────────────────────────────────────────────────────

function FormDot({ result }: { result: string }) {
  const color =
    result === 'W' ? 'bg-green-500' :
    result === 'L' ? 'bg-red-500' :
    'bg-muted-foreground/30';
  return (
    <div
      className={`w-5 h-5 flex items-center justify-center ${color}`}
      data-testid={`form-dot-${result.toLowerCase()}`}
    >
      <span className={`font-mono text-[10px] font-black ${result === 'D' ? 'text-muted-foreground' : 'text-white'}`}>
        {result}
      </span>
    </div>
  );
}

// ── StatusBadge ───────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  if (status === 'LIVE' || status === 'IN_PROGRESS') {
    return (
      <div className="flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
        <span className="font-mono text-xs font-black tracking-widest text-red-500">LIVE</span>
      </div>
    );
  }
  if (status === 'FINAL' || status === 'COMPLETED') {
    return <span className="font-mono text-[10px] tracking-widest text-muted-foreground">FINAL</span>;
  }
  return <span className="font-mono text-[10px] tracking-widest text-muted-foreground">UPCOMING</span>;
}

// ── EdgeIcon ──────────────────────────────────────────────────────────────────

function EdgeIcon({ type }: { type: string }) {
  const cls = "w-3 h-3 shrink-0";
  if (type === 'elo') return <TrendingUp className={cls} />;
  if (type === 'form') return <Flame className={cls} />;
  if (type === 'absence') return <AlertTriangle className={cls} />;
  if (type === 'h2h') return <History className={cls} />;
  return <Zap className={cls} />;
}

// ── StructuredAnalysis ─────────────────────────────────────────────────────────

interface AnalysisSection {
  type: 'verdict' | 'metrics' | 'injuries' | 'edge' | 'score' | 'xfactor' | 'misc';
  lines: string[];
}

function parseFullAnalysis(text: string): AnalysisSection[] {
  const sections: AnalysisSection[] = [];
  let cur: AnalysisSection | null = null;

  const flush = () => {
    if (cur && cur.lines.length > 0) sections.push(cur);
    cur = null;
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;

    // Section headers are anchored at start of line (or marked with their leading emoji),
    // tolerating common LLM markdown/list prefixes like "### ", "- ", or "**". This prevents
    // continuation paragraphs from being misclassified — e.g. an Edge sentence that mentions
    // "injury-depleted roster" must NOT flip the parser into an injuries section.
    const stripped = line.replace(/^[#>*\-\s_]+/, '').replace(/\*\*/g, '').trim();
    if (/^VERDICT:?\s*/i.test(stripped)) {
      flush();
      cur = { type: 'verdict', lines: [] };
      const content = stripped.replace(/^VERDICT:?\s*/i, '').trim();
      if (content) cur.lines.push(content);
    } else if (stripped.startsWith('📊') || /^key\s*metrics\b/i.test(stripped)) {
      flush();
      cur = { type: 'metrics', lines: [] };
    } else if (stripped.startsWith('🩼') || /^injur(y|ies)\b/i.test(stripped)) {
      flush();
      cur = { type: 'injuries', lines: [] };
    } else if (stripped.startsWith('🔑') || /^the\s*edge\b/i.test(stripped)) {
      flush();
      cur = { type: 'edge', lines: [] };
    } else if (/^projected\s*score:?\s*/i.test(stripped)) {
      flush();
      const content = stripped.replace(/^projected\s*score:?\s*/i, '').trim();
      sections.push({ type: 'score', lines: [content] });
    } else if (stripped.startsWith('⚡') || /^x.factor\b/i.test(stripped)) {
      flush();
      cur = { type: 'xfactor', lines: [] };
      const content = stripped.replace(/^[⚡]?\s*x.factor[:\s]*/i, '').trim();
      if (content) cur.lines.push(content);
    } else {
      if (!cur) cur = { type: 'misc', lines: [] };
      cur.lines.push(line);
    }
  }
  flush();

  return sections;
}

function colorizeTeamMentions(text: string, homeTeam?: string, awayTeam?: string): React.ReactNode[] {
  if (!homeTeam && !awayTeam) return [text];
  const terms: Array<{ term: string; cls: string }> = [];
  const addTerms = (name: string, cls: string) => {
    terms.push({ term: name, cls });
    const last = name.split(' ').pop();
    if (last && last !== name) terms.push({ term: last, cls });
  };
  if (awayTeam) addTerms(awayTeam, 'text-team-away font-bold');
  if (homeTeam) addTerms(homeTeam, 'text-team-home font-bold');
  terms.sort((a, b) => b.term.length - a.term.length);
  const escaped = terms.map(t => t.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  return parts.map((part, i) => {
    const match = terms.find(t => t.term.toLowerCase() === part.toLowerCase());
    return match ? <span key={i} className={match.cls}>{part}</span> : part;
  });
}

function StructuredAnalysis({ text, testId, homeTeam, awayTeam, homeScore, awayScore, canSeePremium, hideAiProse }: { text: string; testId?: string; homeTeam?: string; awayTeam?: string; homeScore?: number; awayScore?: number; canSeePremium?: boolean; hideAiProse?: boolean }) {
  const sections = parseFullAnalysis(text);

  if (sections.length === 0) {
    if (hideAiProse) return null;
    return (
      <div className="divide-y divide-border">
        {text.split('\n').filter(l => l.trim()).map((line, i) => (
          <div key={i} className="px-4 py-3">
            <p className="font-mono text-xs leading-relaxed text-muted-foreground" data-testid={i === 0 ? testId : undefined}>{line}</p>
          </div>
        ))}
      </div>
    );
  }

  let testIdPlaced = false;

  return (
    <div className="divide-y divide-border">
      {sections.map((section, si) => {
        if (section.lines.length === 0) return null;

        // VERDICT section intentionally hidden — the EDGE section below
        // covers the same conclusion with significantly more detail.
        if (section.type === 'verdict') {
          return null;
        }

        if (section.type === 'metrics') {
          if (!canSeePremium) return null;
          const items = section.lines.filter(l => /^[-•]/.test(l));
          if (items.length === 0) return null;
          testIdPlaced = true;
          return (
            <div key={si}>
              <div className="px-4 py-2 bg-muted/20 border-b border-border flex items-center gap-2">
                <BarChart2 className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">KEY METRICS</span>
              </div>
              <div className="divide-y divide-border">
                {items.map((item, i) => (
                  <div key={i} className="px-4 py-3 flex items-start gap-3">
                    <span className="font-mono text-[9px] font-black text-muted-foreground/40 shrink-0 w-5 tabular-nums text-right pt-0.5">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-mono text-xs leading-relaxed">
                      {colorizeTeamMentions(item.replace(/^[-•]\s*/, ''), homeTeam, awayTeam)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        // INJURY section intentionally hidden here — the dedicated INJURY REPORT
        // card further down the page renders the same data with richer per-team
        // formatting, tier badges, and proper home/away separation.
        if (section.type === 'injuries') {
          return null;
        }

        // EDGE section intentionally hidden here — the dedicated THE MACHINE'S EDGE
        // block above (in the Verdict card) already prepends this prose as the
        // "MACHINE READ" entry, so re-rendering it again as a separate section
        // produces a visible duplicate further down the page.
        if (section.type === 'edge') {
          return null;
        }

        if (section.type === 'score') {
          if (!canSeePremium) return null;
          testIdPlaced = true;
          // Prefer DB-backed scores over AI-generated text (AI text may have wrong values)
          // Round to nearest integer — projected scores are always whole numbers in all supported sports.
          // If rounding collapses two different raw values to the same integer, preserve the winner
          // by flooring the losing side (e.g. home=2.5, away=3.0 → display 2 vs 3, not 3 vs 3).
          let scoreDisplay: string;
          if (homeScore != null && awayScore != null && homeTeam && awayTeam) {
            let displayHome = Math.round(homeScore);
            let displayAway = Math.round(awayScore);
            if (displayHome === displayAway && homeScore !== awayScore) {
              if (homeScore > awayScore) displayAway = displayHome - 1;
              else displayHome = displayAway - 1;
            }
            scoreDisplay = `${homeTeam} ${displayHome} — ${awayTeam} ${displayAway}`;
          } else {
            scoreDisplay = section.lines.join(' ');
          }
          return (
            <div key={si} className="px-4 py-4 flex items-center gap-4">
              <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold shrink-0">PROJECTED SCORE</span>
              <span className="font-mono text-2xl font-black text-foreground">{scoreDisplay}</span>
            </div>
          );
        }

        if (section.type === 'xfactor') {
          if (!canSeePremium) return null;
          if (hideAiProse) return null;
          testIdPlaced = true;
          return (
            <div key={si} className="bg-muted/30">
              <div className="px-4 py-3 border-b border-border flex items-center gap-2">
                <Zap className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">THE MACHINE'S X-FACTOR</span>
              </div>
              <div className="px-4 py-4">
                <p className="font-mono text-xs leading-relaxed">{section.lines.join(' ')}</p>
              </div>
            </div>
          );
        }

        if (hideAiProse) return null;
        testIdPlaced = true;
        return (
          <div key={si} className="px-4 py-3">
            {section.lines.map((line, i) => (
              <p key={i} className="font-mono text-xs leading-relaxed text-muted-foreground">{line}</p>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── PlayerChip ────────────────────────────────────────────────────────────────

function PlayerChip({ player, side }: { player: KeyPlayer; side: 'home' | 'away' }) {
  const isOut = player.status === 'OUT';
  const isDoubtful = player.status === 'DOUBTFUL';
  const isQuestionable = player.status === 'QUESTIONABLE';
  const nameColor = side === 'home' ? 'text-team-home' : 'text-team-away';
  return (
    <div className={`border border-border p-2 space-y-1 ${isOut ? 'opacity-60' : ''}`}>
      <div className="flex items-start justify-between gap-1 flex-wrap">
        <span className={`font-mono text-xs font-black leading-tight ${nameColor}`}>{player.playerName}</span>
        {isOut && <span className="font-mono text-[9px] font-bold text-red-500 border border-red-500/60 px-1">OUT</span>}
        {isDoubtful && <span className="font-mono text-[9px] font-bold text-team-home border border-team-home/60 px-1">DOUBT</span>}
        {isQuestionable && <span className="font-mono text-[9px] text-muted-foreground border border-border px-1">?</span>}
      </div>
      <div className="flex items-center gap-2">
        {player.position && <span className="font-mono text-[9px] text-muted-foreground">{player.position}</span>}
        {player.rating !== null && (
          <div className="flex items-center gap-0.5">
            <div className="flex gap-px">
              {Array.from({ length: 10 }).map((_, i) => (
                <div
                  key={i}
                  className={`w-1.5 h-1.5 ${i < Math.round(player.rating!) ? (side === 'home' ? 'bg-team-home' : 'bg-team-away') : 'bg-muted'}`}
                />
              ))}
            </div>
            <span className="font-mono text-[9px] text-muted-foreground ml-1">{player.rating?.toFixed(1)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Divider ───────────────────────────────────────────────────────────────────

function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="h-px flex-1 bg-border" />
      <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground/50 shrink-0">{label}</span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

// ── computeKeyFactors ─────────────────────────────────────────────────────────

interface KeyFactor {
  label: string;
  detail: string;
  side: 'home' | 'away' | 'neutral';
}

function computeKeyFactors(data: OverviewData): KeyFactor[] {
  const factors: KeyFactor[] = [];
  const { match, comparison, headToHead, injuries, keyPlayers, mlbEnrichment, aflEnrichment } = data;
  const { home, away } = comparison;

  const last = (name: string) => name.split(' ').pop()!;
  const sh = last(match.homeTeam);
  const sa = last(match.awayTeam);
  const sign = (n: number) => n >= 0 ? `+${n}` : `${n}`;
  const pct = (n: number) => `${n.toFixed(0)}%`;

  // 1 — ELO rating
  if (comparison.home.eloRating && comparison.away.eloRating) {
    const delta = comparison.home.eloRating - comparison.away.eloRating;
    const absDelta = Math.abs(delta);
    const side: KeyFactor['side'] = absDelta >= 50 ? (delta > 0 ? 'home' : 'away') : 'neutral';
    factors.push({
      label: 'ELO',
      detail: `${sh} ${comparison.home.eloRating} · ${sa} ${comparison.away.eloRating}  (${sign(delta)} home)`,
      side,
    });
  }

  // 2 — Season record
  if (home.wins + home.losses > 0 || away.wins + away.losses > 0) {
    const hw = home.winPct != null ? ` ${pct(home.winPct * 100)}` : '';
    const aw = away.winPct != null ? ` ${pct(away.winPct * 100)}` : '';
    const side: KeyFactor['side'] = (home.winPct ?? 0) * 100 > (away.winPct ?? 0) * 100 + 10 ? 'home'
      : (away.winPct ?? 0) * 100 > (home.winPct ?? 0) * 100 + 10 ? 'away' : 'neutral';
    factors.push({
      label: 'SEASON',
      detail: `${sh} ${home.wins}-${home.losses}${hw} · ${sa} ${away.wins}-${away.losses}${aw}`,
      side,
    });
  }

  // 3 — Recent form
  if (home.recentForm.length >= 3 && away.recentForm.length >= 3) {
    const hW = home.recentForm.filter(f => f === 'W').length;
    const aW = away.recentForm.filter(f => f === 'W').length;
    const n = Math.min(home.recentForm.length, away.recentForm.length, 5);
    const side: KeyFactor['side'] = hW > aW + 1 ? 'home' : aW > hW + 1 ? 'away' : 'neutral';
    factors.push({
      label: `FORM L${n}`,
      detail: `${sh} ${hW}-${n - hW} · ${sa} ${aW}-${n - aW}`,
      side,
    });
  }

  // 4 — H2H
  if (headToHead) {
    const total = headToHead.homeWins + headToHead.awayWins + headToHead.draws;
    if (total >= 3) {
      const drawNote = headToHead.draws > 0 ? ` · ${headToHead.draws}D` : '';
      const side: KeyFactor['side'] = headToHead.homeWins / total >= 0.6 ? 'home'
        : headToHead.awayWins / total >= 0.6 ? 'away' : 'neutral';
      factors.push({
        label: `H2H L${total}`,
        detail: `${sh} ${headToHead.homeWins}W · ${sa} ${headToHead.awayWins}W${drawNote}`,
        side,
      });
    }
  }

  // 5 — Current streak (only if >= 3)
  const streakTeam = (home.streak?.count ?? 0) >= 3 ? { t: sh, s: home.streak!, side: 'home' as const }
    : (away.streak?.count ?? 0) >= 3 ? { t: sa, s: away.streak!, side: 'away' as const }
    : null;
  if (streakTeam) {
    const typeLabel = streakTeam.s.type === 'W' ? 'win' : streakTeam.s.type === 'L' ? 'loss' : 'draw';
    factors.push({
      label: 'STREAK',
      detail: `${streakTeam.t}  ${streakTeam.s.count}-game ${typeLabel} run`,
      side: streakTeam.s.type === 'W' ? streakTeam.side : (streakTeam.side === 'home' ? 'away' : 'home'),
    });
  }

  // 6 — Scoring differential (PPG)
  if (home.ppg != null && away.ppg != null && home.oppPpg != null && away.oppPpg != null) {
    const hNet = home.ppg - home.oppPpg;
    const aNet = away.ppg - away.oppPpg;
    const side: KeyFactor['side'] = hNet > aNet + 2 ? 'home' : aNet > hNet + 2 ? 'away' : 'neutral';
    factors.push({
      label: 'PPG / NET',
      detail: `${sh} ${home.ppg.toFixed(1)} (${sign(Math.round(hNet * 10) / 10)}) · ${sa} ${away.ppg.toFixed(1)} (${sign(Math.round(aNet * 10) / 10)})`,
      side,
    });
  }

  // 7 — Home court / venue strength (only if notable >= 65%)
  if (home.homeWins + home.homeLosses >= 5) {
    const homePct = home.homeWins / (home.homeWins + home.homeLosses);
    if (homePct >= 0.65) {
      factors.push({
        label: 'HOME RECORD',
        detail: `${sh} ${home.homeWins}-${home.homeLosses} at home (${pct(homePct * 100)})`,
        side: 'home',
      });
    }
  }

  // 8 — Key absences from player_impact
  const homeOut = (keyPlayers?.home ?? []).filter(p => p.status === 'OUT' || p.status === 'DOUBTFUL');
  const awayOut = (keyPlayers?.away ?? []).filter(p => p.status === 'OUT' || p.status === 'DOUBTFUL');
  for (const p of homeOut.slice(0, 2)) {
    const pos = p.position ? ` ${p.position}` : '';
    const rat = p.rating != null ? ` ★${p.rating.toFixed(1)}` : '';
    factors.push({ label: 'ABSENCE', detail: `${p.playerName}${pos}${rat} — ${p.status} (${sh})`, side: 'away' });
  }
  for (const p of awayOut.slice(0, 2)) {
    const pos = p.position ? ` ${p.position}` : '';
    const rat = p.rating != null ? ` ★${p.rating.toFixed(1)}` : '';
    factors.push({ label: 'ABSENCE', detail: `${p.playerName}${pos}${rat} — ${p.status} (${sa})`, side: 'home' });
  }

  // 9 — League injuries (HIGH tier only, no duplication with player_impact)
  const piNames = new Set([
    ...(keyPlayers?.home ?? []).map(p => p.playerName.toLowerCase()),
    ...(keyPlayers?.away ?? []).map(p => p.playerName.toLowerCase()),
  ]);
  const highInjuries = [
    ...injuries.home.filter(i => i.tier === 'HIGH' && !piNames.has(i.playerName.toLowerCase())),
    ...injuries.away.filter(i => i.tier === 'HIGH' && !piNames.has(i.playerName.toLowerCase())),
  ].slice(0, 2);
  for (const inj of highInjuries) {
    const teamShort = last(inj.teamName);
    const isHome = injuries.home.includes(inj);
    factors.push({ label: 'INJURY', detail: `${inj.playerName} — ${inj.status} (${teamShort})`, side: isHome ? 'away' : 'home' });
  }

  // 10 — Machine pick accuracy (if >= 5 tracked picks)
  const hAcc = home.machineAccuracy;
  const aAcc = away.machineAccuracy;
  if (hAcc && hAcc.total >= 5 && (!aAcc || hAcc.total >= aAcc.total)) {
    factors.push({
      label: 'MACHINE',
      detail: `${hAcc.correct}/${hAcc.total} backing ${sh} (${hAcc.pct}%)`,
      side: hAcc.pct >= 55 ? 'home' : 'neutral',
    });
  } else if (aAcc && aAcc.total >= 5) {
    factors.push({
      label: 'MACHINE',
      detail: `${aAcc.correct}/${aAcc.total} backing ${sa} (${aAcc.pct}%)`,
      side: aAcc.pct >= 55 ? 'away' : 'neutral',
    });
  }

  // 11 — MLB: starting pitchers + win percentage
  if (mlbEnrichment?.probablePitchers) {
    const hp = mlbEnrichment.probablePitchers.home;
    const ap = mlbEnrichment.probablePitchers.away;
    if (hp) {
      const era = hp.stats?.era != null ? `  ERA ${hp.stats.era.toFixed(2)}  WHIP ${hp.stats.whip?.toFixed(2) ?? '—'}` : '';
      factors.push({ label: 'HOME SP', detail: `${hp.name}${era}`, side: 'neutral' });
    }
    if (ap) {
      const era = ap.stats?.era != null ? `  ERA ${ap.stats.era.toFixed(2)}  WHIP ${ap.stats.whip?.toFixed(2) ?? '—'}` : '';
      factors.push({ label: 'AWAY SP', detail: `${ap.name}${era}`, side: 'neutral' });
    }
  }
  if (mlbEnrichment?.teamStats.home?.winPercent != null && mlbEnrichment?.teamStats.away?.winPercent != null) {
    const hWp = mlbEnrichment.teamStats.home.winPercent;
    const aWp = mlbEnrichment.teamStats.away.winPercent;
    const side: KeyFactor['side'] = hWp > aWp + 0.03 ? 'home' : aWp > hWp + 0.03 ? 'away' : 'neutral';
    const hRec = `${mlbEnrichment.teamStats.home.wins}-${mlbEnrichment.teamStats.home.losses}`;
    const aRec = `${mlbEnrichment.teamStats.away.wins}-${mlbEnrichment.teamStats.away.losses}`;
    factors.push({
      label: 'RECORD',
      detail: `${sh} ${hRec} (${(hWp * 100).toFixed(0)}%) · ${sa} ${aRec} (${(aWp * 100).toFixed(0)}%)`,
      side,
    });
  }

  // 12 — AFL: ladder position + percentage
  if (aflEnrichment?.homeStanding || aflEnrichment?.awayStanding) {
    const hs = aflEnrichment.homeStanding;
    const as_ = aflEnrichment.awayStanding;
    if (hs && as_) {
      const side: KeyFactor['side'] = hs.rank < as_.rank ? 'home' : as_.rank < hs.rank ? 'away' : 'neutral';
      factors.push({
        label: 'AFL LADDER',
        detail: `${sh} #${hs.rank} (${hs.percentage.toFixed(0)}% pct) · ${sa} #${as_.rank} (${as_.percentage.toFixed(0)}% pct)`,
        side,
      });
    }
  }

  return factors;
}

// ── Synthesis headline (rule-based, no LLM) ───────────────────────────────────

interface Synthesis {
  tone: 'consensus' | 'tension' | 'contrarian' | 'coinflip' | 'thin';
  headline: string;
}

function buildSynthesis(factors: KeyFactor[], data: OverviewData): Synthesis | null {
  const pred = data.prediction;
  if (!pred || factors.length < 3) return null;

  const last = (name: string) => name.split(' ').pop()!;
  const sh = last(data.match.homeTeam);
  const sa = last(data.match.awayTeam);

  const machinePick = pred.machinePick;
  const isHomePick = machinePick === data.match.homeTeam || machinePick === 'HOME';
  const isAwayPick = machinePick === data.match.awayTeam || machinePick === 'AWAY';
  const pickSide: 'home' | 'away' | null = isHomePick ? 'home' : isAwayPick ? 'away' : null;
  const pickLabel = pickSide === 'home' ? sh : pickSide === 'away' ? sa : null;
  const oppLabel = pickSide === 'home' ? sa : pickSide === 'away' ? sh : null;

  const home = factors.filter(f => f.side === 'home').length;
  const away = factors.filter(f => f.side === 'away').length;
  const directional = home + away;
  const conf = pred.confidencePct ?? 50;

  if (!pickSide || !pickLabel) {
    return { tone: 'thin', headline: 'Limited model signal — confidence is low and factors are sparse.' };
  }

  const pickFactors = pickSide === 'home' ? home : away;
  const oppFactors = pickSide === 'home' ? away : home;

  // Pull the strongest single signal for color
  const eloFactor = factors.find(f => f.label === 'ELO');
  const seasonFactor = factors.find(f => f.label === 'SEASON');
  const accFactor = factors.find(f => f.label === 'MACHINE');
  const h2hFactor = factors.find(f => f.label.startsWith('H2H'));
  const formFactor = factors.find(f => f.label.startsWith('FORM'));

  const supports: string[] = [];
  if (eloFactor && eloFactor.side === pickSide) supports.push('better rating');
  if (seasonFactor && seasonFactor.side === pickSide) supports.push('better record');
  if (formFactor && formFactor.side === pickSide) supports.push('hotter recent form');
  if (h2hFactor && h2hFactor.side === pickSide) supports.push('owns the head-to-head');
  if (accFactor && accFactor.side === pickSide) supports.push('strong machine track record');

  const pushBack: string[] = [];
  if (eloFactor && eloFactor.side !== 'neutral' && eloFactor.side !== pickSide) pushBack.push('rating');
  if (seasonFactor && seasonFactor.side !== 'neutral' && seasonFactor.side !== pickSide) pushBack.push('record');
  if (formFactor && formFactor.side !== 'neutral' && formFactor.side !== pickSide) pushBack.push('recent form');
  if (h2hFactor && h2hFactor.side !== 'neutral' && h2hFactor.side !== pickSide) pushBack.push('head-to-head');

  // 1 — Coin flip: low confidence or near-even split
  if (conf < 54 || (Math.abs(home - away) <= 1 && directional >= 4 && pickFactors <= oppFactors + 1)) {
    return {
      tone: 'coinflip',
      headline: `Near coin-flip — model leans ${pickLabel} at ${conf.toFixed(0)}% but the factors don't separate cleanly. Treat with caution.`,
    };
  }

  // 2 — Strong consensus: pick has 3+ supporting signals and dominates
  if (pickFactors >= 3 && pickFactors >= oppFactors * 2 && supports.length >= 2) {
    const supportText = supports.slice(0, 3).join(', ');
    const noteOpp = oppFactors === 0
      ? `Nothing meaningful pushes back.`
      : `Only ${oppLabel} ${pushBack[0] ?? 'one signal'} pushes back.`;
    return {
      tone: 'consensus',
      headline: `The data agrees on ${pickLabel} — ${supportText}. ${noteOpp}`,
    };
  }

  // 3 — Contrarian: pick has FEWER directional signals
  if (oppFactors > pickFactors && pushBack.length >= 2) {
    const pushText = pushBack.slice(0, 2).join(' and ');
    return {
      tone: 'contrarian',
      headline: `Contrarian read — ${oppLabel} owns the ${pushText}, but the model still backs ${pickLabel} at ${conf.toFixed(0)}%. The edge is in signals not on this list.`,
    };
  }

  // 4 — Tension: meaningful split with a lean
  if (pickFactors >= 1 && oppFactors >= 1 && supports.length >= 1) {
    const supportText = supports[0];
    const pushText = pushBack[0] ?? 'a different angle';
    return {
      tone: 'tension',
      headline: `Mixed picture — ${pickLabel} has the ${supportText}, ${oppLabel} has the ${pushText}. Model gives ${pickLabel} the edge at ${conf.toFixed(0)}%.`,
    };
  }

  // 5 — Default lean
  if (supports.length >= 1) {
    return {
      tone: 'consensus',
      headline: `Model leans ${pickLabel} — ${supports[0]}, no significant pushback in the data.`,
    };
  }

  return {
    tone: 'thin',
    headline: `Model leans ${pickLabel} at ${conf.toFixed(0)}% — confidence comes from signals beyond the surface stats.`,
  };
}

// ── Confidence attribution (per-feature weight + direction) ───────────────────

interface AttributionRow {
  label: string;
  weight: number; // 0-100
  side: 'home' | 'away' | 'neutral';
  note: string;
}

function buildAttribution(factors: KeyFactor[], data: OverviewData): AttributionRow[] | null {
  const pred = data.prediction;
  const fw = pred?.factorWeights;
  if (!pred || !fw) return null;

  const last = (name: string) => name.split(' ').pop()!;
  const sh = last(data.match.homeTeam);
  const sa = last(data.match.awayTeam);
  const sign = (n: number) => n >= 0 ? `+${n}` : `${n}`;

  const rows: AttributionRow[] = [];

  // ELO weight
  const elo = factors.find(f => f.label === 'ELO');
  const eloDelta = (data.comparison.home.eloRating ?? 0) - (data.comparison.away.eloRating ?? 0);
  rows.push({
    label: 'ELO',
    weight: fw.elo,
    side: elo?.side ?? 'neutral',
    note: data.comparison.home.eloRating && data.comparison.away.eloRating
      ? `${eloDelta > 0 ? sh : sa} ${sign(Math.abs(eloDelta))}`
      : 'no rating',
  });

  // Team stats weight (PPG/NET or season record as proxy)
  const ppgFactor = factors.find(f => f.label === 'PPG / NET');
  const seasonFactor = factors.find(f => f.label === 'SEASON');
  const teamStatsRef = ppgFactor ?? seasonFactor;
  let teamStatsNote = 'no data';
  if (ppgFactor && data.comparison.home.ppg != null && data.comparison.away.ppg != null) {
    const hNet = (data.comparison.home.ppg - (data.comparison.home.oppPpg ?? 0));
    const aNet = (data.comparison.away.ppg - (data.comparison.away.oppPpg ?? 0));
    const diff = hNet - aNet;
    teamStatsNote = `${diff > 0 ? sh : sa} ${sign(Math.abs(Math.round(diff * 10) / 10))} net`;
  } else if (seasonFactor) {
    const hp = data.comparison.home.winPct ?? 0;
    const ap = data.comparison.away.winPct ?? 0;
    teamStatsNote = `${hp > ap ? sh : sa} ${(Math.abs(hp - ap) * 100).toFixed(0)}% gap`;
  }
  rows.push({
    label: 'TEAM STATS',
    weight: fw.teamStats,
    side: teamStatsRef?.side ?? 'neutral',
    note: teamStatsNote,
  });

  // Injuries weight
  const homeOut = (data.keyPlayers?.home ?? []).filter(p => p.status === 'OUT' || p.status === 'DOUBTFUL').length;
  const awayOut = (data.keyPlayers?.away ?? []).filter(p => p.status === 'OUT' || p.status === 'DOUBTFUL').length;
  const injSide: 'home' | 'away' | 'neutral' = awayOut > homeOut ? 'home' : homeOut > awayOut ? 'away' : 'neutral';
  rows.push({
    label: 'INJURIES',
    weight: fw.injuries,
    side: injSide,
    note: homeOut + awayOut === 0 ? 'no key absences' : `${sh} ${homeOut} out · ${sa} ${awayOut} out`,
  });

  // H2H + Rest + Home advantage (combined bucket)
  const h2hFactor = factors.find(f => f.label.startsWith('H2H'));
  const homeRecFactor = factors.find(f => f.label === 'HOME RECORD');
  const combinedSide: 'home' | 'away' | 'neutral' = h2hFactor?.side ?? homeRecFactor?.side ?? 'neutral';
  let combinedNote = 'home edge';
  if (h2hFactor && data.headToHead) {
    combinedNote = `H2H ${data.headToHead.homeWins}-${data.headToHead.awayWins}`;
  } else if (homeRecFactor) {
    combinedNote = `${sh} strong at home`;
  }
  rows.push({
    label: 'H2H + HOME',
    weight: fw.h2hRestHome,
    side: combinedSide,
    note: combinedNote,
  });

  // Sort by weight descending so the dominant feature reads first
  return rows.sort((a, b) => b.weight - a.weight);
}

// ── Admin: Refresh Analysis button ────────────────────────────────────────────

function RefreshAnalysisButton({ matchId }: { matchId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/admin/refresh-analysis/${matchId}`).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", matchId, "prediction"] });
      queryClient.invalidateQueries({ queryKey: [`/api/predictions/by-match/${matchId}`] });
      toast({ title: "Analysis refreshed", description: "New analysis generated with current data." });
    },
    onError: () => {
      toast({ title: "Refresh failed", description: "Could not regenerate analysis.", variant: "destructive" });
    },
  });
  return (
    <button
      onClick={() => { if (!mutation.isPending) mutation.mutate(); }}
      disabled={mutation.isPending}
      className="flex items-center gap-1.5 px-3 border-l-2 border-border hover-elevate active-elevate-2 text-muted-foreground disabled:opacity-40"
      data-testid="button-refresh-analysis"
      title="Admin: regenerate analysis with current data"
    >
      <RefreshCw className={`w-3 h-3 ${mutation.isPending ? 'animate-spin' : ''}`} />
      <span className="font-mono text-[9px] tracking-widest hidden sm:inline">
        {mutation.isPending ? 'REFRESHING…' : 'REFRESH'}
      </span>
    </button>
  );
}

// ── Prop Tip — Book Line Evaluator ────────────────────────────────────────────
// Lets the user paste in their sportsbook's line and tells them OVER / UNDER /
// PASS based on the model's raw projection. The "PASS" zone is the important
// one: if the gap between projection and book line is inside the model's
// typical noise band for that prop type, we recommend not betting.

// Per-prop "no edge" thresholds live in @shared/prop-thresholds so the server-
// side selection engine and this client evaluator stay in lockstep.

// Per-market badge label (sport-aware). Falls back to UPPERCASE(market).
const PROP_MARKET_LABELS: Record<string, string> = {
  points: 'PTS',
  rebounds: 'REB',
  assists: 'AST',
  threes: '3PM',
  goals: 'GOALS',
  shots: 'SHOTS',
  disposals: 'DISP',
  tackles: 'TKL',
  passes: 'PASS YDS',
  hockeyPts: 'HKY PTS',
};
function marketLabel(market: string): string {
  return PROP_MARKET_LABELS[market] ?? market.toUpperCase();
}

function PropBookLineEvaluator({
  matchId,
  playerName,
  market,
  predictedValue,
}: {
  matchId: string;
  playerName: string;
  market: string;
  predictedValue: number | null;
}) {
  const storageKey = `propBookLine:${matchId}:${playerName}:${market}`;
  const [bookLineRaw, setBookLineRaw] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try { return window.localStorage.getItem(storageKey) ?? ''; } catch { return ''; }
  });

  const handleChange = (val: string) => {
    // Allow only digits + one optional decimal point
    if (val !== '' && !/^\d*\.?\d*$/.test(val)) return;
    setBookLineRaw(val);
    try { window.localStorage.setItem(storageKey, val); } catch { /* ignore */ }
  };

  const bookLine = bookLineRaw === '' ? null : Number(bookLineRaw);
  const threshold = getEdgeThreshold(market);

  let verdict: 'OVER' | 'UNDER' | 'PASS' | null = null;
  let edge: number | null = null;
  if (predictedValue !== null && bookLine !== null && !Number.isNaN(bookLine)) {
    edge = predictedValue - bookLine;
    if (Math.abs(edge) < threshold) verdict = 'PASS';
    else if (edge > 0) verdict = 'OVER';
    else verdict = 'UNDER';
  }

  if (predictedValue === null) {
    // Model projection unavailable — don't show input (would mislead the user)
    return null;
  }

  const marketShort = marketLabel(market);

  return (
    <div className="px-4 py-3 border-b border-yellow-400/20" data-testid="prop-book-line-evaluator">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground">YOUR BOOK'S LINE</span>
        <span className="font-mono text-[9px] text-muted-foreground/60">
          MODEL PROJECTS {predictedValue.toFixed(1)} {marketShort}
        </span>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          type="text"
          inputMode="decimal"
          value={bookLineRaw}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="e.g. 5.5"
          className="font-mono text-sm font-black bg-background border border-border px-2 py-1.5 w-24 focus:outline-none focus:border-foreground"
          data-testid="input-book-line"
        />
        {verdict === 'OVER' && (
          <span className="font-mono text-xs font-black text-green-500 border border-green-500/40 px-2 py-1.5" data-testid="badge-verdict-over">
            ↑ TAKE OVER
          </span>
        )}
        {verdict === 'UNDER' && (
          <span className="font-mono text-xs font-black text-green-500 border border-green-500/40 px-2 py-1.5" data-testid="badge-verdict-under">
            ↓ TAKE UNDER
          </span>
        )}
        {verdict === 'PASS' && (
          <span className="font-mono text-xs font-black text-muted-foreground border border-border px-2 py-1.5" data-testid="badge-verdict-pass">
            PASS — NO EDGE
          </span>
        )}
        {verdict !== null && edge !== null && (
          <span className="font-mono text-[10px] text-muted-foreground" data-testid="text-edge">
            {edge >= 0 ? '+' : ''}{edge.toFixed(1)} {marketShort} vs line
          </span>
        )}
      </div>
      {verdict === 'PASS' && (
        <p className="font-mono text-[9px] text-muted-foreground/70 mt-2 leading-relaxed">
          Gap is within the model's typical error band for {marketShort}. Skip this one.
        </p>
      )}
    </div>
  );
}

// ── Countdown helper ──────────────────────────────────────────────────────────

function useCountdown(targetIso: string) {
  const [label, setLabel] = useState("");
  useEffect(() => {
    if (!targetIso) { setLabel(""); return; }
    const update = () => {
      const t = new Date(targetIso).getTime();
      if (!Number.isFinite(t)) { setLabel(""); return; }
      const diff = t - Date.now();
      if (diff <= 0) { setLabel("LIVE"); return; }
      const d = Math.floor(diff / 86_400_000);
      const h = Math.floor((diff % 86_400_000) / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      if (d > 0) setLabel(`${d}d ${h}h`);
      else if (h > 0) setLabel(`${h}h ${m}m`);
      else if (m > 0) setLabel(`${m}m`);
      else setLabel("Soon");
    };
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, [targetIso]);
  return label;
}

// ── Sticky match hero (extracted so all hooks live inside, called only when data exists) ──

interface StickyMatchHeroProps {
  data: OverviewData;
  pickSide: 'home' | 'away' | null;
  machinePickLabel: string;
  isLive: boolean;
  isFinal: boolean;
  isAuthenticated: boolean;
  revoteMutation: ReturnType<typeof useMutation<unknown, unknown, 'AGREE' | 'DISAGREE'>>;
  createPickMutation: ReturnType<typeof useMutation<unknown, unknown, 'AGREE' | 'DISAGREE'>>;
  guestVoteMutation: ReturnType<typeof useMutation<unknown, unknown, 'AGREE' | 'DISAGREE'>>;
  guestChoice: 'AGREE' | 'DISAGREE' | null;
}

interface AccuracySummaryShort {
  recent7Days: { totalGraded: number; totalCorrect: number; accuracy: number };
  clv?: {
    recent7Days: { graded: number; beatClosePct: number; meanClv: number } | null;
  };
}

function StickyMatchHero({
  data, pickSide, machinePickLabel, isLive, isFinal, isAuthenticated, revoteMutation, createPickMutation, guestVoteMutation, guestChoice,
}: StickyMatchHeroProps) {
  const { match, prediction } = data;
  const countdown = useCountdown(match.startTime);
  const { data: accuracy } = useQuery<AccuracySummaryShort>({
    queryKey: ["/api/accuracy"],
    staleTime: 5 * 60_000,
  });

  if (!prediction) return null;

  const confidence = prediction.confidencePct ?? null;
  // Edge above coin-flip baseline (matches slate API + ml_metrics.avgEdgePct).
  const edgeNum = confidence !== null
    ? confidence - (prediction.machinePick === 'DRAW' ? 33 : 50)
    : null;

  const otherTeam = pickSide === 'home' ? match.awayTeam : pickSide === 'away' ? match.homeTeam : null;
  const userChoice = (data.userPick?.choice ?? '').toUpperCase() as '' | 'AGREE' | 'DISAGREE';
  const revoteOpen = !!(
    isAuthenticated && data.userPick && match.pickChangeAllowedUntil &&
    new Date() < new Date(match.pickChangeAllowedUntil)
  );

  const recent = accuracy?.recent7Days;
  const recentColor = recent
    ? recent.accuracy >= 55 ? "text-green-500" : recent.accuracy < 50 ? "text-red-500" : "text-foreground"
    : "text-foreground";

  const clvRecent = accuracy?.clv?.recent7Days ?? null;
  const showClv = clvRecent != null && clvRecent.graded >= 10;
  const clvColor = clvRecent
    ? clvRecent.beatClosePct >= 55 ? "text-green-500"
      : clvRecent.beatClosePct < 50 ? "text-red-500"
      : "text-foreground"
    : "text-foreground";

  return (
    <div
      className="sticky top-0 z-30 bg-background/95 backdrop-blur-sm border-b border-border"
      data-testid="sticky-match-hero"
    >
      <div className="px-4 sm:px-6 py-2.5 flex items-center gap-3 flex-wrap">
        <MachineCallsign
          size="xs"
          testId="sticky-machine-callsign"
          className="shrink-0"
          recordLabel={recent && recent.totalGraded > 0 ? `7D ${recent.accuracy}%` : undefined}
        />
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground">PICK</span>
          <span
            className={`font-mono text-sm font-black truncate ${pickSide === 'home' ? 'text-team-home' : pickSide === 'away' ? 'text-team-away' : ''}`}
            data-testid="sticky-machine-pick"
          >
            {machinePickLabel}
          </span>
          {otherTeam && (
            <span className="font-mono text-[10px] text-muted-foreground truncate" data-testid="sticky-vs-team">
              vs {otherTeam}
            </span>
          )}
          {confidence !== null && (
            <span className="inline-flex items-baseline gap-1 shrink-0" data-testid="sticky-confidence">
              <span className="font-mono text-[9px] tracking-widest text-muted-foreground">MACHINE CONF</span>
              <span className="font-mono text-xs text-foreground tabular-nums font-bold">
                {confidence}%
              </span>
            </span>
          )}
        </div>

        {edgeNum !== null && edgeNum > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[9px] tracking-widest text-muted-foreground">EDGE</span>
            <PremiumTease
              value={
                <span className={`font-mono text-xs font-bold tabular-nums ${edgeNum >= 10 ? 'text-emerald-500' : 'text-foreground'}`}>
                  +{edgeNum}%
                </span>
              }
              testId="sticky-edge"
            />
          </div>
        )}

        {recent && recent.totalGraded > 0 && (
          <Link href="/track-record">
            <span
              className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              data-testid="sticky-track-record-chip"
            >
              <TrendingUp className="w-2.5 h-2.5" />
              <span className="tracking-widest">MACHINE 7D</span>
              <span className={`font-bold tabular-nums ${recentColor}`}>{recent.accuracy}%</span>
            </span>
          </Link>
        )}

        {showClv && clvRecent && (
          <Link href="/track-record">
            <span
              className="hidden md:inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              data-testid="sticky-beat-close-chip"
            >
              <span className="tracking-widest">7D BEAT CLOSE</span>
              <span className={`font-bold tabular-nums ${clvColor}`}>{clvRecent.beatClosePct}%</span>
            </span>
          </Link>
        )}

        {!isLive && !isFinal && countdown && (
          <div className="flex items-center gap-1.5 text-muted-foreground" data-testid="sticky-countdown">
            <Clock className="w-3 h-3" />
            <span className="font-mono text-xs tabular-nums">{countdown}</span>
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {!userChoice && !guestChoice && (
            <span className="hidden sm:inline font-mono text-[9px] tracking-[0.25em] text-muted-foreground" data-testid="text-vs-machine-label">
              VS MACHINE
            </span>
          )}
          {userChoice ? (
            <span
              className={`font-mono text-[10px] px-2 py-1 border ${
                userChoice === 'AGREE'
                  ? 'border-green-500/50 text-green-500 bg-green-500/10'
                  : 'border-destructive/50 text-destructive bg-destructive/10'
              }`}
              data-testid="sticky-user-pick"
            >
              YOU {userChoice === 'AGREE' ? 'AGREE w/ MACHINE' : 'FADE THE MACHINE'}
            </span>
          ) : isAuthenticated ? (
            <div className="flex gap-2">
              <Button
                variant="default"
                className="font-mono text-xs tracking-widest font-bold bg-green-600 border-green-600 text-white shadow-md shadow-green-500/30 px-4"
                disabled={createPickMutation.isPending || isLive || isFinal}
                onClick={() => createPickMutation.mutate('AGREE')}
                data-testid="button-sticky-agree"
              >
                <Check className="w-3.5 h-3.5" />
                AGREE
              </Button>
              <Button
                variant="default"
                className="font-mono text-xs tracking-widest font-bold bg-destructive border-destructive text-destructive-foreground shadow-md shadow-destructive/30 px-4"
                disabled={createPickMutation.isPending || isLive || isFinal}
                onClick={() => createPickMutation.mutate('DISAGREE')}
                data-testid="button-sticky-disagree"
              >
                <X className="w-3.5 h-3.5" />
                FADE
              </Button>
            </div>
          ) : guestChoice ? (
            <span
              className={`font-mono text-[10px] px-2 py-1 border ${
                guestChoice === 'AGREE'
                  ? 'border-green-500/50 text-green-500 bg-green-500/10'
                  : 'border-destructive/50 text-destructive bg-destructive/10'
              }`}
              data-testid="sticky-guest-pick"
            >
              YOU {guestChoice === 'AGREE' ? 'AGREE w/ MACHINE' : 'FADE THE MACHINE'}
            </span>
          ) : (
            <div className="flex gap-2">
              <Button
                variant="default"
                className="font-mono text-xs tracking-widest font-bold bg-green-600 border-green-600 text-white shadow-md shadow-green-500/30 px-4"
                disabled={guestVoteMutation.isPending || isLive || isFinal}
                onClick={() => guestVoteMutation.mutate('AGREE')}
                data-testid="button-sticky-guest-agree"
              >
                <Check className="w-3.5 h-3.5" />
                AGREE
              </Button>
              <Button
                variant="default"
                className="font-mono text-xs tracking-widest font-bold bg-destructive border-destructive text-destructive-foreground shadow-md shadow-destructive/30 px-4"
                disabled={guestVoteMutation.isPending || isLive || isFinal}
                onClick={() => guestVoteMutation.mutate('DISAGREE')}
                data-testid="button-sticky-guest-disagree"
              >
                <X className="w-3.5 h-3.5" />
                FADE
              </Button>
            </div>
          )}
        </div>
      </div>

      {revoteOpen && (
        <div
          className="border-t border-amber-500/40 bg-amber-500/5 px-4 sm:px-6 py-2 flex items-center gap-2 flex-wrap"
          data-testid="sticky-revote-banner"
        >
          <RefreshCw className="w-3 h-3 text-amber-500" />
          <span className="font-mono text-[10px] tracking-widest text-amber-500 font-bold">LINEUP CHANGED — UPDATE</span>
          <div className="flex gap-1.5 ml-auto">
            <Button
              size="sm"
              variant={userChoice === 'AGREE' ? 'default' : 'outline'}
              className="font-mono text-[9px] tracking-widest h-7 px-2"
              disabled={revoteMutation.isPending || userChoice === 'AGREE'}
              onClick={() => revoteMutation.mutate('AGREE')}
              data-testid="button-revote-agree"
            >
              AGREE
            </Button>
            <Button
              size="sm"
              variant={userChoice === 'DISAGREE' ? 'default' : 'outline'}
              className="font-mono text-[9px] tracking-widest h-7 px-2"
              disabled={revoteMutation.isPending || userChoice === 'DISAGREE'}
              onClick={() => revoteMutation.mutate('DISAGREE')}
              data-testid="button-revote-disagree"
            >
              FADE
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function MatchDetail() {
  const { matchId } = useParams<{ matchId: string }>();
  const { isAuthenticated, isPremium, isAdmin, isModerator } = useAuth();
  const { showLoginModal, showSignupModal } = useAuthModal();
  const canSeePremium = isPremium || isAdmin || isModerator;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showStatcast, setShowStatcast] = useState(false);
  // Default to expanded so the EDGE surfaces immediately on open for authed
  // users (they can still collapse via the SHOW/HIDE toggle).
  const [showAnalysis, setShowAnalysis] = useState(true);
  const [bankroll, setBankroll] = useState<string>('');
  // Guests always see content expanded (blurred) so they understand what they're unlocking
  const effectiveShowAnalysis = !isAuthenticated ? true : showAnalysis;

  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ['/api/matches', matchId, 'overview'],
    queryFn: () => fetch(`/api/matches/${matchId}/overview`).then(r => {
      if (!r.ok) throw new Error(`Failed to load match: ${r.status}`);
      return r.json() as Promise<OverviewData>;
    }),
    enabled: !!matchId,
  });

  const { data: playerPropsData } = useQuery<PlayerPropsData>({
    queryKey: ['/api/matches', matchId, 'player-props'],
    queryFn: () => fetch(`/api/matches/${matchId}/player-props`).then(r => r.json()),
    enabled: !!matchId && data?.match.league === 'NBA' && canSeePremium,
  });

  const { data: spreadPred } = useQuery<SpreadPredictionData | null>({
    queryKey: ['/api/spread-predictions/match', matchId],
    queryFn: () => fetch(`/api/spread-predictions/match/${matchId}`).then(r => {
      if (r.status === 404) return null;
      return r.json();
    }),
    enabled: !!matchId,
  });

  const { data: signalData } = useQuery<MatchSignal | null>({
    queryKey: ['/api/matches', matchId, 'signal'],
    queryFn: () => fetch(`/api/matches/${matchId}/signal`).then(r => {
      if (!r.ok) return null;
      return r.json();
    }),
    enabled: !!matchId && canSeePremium,
    staleTime: 5 * 60 * 1000,
  });

  const revoteMutation = useMutation({
    mutationFn: (choice: 'AGREE' | 'DISAGREE') =>
      apiRequest('PATCH', `/api/picks/${matchId}`, { choice }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/matches', matchId, 'overview'] });
      toast({ title: "Pick updated", description: "Your pick has been changed successfully." });
    },
    onError: () => {
      toast({ title: "Update failed", description: "Could not update your pick. Please try again.", variant: "destructive" });
    },
  });

  const createPickMutation = useMutation({
    mutationFn: (choice: 'AGREE' | 'DISAGREE') =>
      apiRequest('POST', `/api/picks`, { matchId, choice }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/matches', matchId, 'overview'] });
      toast({ title: "Pick locked in", description: "Your pick has been recorded. Good luck!" });
    },
    onError: (err: any) => {
      const msg = err?.message || "Could not record your pick. Please try again.";
      toast({ title: "Pick failed", description: msg, variant: "destructive" });
    },
  });

  // Guest voting — anonymously contributes to the community consensus counter.
  // Choice is remembered in localStorage so the same browser doesn't double-vote
  // and the user sees their pick reflected on reload.
  const guestStorageKey = matchId ? `pf:guest-pick:${matchId}` : '';
  const [guestChoice, setGuestChoice] = useState<'AGREE' | 'DISAGREE' | null>(() => {
    if (typeof window === 'undefined' || !guestStorageKey) return null;
    const v = window.localStorage.getItem(guestStorageKey);
    return v === 'AGREE' || v === 'DISAGREE' ? v : null;
  });
  const guestVoteMutation = useMutation({
    mutationFn: (choice: 'AGREE' | 'DISAGREE') =>
      apiRequest('POST', `/api/picks/guest`, { matchId, choice }),
    onSuccess: (_res, choice) => {
      if (guestStorageKey) window.localStorage.setItem(guestStorageKey, choice);
      setGuestChoice(choice);
      queryClient.invalidateQueries({ queryKey: ['/api/matches', matchId, 'overview'] });
      toast({ title: "Vote counted", description: "Your anonymous vote was added to the community consensus." });
    },
    onError: (err: any) => {
      const msg = err?.message || "Could not record your vote. Please try again.";
      toast({ title: "Vote failed", description: msg, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="space-y-2 text-center" data-testid="machine-thinking">
          <div className="flex items-center justify-center gap-2 text-foreground animate-pulse">
            <Cpu className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px] tracking-[0.3em] font-bold">
              THE MACHINE IS THINKING ▊
            </span>
          </div>
          <div className="font-mono text-[9px] text-muted-foreground/40 tracking-widest">PUNTERSFORECAST</div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3">
        <div className="font-mono text-[10px] tracking-widest text-muted-foreground">FAILED TO LOAD MATCHUP</div>
        <Link href="/analytics">
          <Button variant="outline" size="sm" className="font-mono text-xs">Back to Analytics</Button>
        </Link>
      </div>
    );
  }

  const { match, prediction, comparison, headToHead, injuries, community, edge, edgeParts, keyPlayers, mlbEnrichment, aflEnrichment, nbaEnrichment, propTip } = data;
  const isMLB = match.league === 'MLB';
  const isAFL = match.league === 'AFL';
  const isNBA = match.league === 'NBA';
  const isLive = match.status === 'LIVE' || match.status === 'IN_PROGRESS';
  const isFinal = match.status === 'FINAL' || match.status === 'COMPLETED';

  // Sports that have a deterministic, sourced Deep Dive card silence the
  // LLM-generated prose blocks (THE MACHINE'S EDGE paragraph, X-FACTOR,
  // misc continuation lines, raw-edge fallback signal). Structured numeric
  // sections (metrics, projected score) and data-driven signal rows
  // (HOT PROP, KEY OUT, programmatic edgeParts) still render.
  const hasDeterministicDeepDive = !!(
    (isMLB && mlbEnrichment) ||
    (isAFL && aflEnrichment) ||
    (isNBA && nbaEnrichment && (
      nbaEnrichment.homeStanding ||
      nbaEnrichment.awayStanding ||
      nbaEnrichment.h2h ||
      (nbaEnrichment.homeRecentForm?.length ?? 0) > 0 ||
      (nbaEnrichment.awayRecentForm?.length ?? 0) > 0
    ))
  );

  const machinePickLabel =
    prediction?.machinePick === 'HOME' ? match.homeTeam :
    prediction?.machinePick === 'AWAY' ? match.awayTeam :
    prediction?.machinePick ?? '';

  const pickSide = prediction?.machinePick === 'HOME' ? 'home' : prediction?.machinePick === 'AWAY' ? 'away' : null;

  const homeElo = comparison.home.eloRating ?? 1500;
  const awayElo = comparison.away.eloRating ?? 1500;
  const eloMin = comparison.eloMin;
  const eloMax = comparison.eloMax;
  const hasEloRange = eloMin !== null && eloMax !== null && eloMax > eloMin;
  const homeEloPct = hasEloRange ? Math.round(((homeElo - eloMin!) / (eloMax! - eloMin!)) * 100) : null;
  const awayEloPct = hasEloRange ? Math.round(((awayElo - eloMin!) / (eloMax! - eloMin!)) * 100) : null;

  function accuracyColor(pct: number) {
    return pct >= 60 ? 'text-green-500' : pct >= 45 ? 'text-foreground' : 'text-red-500';
  }

  const hasKeyPlayers = (keyPlayers?.home?.length ?? 0) > 0 || (keyPlayers?.away?.length ?? 0) > 0;

  return (
    <div className={`min-h-screen bg-background overflow-x-hidden${canSeePremium ? ' premium-view' : ''}`}>
      <div className="max-w-3xl mx-auto w-full">

        {/* ── STICKY MATCH HERO ───────────────────────────── */}
        <StickyMatchHero
          data={data}
          pickSide={pickSide}
          machinePickLabel={machinePickLabel}
          isLive={isLive}
          isFinal={isFinal}
          isAuthenticated={isAuthenticated}
          revoteMutation={revoteMutation}
          createPickMutation={createPickMutation}
          guestVoteMutation={guestVoteMutation}
          guestChoice={guestChoice}
        />

        {/* ── INSTANT COMMUNITY CONSENSUS (post-vote) ─────── */}
        {/* Compact card directly under the sticky header so users see how */}
        {/* the crowd voted relative to The Machine the moment they vote — */}
        {/* no scrolling required. Uses the `community` payload already in */}
        {/* the overview response. The richer consensus block lower on the */}
        {/* page is kept for users who scroll. */}
        {community && (!!data.userPick || !!guestChoice) && (() => {
          const userSide: 'AGREE' | 'FADE' =
            (data.userPick?.choice?.toUpperCase() === 'AGREE' || guestChoice === 'AGREE')
              ? 'AGREE'
              : 'FADE';
          const agreePct = community.agreePercent;
          const fadePct = community.disagreePercent;
          return (
            <div
              className="border-b border-border bg-muted/20"
              data-testid="instant-consensus"
            >
              <div className="px-4 sm:px-6 py-2 flex items-center gap-3 flex-wrap font-mono text-[10px]">
                <span
                  className={`px-1.5 py-0.5 border tracking-widest font-bold ${
                    userSide === 'AGREE'
                      ? 'border-green-500/50 text-green-500 bg-green-500/10'
                      : 'border-destructive/50 text-destructive bg-destructive/10'
                  }`}
                  data-testid="instant-consensus-you"
                >
                  YOU {userSide}
                </span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-muted-foreground tracking-widest font-bold">CROWD</span>
                <span className="flex items-baseline gap-1">
                  <span className="text-green-500 font-bold tabular-nums" data-testid="instant-agree-pct">
                    {agreePct}%
                  </span>
                  <span className="text-muted-foreground tracking-widest">AGREE</span>
                </span>
                <span className="text-muted-foreground/40">/</span>
                <span className="flex items-baseline gap-1">
                  <span className="text-destructive font-bold tabular-nums" data-testid="instant-fade-pct">
                    {fadePct}%
                  </span>
                  <span className="text-muted-foreground tracking-widest">FADE</span>
                </span>
                <span
                  className="text-muted-foreground/60 ml-auto tabular-nums"
                  data-testid="instant-vote-count"
                >
                  {community.totalCount} {community.totalCount === 1 ? 'vote' : 'votes'}
                </span>
              </div>
              <div className="px-4 sm:px-6 pb-2">
                <div className="w-full h-1 flex border border-border/40 overflow-hidden">
                  <div
                    className="bg-green-500/80 transition-all"
                    style={{ width: `${agreePct}%` }}
                    data-testid="instant-consensus-agree-bar"
                  />
                  <div
                    className="bg-destructive/60 transition-all"
                    style={{ width: `${fadePct}%` }}
                    data-testid="instant-consensus-fade-bar"
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── PAGE HEADER ──────────────────────────────────── */}
        <div className="px-4 sm:px-6 pt-6 pb-5 border-b-2 border-border">
          <Link
            href={!isLive && !isFinal ? `/#match-${match.id}` : '/'}
            className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground/60 hover:text-muted-foreground transition-colors flex items-center gap-1.5 mb-5"
            data-testid="button-back"
          >
            <ArrowLeft className="w-3 h-3" />
            BACK TO FORECAST
          </Link>

          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground/50">PUNTERSFORECAST</span>
            <span className="text-muted-foreground/30 font-mono text-[9px]">·</span>
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground/50">DEEP DIVE</span>
            <span className="text-muted-foreground/30 font-mono text-[9px]">·</span>
            <Badge variant="outline" className="font-mono text-[9px] tracking-widest h-auto py-0.5">{match.league}</Badge>
            <StatusBadge status={match.status} />
          </div>

          <div className="space-y-1" data-testid="match-header">
            {(isLive || isFinal) && match.scoreHome !== null && match.scoreAway !== null ? (
              <div className="flex items-baseline gap-4 flex-wrap">
                <span className="font-mono font-black text-3xl sm:text-4xl leading-none text-team-away" data-testid="text-away-team">{match.awayTeam}</span>
                <span className="font-mono font-black text-3xl sm:text-4xl tabular-nums" data-testid="text-score">
                  {match.scoreAway}
                  <span className="text-muted-foreground/40 mx-1">–</span>
                  {match.scoreHome}
                </span>
                <span className="font-mono font-black text-3xl sm:text-4xl leading-none text-team-home" data-testid="text-home-team">{match.homeTeam}</span>
              </div>
            ) : (
              <div className="flex items-baseline gap-4 flex-wrap">
                <span className="font-mono font-black text-3xl sm:text-4xl leading-none text-team-away" data-testid="text-away-team">{match.awayTeam}</span>
                <span className="font-mono text-sm text-muted-foreground/40 tracking-widest">VS</span>
                <span className="font-mono font-black text-3xl sm:text-4xl leading-none text-team-home" data-testid="text-home-team">{match.homeTeam}</span>
              </div>
            )}
            <div className="font-mono text-[10px] text-muted-foreground">
              {format(new Date(match.startTime), 'EEEE, MMMM d · h:mm a')}
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-5 space-y-3">

          {/* Re-vote banner moved into the sticky hero above. */}

          {/* ── THE MACHINE'S VERDICT ─────────────────────── */}
          {prediction && (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="machine-verdict">

              {/* Verdict header */}
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center justify-between gap-3 flex-wrap">
                <MachineCallsign size="sm" label="MODEL FORECAST" testId="machine-verdict-callsign" />
                {(comparison.home.machineAccuracy || comparison.away.machineAccuracy) && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground" data-testid="text-machine-record-label">
                      TEAM TRACK RECORD
                    </span>
                    {comparison.home.machineAccuracy && (
                      <div data-testid="stat-home-machine-accuracy" className="flex items-center gap-1">
                        <span className="font-mono text-[9px] text-muted-foreground">{match.homeTeam.split(' ').pop()}:</span>
                        <span className={`font-mono text-[10px] font-bold ${accuracyColor(comparison.home.machineAccuracy.pct)}`}>
                          {comparison.home.machineAccuracy.pct}%
                        </span>
                        <span className="font-mono text-[9px] text-muted-foreground/60">({comparison.home.machineAccuracy.correct}/{comparison.home.machineAccuracy.total})</span>
                      </div>
                    )}
                    {comparison.away.machineAccuracy && (
                      <div data-testid="stat-away-machine-accuracy" className="flex items-center gap-1">
                        <span className="font-mono text-[9px] text-muted-foreground">{match.awayTeam.split(' ').pop()}:</span>
                        <span className={`font-mono text-[10px] font-bold ${accuracyColor(comparison.away.machineAccuracy.pct)}`}>
                          {comparison.away.machineAccuracy.pct}%
                        </span>
                        <span className="font-mono text-[9px] text-muted-foreground/60">({comparison.away.machineAccuracy.correct}/{comparison.away.machineAccuracy.total})</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Per-league model accuracy — sub-bar that frames every */}
              {/* forecast with how this league's model has performed.   */}
              <div className="px-4 py-2 border-b border-border/60 bg-muted/10 flex items-center justify-between gap-2 flex-wrap">
                <LeagueModelBadge league={match.league} />
                <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground/70" data-testid="text-research-disclaimer">
                  RESEARCH OUTPUT · NOT BETTING ADVICE
                </span>
              </div>

              {/* Pick */}
              <div className="px-4 pt-5 pb-4">
                <div className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground mb-2">MODEL PICK</div>
                <div
                  className={`font-mono font-black text-3xl sm:text-4xl leading-none ${pickSide === 'home' ? 'text-team-home' : pickSide === 'away' ? 'text-team-away' : 'text-foreground'}`}
                  data-testid="text-machine-pick"
                >
                  {machinePickLabel}
                </div>
                {pickSide && (
                  <div className="font-mono text-[9px] text-muted-foreground mt-1 tracking-widest">
                    {pickSide === 'home' ? '▲ HOME' : '▼ AWAY'}
                  </div>
                )}
                <div className="mt-3 text-[10px] font-mono text-muted-foreground/80 leading-snug" data-testid="text-forecast-context">
                  Every forecast is graded after the final whistle and published. The model
                  retrains daily on the wins and losses. See the
                  {" "}
                  <a href="/calibration" className="underline underline-offset-2 hover:no-underline" data-testid="link-calibration-from-pick">
                    calibration page
                  </a>
                  {" "}
                  for how confident this model has been vs how often it&apos;s actually right.
                </div>
              </div>

              {/* ── THE MACHINE'S EDGE — paragraph + signals subsection.
                  Logged-in users (and premium) only. Guests fall straight to
                  WHY THE MACHINE PICKED THIS below. */}
              {isAuthenticated && (() => {
                // AI prose paragraph from prediction.fullAnalysis Edge section.
                // Suppressed entirely for sports with a deterministic Deep Dive
                // card so users never see hallucinated narrative.
                const proseEdge = hasDeterministicDeepDive ? null : (() => {
                  if (!prediction?.fullAnalysis) return null;
                  const sections = parseFullAnalysis(prediction.fullAnalysis);
                  const edgeSection = sections.find(s => s.type === 'edge');
                  if (!edgeSection) return null;
                  const sentences = edgeSection.lines
                    .filter(l => l && !/^projected score/i.test(l))
                    .join(' ')
                    .trim();
                  if (!sentences) return null;
                  // Safety net for predictions whose stored fullAnalysis was
                  // over-stripped by an earlier version of the player-name
                  // validator (peppered with "a key player" / "a key starter"
                  // / "a key defender"). Applies to ALL match states — for
                  // FINALs the prose is permanent, and for upcoming/live
                  // matches we don't want users reading slop while waiting
                  // for the next regeneration. SIGNALS below still carries
                  // the EDGE detail.
                  const placeholderHits = (sentences.match(/\ba key (?:player|starter|defender|forward|guard|center|hitter|pitcher)\b/gi) ?? []).length;
                  const wordCount = sentences.split(/\s+/).filter(Boolean).length;
                  if (placeholderHits >= 2 || (placeholderHits >= 1 && wordCount < 25)) {
                    return null;
                  }
                  return sentences;
                })();

                // HOT PROP — surface the player prop tip even when confidence is modest
                const hotProp = (() => {
                  if (!propTip) return null;
                  const dir = propTip.pick.toUpperCase() === 'OVER' ? '↑ OVER' : '↓ UNDER';
                  const conf = propTip.confidence != null ? ` · ${Math.round(propTip.confidence)}% conf` : '';
                  const recent = propTip.playerRecentAvg != null ? ` · L10 avg ${propTip.playerRecentAvg.toFixed(1)}` : '';
                  return {
                    type: 'hot-prop',
                    label: 'HOT PROP',
                    description: `${propTip.playerName} ${dir} ${propTip.line} ${marketLabel(propTip.market)}${recent}${conf}`,
                    side: 'neutral' as const,
                  };
                })();

                // KEY OUT — surface OUT/DOUBTFUL players regardless of player_impact rating.
                // Strict default: only OUT/DOUBTFUL count as sidelined.
                // QUESTIONABLE/GTD/DAY-TO-DAY are only included for explicitly HIGH-tier players.
                const isOutOrDoubtful = (s: string) => /^(out|doubtful)\b/i.test(s);
                const isAtRisk = (s: string) => /^(questionable|gtd|day-?to-?day)\b/i.test(s);
                const pickOuts = (list: Array<{ playerName: string; status: string; tier?: string }>) => {
                  const definite = list.filter(inj => isOutOrDoubtful(inj.status));
                  const highAtRisk = list.filter(inj => isAtRisk(inj.status) && inj.tier === 'HIGH');
                  const merged = [...definite, ...highAtRisk];
                  const high = merged.filter(inj => inj.tier === 'HIGH');
                  return (high.length > 0 ? high : merged).slice(0, 2).map(inj => inj.playerName);
                };
                const sidelinedKeyOuts: Array<{ side: 'home' | 'away'; teamLabel: string; players: string[] }> = [];
                const homeOuts = pickOuts(injuries?.home ?? []);
                if (homeOuts.length > 0) {
                  sidelinedKeyOuts.push({ side: 'away', teamLabel: match.homeTeam.split(' ').pop() ?? match.homeTeam, players: homeOuts });
                }
                const awayOuts = pickOuts(injuries?.away ?? []);
                if (awayOuts.length > 0) {
                  sidelinedKeyOuts.push({ side: 'home', teamLabel: match.awayTeam.split(' ').pop() ?? match.awayTeam, players: awayOuts });
                }
                const keyOutParts = sidelinedKeyOuts.map(o => ({
                  type: 'absence',
                  label: 'KEY OUT',
                  description: `${o.teamLabel}: ${o.players.join(', ')} sidelined`,
                  side: o.side,
                }));

                const baseParts = edgeParts && edgeParts.length > 0
                  ? edgeParts
                  : (edge?.trim() && !hasDeterministicDeepDive ? [{ type: 'neutral', label: 'MATCH OUTLOOK', description: edge, side: 'neutral' as const }] : []);

                // Per-player dedup: keep client KEY OUT entries unless the server already
                // surfaced that exact player in its absence parts.
                const serverAbsentNames = new Set(
                  baseParts
                    .filter(p => p.type === 'absence')
                    .map(p => (p.description.split(/[\s—()★]/)[0] || '').toLowerCase())
                );
                const clientKeyOuts = keyOutParts.filter(p => {
                  const playerNames = p.description.split(':').slice(1).join(':').split(',').map(s => s.trim().split(/\s+sidelined/i)[0].trim().toLowerCase());
                  return !playerNames.some(name => serverAbsentNames.has(name.split(/\s+/)[0]));
                });

                const signalRows = [
                  ...(hotProp ? [hotProp] : []),
                  ...clientKeyOuts,
                  ...baseParts,
                ];

                if (!proseEdge && signalRows.length === 0) return null;

                return (
                  <div className="border-t-2 border-border" data-testid="section-machine-edge">
                    <div className="px-4 py-3 bg-muted/20 border-b border-border flex items-center gap-2">
                      <Zap className="w-3 h-3 text-muted-foreground" />
                      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">THE MACHINE'S EDGE</span>
                    </div>

                    {proseEdge && (
                      <div className="px-4 py-4" data-testid="container-edge-prose">
                        <p className="font-mono text-[13px] leading-relaxed text-foreground/90" data-testid="text-the-edge">
                          {colorizeTeamMentions(proseEdge, match.homeTeam, match.awayTeam)}
                        </p>
                      </div>
                    )}

                    {signalRows.length > 0 && (
                      <>
                        <div className={`px-4 py-2 bg-muted/10 ${proseEdge ? 'border-t border-border' : ''} border-b border-border`}>
                          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground/70 font-bold">SIGNALS</span>
                        </div>
                        <div className="divide-y divide-border" data-testid="container-edge-signals">
                          {signalRows.map((part, i) => {
                            const sideColor =
                              part.side === 'home' ? 'text-team-home' :
                              part.side === 'away' ? 'text-team-away' :
                              'text-muted-foreground';
                            const sideDot =
                              part.side === 'home' ? 'bg-team-home' :
                              part.side === 'away' ? 'bg-team-away' :
                              'bg-muted-foreground/40';
                            return (
                              <div key={i} className="px-4 py-3 flex items-start gap-3" data-testid={`row-edge-signal-${i}`}>
                                <div className="mt-0.5 text-muted-foreground">
                                  <EdgeIcon type={part.type} />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                                    <span className="font-mono text-[9px] tracking-widest text-muted-foreground">{part.label}</span>
                                    {part.side !== 'neutral' && (
                                      <div className="flex items-center gap-1">
                                        <div className={`w-1.5 h-1.5 ${sideDot}`} />
                                        <span className={`font-mono text-[9px] font-bold ${sideColor}`}>
                                          {part.side === 'home' ? match.homeTeam.split(' ').pop() : match.awayTeam.split(' ').pop()}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                  <p className="font-mono text-xs leading-relaxed">
                                    {part.description}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}


              {/* ── KEY FACTORS */}
              {(() => {
                const factors = computeKeyFactors(data);
                if (factors.length === 0) return null;
                const synthesis = buildSynthesis(factors, data);
                const attribution = buildAttribution(factors, data);
                const conf = data.prediction?.confidencePct;
                return (
                  <div className="border-t-2 border-border">
                    {/* Synthesis headline — rule-based "what this all means" */}
                    {synthesis && (
                      <div className="px-4 py-3 border-b border-border bg-muted/10" data-testid="synthesis-headline">
                        <div className="flex items-center gap-2 mb-1.5">
                          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">THE READ</span>
                          <span className={`font-mono text-[8px] tracking-[0.2em] px-1.5 py-0.5 rounded-sm font-bold ${
                            synthesis.tone === 'consensus' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' :
                            synthesis.tone === 'tension' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' :
                            synthesis.tone === 'contrarian' ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300' :
                            synthesis.tone === 'coinflip' ? 'bg-muted text-muted-foreground' :
                            'bg-muted text-muted-foreground'
                          }`} data-testid={`synthesis-tone-${synthesis.tone}`}>
                            {synthesis.tone === 'consensus' ? 'AGREEMENT' :
                             synthesis.tone === 'tension' ? 'MIXED' :
                             synthesis.tone === 'contrarian' ? 'CONTRARIAN' :
                             synthesis.tone === 'coinflip' ? 'COIN FLIP' : 'THIN DATA'}
                          </span>
                        </div>
                        <p className="font-mono text-xs leading-relaxed" data-testid="text-synthesis-headline">
                          {colorizeTeamMentions(synthesis.headline, match.homeTeam, match.awayTeam)}
                        </p>
                      </div>
                    )}

                    {/* Confidence attribution — per-feature weight + direction */}
                    {attribution && conf != null && (
                      <div className="border-b border-border">
                        <div className="px-4 py-2.5 bg-muted/20 border-b border-border flex items-center gap-2">
                          <BarChart2 className="w-3 h-3 text-muted-foreground" />
                          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
                            WHY {conf.toFixed(0)}% CONFIDENCE
                          </span>
                          {data.prediction?.factorWeights?.isLive && (
                            <span className="font-mono text-[8px] tracking-[0.2em] px-1.5 py-0.5 rounded-sm font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                              LEARNED
                            </span>
                          )}
                        </div>
                        <div className="divide-y divide-border">
                          {attribution.map((row, i) => (
                            <div key={i} className="px-4 py-2 flex items-center gap-3" data-testid={`attribution-${row.label.toLowerCase().replace(/[^a-z]/g, '-')}`}>
                              <div className="w-20 shrink-0 font-mono text-[9px] font-bold text-muted-foreground/60 tracking-wider">
                                {row.label}
                              </div>
                              <div className="flex-1 min-w-0 h-1.5 bg-muted/40 rounded-sm overflow-hidden">
                                <div
                                  className={`h-full ${
                                    row.side === 'home' ? 'bg-team-home' :
                                    row.side === 'away' ? 'bg-team-away' :
                                    'bg-muted-foreground/40'
                                  }`}
                                  style={{ width: `${Math.max(4, row.weight)}%` }}
                                />
                              </div>
                              <div className="w-9 shrink-0 text-right font-mono text-[10px] font-bold tabular-nums">
                                {row.weight}%
                              </div>
                              <div className="w-32 shrink-0 font-mono text-[9px] text-muted-foreground truncate">
                                {row.note}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Existing factor list */}
                    <div className="px-4 py-3 bg-muted/20 border-b border-border flex items-center gap-2">
                      <BarChart2 className="w-3 h-3 text-muted-foreground" />
                      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">SIGNALS</span>
                    </div>
                    <div className="divide-y divide-border">
                      {factors.map((factor, i) => (
                        <div key={i} className="px-4 py-2.5 flex items-start gap-3" data-testid={`text-bullet-${i}`}>
                          {/* Side dot */}
                          <div className={`mt-1.5 w-1.5 h-1.5 shrink-0 rounded-full ${
                            factor.side === 'home' ? 'bg-team-home' :
                            factor.side === 'away' ? 'bg-team-away' :
                            'bg-muted-foreground/40'
                          }`} />
                          {/* Label + detail */}
                          <div className="flex-1 min-w-0">
                            <div className="font-mono text-[9px] font-bold text-muted-foreground/50 tracking-widest mb-0.5">
                              {factor.label}
                            </div>
                            <div className="font-mono text-xs leading-relaxed">
                              {colorizeTeamMentions(factor.detail, match.homeTeam, match.awayTeam)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

            </div>
          )}


          {/* ── SHOW ANALYSIS toggle + full analysis section ── */}
          {!isAuthenticated && (
            <div className="border-2 border-border bg-muted/30 p-6 flex flex-col items-center text-center gap-3" data-testid="card-analysis-locked">
              <Lock className="w-5 h-5 text-muted-foreground" />
              <div className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground font-bold">
                THE MACHINE'S DEEP DIVE — LOCKED
              </div>
              <p className="text-xs text-muted-foreground max-w-md">
                Sign in to see The Machine's full team comparison, ELO breakdown, betting signals, and verdict for this match.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Button size="sm" onClick={() => showLoginModal()} data-testid="button-analysis-signin">
                  Sign in
                </Button>
                <Button size="sm" variant="outline" onClick={() => showSignupModal()} data-testid="button-analysis-signup">
                  Create account
                </Button>
              </div>
            </div>
          )}

          {isAuthenticated && (<>


          {/* Toggle button — only meaningful for logged-in users */}
          {isAuthenticated && (
            <div className="flex items-stretch border-2 border-border">
              <button
                onClick={() => setShowAnalysis(v => !v)}
                className="flex-1 flex items-center justify-between px-4 py-3 hover-elevate active-elevate-2"
                data-testid="button-toggle-analysis"
              >
                <div className="flex items-center gap-2">
                  <Activity className="w-3 h-3 text-muted-foreground" />
                  <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
                    {showAnalysis ? "HIDE MACHINE'S DEEP DIVE" : "SHOW MACHINE'S DEEP DIVE"}
                  </span>
                </div>
                {showAnalysis
                  ? <ChevronUp className="w-3 h-3 text-muted-foreground" />
                  : <ChevronDown className="w-3 h-3 text-muted-foreground" />
                }
              </button>
              {isAdmin && (
                <RefreshAnalysisButton matchId={match.id} />
              )}
            </div>
          )}

          {effectiveShowAnalysis && <>

          {/* ── TEAM COMPARISON ──────────────────────────── */}
          <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="team-comparison">
            <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
              <BarChart2 className="w-3 h-3 text-muted-foreground" />
              <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">TEAM COMPARISON</span>
            </div>
            <div className="p-4 space-y-5">

              <div className="flex justify-between items-center">
                <span className="font-mono font-black text-sm text-team-away" data-testid="text-comparison-away">{match.awayTeam}</span>
                <span className="font-mono text-[9px] text-muted-foreground/50 tracking-widest">VS</span>
                <span className="font-mono font-black text-sm text-team-home" data-testid="text-comparison-home">{match.homeTeam}</span>
              </div>

              {(comparison.home.eloRating || comparison.away.eloRating) && (
                <div data-testid="elo-comparison">
                  <div className="flex justify-between mb-2">
                    <span className="font-mono text-xs font-bold" data-testid="text-away-elo">{awayElo}</span>
                    <span className="font-mono text-[9px] text-muted-foreground tracking-widest">ELO RATING</span>
                    <span className="font-mono text-xs font-bold" data-testid="text-home-elo">{homeElo}</span>
                  </div>
                  {hasEloRange && homeEloPct !== null && awayEloPct !== null ? (
                    <SplitBar homeValue={homeEloPct} awayValue={awayEloPct}
                      homeLabel={homeElo > awayElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                      awayLabel={awayElo > homeElo ? `+${Math.abs(comparison.eloDelta)}` : ''} independent />
                  ) : (
                    <SplitBar homeValue={homeElo} awayValue={awayElo}
                      homeLabel={homeElo > awayElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                      awayLabel={awayElo > homeElo ? `+${Math.abs(comparison.eloDelta)}` : ''} />
                  )}
                </div>
              )}

              {(comparison.home.winPct !== null || comparison.away.winPct !== null) && (
                <div data-testid="winrate-comparison">
                  <div className="flex justify-between mb-2">
                    <span className="font-mono text-xs font-bold">{comparison.away.wins}W–{comparison.away.losses}L</span>
                    <span className="font-mono text-[9px] text-muted-foreground tracking-widest">WIN RECORD</span>
                    <span className="font-mono text-xs font-bold">{comparison.home.wins}W–{comparison.home.losses}L</span>
                  </div>
                  <SplitBar
                    homeValue={comparison.home.winPct !== null ? comparison.home.winPct * 100 : 0}
                    awayValue={comparison.away.winPct !== null ? comparison.away.winPct * 100 : 0}
                    homeLabel={comparison.home.winPct !== null ? `${Math.round(comparison.home.winPct * 100)}%` : ''}
                    awayLabel={comparison.away.winPct !== null ? `${Math.round(comparison.away.winPct * 100)}%` : ''}
                    independent
                  />
                </div>
              )}

              {(comparison.home.homeWins + comparison.home.homeLosses + comparison.home.awayWins + comparison.home.awayLosses > 0 ||
                comparison.away.homeWins + comparison.away.homeLosses + comparison.away.awayWins + comparison.away.awayLosses > 0) && (
                <div data-testid="home-away-split" className="flex justify-between items-start">
                  <div className="text-left">
                    <div className="font-mono text-xs text-muted-foreground">
                      {comparison.away.homeWins}-{comparison.away.homeLosses} <span className="text-[9px]">HOME</span>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {comparison.away.awayWins}-{comparison.away.awayLosses} <span className="text-[9px]">AWAY</span>
                    </div>
                  </div>
                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest self-center">SPLITS</span>
                  <div className="text-right">
                    <div className="font-mono text-xs text-muted-foreground">
                      <span className="text-[9px]">HOME</span> {comparison.home.homeWins}-{comparison.home.homeLosses}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      <span className="text-[9px]">AWAY</span> {comparison.home.awayWins}-{comparison.home.awayLosses}
                    </div>
                  </div>
                </div>
              )}

              {(comparison.home.ppg !== null || comparison.away.ppg !== null) && (
                <div data-testid="scoring-avg" className="flex justify-between items-center">
                  <div className="text-left">
                    <div className="font-mono text-xs font-bold">{comparison.away.ppg ?? '—'}</div>
                    <div className="font-mono text-[9px] text-muted-foreground">{comparison.away.oppPpg ?? '—'} OPP</div>
                  </div>
                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest">{isMLB ? 'RUNS AVG' : 'PTS AVG'}</span>
                  <div className="text-right">
                    <div className="font-mono text-xs font-bold">{comparison.home.ppg ?? '—'}</div>
                    <div className="font-mono text-[9px] text-muted-foreground">OPP {comparison.home.oppPpg ?? '—'}</div>
                  </div>
                </div>
              )}

              {(comparison.away.patternAvgAway !== null || comparison.home.patternAvgHome !== null) && !isMLB && !isAFL && (
                <div data-testid="pattern-avg" className="flex justify-between items-center">
                  <div className="text-left">
                    <div className="font-mono text-xs font-bold">
                      {comparison.away.patternAvgAway != null ? comparison.away.patternAvgAway.toFixed(1) : '—'}
                    </div>
                    <div className="font-mono text-[9px] text-muted-foreground">
                      {comparison.away.patternConfidence != null
                        ? `${comparison.away.patternConfidence}% conf`
                        : 'AWAY AVG'}
                    </div>
                  </div>
                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest">PATTERN AVG</span>
                  <div className="text-right">
                    <div className="font-mono text-xs font-bold">
                      {comparison.home.patternAvgHome != null ? comparison.home.patternAvgHome.toFixed(1) : '—'}
                    </div>
                    <div className="font-mono text-[9px] text-muted-foreground">
                      {comparison.home.patternConfidence != null
                        ? `${comparison.home.patternConfidence}% conf`
                        : 'HOME AVG'}
                    </div>
                  </div>
                </div>
              )}

              {(comparison.home.recentForm.length > 0 || comparison.away.recentForm.length > 0) && (
                <div data-testid="form-comparison">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <div className="flex gap-0.5">
                        {comparison.away.recentForm.slice(0, 5).map((r, i) => <FormDot key={i} result={r} />)}
                        {comparison.away.recentForm.length === 0 && <span className="font-mono text-xs text-muted-foreground">—</span>}
                      </div>
                      {comparison.away.streak && (
                        <span
                          className={`font-mono text-[9px] font-black ${comparison.away.streak.type === 'W' ? 'text-green-500' : 'text-muted-foreground'}`}
                          data-testid="away-streak"
                        >
                          {comparison.away.streak.type}{comparison.away.streak.count}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[9px] text-muted-foreground tracking-widest">LAST 5</span>
                    <div className="flex items-center gap-2">
                      {comparison.home.streak && (
                        <span
                          className={`font-mono text-[9px] font-black ${comparison.home.streak.type === 'W' ? 'text-green-500' : 'text-muted-foreground'}`}
                          data-testid="home-streak"
                        >
                          {comparison.home.streak.type}{comparison.home.streak.count}
                        </span>
                      )}
                      <div className="flex gap-0.5">
                        {comparison.home.recentForm.slice(0, 5).map((r, i) => <FormDot key={i} result={r} />)}
                        {comparison.home.recentForm.length === 0 && <span className="font-mono text-xs text-muted-foreground">—</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ── KEY PLAYERS ──────────────────────────────── */}
          {hasKeyPlayers && (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="key-players-section">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <Users className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">PLAYERS THE MACHINE IS WATCHING</span>
              </div>
              <div className="p-4 grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="font-mono text-[9px] text-team-away tracking-widest mb-1">{match.awayTeam.toUpperCase()}</div>
                  {(keyPlayers?.away ?? []).map((p, i) => (
                    <PlayerChip key={i} player={p} side="away" />
                  ))}
                  {(keyPlayers?.away?.length ?? 0) === 0 && (
                    <span className="font-mono text-[10px] text-muted-foreground">No data yet</span>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="font-mono text-[9px] text-team-home tracking-widest mb-1">{match.homeTeam.toUpperCase()}</div>
                  {(keyPlayers?.home ?? []).map((p, i) => (
                    <PlayerChip key={i} player={p} side="home" />
                  ))}
                  {(keyPlayers?.home?.length ?? 0) === 0 && (
                    <span className="font-mono text-[10px] text-muted-foreground">No data yet</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── PREMIUM ZONE ──────────────────────────────────
               Wrapped in a bright-gold border + soft gold glow so the whole
               premium block reads as the high-value zone of the page without
               needing an explicit "PREMIUM ACCESS" banner or feature list. */}
          {canSeePremium && (signalData || prediction || propTip || (spreadPred && !isFinal && !isMLB && !isAFL)) && (
            <div
              className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]"
              data-testid="premium-zone"
            >

              {/* ── SPREAD PICK / PROJECTED MARGIN ──────── */}
              {spreadPred && !isFinal && !isMLB && !isAFL && (() => {
                const spreadLine = spreadPred.marketSpreadLine;
                const predictedMargin = spreadPred.predictedSpread;

                if (spreadLine !== null) {
                  const aiSpreadPick = predictedMargin < spreadLine ? 'HOME' : predictedMargin > spreadLine ? 'AWAY' : null;
                  if (!aiSpreadPick) return null;
                  const coverTeam = aiSpreadPick === 'HOME' ? match.homeTeam : match.awayTeam;
                  const coverShort = coverTeam.split(' ').pop();
                  const coverColor = aiSpreadPick === 'HOME' ? 'text-team-home' : 'text-team-away';
                  const spreadDisplay = aiSpreadPick === 'HOME'
                    ? (spreadLine <= 0 ? spreadLine.toFixed(1) : `+${spreadLine.toFixed(1)}`)
                    : (spreadLine >= 0 ? `-${spreadLine.toFixed(1)}` : `+${Math.abs(spreadLine).toFixed(1)}`);
                  const projFavoredTeam = predictedMargin < 0 ? match.homeTeam : match.awayTeam;
                  const projMarginAbs = Math.abs(predictedMargin);
                  return (
                    <div data-testid="spread-pick-section">
                      <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                        <Target className="w-3 h-3 text-muted-foreground" />
                        <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">SPREAD PICK</span>
                      </div>
                      <div className="px-4 py-3 flex items-center gap-4 flex-wrap" data-testid="spread-pick">
                        <div>
                          <span className={`font-mono font-black text-xl ${coverColor}`}>{coverShort}</span>
                          <span className="font-mono text-lg font-bold text-muted-foreground ml-1.5">{spreadDisplay}</span>
                          <span className="font-mono text-[10px] text-muted-foreground ml-2 tracking-widest">→ COVER</span>
                        </div>
                        <div className="flex items-center gap-3 ml-auto">
                          <span className="font-mono text-[9px] text-muted-foreground">
                            model: {projFavoredTeam.split(' ').pop()} -{projMarginAbs.toFixed(1)}
                          </span>
                          {spreadPred.spreadConfidence != null && (
                            <span className="font-mono text-[9px] text-muted-foreground">
                              {spreadPred.spreadConfidence}% conf
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                } else {
                  if (predictedMargin === 0) return null;
                  const projFavoredTeam = predictedMargin < 0 ? match.homeTeam : match.awayTeam;
                  const projMarginAbs = Math.abs(predictedMargin);
                  const projColor = predictedMargin < 0 ? 'text-team-home' : 'text-team-away';
                  return (
                    <div data-testid="spread-pick-section">
                      <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                        <Target className="w-3 h-3 text-muted-foreground" />
                        <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">PROJECTED MARGIN</span>
                      </div>
                      <div className="px-4 py-3 flex items-center gap-4 flex-wrap" data-testid="spread-pick">
                        <div>
                          <span className={`font-mono font-black text-xl ${projColor}`}>{projFavoredTeam.split(' ').pop()}</span>
                          <span className="font-mono text-lg font-bold text-muted-foreground ml-1.5">-{projMarginAbs.toFixed(1)}</span>
                          <span className="font-mono text-[10px] text-muted-foreground ml-2 tracking-widest">projected</span>
                        </div>
                        {spreadPred.spreadConfidence != null && (
                          <div className="font-mono text-[9px] text-muted-foreground ml-auto">
                            {spreadPred.spreadConfidence}% conf
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }
              })()}

              {/* ── BETTING SIGNAL ──────────────────────── */}
              {signalData && (
                <div data-testid="betting-signal-section">
                  <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                    <TrendingUp className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">BETTING SIGNAL</span>
                  </div>
                  <div className="px-4 py-4 space-y-3">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div>
                        <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1">PICK</div>
                        <div className="flex items-baseline gap-2" data-testid="text-signal-pick">
                          <span className="font-mono text-[9px] font-bold border border-border px-1.5 py-0.5 text-muted-foreground tracking-widest">
                            {signalData.pick}
                          </span>
                          <span className={`font-mono font-black text-lg ${signalData.pick === 'HOME' ? 'text-team-home' : signalData.pick === 'AWAY' ? 'text-team-away' : 'text-foreground'}`}>
                            {signalData.pick_name}
                          </span>
                        </div>
                        <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                          {(signalData.model_probability * 100).toFixed(1)}% prob · {signalData.fair_odds_decimal.toFixed(2)} fair odds
                        </div>
                      </div>
                      <div className="flex gap-6">
                        <div className="text-right">
                          <div
                            className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1 inline-flex items-center gap-1 cursor-help"
                            title="EDGE = our model's win probability minus the market's implied probability. Positive edge means the price looks too long; negative means the market is shorter than our model."
                          >
                            EDGE
                            <Info className="w-2.5 h-2.5 opacity-60" />
                          </div>
                          <div
                            className={`font-mono font-black text-lg ${signalData.edge_pct >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                            data-testid="text-signal-edge"
                          >
                            {signalData.edge_pct >= 0 ? '+' : ''}{signalData.edge_pct.toFixed(1)}%
                          </div>
                          <div className="font-mono text-[9px] text-muted-foreground">
                            {(signalData.home_moneyline != null || signalData.away_moneyline != null)
                              ? 'vs market'
                              : 'vs 50% baseline'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div
                            className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1 inline-flex items-center gap-1 cursor-help"
                            title="KELLY = the share of your bankroll the Kelly Criterion suggests staking, given the edge and the price. NO BET means the model sees no positive expected value at the current odds."
                          >
                            KELLY
                            <Info className="w-2.5 h-2.5 opacity-60" />
                          </div>
                          {signalData.kelly_fraction <= 0 ? (
                            <div className="font-mono font-black text-lg text-red-500 dark:text-red-400" data-testid="text-signal-kelly">
                              NO BET
                            </div>
                          ) : (
                            <div className="font-mono font-black text-lg text-foreground" data-testid="text-signal-kelly">
                              {(signalData.kelly_fraction * 100).toFixed(1)}%
                            </div>
                          )}
                          <div className="font-mono text-[9px] text-muted-foreground">of bankroll</div>
                        </div>
                      </div>
                    </div>

                    {signalData.kelly_fraction <= 0 && (signalData.home_moneyline != null || signalData.away_moneyline != null) && (
                      <div
                        className="font-mono text-[10px] text-muted-foreground bg-muted/30 border border-border/60 rounded-sm p-2 leading-relaxed"
                        data-testid="text-no-bet-explanation"
                      >
                        <span className="font-bold text-foreground">Why no Kelly stake?</span>{' '}
                        The market's price already reflects (or beats) our model's win probability for {signalData.pick_name}, so there's no positive expected value to bet into. Kelly only recommends a stake when our edge is positive at the current odds.
                      </div>
                    )}

                    {(signalData.home_moneyline == null && signalData.away_moneyline == null) && (
                      <div
                        className="font-mono text-[10px] text-muted-foreground bg-muted/30 border border-border/60 rounded-sm p-2 leading-relaxed"
                        data-testid="text-no-odds-explanation"
                      >
                        <span className="font-bold text-foreground">Edge shown vs 50% baseline.</span>{' '}
                        We haven't pulled live moneylines for this matchup yet, so edge is computed against an even-money baseline rather than the real market price. Kelly will activate once odds are ingested.
                      </div>
                    )}

                    {/* Market Odds */}
                    <div>
                      <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1">MARKET ODDS</div>
                      {(signalData.home_moneyline != null || signalData.away_moneyline != null) ? (
                        <>
                          <div className="flex items-center gap-4 flex-wrap">
                            <span>
                              <span className="font-mono text-xs text-team-home font-bold">{match.homeTeam.split(' ').pop()}</span>
                              <span className="font-mono text-sm font-black ml-1.5 text-yellow-500 dark:text-yellow-400">
                                {signalData.home_moneyline != null ? (signalData.home_moneyline > 0 ? `+${signalData.home_moneyline}` : `${signalData.home_moneyline}`) : '—'}
                              </span>
                            </span>
                            <span className="text-muted-foreground font-mono text-xs">/</span>
                            <span>
                              <span className="font-mono text-xs text-team-away font-bold">{match.awayTeam.split(' ').pop()}</span>
                              <span className="font-mono text-sm font-black ml-1.5 text-yellow-500 dark:text-yellow-400">
                                {signalData.away_moneyline != null ? (signalData.away_moneyline > 0 ? `+${signalData.away_moneyline}` : `${signalData.away_moneyline}`) : '—'}
                              </span>
                            </span>
                          </div>
                          {signalData.odds_at != null ? (
                            <div className="font-mono text-[9px] text-muted-foreground/60 mt-1" data-testid="text-odds-timestamp">
                              Odds as of {format(new Date(signalData.odds_at), 'h:mm a')}
                            </div>
                          ) : (
                            <div className="font-mono text-[9px] text-muted-foreground/40 mt-1">No market odds</div>
                          )}
                        </>
                      ) : (
                        <div className="font-mono text-xs text-muted-foreground/60" data-testid="text-no-market-odds">No market odds</div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[9px] text-muted-foreground tracking-widest">SIGNAL STRENGTH</span>
                        <span className="font-mono text-[9px] font-bold text-foreground" data-testid="text-signal-strength">
                          {signalData.signal_strength}<span className="text-muted-foreground font-normal">/100</span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${signalData.signal_strength >= 70 ? 'bg-green-500 dark:bg-green-400' : signalData.signal_strength >= 45 ? 'bg-foreground' : 'bg-muted-foreground/40'}`}
                          style={{ width: `${signalData.signal_strength}%` }}
                        />
                      </div>
                    </div>
                    {signalData.ats_trend && (
                      <div className="font-mono text-[9px] text-muted-foreground" data-testid="text-signal-ats">
                        <span className="tracking-widest">ATS LAST 10 · </span>
                        <span className="text-foreground font-bold">{signalData.ats_trend}</span>
                        <span> ({signalData.pick_name})</span>
                      </div>
                    )}

                    {/* Bankroll Calculator — only shown when there's a positive Kelly */}
                    {signalData.kelly_fraction > 0 && (
                      <div className="pt-1">
                        <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1.5">BANKROLL CALCULATOR</div>
                        <div className="flex items-center gap-3 flex-wrap">
                          <div className="flex items-center border border-border">
                            <span className="font-mono text-[10px] text-muted-foreground px-2 py-1.5 border-r border-border select-none">$</span>
                            <input
                              type="number"
                              min="0"
                              placeholder="your bankroll"
                              value={bankroll}
                              onChange={e => setBankroll(e.target.value)}
                              className="font-mono text-[11px] bg-transparent text-foreground px-2 py-1.5 w-32 outline-none placeholder:text-muted-foreground/40"
                              data-testid="input-bankroll"
                            />
                          </div>
                          {bankroll !== '' && parseFloat(bankroll) > 0 && (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[9px] text-muted-foreground">→</span>
                              <span className="font-mono text-sm font-black text-yellow-500 dark:text-yellow-400" data-testid="text-stake">
                                ${(parseFloat(bankroll) * signalData.kelly_fraction).toFixed(2)}
                              </span>
                              <span className="font-mono text-[9px] text-muted-foreground">recommended stake</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div
                      className="font-mono text-[8.5px] text-muted-foreground/50 tracking-wide pt-1 leading-relaxed"
                      data-testid="text-signal-disclaimer"
                    >
                      Model output for informational purposes. Not a guaranteed outcome. Past performance does not predict future results. 18+ — please gamble responsibly.
                    </div>
                  </div>
                </div>
              )}

              {/* ── MODEL ANALYTICS ─────────────────────── */}
              {prediction && (
                <div
                  data-testid="model-analytics-section"
                  className={signalData ? 'border-t border-yellow-400/20' : ''}
                >
                  <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                    <Activity className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">MODEL ANALYTICS</span>
                  </div>
                  <div className="px-4 py-4 space-y-3">

                    {/* Win probability */}
                    {prediction.analyticsWinProb != null && (
                      <div>
                        <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-2">WIN PROBABILITY</div>
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-[9px] text-team-home shrink-0 w-20 truncate">{match.homeTeam.split(' ').pop()}</span>
                            <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-[hsl(var(--team-home))] rounded-full" style={{ width: `${prediction.analyticsWinProb * 100}%` }} />
                            </div>
                            <span className="font-mono text-[9px] font-bold text-foreground w-10 text-right" data-testid="text-home-win-prob">
                              {(prediction.analyticsWinProb * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-[9px] text-team-away shrink-0 w-20 truncate">{match.awayTeam.split(' ').pop()}</span>
                            <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-[hsl(var(--team-away))] rounded-full" style={{ width: `${(1 - prediction.analyticsWinProb) * 100}%` }} />
                            </div>
                            <span className="font-mono text-[9px] font-bold text-foreground w-10 text-right" data-testid="text-away-win-prob">
                              {((1 - prediction.analyticsWinProb) * 100).toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Fair value odds — model + market side-by-side */}
                    {prediction.analyticsWinProb != null && (() => {
                      const modelHomeOdds = 1 / Math.max(0.01, prediction.analyticsWinProb);
                      const modelAwayOdds = 1 / Math.max(0.01, 1 - prediction.analyticsWinProb);

                      // No-vig market fair odds — strip the bookmaker margin from
                      // both sides' implied probabilities, then re-express as decimal.
                      // Only renders when both moneylines are present.
                      let marketHomeOdds: number | null = null;
                      let marketAwayOdds: number | null = null;
                      if (signalData?.home_moneyline != null && signalData?.away_moneyline != null) {
                        const mlToImplied = (ml: number) =>
                          ml > 0 ? 100 / (ml + 100) : Math.abs(ml) / (Math.abs(ml) + 100);
                        const homeImp = mlToImplied(signalData.home_moneyline);
                        const awayImp = mlToImplied(signalData.away_moneyline);
                        const total = homeImp + awayImp;
                        if (total > 0 && homeImp > 0 && awayImp > 0) {
                          marketHomeOdds = total / homeImp;
                          marketAwayOdds = total / awayImp;
                        }
                      }

                      return (
                        <div className="space-y-2.5">
                          <div>
                            <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1.5">MODEL FAIR ODDS</div>
                            <div className="flex items-center gap-4 flex-wrap">
                              <span>
                                <span className="font-mono text-[9px] text-team-home">{match.homeTeam.split(' ').pop()}</span>
                                <span className="font-mono text-sm font-black ml-1.5 text-foreground" data-testid="text-home-fair-odds">
                                  {modelHomeOdds.toFixed(2)}
                                </span>
                              </span>
                              <span className="font-mono text-[9px] text-muted-foreground">/</span>
                              <span>
                                <span className="font-mono text-[9px] text-team-away">{match.awayTeam.split(' ').pop()}</span>
                                <span className="font-mono text-sm font-black ml-1.5 text-foreground" data-testid="text-away-fair-odds">
                                  {modelAwayOdds.toFixed(2)}
                                </span>
                              </span>
                              <span className="font-mono text-[9px] text-muted-foreground/50 ml-auto">decimal · model-implied</span>
                            </div>
                          </div>
                          {marketHomeOdds != null && marketAwayOdds != null && (
                            <div>
                              <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1.5">MARKET FAIR ODDS</div>
                              <div className="flex items-center gap-4 flex-wrap">
                                <span>
                                  <span className="font-mono text-[9px] text-team-home">{match.homeTeam.split(' ').pop()}</span>
                                  <span className="font-mono text-sm font-black ml-1.5 text-foreground" data-testid="text-home-market-fair-odds">
                                    {marketHomeOdds.toFixed(2)}
                                  </span>
                                </span>
                                <span className="font-mono text-[9px] text-muted-foreground">/</span>
                                <span>
                                  <span className="font-mono text-[9px] text-team-away">{match.awayTeam.split(' ').pop()}</span>
                                  <span className="font-mono text-sm font-black ml-1.5 text-foreground" data-testid="text-away-market-fair-odds">
                                    {marketAwayOdds.toFixed(2)}
                                  </span>
                                </span>
                                <span className="font-mono text-[9px] text-muted-foreground/50 ml-auto">decimal · no-vig consensus</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Model confidence */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[9px] text-muted-foreground tracking-widest">MACHINE CONFIDENCE</span>
                        <span className="font-mono text-[9px] font-bold text-foreground" data-testid="text-model-confidence">
                          {prediction.confidencePct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${prediction.confidencePct >= 70 ? 'bg-green-500 dark:bg-green-400' : prediction.confidencePct >= 50 ? 'bg-foreground' : 'bg-muted-foreground/40'}`}
                          style={{ width: `${prediction.confidencePct}%` }}
                        />
                      </div>
                      {/* Low-data transparency: surface when prompt had little/no historical context */}
                      {prediction.historicalSampleSize !== null && prediction.historicalSampleSize < 3 && (
                        prediction.historicalSampleSize === 0 ? (
                          <div
                            className="mt-2 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2"
                            data-testid="badge-no-prior-matchups"
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400 mt-px" />
                            <div className="min-w-0">
                              <div className="font-mono text-[10px] font-bold tracking-widest text-amber-700 dark:text-amber-300">
                                NO PRIOR MATCHUPS
                              </div>
                              <div className="text-[11px] text-amber-700/90 dark:text-amber-200/90 leading-snug">
                                No past games between these teams have been graded yet. The model has no historical baseline for this matchup — treat this prediction with extra caution.
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            className="mt-2 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2"
                            data-testid="badge-limited-history"
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400 mt-px" />
                            <div className="min-w-0">
                              <div className="font-mono text-[10px] font-bold tracking-widest text-amber-700 dark:text-amber-300">
                                LIMITED HISTORY
                              </div>
                              <div className="text-[11px] text-amber-700/90 dark:text-amber-200/90 leading-snug">
                                Only {prediction.historicalSampleSize} past matchup{prediction.historicalSampleSize === 1 ? '' : 's'} found — confidence is reduced. Prediction improves as more games are graded.
                              </div>
                            </div>
                          </div>
                        )
                      )}
                    </div>

                    {/* Elo comparison */}
                    {comparison.home.eloRating != null && comparison.away.eloRating != null && (
                      <div>
                        <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-1.5">ELO RATINGS</div>
                        <div className="flex items-center gap-4 flex-wrap">
                          <div>
                            <span className="font-mono text-[9px] text-team-home">{match.homeTeam.split(' ').pop()}</span>
                            <span className="font-mono text-sm font-black ml-1.5 text-foreground">{comparison.home.eloRating.toFixed(0)}</span>
                          </div>
                          <span className="font-mono text-[9px] text-muted-foreground">vs</span>
                          <div>
                            <span className="font-mono text-[9px] text-team-away">{match.awayTeam.split(' ').pop()}</span>
                            <span className="font-mono text-sm font-black ml-1.5 text-foreground">{comparison.away.eloRating.toFixed(0)}</span>
                          </div>
                          {comparison.eloDelta !== 0 && (
                            <div className="font-mono text-[9px] text-muted-foreground ml-auto">
                              Δ{Math.abs(comparison.eloDelta).toFixed(0)} {comparison.eloDelta > 0 ? '→ home adv' : '→ away adv'}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                  </div>
                </div>
              )}

              {/* ── PROJECTED SCORE ─────────────────────── */}
              {prediction && prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                <div data-testid="projected-total-section" className="border-t border-yellow-400/20">
                  <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                    <BarChart2 className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">PROJECTED SCORE</span>
                  </div>
                  <div className="px-4 py-4 flex flex-col sm:flex-row sm:items-end gap-4">
                    <div>
                      <div className="font-mono font-black text-2xl" data-testid="text-projected-total">
                        {(prediction.projectedHomeScore + prediction.projectedAwayScore).toFixed(0)}
                        <span className="text-muted-foreground font-normal text-sm ml-1.5">
                          {match.league === 'EPL' ? 'goals' : match.league === 'MLB' ? 'runs' : 'pts'}
                        </span>
                      </div>
                      <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                        {match.awayTeam.split(' ').pop()} {prediction.projectedAwayScore?.toFixed(0)} — {prediction.projectedHomeScore?.toFixed(0)} {match.homeTeam.split(' ').pop()}
                      </div>
                      {(comparison.home.patternAvgHome !== null || comparison.away.patternAvgAway !== null) && (
                        <div className="font-mono text-[9px] text-muted-foreground/60 mt-1" data-testid="text-pattern-basis">
                          <span className="tracking-widest">PATTERN BASE ·</span>{' '}
                          {comparison.home.patternAvgHome != null && <span>{match.homeTeam.split(' ').pop()} {comparison.home.patternAvgHome.toFixed(1)}H</span>}
                          {comparison.home.patternAvgHome != null && comparison.away.patternAvgAway != null && <span> · </span>}
                          {comparison.away.patternAvgAway != null && <span>{match.awayTeam.split(' ').pop()} {comparison.away.patternAvgAway.toFixed(1)}A</span>}
                        </div>
                      )}
                    </div>
                    {spreadPred?.marketTotalLine != null && (() => {
                      const projTotal = prediction.projectedHomeScore! + prediction.projectedAwayScore!;
                      const ouPick = projTotal > spreadPred.marketTotalLine ? 'OVER' : projTotal < spreadPred.marketTotalLine ? 'UNDER' : null;
                      if (!ouPick) return null;
                      return (
                        <div className="flex items-center gap-1.5" data-testid="text-ou-pick">
                          <span className="font-mono text-xs font-black border border-border px-1.5 py-0.5">
                            {ouPick}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">{spreadPred.marketTotalLine.toFixed(1)}</span>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* ── PLAYER PROP SIGNALS ──────────────────── */}
              {playerPropsData?.hasData && playerPropsData.activeSignals.length > 0 && (
                <div className="border-t border-yellow-400/20" data-testid="player-prop-signals-section">
                  <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center gap-2">
                    <Activity className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">PLAYER PROP SIGNALS</span>
                  </div>
                  <div className="p-4 space-y-1.5">
                    {playerPropsData.activeSignals.map((signal, i) => {
                      const isHot = signal.patternType === 'hot' || signal.patternType === 'home_boost' || signal.patternType === 'away_boost' || signal.patternType === 'btb_boost';
                      const isCold = signal.patternType === 'cold' || signal.patternType === 'home_decline' || signal.patternType === 'away_decline' || signal.patternType === 'btb_decline';
                      const Icon = isHot ? Flame : isCold ? Wind : Activity;
                      const signalColor = isHot ? 'text-team-home' : isCold ? 'text-team-away' : 'text-muted-foreground';
                      const pctAbs = Math.abs(signal.pctChange * 100);
                      const statLabel = signal.statType === 'points' ? 'PTS' : signal.statType === 'rebounds' ? 'REB' : signal.statType === 'assists' ? 'AST' : 'TPM';
                      return (
                        <div
                          key={`${signal.playerName}-${i}`}
                          className="flex items-center gap-2 p-2 border border-border"
                          data-testid={`prop-signal-${i}`}
                        >
                          <Icon className={`w-3 h-3 shrink-0 ${signalColor}`} />
                          <div className="flex-1 min-w-0">
                            <span className="font-mono font-bold text-xs">{signal.playerName}</span>
                            <span className="font-mono text-xs text-muted-foreground ml-1.5">{signal.patternLabel}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[9px] text-muted-foreground">{statLabel}</span>
                            <span className={`font-mono text-xs font-bold ${signalColor}`}>
                              {signal.contextAvg.toFixed(1)}
                              <span className="text-muted-foreground font-normal text-[9px] ml-0.5">
                                ({isHot ? '+' : '-'}{pctAbs.toFixed(0)}%)
                              </span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    <p className="font-mono text-[9px] text-muted-foreground/50 mt-0.5">
                      {playerPropsData.activeSignals.length} active signal{playerPropsData.activeSignals.length !== 1 ? 's' : ''} · season avg → context avg
                    </p>
                  </div>
                </div>
              )}

              {/* ── PROP TIP ────────────────────────────── */}
              {!propTip && (
                <div className="border-t border-yellow-400/20 px-4 py-6" data-testid="prop-tip-empty">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">PROP TIP</span>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground leading-relaxed">
                    No high-confidence player prop tip is available for this match yet. Tips are published once The Machine identifies a strong pattern-backed pick.
                  </p>
                </div>
              )}
              {propTip && (
                <div className="border-t border-yellow-400/20" data-testid="prop-tip-section">
                  <div className="px-4 py-2.5 border-b border-yellow-400/20 bg-muted/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-3 h-3 text-muted-foreground" />
                      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
                        {propTip.result ? 'PROP TIP RESULT' : 'PROP TIP'}
                      </span>
                    </div>
                    <span className="font-mono text-[9px] text-muted-foreground/40" data-testid="text-prop-tip-league">{match.league}</span>
                  </div>

                  {/* Player name + direction + result badge */}
                  <div className="px-4 pt-5 pb-4 border-b border-yellow-400/20">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <div className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground mb-2">THE PICK</div>
                        <div className="font-mono font-black text-3xl sm:text-4xl leading-none" data-testid="prop-tip-player">
                          {propTip.playerName}
                        </div>
                        <div className="flex items-center gap-2 mt-2 flex-wrap">
                          <span className="font-mono text-xs font-black border border-border px-2 py-1">
                            {propTip.pick.toUpperCase() === 'OVER' ? '↑ OVER' : '↓ UNDER'}
                          </span>
                          <span className="font-mono text-xs font-black border border-border px-2 py-1">{propTip.line}</span>
                          <span className="font-mono text-[9px] text-muted-foreground border border-border px-1.5 py-0.5" data-testid="badge-prop-market">
                            {marketLabel(propTip.market)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        {!propTip.result && (
                          <span className="font-mono text-[9px] text-muted-foreground border border-border px-2 py-1" data-testid="prop-tip-pending">PENDING</span>
                        )}
                        {propTip.result === 'WIN' && (
                          <span className="font-mono text-xs font-black text-green-500 border border-green-500/40 px-2 py-1" data-testid="prop-tip-result-win">WIN</span>
                        )}
                        {propTip.result === 'LOSS' && (
                          <span className="font-mono text-xs font-black text-red-500 border border-red-500/40 px-2 py-1" data-testid="prop-tip-result-loss">LOSS</span>
                        )}
                        {propTip.result === 'PUSH' && (
                          <span className="font-mono text-xs font-black text-muted-foreground border border-border px-2 py-1" data-testid="prop-tip-result-push">PUSH</span>
                        )}
                        {propTip.result && propTip.actualValue !== null && (
                          <div className="text-right mt-1" data-testid="prop-tip-actual">
                            <div className="font-mono text-[9px] text-muted-foreground tracking-widest">ACTUAL</div>
                            <div className="font-mono text-2xl font-black">{propTip.actualValue}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Confidence bar */}
                  <div className="px-4 py-3 border-b border-yellow-400/20 flex items-center gap-4 flex-wrap">
                    <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground shrink-0">MACHINE CONFIDENCE</span>
                    <div className="flex items-center gap-0.5">
                      {Array.from({ length: 10 }).map((_, i) => (
                        <div
                          key={i}
                          className={`h-2 w-4 ${i < Math.round(propTip.confidence / 10) ? 'bg-foreground' : 'bg-muted-foreground/20'}`}
                        />
                      ))}
                    </div>
                    <span className="font-mono text-[9px] text-muted-foreground/60" data-testid="text-prop-confidence">{propTip.confidence}%</span>
                    {propTip.calibrationScope === 'raw' && (
                      <span
                        className="font-mono text-[9px] text-muted-foreground border border-border px-1.5 py-0.5"
                        title="Not yet calibrated — fewer than 50 graded prop tips on record. Shown value is the raw heuristic confidence."
                        data-testid="badge-calibration-raw"
                      >
                        EARLY DAYS · UNCALIBRATED
                      </span>
                    )}
                    {propTip.calibrationScope === 'league' && (
                      <span
                        className="font-mono text-[9px] text-muted-foreground border border-border px-1.5 py-0.5"
                        title={`Calibrated against historical ${match.league} prop tip win rate.`}
                        data-testid="badge-calibration-league"
                      >
                        CAL · {match.league}
                      </span>
                    )}
                  </div>

                  {/* Recent avg vs line */}
                  {propTip.playerRecentAvg !== null && (
                    <div className="px-4 py-3 border-b border-yellow-400/20 flex items-center gap-4">
                      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground shrink-0">RECENT AVG</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-black">{propTip.playerRecentAvg.toFixed(1)}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {propTip.playerRecentAvg > propTip.line ? '↑' : propTip.playerRecentAvg < propTip.line ? '↓' : '→'}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">line {propTip.line}</span>
                      </div>
                    </div>
                  )}

                  {/* Book line evaluator — paste your sportsbook's line, get OVER/UNDER/PASS */}
                  <PropBookLineEvaluator
                    matchId={match.id}
                    playerName={propTip.playerName}
                    market={propTip.market}
                    predictedValue={propTip.predictedValue}
                  />

                  {/* Rationale */}
                  {propTip.rationale && (
                    <div className="px-4 py-3">
                      <div className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground mb-1.5">RATIONALE</div>
                      <p className="font-mono text-[10px] text-muted-foreground leading-relaxed" data-testid="prop-tip-rationale">
                        {propTip.rationale}
                      </p>
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* ── HEAD-TO-HEAD ──────────────────────────────── */}
          {headToHead && headToHead.matches?.length > 0 && (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="head-to-head">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <History className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">HEAD-TO-HEAD</span>
              </div>
              <div className="p-4">
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
                  <div className="text-center">
                    <div className="font-mono text-3xl font-black text-team-away" data-testid="h2h-away-wins">{headToHead.awayWins}</div>
                    <div className="font-mono text-[9px] text-muted-foreground uppercase">{match.awayTeam.split(' ').pop()}</div>
                  </div>
                  {headToHead.draws > 0 && (
                    <div className="text-center">
                      <div className="font-mono text-3xl font-black text-muted-foreground">{headToHead.draws}</div>
                      <div className="font-mono text-[9px] text-muted-foreground">DRAW</div>
                    </div>
                  )}
                  <div className="text-center">
                    <div className="font-mono text-3xl font-black text-team-home" data-testid="h2h-home-wins">{headToHead.homeWins}</div>
                    <div className="font-mono text-[9px] text-muted-foreground uppercase">{match.homeTeam.split(' ').pop()}</div>
                  </div>
                </div>
                <div className="space-y-0">
                  {headToHead.matches.slice(0, 5).map((m, i) => {
                    const winnerName = m.winner ?? '';
                    const isAwayWin = winnerName === match.awayTeam ||
                      (winnerName.split(' ').pop()?.toLowerCase() === match.awayTeam.split(' ').pop()?.toLowerCase());
                    const isHomeWin = !isAwayWin && (winnerName === match.homeTeam ||
                      (winnerName.split(' ').pop()?.toLowerCase() === match.homeTeam.split(' ').pop()?.toLowerCase()));
                    const winnerColour = isAwayWin ? 'text-team-away' : isHomeWin ? 'text-team-home' : 'text-muted-foreground';
                    return (
                      <div
                        key={i}
                        className={`flex items-center justify-between py-2 ${i < Math.min(headToHead.matches.length, 5) - 1 ? 'border-b border-border' : ''}`}
                        data-testid={`h2h-match-${i}`}
                      >
                        <span className="font-mono text-[9px] text-muted-foreground w-14 shrink-0">
                          {format(new Date(m.date), 'MMM d')}
                        </span>
                        <span className="font-mono text-xs flex-1 text-center">
                          <span className={isAwayWin ? 'font-black text-team-away' : 'text-muted-foreground'}>
                            {m.awayTeam?.split(' ').pop()} {m.awayScore}
                          </span>
                          <span className="text-muted-foreground/40"> – </span>
                          <span className={isHomeWin ? 'font-black text-team-home' : 'text-muted-foreground'}>
                            {m.homeScore} {m.homeTeam?.split(' ').pop()}
                          </span>
                        </span>
                        <span className={`font-mono text-[9px] font-bold w-16 text-right shrink-0 ${winnerColour}`}>
                          {m.winner?.split(' ').pop()} W
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 font-mono text-[9px] text-muted-foreground/40">
                  Last {headToHead.matches.length} meetings
                </div>
              </div>
            </div>
          )}

          {/* ── MLB DEEP DIVE ─────────────────────────────── */}
          {isMLB && mlbEnrichment && (() => {
            const hasMlbContent =
              (mlbEnrichment.probablePitchers?.home || mlbEnrichment.probablePitchers?.away) ||
              (mlbEnrichment.teamStats.home || mlbEnrichment.teamStats.away) ||
              (mlbEnrichment.savant.home || mlbEnrichment.savant.away);
            if (!hasMlbContent) return null;
            return (
              <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="mlb-deep-dive-section">
                <div className="px-4 py-3 border-b-2 border-border bg-muted/30">
                  <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">MLB DEEP DIVE</span>
                </div>
                <div className="p-4 space-y-5">

                  {mlbEnrichment.probablePitchers && (mlbEnrichment.probablePitchers.home || mlbEnrichment.probablePitchers.away) && (
                    <div data-testid="mlb-probable-pitchers">
                      <Divider label="PITCHING MATCHUP" />
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex-1 text-left">
                          {mlbEnrichment.probablePitchers.away ? (
                            <>
                              <div className="font-mono text-xs font-bold leading-tight" data-testid="mlb-away-pitcher-name">
                                {mlbEnrichment.probablePitchers.away.name}
                              </div>
                              {mlbEnrichment.probablePitchers.away.stats && (
                                <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                                  {mlbEnrichment.probablePitchers.away.stats.wins}-{mlbEnrichment.probablePitchers.away.stats.losses}
                                  {mlbEnrichment.probablePitchers.away.stats.era != null && ` · ERA ${mlbEnrichment.probablePitchers.away.stats.era.toFixed(2)}`}
                                  {mlbEnrichment.probablePitchers.away.stats.whip != null && ` · WHIP ${mlbEnrichment.probablePitchers.away.stats.whip.toFixed(2)}`}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="font-mono text-xs text-muted-foreground">TBD</span>
                          )}
                        </div>
                        <span className="font-mono text-[9px] text-muted-foreground/50 tracking-widest self-start mt-0.5 shrink-0">vs</span>
                        <div className="flex-1 text-right">
                          {mlbEnrichment.probablePitchers.home ? (
                            <>
                              <div className="font-mono text-xs font-bold leading-tight" data-testid="mlb-home-pitcher-name">
                                {mlbEnrichment.probablePitchers.home.name}
                              </div>
                              {mlbEnrichment.probablePitchers.home.stats && (
                                <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                                  {mlbEnrichment.probablePitchers.home.stats.wins}-{mlbEnrichment.probablePitchers.home.stats.losses}
                                  {mlbEnrichment.probablePitchers.home.stats.era != null && ` · ERA ${mlbEnrichment.probablePitchers.home.stats.era.toFixed(2)}`}
                                  {mlbEnrichment.probablePitchers.home.stats.whip != null && ` · WHIP ${mlbEnrichment.probablePitchers.home.stats.whip.toFixed(2)}`}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="font-mono text-xs text-muted-foreground">TBD</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {(mlbEnrichment.teamStats.home || mlbEnrichment.teamStats.away) && (() => {
                    const hs = mlbEnrichment.teamStats.home;
                    const as_ = mlbEnrichment.teamStats.away;
                    const fmt1 = (v: number) => v.toFixed(1);
                    return (
                      <>
                        <div data-testid="mlb-team-record">
                          <Divider label="SEASON RECORD" />
                          <div className="space-y-3">
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{as_ ? `${as_.wins}-${as_.losses}` : '—'}</span>
                                <span className="font-mono text-[9px] text-muted-foreground tracking-widest">W-L</span>
                                <span className="font-mono text-xs font-bold">{hs ? `${hs.wins}-${hs.losses}` : '—'}</span>
                              </div>
                              {hs && as_ && (
                                <SplitBar homeValue={hs.winPercent * 100} awayValue={as_.winPercent * 100} homeLabel="" awayLabel="" />
                              )}
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="font-mono text-xs font-bold">{as_ ? `${as_.roadWins}-${as_.roadLosses}` : '—'}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">ROAD RECORD</span>
                              <span className="font-mono text-xs font-bold">{hs ? `${hs.homeWins}-${hs.homeLosses}` : '—'}</span>
                            </div>
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{as_ ? fmt1(as_.avgRunsFor) : '—'}</span>
                                <span className="font-mono text-[9px] text-muted-foreground tracking-widest">AVG RUNS/G</span>
                                <span className="font-mono text-xs font-bold">{hs ? fmt1(hs.avgRunsFor) : '—'}</span>
                              </div>
                              {hs && as_ && (
                                <SplitBar homeValue={hs.avgRunsFor} awayValue={as_.avgRunsFor} homeLabel="" awayLabel="" />
                              )}
                            </div>
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{as_ ? fmt1(as_.avgRunsAgainst) : '—'}</span>
                                <span className="font-mono text-[9px] text-muted-foreground tracking-widest">AVG RUNS AGAINST</span>
                                <span className="font-mono text-xs font-bold">{hs ? fmt1(hs.avgRunsAgainst) : '—'}</span>
                              </div>
                              {hs && as_ && (
                                <SplitBar homeValue={as_.avgRunsAgainst > 0 ? 1 / as_.avgRunsAgainst : 0} awayValue={hs.avgRunsAgainst > 0 ? 1 / hs.avgRunsAgainst : 0} homeLabel="" awayLabel="" />
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    );
                  })()}

                  {canSeePremium && prediction && prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                    <div data-testid="mlb-projected-total">
                      <Divider label="PROJECTED TOTAL" />
                      <div className="font-mono text-2xl font-black" data-testid="mlb-projected-total-value">
                        {(prediction.projectedHomeScore + prediction.projectedAwayScore).toFixed(0)}{' '}
                        <span className="font-normal text-muted-foreground text-sm">runs</span>
                      </div>
                    </div>
                  )}

                  {canSeePremium && (mlbEnrichment.savant.home || mlbEnrichment.savant.away) && (
                    <div data-testid="mlb-savant-stats">
                      <button
                        className="w-full flex items-center justify-between font-mono text-[9px] text-muted-foreground tracking-widest py-2 hover-elevate border border-border px-2"
                        onClick={() => setShowStatcast(v => !v)}
                        data-testid="button-toggle-statcast"
                        aria-expanded={showStatcast}
                      >
                        <span>ADVANCED STATS (STATCAST)</span>
                        {showStatcast ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                      {showStatcast && (() => {
                        const hs = mlbEnrichment.savant.home;
                        const as_ = mlbEnrichment.savant.away;
                        return (
                          <div className="mt-3 space-y-3">
                            {(hs?.pitcherXEra != null || as_?.pitcherXEra != null) && (
                              <div>
                                <div className="flex justify-between mb-1">
                                  <span className="font-mono text-xs font-bold">{as_?.pitcherXEra != null ? as_.pitcherXEra.toFixed(2) : '—'}</span>
                                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest">xERA</span>
                                  <span className="font-mono text-xs font-bold">{hs?.pitcherXEra != null ? hs.pitcherXEra.toFixed(2) : '—'}</span>
                                </div>
                                {hs?.pitcherXEra != null && as_?.pitcherXEra != null && (
                                  <SplitBar homeValue={hs.pitcherXEra > 0 ? 1 / hs.pitcherXEra : 0} awayValue={as_.pitcherXEra > 0 ? 1 / as_.pitcherXEra : 0} homeLabel="" awayLabel="" />
                                )}
                              </div>
                            )}
                            {(hs?.batterXwOba != null || as_?.batterXwOba != null) && (
                              <div>
                                <div className="flex justify-between mb-1">
                                  <span className="font-mono text-xs font-bold">{as_?.batterXwOba != null ? as_.batterXwOba.toFixed(3) : '—'}</span>
                                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest">xwOBA</span>
                                  <span className="font-mono text-xs font-bold">{hs?.batterXwOba != null ? hs.batterXwOba.toFixed(3) : '—'}</span>
                                </div>
                                {hs?.batterXwOba != null && as_?.batterXwOba != null && (
                                  <SplitBar homeValue={hs.batterXwOba * 1000} awayValue={as_.batterXwOba * 1000} homeLabel="" awayLabel="" />
                                )}
                              </div>
                            )}
                            {(hs?.barrelPct != null || as_?.barrelPct != null) && (
                              <div>
                                <div className="flex justify-between mb-1">
                                  <span className="font-mono text-xs font-bold">{as_?.barrelPct != null ? `${as_.barrelPct.toFixed(1)}%` : '—'}</span>
                                  <span className="font-mono text-[9px] text-muted-foreground tracking-widest">BARREL%</span>
                                  <span className="font-mono text-xs font-bold">{hs?.barrelPct != null ? `${hs.barrelPct.toFixed(1)}%` : '—'}</span>
                                </div>
                                {hs?.barrelPct != null && as_?.barrelPct != null && (
                                  <SplitBar homeValue={hs.barrelPct} awayValue={as_.barrelPct} homeLabel="" awayLabel="" />
                                )}
                              </div>
                            )}
                            <div className="font-mono text-[9px] text-muted-foreground/40">Source: Baseball Savant / MLB Stats API</div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ── AFL DEEP DIVE ─────────────────────────────── */}
          {isAFL && aflEnrichment && (() => {
            const hs = aflEnrichment.homeStanding;
            const as_ = aflEnrichment.awayStanding;
            const hasAflContent = hs || as_ || aflEnrichment.tips.length > 0 || aflEnrichment.h2h;
            if (!hasAflContent) return null;
            const consensusConfidence = aflEnrichment.consensusHomeConfidence;
            const tipTeam = aflEnrichment.consensusTipTeam;
            return (
              <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="afl-deep-dive-section">
                <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center justify-between flex-wrap gap-1.5">
                  <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">AFL DEEP DIVE</span>
                  {aflEnrichment.roundName && (
                    <span className="font-mono text-[9px] text-muted-foreground" data-testid="afl-round-name">
                      {aflEnrichment.roundName}{aflEnrichment.venue && ` · ${aflEnrichment.venue}`}
                    </span>
                  )}
                </div>
                <div className="p-4 space-y-5">

                  {(hs || as_) && (
                    <div data-testid="afl-standings">
                      <Divider label="LADDER STANDINGS" />
                      <div className="space-y-2.5">
                        {hs?.rank != null && as_?.rank != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="afl-away-rank">#{as_.rank}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">LADDER RANK</span>
                              <span className="font-mono text-xs font-bold" data-testid="afl-home-rank">#{hs.rank}</span>
                            </div>
                            <SplitBar homeValue={19 - hs.rank} awayValue={19 - as_.rank} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        {hs?.percentage != null && as_?.percentage != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="afl-away-pct">{as_.percentage.toFixed(1)}%</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">PERCENTAGE</span>
                              <span className="font-mono text-xs font-bold" data-testid="afl-home-pct">{hs.percentage.toFixed(1)}%</span>
                            </div>
                            <SplitBar homeValue={hs.percentage} awayValue={as_.percentage} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        {(hs || as_) && (
                          <div className="flex justify-between">
                            <span className="font-mono text-xs text-muted-foreground" data-testid="afl-away-record">
                              {as_ ? `${as_.wins}W ${as_.losses}L${as_.draws > 0 ? ` ${as_.draws}D` : ''}` : '—'}
                            </span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">RECORD</span>
                            <span className="font-mono text-xs text-muted-foreground" data-testid="afl-home-record">
                              {hs ? `${hs.wins}W ${hs.losses}L${hs.draws > 0 ? ` ${hs.draws}D` : ''}` : '—'}
                            </span>
                          </div>
                        )}
                        {hs?.goalsFor != null && as_?.goalsFor != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="afl-away-goals-for">{as_.goalsFor}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">GOALS FOR</span>
                              <span className="font-mono text-xs font-bold" data-testid="afl-home-goals-for">{hs.goalsFor}</span>
                            </div>
                            <SplitBar homeValue={hs.goalsFor} awayValue={as_.goalsFor} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        {hs?.goalsAgainst != null && as_?.goalsAgainst != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="afl-away-goals-against">{as_.goalsAgainst}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">GOALS AGAINST</span>
                              <span className="font-mono text-xs font-bold" data-testid="afl-home-goals-against">{hs.goalsAgainst}</span>
                            </div>
                            <SplitBar homeValue={1000 - hs.goalsAgainst} awayValue={1000 - as_.goalsAgainst} homeLabel="" awayLabel="" />
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {aflEnrichment.tips.length > 0 && (
                    <div data-testid="afl-tips">
                      <Divider label={`SQUIGGLE MODEL TIPS (${aflEnrichment.tips.length} MODELS)`} />
                      {consensusConfidence != null && (
                        <div className="mb-3">
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold" data-testid="afl-away-confidence">
                              {(100 - consensusConfidence).toFixed(1)}%
                            </span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">
                              {tipTeam ? `CONSENSUS: ${tipTeam.split(' ').pop()}` : 'CONSENSUS'}
                            </span>
                            <span className="font-mono text-xs font-bold" data-testid="afl-home-confidence">
                              {consensusConfidence.toFixed(1)}%
                            </span>
                          </div>
                          <SplitBar homeValue={consensusConfidence} awayValue={100 - consensusConfidence} homeLabel="" awayLabel="" independent />
                        </div>
                      )}
                      {aflEnrichment.predictedHomeMargin != null && (
                        <div className="font-mono text-xs text-muted-foreground text-center mb-3" data-testid="afl-predicted-margin">
                          {aflEnrichment.predictedHomeMargin > 0
                            ? `${match.homeTeam?.split(' ').pop()} favoured by ${Math.abs(aflEnrichment.predictedHomeMargin).toFixed(1)} pts (avg)`
                            : aflEnrichment.predictedHomeMargin < 0
                            ? `${match.awayTeam?.split(' ').pop()} favoured by ${Math.abs(aflEnrichment.predictedHomeMargin).toFixed(1)} pts (avg)`
                            : 'Too close to call'}
                        </div>
                      )}
                      <div className="font-mono text-[9px] text-muted-foreground/40">Source: api.squiggle.com.au</div>
                    </div>
                  )}

                  {canSeePremium && prediction && prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                    <div data-testid="afl-projected-total">
                      <Divider label="PROJECTED TOTAL" />
                      <div className="font-mono text-2xl font-black" data-testid="afl-projected-total-value">
                        {(prediction.projectedHomeScore + prediction.projectedAwayScore).toFixed(0)}{' '}
                        <span className="font-normal text-muted-foreground text-sm">pts</span>
                      </div>
                    </div>
                  )}

                  {canSeePremium && spreadPred && spreadPred.predictedSpread !== 0 && (() => {
                    const predMargin = spreadPred.predictedSpread;
                    const projFavored = predMargin < 0 ? match.homeTeam : match.awayTeam;
                    const projMarginAbs = Math.abs(predMargin);
                    const projColor = predMargin < 0 ? 'text-team-home' : 'text-team-away';
                    const hasMarketLine = spreadPred.marketSpreadLine !== null && !isFinal && !isLive;
                    const spreadLine = spreadPred.marketSpreadLine!;
                    let marketDisplay: string | null = null;
                    if (hasMarketLine) {
                      const aiSpreadPick = predMargin < spreadLine ? 'HOME' : predMargin > spreadLine ? 'AWAY' : null;
                      if (aiSpreadPick) {
                        const mDisplay = aiSpreadPick === 'HOME'
                          ? (spreadLine <= 0 ? spreadLine.toFixed(1) : `+${spreadLine.toFixed(1)}`)
                          : (spreadLine >= 0 ? `-${spreadLine.toFixed(1)}` : `+${Math.abs(spreadLine).toFixed(1)}`);
                        const coverTeam = aiSpreadPick === 'HOME' ? match.homeTeam : match.awayTeam;
                        marketDisplay = `${coverTeam.split(' ').pop()} ${mDisplay} → COVER`;
                      }
                    }
                    return (
                      <div data-testid="afl-spread-projection">
                        <Divider label="MODEL SPREAD" />
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-2">
                            <span className={`font-mono font-black text-2xl ${projColor}`} data-testid="afl-spread-favored">
                              {projFavored.split(' ').pop()}
                            </span>
                            <span className="font-mono font-bold text-xl text-muted-foreground">
                              -{projMarginAbs.toFixed(1)}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground tracking-widest">projected</span>
                          </div>
                          {marketDisplay && (
                            <p className="font-mono text-[10px] text-muted-foreground" data-testid="afl-spread-market-pick">
                              vs market: {marketDisplay}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {aflEnrichment.h2h && aflEnrichment.h2h.gamesConsidered > 0 && (
                    <div data-testid="afl-h2h">
                      <Divider label={`HEAD TO HEAD (LAST ${aflEnrichment.h2h.gamesConsidered} MEETINGS)`} />
                      <div className="space-y-2">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold text-team-away" data-testid="afl-h2h-away-wins">{aflEnrichment.h2h.awayWins}W</span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">
                              H2H WINS{aflEnrichment.h2h.draws > 0 ? ` · ${aflEnrichment.h2h.draws}D` : ''}
                            </span>
                            <span className="font-mono text-xs font-bold text-team-home" data-testid="afl-h2h-home-wins">{aflEnrichment.h2h.homeWins}W</span>
                          </div>
                          {(aflEnrichment.h2h.homeWins + aflEnrichment.h2h.awayWins) > 0 && (
                            <SplitBar homeValue={aflEnrichment.h2h.homeWins} awayValue={aflEnrichment.h2h.awayWins} homeLabel="" awayLabel="" />
                          )}
                        </div>
                        <div className="flex justify-between">
                          <span className="font-mono text-xs text-muted-foreground" data-testid="afl-h2h-away-avg">{aflEnrichment.h2h.awayAvgScore} pts avg</span>
                          <span className="font-mono text-[9px] text-muted-foreground tracking-widest">AVG SCORE</span>
                          <span className="font-mono text-xs text-muted-foreground" data-testid="afl-h2h-home-avg">{aflEnrichment.h2h.homeAvgScore} pts avg</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ── NBA DEEP DIVE ─────────────────────────────── */}
          {isNBA && nbaEnrichment && (() => {
            const hs = nbaEnrichment.homeStanding;
            const as_ = nbaEnrichment.awayStanding;
            const h2hN = nbaEnrichment.h2h;
            const homeForm = nbaEnrichment.homeRecentForm ?? [];
            const awayForm = nbaEnrichment.awayRecentForm ?? [];
            const hasContent = hs || as_ || (h2hN && h2hN.totalMeetings > 0) || homeForm.length > 0 || awayForm.length > 0;
            if (!hasContent) return null;
            const fmtDate = (s: string): string => {
              if (!s) return '';
              const d = new Date(s);
              return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
            };
            return (
              <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="nba-deep-dive-section">
                <div className="px-4 py-3 border-b-2 border-border bg-muted/30">
                  <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">NBA DEEP DIVE</span>
                </div>
                <div className="p-4 space-y-5">

                  {(hs || as_) && (
                    <div data-testid="nba-standings">
                      <Divider label="CONFERENCE STANDINGS" />
                      <div className="space-y-2.5">
                        {hs?.conferenceRank != null && as_?.conferenceRank != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="nba-away-seed">
                                {as_.conference} #{as_.conferenceRank}
                              </span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">CONF SEED</span>
                              <span className="font-mono text-xs font-bold" data-testid="nba-home-seed">
                                {hs.conference} #{hs.conferenceRank}
                              </span>
                            </div>
                            <SplitBar homeValue={Math.max(16 - hs.conferenceRank, 0)} awayValue={Math.max(16 - as_.conferenceRank, 0)} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="font-mono text-xs text-muted-foreground" data-testid="nba-away-record">
                            {as_ ? `${as_.wins}-${as_.losses}${as_.streak ? ` · ${as_.streak}` : ''}` : '—'}
                          </span>
                          <span className="font-mono text-[9px] text-muted-foreground tracking-widest">RECORD</span>
                          <span className="font-mono text-xs text-muted-foreground" data-testid="nba-home-record">
                            {hs ? `${hs.wins}-${hs.losses}${hs.streak ? ` · ${hs.streak}` : ''}` : '—'}
                          </span>
                        </div>
                        {hs?.last10 && as_?.last10 && (
                          <div className="flex justify-between">
                            <span className="font-mono text-xs text-muted-foreground" data-testid="nba-away-last10">{as_.last10}</span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">LAST 10</span>
                            <span className="font-mono text-xs text-muted-foreground" data-testid="nba-home-last10">{hs.last10}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(hs || as_) && (
                    <div data-testid="nba-season-splits">
                      <Divider label="HOME / ROAD SPLITS" />
                      <div className="space-y-2.5">
                        <div className="flex justify-between">
                          <span className="font-mono text-xs font-bold" data-testid="nba-away-road">
                            {as_?.awayRecord || '—'}
                          </span>
                          <span className="font-mono text-[9px] text-muted-foreground tracking-widest">ROAD RECORD</span>
                          <span className="font-mono text-xs font-bold" data-testid="nba-home-home">
                            {hs?.homeRecord || '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {(hs || as_) && (
                    <div data-testid="nba-scoring">
                      <Divider label="SCORING" />
                      <div className="space-y-3">
                        {hs?.ppg != null && as_?.ppg != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="nba-away-ppg">{as_.ppg.toFixed(1)}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">PPG</span>
                              <span className="font-mono text-xs font-bold" data-testid="nba-home-ppg">{hs.ppg.toFixed(1)}</span>
                            </div>
                            <SplitBar homeValue={hs.ppg} awayValue={as_.ppg} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        {hs?.oppPpg != null && as_?.oppPpg != null && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold" data-testid="nba-away-opp-ppg">{as_.oppPpg.toFixed(1)}</span>
                              <span className="font-mono text-[9px] text-muted-foreground tracking-widest">OPP PPG</span>
                              <span className="font-mono text-xs font-bold" data-testid="nba-home-opp-ppg">{hs.oppPpg.toFixed(1)}</span>
                            </div>
                            <SplitBar homeValue={as_.oppPpg > 0 ? 1 / as_.oppPpg : 0} awayValue={hs.oppPpg > 0 ? 1 / hs.oppPpg : 0} homeLabel="" awayLabel="" />
                          </div>
                        )}
                        {hs?.differential != null && as_?.differential != null && (
                          <div className="flex justify-between">
                            <span className={`font-mono text-xs font-bold ${as_.differential >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`} data-testid="nba-away-net">
                              {as_.differential >= 0 ? '+' : ''}{as_.differential.toFixed(1)}
                            </span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">NET RTG</span>
                            <span className={`font-mono text-xs font-bold ${hs.differential >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`} data-testid="nba-home-net">
                              {hs.differential >= 0 ? '+' : ''}{hs.differential.toFixed(1)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {h2hN && h2hN.totalMeetings > 0 && (
                    <div data-testid="nba-h2h">
                      <Divider label={`HEAD TO HEAD (LAST ${h2hN.totalMeetings} MEETING${h2hN.totalMeetings === 1 ? '' : 'S'})`} />
                      <div className="space-y-2">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold text-team-away" data-testid="nba-h2h-away-wins">{h2hN.awayWins}W</span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">SERIES</span>
                            <span className="font-mono text-xs font-bold text-team-home" data-testid="nba-h2h-home-wins">{h2hN.homeWins}W</span>
                          </div>
                          {(h2hN.homeWins + h2hN.awayWins) > 0 && (
                            <SplitBar homeValue={h2hN.homeWins} awayValue={h2hN.awayWins} homeLabel="" awayLabel="" />
                          )}
                        </div>
                        {h2hN.homeAvgScore != null && h2hN.awayAvgScore != null && (
                          <div className="flex justify-between">
                            <span className="font-mono text-xs text-muted-foreground" data-testid="nba-h2h-away-avg">{h2hN.awayAvgScore} pts avg</span>
                            <span className="font-mono text-[9px] text-muted-foreground tracking-widest">AVG SCORE</span>
                            <span className="font-mono text-xs text-muted-foreground" data-testid="nba-h2h-home-avg">{h2hN.homeAvgScore} pts avg</span>
                          </div>
                        )}
                        {h2hN.lastMeeting && (
                          <div className="font-mono text-[10px] text-muted-foreground text-center pt-1" data-testid="nba-h2h-last-meeting">
                            Last meeting · {fmtDate(h2hN.lastMeeting.date)} · {h2hN.lastMeeting.awayTeam.split(' ').pop()} {h2hN.lastMeeting.awayScore} – {h2hN.lastMeeting.homeScore} {h2hN.lastMeeting.homeTeam.split(' ').pop()}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(homeForm.length > 0 || awayForm.length > 0) && (
                    <div data-testid="nba-recent-form">
                      <Divider label="RECENT FORM (LAST 5)" />
                      <div className="grid grid-cols-2 gap-4">
                        <div data-testid="nba-away-form">
                          <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-2 text-team-away">{match.awayTeam.split(' ').pop()}</div>
                          <div className="flex gap-1 mb-2">
                            {awayForm.map((g, i) => <FormDot key={`af-${i}`} result={g.result} />)}
                            {awayForm.length === 0 && <span className="font-mono text-[10px] text-muted-foreground">—</span>}
                          </div>
                          <div className="space-y-1">
                            {awayForm.slice(0, 5).map((g, i) => (
                              <div key={`afr-${i}`} className="font-mono text-[10px] text-muted-foreground flex justify-between gap-2">
                                <span className="truncate">{g.venue === 'home' ? 'vs' : '@'} {g.opponent.split(' ').pop()}</span>
                                <span className={g.result === 'W' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                                  {g.result} {g.teamScore}-{g.oppScore}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div data-testid="nba-home-form">
                          <div className="font-mono text-[9px] text-muted-foreground tracking-widest mb-2 text-team-home text-right">{match.homeTeam.split(' ').pop()}</div>
                          <div className="flex gap-1 mb-2 justify-end">
                            {homeForm.map((g, i) => <FormDot key={`hf-${i}`} result={g.result} />)}
                            {homeForm.length === 0 && <span className="font-mono text-[10px] text-muted-foreground">—</span>}
                          </div>
                          <div className="space-y-1">
                            {homeForm.slice(0, 5).map((g, i) => (
                              <div key={`hfr-${i}`} className="font-mono text-[10px] text-muted-foreground flex justify-between gap-2">
                                <span className="truncate">{g.venue === 'home' ? 'vs' : '@'} {g.opponent.split(' ').pop()}</span>
                                <span className={g.result === 'W' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                                  {g.result} {g.teamScore}-{g.oppScore}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="font-mono text-[9px] text-muted-foreground/40">Source: ESPN NBA · Live standings, season splits, head-to-head & recent form</div>
                </div>
              </div>
            );
          })()}

          {/* ── INJURY REPORT ─────────────────────────────── */}
          {(injuries.home.length > 0 || injuries.away.length > 0) && (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="injury-report">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <AlertTriangle className="w-3 h-3 text-red-500" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">INJURY REPORT</span>
              </div>
              <div className="p-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="font-mono text-[9px] text-team-away tracking-widest mb-2 truncate">{match.awayTeam.toUpperCase()}</div>
                    {injuries.away.length === 0 ? (
                      <span className="font-mono text-xs text-muted-foreground">None reported</span>
                    ) : (
                      <ul className="space-y-2">
                        {injuries.away.slice(0, 6).map((inj, i) => {
                          const isHighImpact = inj.tier === 'HIGH';
                          return (
                            <li key={i} className="font-mono text-xs" data-testid={`injury-away-${i}`}>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`font-bold ${isHighImpact ? 'text-red-500' : ''}`}>{inj.playerName}</span>
                                <span className="text-muted-foreground uppercase text-[9px]">{inj.status}</span>
                                {isHighImpact && (
                                  <span className="font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">HIGH</span>
                                )}
                                {inj.tier === 'MEDIUM' && (
                                  <span className="font-mono text-[9px] text-muted-foreground border border-border px-1">MED</span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <div>
                    <div className="font-mono text-[9px] text-team-home tracking-widest mb-2 truncate">{match.homeTeam.toUpperCase()}</div>
                    {injuries.home.length === 0 ? (
                      <span className="font-mono text-xs text-muted-foreground">None reported</span>
                    ) : (
                      <ul className="space-y-2">
                        {injuries.home.slice(0, 6).map((inj, i) => {
                          const isHighImpact = inj.tier === 'HIGH';
                          return (
                            <li key={i} className="font-mono text-xs" data-testid={`injury-home-${i}`}>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`font-bold ${isHighImpact ? 'text-red-500' : ''}`}>{inj.playerName}</span>
                                <span className="text-muted-foreground uppercase text-[9px]">{inj.status}</span>
                                {isHighImpact && (
                                  <span className="font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">HIGH</span>
                                )}
                                {inj.tier === 'MEDIUM' && (
                                  <span className="font-mono text-[9px] text-muted-foreground border border-border px-1">MED</span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── FULL ANALYSIS ─────────────────────────────── */}
          {prediction?.fullAnalysis ? (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <Activity className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">FULL ANALYSIS</span>
                <span className="font-mono text-[9px] text-muted-foreground/40 ml-auto">THE MACHINE</span>
              </div>
              <StructuredAnalysis text={prediction.fullAnalysis} testId="text-full-analysis" homeTeam={match.homeTeam} awayTeam={match.awayTeam} homeScore={spreadPred?.predictedHomeScore} awayScore={spreadPred?.predictedAwayScore} canSeePremium={canSeePremium} hideAiProse={hasDeterministicDeepDive} />
            </div>
          ) : !isFinal && !isLive ? (
            <div className="border-2 border-border" data-testid="card-analysis-pending">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <Activity className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">FULL ANALYSIS</span>
                <span className="font-mono text-[9px] text-muted-foreground/40 ml-auto">PENDING</span>
              </div>
              <div className="p-6 flex flex-col items-center text-center gap-2">
                <Lock className="w-5 h-5 text-muted-foreground/60" />
                <p className="font-mono text-xs text-muted-foreground max-w-md">
                  The Machine generates the detailed edge breakdown closer to game time —
                  usually within 24 hours of tip-off. Check back soon.
                </p>
              </div>
            </div>
          ) : null}

          </>}

          </>)}

          {/* ── COMMUNITY CONSENSUS ──────────────────────── */}
          {/* Visible to guests too, once they've voted (guestChoice) — so the */}
          {/* consensus reveal is consistent regardless of auth state. */}
          {community && (isFinal || isLive || !!data.userPick || !!guestChoice) && (
            <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)]" data-testid="community-consensus">
              <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                <Shield className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">COMMUNITY CONSENSUS</span>
                <span className="font-mono text-[9px] text-muted-foreground/50 ml-auto">{community.totalCount} picks</span>
              </div>
              <div className="p-4">
                <div className="flex items-end justify-between mb-3">
                  <div>
                    <div className="font-mono font-black text-3xl text-team-away" data-testid="text-agree-pct">{community.agreePercent}%</div>
                    <div className="font-mono text-[9px] text-muted-foreground tracking-widest">WITH THE MACHINE</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-black text-3xl text-muted-foreground/60" data-testid="text-disagree-pct">{community.disagreePercent}%</div>
                    <div className="font-mono text-[9px] text-muted-foreground tracking-widest">AGAINST</div>
                  </div>
                </div>
                <div className="w-full h-3 flex border border-border">
                  <div className="relative w-1/2 h-full overflow-hidden">
                    <div
                      className="absolute inset-y-0 right-0 bg-team-away transition-all"
                      style={{ width: `${community.agreePercent}%` }}
                      data-testid="consensus-agree-bar"
                    />
                  </div>
                  <div className="w-px shrink-0 bg-border" />
                  <div className="relative w-1/2 h-full overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-muted-foreground/30 transition-all"
                      style={{ width: `${community.disagreePercent}%` }}
                      data-testid="consensus-disagree-bar"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
