import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ClipboardList,
  BookOpen,
  CheckSquare,
  Activity,
  ChevronRight,
  Plus,
  Trash2,
  Save,
  X,
  ShieldCheck,
  UserCheck,
  Info,
  ChevronsUpDown,
  Check,
  RefreshCw,
  PenLine,
  AlertTriangle,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

type Sport = "NBA" | "EPL" | "NFL" | "MLB" | "AFL";
type InjuryStatus = "Active" | "Questionable" | "Doubtful" | "Out";
const SPORTS: Sport[] = ["NBA", "EPL", "NFL", "MLB", "AFL"];
const COMPLETED_SPORTS: Sport[] = ["EPL", "NFL", "MLB", "AFL"];
const INJURY_STATUSES: InjuryStatus[] = ["Active", "Questionable", "Doubtful", "Out"];

type Tier = "KEY" | "STARTER" | "ROTATION" | "BENCH";
function ratingToTier(rating: number | null | undefined): Tier | null {
  if (rating == null) return null;
  if (rating >= 8.5) return "KEY";
  if (rating >= 6) return "STARTER";
  if (rating >= 4) return "ROTATION";
  return "BENCH";
}

interface InjuryEntry {
  playerName: string;
  status: InjuryStatus;
  injuryNote?: string;
  minutesPerGame?: number | null;
  rating?: number | null;
}

interface UpcomingMatch {
  id: string;
  sport: string;
  league: string;
  startTime: string;
  status: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  hasIntel: boolean;
}

interface CompletedMatch {
  id: string;
  sport: string;
  league: string;
  startTime: string;
  status: string;
  scoreHome: number;
  scoreAway: number;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  playerStatsCount: number;
  playerImpactPending: number;
  playerImpactCompleted: number;
}

interface RosterPlayer {
  id: string;
  playerName: string;
  position: string | null;
  status: string;
  injuryDescription: string | null;
  projectedMinutes: number;
  rating: number | null;
  matchId: string | null;
}

interface PlayerImpactJob {
  id: string;
  matchId: string;
  teamId: string;
  league: string;
  status: string;
  teamName: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number | null;
  awayScore: number | null;
  startTime: string;
  completedAt: string | null;
}

interface StaffIntel {
  id: string;
  matchId: string;
  sport: string;
  homeInjuries: InjuryEntry[];
  awayInjuries: InjuryEntry[];
  homeLineup: string[];
  awayLineup: string[];
  notes?: string;
  lineSpread?: number | null;
  lineTotal?: number | null;
  status: string;
}

interface PlayerStat {
  id: string;
  matchId: string;
  sport: string;
  playerName: string;
  teamName: string;
  stats: Record<string, any>;
  submittedAt: string;
}

// Sport-specific stat fields
const SPORT_STAT_FIELDS: Record<string, { key: string; label: string; type: "number" | "text" }[]> = {
  AFL: [
    { key: "disposals", label: "Disposals", type: "number" },
    { key: "goals", label: "Goals", type: "number" },
    { key: "behinds", label: "Behinds", type: "number" },
    { key: "tackles", label: "Tackles", type: "number" },
    { key: "marksInside50", label: "Marks Inside 50", type: "number" },
    { key: "kicks", label: "Kicks", type: "number" },
    { key: "handballs", label: "Handballs", type: "number" },
    { key: "timeOnGroundPct", label: "TOG %", type: "number" },
  ],
  NFL: [
    { key: "passingYards", label: "Passing Yards", type: "number" },
    { key: "rushingYards", label: "Rushing Yards", type: "number" },
    { key: "receivingYards", label: "Receiving Yards", type: "number" },
    { key: "touchdowns", label: "Touchdowns", type: "number" },
    { key: "interceptions", label: "Interceptions", type: "number" },
    { key: "snaps", label: "Snap Count", type: "number" },
    { key: "snapPct", label: "Snap %", type: "number" },
    { key: "completions", label: "Completions", type: "number" },
    { key: "attempts", label: "Attempts", type: "number" },
  ],
  MLB: [
    { key: "atBats", label: "At Bats", type: "number" },
    { key: "hits", label: "Hits", type: "number" },
    { key: "homeRuns", label: "Home Runs", type: "number" },
    { key: "rbi", label: "RBI", type: "number" },
    { key: "strikeouts", label: "Strikeouts", type: "number" },
    { key: "walks", label: "Walks", type: "number" },
    { key: "era", label: "ERA", type: "number" },
    { key: "inningsPitched", label: "Innings Pitched", type: "number" },
    { key: "plateAppearances", label: "Plate Appearances", type: "number" },
  ],
  EPL: [
    { key: "goals", label: "Goals", type: "number" },
    { key: "assists", label: "Assists", type: "number" },
    { key: "shots", label: "Shots", type: "number" },
    { key: "shotsOnTarget", label: "Shots on Target", type: "number" },
    { key: "yellowCards", label: "Yellow Cards", type: "number" },
    { key: "redCards", label: "Red Cards", type: "number" },
    { key: "minutesPlayed", label: "Minutes Played", type: "number" },
    { key: "tackles", label: "Tackles", type: "number" },
  ],
};

// Lineup depth per sport
const LINEUP_DEPTH: Record<string, number> = {
  NBA: 5,
  EPL: 11,
  NFL: 22,
  MLB: 9,
  AFL: 22,
};

function SportBadge({ sport }: { sport: string }) {
  const colors: Record<string, string> = {
    NBA: "bg-orange-600",
    EPL: "bg-purple-600",
    NFL: "bg-green-700",
    MLB: "bg-red-600",
    AFL: "bg-yellow-600 text-black",
  };
  return (
    <Badge className={`font-mono text-xs ${colors[sport] ?? "bg-muted"} text-white no-default-hover-elevate`}>
      {sport}
    </Badge>
  );
}

function formatMatchTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

// ── Injury Row Editor ────────────────────────────────────────────────────────
function InjuryRowEditor({
  entry,
  onChange,
  onRemove,
  sport,
}: {
  entry: InjuryEntry;
  onChange: (e: InjuryEntry) => void;
  onRemove: () => void;
  sport: string;
}) {
  const showMinutes = sport !== "MLB" && sport !== "NFL";
  const minutesLabel = sport === "AFL" ? "TOG% (× 120 = min)" : sport === "NFL" ? "Snap %" : "Avg MPG";

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_1fr_2fr_1fr_auto] gap-2 items-end border border-border rounded-md p-2">
      <div>
        <label className="font-mono text-xs text-muted-foreground block mb-1">Player Name</label>
        <Input
          value={entry.playerName}
          onChange={(e) => onChange({ ...entry, playerName: e.target.value })}
          placeholder="Player name"
          className="font-mono text-sm h-8"
          data-testid="input-player-name"
        />
      </div>
      <div>
        <label className="font-mono text-xs text-muted-foreground block mb-1">Status</label>
        <Select value={entry.status} onValueChange={(v) => onChange({ ...entry, status: v as InjuryStatus })}>
          <SelectTrigger className="font-mono text-xs h-8" data-testid="select-injury-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INJURY_STATUSES.map(s => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <label className="font-mono text-xs text-muted-foreground block mb-1">Rating (1–10)</label>
        <Input
          type="number"
          min="1"
          max="10"
          step="0.5"
          value={entry.rating ?? ""}
          onChange={(e) => onChange({ ...entry, rating: e.target.value ? parseFloat(e.target.value) : null })}
          placeholder="e.g. 7.5"
          className="font-mono text-sm h-8"
          data-testid="input-player-rating"
        />
      </div>
      <div>
        <label className="font-mono text-xs text-muted-foreground block mb-1">Injury Note</label>
        <Input
          value={entry.injuryNote ?? ""}
          onChange={(e) => onChange({ ...entry, injuryNote: e.target.value })}
          placeholder="e.g. Hamstring, knee soreness"
          className="font-mono text-sm h-8"
          data-testid="input-injury-note"
        />
      </div>
      {showMinutes && (
        <div>
          <label className="font-mono text-xs text-muted-foreground block mb-1">
            {sport === "AFL" ? "TOG %" : "Avg MPG"}
          </label>
          <Input
            type="number"
            value={entry.minutesPerGame ?? ""}
            onChange={(e) => onChange({ ...entry, minutesPerGame: e.target.value ? parseFloat(e.target.value) : null })}
            placeholder={sport === "AFL" ? "e.g. 78" : "e.g. 32"}
            className="font-mono text-sm h-8"
            data-testid="input-minutes-per-game"
          />
        </div>
      )}
      {!showMinutes && <div />}
      <div className="flex items-end">
        <Button size="icon" variant="ghost" onClick={onRemove} data-testid="button-remove-injury-row">
          <X className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

// ── Lineup Checkbox Selector ──────────────────────────────────────────────────
function LineupCheckboxSelector({
  activePlayers,
  lineup,
  onChange,
  label,
  testIdPrefix,
}: {
  activePlayers: RosterPlayer[];
  lineup: string[];
  onChange: (l: string[]) => void;
  label: string;
  testIdPrefix: string;
}) {
  const toggle = (name: string) =>
    onChange(lineup.includes(name) ? lineup.filter((n) => n !== name) : [...lineup, name]);
  return (
    <div className="space-y-1">
      <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">{label}</div>
      <div className="max-h-44 overflow-y-auto border border-border rounded-md p-2 space-y-0.5">
        {activePlayers.map((p) => (
          <label
            key={p.id}
            className="flex items-center gap-2 cursor-pointer px-1 py-0.5 hover-elevate rounded-md"
            data-testid={`${testIdPrefix}-${p.id}`}
          >
            <div className={`w-4 h-4 border border-border rounded-sm flex items-center justify-center shrink-0 ${lineup.includes(p.playerName) ? "bg-foreground" : "bg-background"}`}>
              {lineup.includes(p.playerName) && <Check className="w-3 h-3 text-background" />}
            </div>
            <span className="font-mono text-sm">{p.playerName}</span>
            {p.position && <span className="ml-auto font-mono text-xs text-muted-foreground">{p.position}</span>}
            <input
              type="checkbox"
              className="sr-only"
              checked={lineup.includes(p.playerName)}
              onChange={() => toggle(p.playerName)}
            />
          </label>
        ))}
      </div>
      <div className="font-mono text-xs text-muted-foreground">{lineup.length} selected</div>
    </div>
  );
}

// ── Intel Entry Form ─────────────────────────────────────────────────────────
function IntelForm({
  match,
  onClose,
}: {
  match: UpcomingMatch;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const { data: intelData, isLoading } = useQuery<{ intel: StaffIntel | null }>({
    queryKey: ["/api/staff/intel", match.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/intel/${match.id}`);
      return res.json();
    },
  });

  const { data: homeRosterData } = useQuery<{ players: RosterPlayer[] }>({
    queryKey: ["/api/staff/team-players", match.homeTeamId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/team-players/${match.homeTeamId}`);
      if (!res.ok) return { players: [] };
      return res.json();
    },
    enabled: !!match.homeTeamId,
    staleTime: 60_000,
  });

  const { data: awayRosterData } = useQuery<{ players: RosterPlayer[] }>({
    queryKey: ["/api/staff/team-players", match.awayTeamId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/team-players/${match.awayTeamId}`);
      if (!res.ok) return { players: [] };
      return res.json();
    },
    enabled: !!match.awayTeamId,
    staleTime: 60_000,
  });

  const homeRoster = homeRosterData?.players ?? [];
  const awayRoster = awayRosterData?.players ?? [];

  const intel = intelData?.intel;

  const [homeInjuries, setHomeInjuries] = useState<InjuryEntry[]>([]);
  const [awayInjuries, setAwayInjuries] = useState<InjuryEntry[]>([]);
  const [homeLineup, setHomeLineup] = useState<string[]>([]);
  const [awayLineup, setAwayLineup] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [lineSpread, setLineSpread] = useState("");
  const [lineTotal, setLineTotal] = useState("");

  const [initialized, setInitialized] = useState(false);
  const [rosterPreloaded, setRosterPreloaded] = useState(false);

  // Phase 1: populate from saved intel once data arrives
  useEffect(() => {
    if (intelData !== undefined && !initialized) {
      if (intel) {
        setHomeInjuries((intel.homeInjuries as InjuryEntry[]) ?? []);
        setAwayInjuries((intel.awayInjuries as InjuryEntry[]) ?? []);
        setHomeLineup(intel.homeLineup ?? []);
        setAwayLineup(intel.awayLineup ?? []);
        setNotes(intel.notes ?? "");
        setLineSpread(intel.lineSpread != null ? String(intel.lineSpread) : "");
        setLineTotal(intel.lineTotal != null ? String(intel.lineTotal) : "");
      }
      setInitialized(true);
    }
  }, [intelData, intel, initialized]);

  // Phase 2: merge player_impact non-active records into injury lists (always, intel takes precedence on name collisions)
  useEffect(() => {
    if (initialized && !rosterPreloaded && homeRosterData !== undefined && awayRosterData !== undefined) {
      const PI_TO_UI: Record<string, InjuryStatus> = { ACTIVE: "Active", QUESTIONABLE: "Questionable", DOUBTFUL: "Doubtful", OUT: "Out" };
      const toEntry = (p: RosterPlayer): InjuryEntry => ({
        playerName: p.playerName,
        status: PI_TO_UI[p.status] ?? "Active",
        injuryNote: p.injuryDescription ?? undefined,
        minutesPerGame: p.projectedMinutes || null,
        rating: p.rating ?? null,
      });
      const merge = (existing: InjuryEntry[], rosterPlayers: RosterPlayer[]): InjuryEntry[] => {
        const existingNames = new Set(existing.map(e => e.playerName.toLowerCase()));
        const rosterEntries = rosterPlayers
          .filter(p => p.status !== "ACTIVE" && !existingNames.has(p.playerName.toLowerCase()))
          .map(toEntry);
        return [...existing, ...rosterEntries];
      };
      setHomeInjuries(prev => merge(prev, homeRoster));
      setAwayInjuries(prev => merge(prev, awayRoster));
      setRosterPreloaded(true);
    }
  }, [initialized, rosterPreloaded, homeRosterData, awayRosterData, homeRoster, awayRoster]);

  const saveMutation = useMutation({
    mutationFn: async (status: "draft" | "submitted") => {
      const res = await apiRequest("POST", "/api/staff/intel", {
        matchId: match.id,
        sport: match.sport as Sport,
        homeInjuries,
        awayInjuries,
        homeLineup,
        awayLineup,
        notes,
        lineSpread: lineSpread !== "" && !isNaN(parseFloat(lineSpread)) ? parseFloat(lineSpread) : null,
        lineTotal: lineTotal !== "" && !isNaN(parseFloat(lineTotal)) ? parseFloat(lineTotal) : null,
        status,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to save");
      }
      return res.json();
    },
    onSuccess: (_, status) => {
      queryClient.invalidateQueries({ queryKey: ["/api/staff/intel", match.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/staff/upcoming-matches"] });
      toast({ title: status === "submitted" ? "Intel submitted" : "Draft saved" });
      if (status === "submitted") onClose();
    },
    onError: (e: any) => toast({ title: e.message ?? "Save failed", variant: "destructive" }),
  });

  const addHomeInjury = () => setHomeInjuries(prev => [...prev, { playerName: "", status: "Active" }]);
  const addAwayInjury = () => setAwayInjuries(prev => [...prev, { playerName: "", status: "Active" }]);

  const lineupDepth = LINEUP_DEPTH[match.sport] ?? 11;
  const showLineup = match.sport !== "MLB"; // MLB lineup handled differently

  if (isLoading) {
    return <div className="font-mono text-sm text-muted-foreground p-8 text-center">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <SportBadge sport={match.sport} />
        <span className="font-mono text-sm font-bold">{match.homeTeamName} vs {match.awayTeamName}</span>
        <span className="font-mono text-xs text-muted-foreground">{formatMatchTime(match.startTime)}</span>
        {intel?.status === "submitted" && (
          <Badge className="bg-green-600 text-white font-mono no-default-hover-elevate">SUBMITTED</Badge>
        )}
      </div>

      {/* MARKET LINES */}
      <div className="border border-border rounded-md p-4 space-y-3">
        <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Market Lines</div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground block">
              Spread (home perspective)
            </label>
            <Input
              type="number"
              step="0.5"
              value={lineSpread}
              onChange={(e) => setLineSpread(e.target.value)}
              placeholder="e.g. -4.5"
              className="font-mono text-sm h-8"
              data-testid="input-line-spread"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground block">
              Total O/U
            </label>
            <Input
              type="number"
              step="0.5"
              value={lineTotal}
              onChange={(e) => setLineTotal(e.target.value)}
              placeholder="e.g. 220.5"
              className="font-mono text-sm h-8"
              data-testid="input-line-total"
            />
          </div>
        </div>
        <div className="font-mono text-[11px] text-muted-foreground">
          Spread convention: negative = home favoured (e.g. <span className="text-foreground">-4.5</span> means home team favoured by 4.5). These values feed the ML prediction system.
        </div>
      </div>

      {/* HOME INJURIES */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
            {match.homeTeamName} — Injury Report
          </div>
          <Button size="sm" variant="outline" onClick={addHomeInjury} data-testid="button-add-home-injury">
            <Plus className="w-3 h-3 mr-1" />Add Player
          </Button>
        </div>
        {homeInjuries.length === 0 && (
          <div className="font-mono text-xs text-muted-foreground italic">No players added yet.</div>
        )}
        {homeInjuries.map((entry, i) => (
          <InjuryRowEditor
            key={i}
            entry={entry}
            sport={match.sport}
            onChange={(e) => setHomeInjuries(prev => prev.map((x, j) => j === i ? e : x))}
            onRemove={() => setHomeInjuries(prev => prev.filter((_, j) => j !== i))}
          />
        ))}
      </div>

      {/* AWAY INJURIES */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
            {match.awayTeamName} — Injury Report
          </div>
          <Button size="sm" variant="outline" onClick={addAwayInjury} data-testid="button-add-away-injury">
            <Plus className="w-3 h-3 mr-1" />Add Player
          </Button>
        </div>
        {awayInjuries.length === 0 && (
          <div className="font-mono text-xs text-muted-foreground italic">No players added yet.</div>
        )}
        {awayInjuries.map((entry, i) => (
          <InjuryRowEditor
            key={i}
            entry={entry}
            sport={match.sport}
            onChange={(e) => setAwayInjuries(prev => prev.map((x, j) => j === i ? e : x))}
            onRemove={() => setAwayInjuries(prev => prev.filter((_, j) => j !== i))}
          />
        ))}
      </div>

      {/* LINEUP */}
      {showLineup && (
        <div className="grid grid-cols-2 gap-4">
          {homeRoster.filter(p => p.status === "ACTIVE").length > 0 ? (
            <LineupCheckboxSelector
              activePlayers={homeRoster.filter(p => p.status === "ACTIVE")}
              lineup={homeLineup}
              onChange={setHomeLineup}
              label={`${match.homeTeamName} Starting Lineup`}
              testIdPrefix="checkbox-home-lineup"
            />
          ) : (
            <div className="space-y-2">
              <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
                {match.homeTeamName} Starting Lineup
              </div>
              {Array.from({ length: lineupDepth }).map((_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground w-5">{i + 1}.</span>
                  <Input
                    value={homeLineup[i] ?? ""}
                    onChange={(e) => {
                      const updated = [...homeLineup];
                      updated[i] = e.target.value;
                      setHomeLineup(updated);
                    }}
                    placeholder={`Player ${i + 1}`}
                    className="font-mono text-sm h-7 text-xs"
                    data-testid={`input-home-lineup-${i}`}
                  />
                </div>
              ))}
            </div>
          )}
          {awayRoster.filter(p => p.status === "ACTIVE").length > 0 ? (
            <LineupCheckboxSelector
              activePlayers={awayRoster.filter(p => p.status === "ACTIVE")}
              lineup={awayLineup}
              onChange={setAwayLineup}
              label={`${match.awayTeamName} Starting Lineup`}
              testIdPrefix="checkbox-away-lineup"
            />
          ) : (
            <div className="space-y-2">
              <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
                {match.awayTeamName} Starting Lineup
              </div>
              {Array.from({ length: lineupDepth }).map((_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground w-5">{i + 1}.</span>
                  <Input
                    value={awayLineup[i] ?? ""}
                    onChange={(e) => {
                      const updated = [...awayLineup];
                      updated[i] = e.target.value;
                      setAwayLineup(updated);
                    }}
                    placeholder={`Player ${i + 1}`}
                    className="font-mono text-sm h-7 text-xs"
                    data-testid={`input-away-lineup-${i}`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NOTES */}
      <div className="space-y-2">
        <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Additional Notes (optional)</div>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Weather conditions, key tactical changes, late scratches..."
          className="font-mono text-sm resize-none"
          rows={3}
          data-testid="textarea-notes"
        />
      </div>

      {/* ACTIONS */}
      <div className="flex gap-2 flex-wrap justify-end pt-2 border-t border-border">
        <Button variant="outline" onClick={onClose} data-testid="button-cancel-intel">
          Cancel
        </Button>
        <Button
          variant="outline"
          onClick={() => saveMutation.mutate("draft")}
          disabled={saveMutation.isPending}
          data-testid="button-save-draft"
        >
          <Save className="w-4 h-4 mr-1" />
          Save Draft
        </Button>
        <Button
          onClick={() => saveMutation.mutate("submitted")}
          disabled={saveMutation.isPending}
          data-testid="button-submit-intel"
        >
          <CheckSquare className="w-4 h-4 mr-1" />
          Submit Intel
        </Button>
      </div>
    </div>
  );
}

// ── Player Name Combobox ──────────────────────────────────────────────────────
function PlayerNameCombobox({
  teamId,
  value,
  onChange,
}: {
  teamId: string;
  value: string;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(value);

  // Sync search when parent resets the value (e.g., team change or form reset)
  useEffect(() => { setSearch(value); }, [value]);

  const { data } = useQuery<{ players: RosterPlayer[] }>({
    queryKey: ["/api/staff/team-players", teamId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/team-players/${teamId}`);
      if (!res.ok) return { players: [] };
      return res.json();
    },
    enabled: !!teamId,
    staleTime: 60_000,
  });

  const roster = data?.players ?? [];
  const filtered = search
    ? roster.filter(p => p.playerName.toLowerCase().includes(search.toLowerCase()))
    : roster;

  function handleSelect(name: string) {
    onChange(name);
    setSearch(name);
    setOpen(false);
  }

  function handleInputChange(val: string) {
    setSearch(val);
    onChange(val);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div className="relative">
          <Input
            value={search}
            onChange={e => handleInputChange(e.target.value)}
            onFocus={() => setOpen(true)}
            placeholder={roster.length > 0 ? "Search or type player name..." : "Enter player name"}
            className="font-mono text-sm h-8 pr-8"
            data-testid="input-new-player-name"
          />
          <ChevronsUpDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground pointer-events-none" />
        </div>
      </PopoverTrigger>
      {(roster.length > 0 || search.length > 0) && (
        <PopoverContent className="p-0 w-[var(--radix-popover-trigger-width)]" align="start" onOpenAutoFocus={e => e.preventDefault()}>
          <Command>
            <CommandList>
              {filtered.length === 0 && search.length > 0 ? (
                <CommandEmpty>
                  <button
                    className="w-full text-left px-3 py-2 font-mono text-sm hover-elevate cursor-pointer"
                    onClick={() => handleSelect(search)}
                    data-testid="button-use-custom-name"
                  >
                    Use &ldquo;{search}&rdquo;
                  </button>
                </CommandEmpty>
              ) : (
                <CommandGroup heading={roster.length > 0 ? "Roster" : undefined}>
                  {filtered.map(p => (
                    <CommandItem
                      key={p.id}
                      value={p.playerName}
                      onSelect={() => handleSelect(p.playerName)}
                      data-testid={`option-player-${p.id}`}
                    >
                      <Check className={`mr-2 h-3 w-3 ${value === p.playerName ? "opacity-100" : "opacity-0"}`} />
                      <span className="font-mono text-sm">{p.playerName}</span>
                      {p.position && <span className="ml-auto font-mono text-xs text-muted-foreground">{p.position}</span>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      )}
    </Popover>
  );
}

// ── Player Stats Form ────────────────────────────────────────────────────────
function PlayerStatsForm({ match, onClose, hideHeader }: { match: CompletedMatch; onClose: () => void; hideHeader?: boolean }) {
  const { toast } = useToast();
  const fields = SPORT_STAT_FIELDS[match.sport] ?? [];

  const { data: statsData, isLoading } = useQuery<{ playerStats: PlayerStat[] }>({
    queryKey: ["/api/staff/player-stats", match.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/player-stats/${match.id}`);
      return res.json();
    },
  });

  const [newPlayer, setNewPlayer] = useState({ playerName: "", teamName: match.homeTeamName, stats: {} as Record<string, any> });
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // Derive the current team's ID from the match based on which team is selected
  const currentTeamId = newPlayer.teamName === match.homeTeamName ? match.homeTeamId : match.awayTeamId;

  const saveMutation = useMutation({
    mutationFn: async (payload: { matchId: string; sport: string; playerName: string; teamName: string; stats: Record<string, any> }) => {
      const res = await apiRequest("POST", "/api/staff/player-stats", payload);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to save");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/staff/player-stats", match.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/staff/completed-matches"] });
      toast({ title: "Player stats saved" });
      setNewPlayer({ playerName: "", teamName: match.homeTeamName, stats: {} });
    },
    onError: (e: any) => toast({ title: e.message ?? "Failed to save", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/staff/player-stats/${id}`, {});
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/staff/player-stats", match.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/staff/completed-matches"] });
      toast({ title: "Entry removed" });
      setDeleteTarget(null);
    },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  const existing = statsData?.playerStats ?? [];

  return (
    <div className="space-y-6">
      {!hideHeader && (
        <div className="flex items-center gap-3 flex-wrap">
          <SportBadge sport={match.sport} />
          <span className="font-mono text-sm font-bold">{match.homeTeamName} {match.scoreHome} – {match.scoreAway} {match.awayTeamName}</span>
          <span className="font-mono text-xs text-muted-foreground">{formatMatchTime(match.startTime)}</span>
        </div>
      )}

      {/* Existing Entries */}
      {existing.length > 0 && (
        <div className="space-y-2">
          <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Entered Player Stats ({existing.length})</div>
          <div className="space-y-2">
            {existing.map((ps) => (
              <div key={ps.id} className="border border-border rounded-md p-3 flex items-start justify-between gap-3" data-testid={`row-player-stats-${ps.id}`}>
                <div>
                  <div className="font-mono text-sm font-semibold">{ps.playerName}</div>
                  <div className="font-mono text-xs text-muted-foreground">{ps.teamName}</div>
                  <div className="font-mono text-xs text-muted-foreground mt-1">
                    {Object.entries(ps.stats).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}: ${v}`).join(" · ")}
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setDeleteTarget(ps.id)}
                  data-testid={`button-delete-stat-${ps.id}`}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading && <div className="font-mono text-xs text-muted-foreground">Loading...</div>}

      {/* Add New Player */}
      <div className="space-y-3 border border-border rounded-md p-4">
        <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Add Player Stats</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-mono text-xs text-muted-foreground block mb-1">Team</label>
            <Select
              value={newPlayer.teamName}
              onValueChange={(v) => setNewPlayer(p => ({ ...p, teamName: v, playerName: "" }))}
            >
              <SelectTrigger className="font-mono text-xs h-8" data-testid="select-new-player-team">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={match.homeTeamName}>{match.homeTeamName}</SelectItem>
                <SelectItem value={match.awayTeamName}>{match.awayTeamName}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="font-mono text-xs text-muted-foreground block mb-1">Player Name</label>
            <PlayerNameCombobox
              teamId={currentTeamId}
              value={newPlayer.playerName}
              onChange={(name) => setNewPlayer(p => ({ ...p, playerName: name }))}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {fields.map((f) => (
            <div key={f.key}>
              <label className="font-mono text-xs text-muted-foreground block mb-1">{f.label}</label>
              <Input
                type={f.type === "number" ? "number" : "text"}
                value={newPlayer.stats[f.key] ?? ""}
                onChange={(e) => setNewPlayer(p => ({
                  ...p,
                  stats: { ...p.stats, [f.key]: f.type === "number" ? (e.target.value ? parseFloat(e.target.value) : "") : e.target.value }
                }))}
                placeholder="—"
                className="font-mono text-sm h-8"
                data-testid={`input-stat-${f.key}`}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            onClick={() => saveMutation.mutate({
              matchId: match.id,
              sport: match.sport,
              playerName: newPlayer.playerName,
              teamName: newPlayer.teamName,
              stats: newPlayer.stats,
            })}
            disabled={saveMutation.isPending || !newPlayer.playerName}
            data-testid="button-save-player-stats"
          >
            <Save className="w-4 h-4 mr-1" />Save Entry
          </Button>
        </div>
      </div>

      {/* Player Impact status notice */}
      {(match.playerImpactPending > 0 || match.playerImpactCompleted > 0) && (
        <div className="flex items-start gap-2 p-3 border border-border rounded-md">
          <Activity className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
          <div className="font-mono text-xs text-muted-foreground">
            {match.playerImpactPending > 0 ? (
              <><span className="text-amber-600 font-semibold">{match.playerImpactPending} roster job(s) pending</span> — use the Rosters tab to review.</>
            ) : (
              <span className="text-green-700 font-semibold">All {match.playerImpactCompleted} roster job(s) reviewed.</span>
            )}
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2 border-t border-border">
        <Button variant="outline" onClick={onClose} data-testid="button-close-player-stats">
          Close
        </Button>
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-mono">Remove Entry?</AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-sm">
              This will permanently delete the player stat entry.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
              data-testid="button-confirm-delete-stat"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Roster Team Panel ─────────────────────────────────────────────────────────
function RosterTeamPanel({
  teamId,
  teamName,
  job,
  onJobUpdated,
}: {
  teamId: string;
  teamName: string;
  job: PlayerImpactJob | null;
  onJobUpdated: () => void;
}) {
  const { toast } = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [newPlayer, setNewPlayer] = useState<{ name: string; position: string; status: string; rating: string; minutes: string }>({ name: "", position: "", status: "ACTIVE", rating: "", minutes: "" });
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [editState, setEditState] = useState<{ status: string; injuryDescription: string; rating: string; projectedMinutes: string; position: string } | null>(null);

  const { data: rosterData, refetch: refetchRoster } = useQuery<{ players: RosterPlayer[] }>({
    queryKey: ["/api/staff/team-players", teamId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/team-players/${teamId}`);
      if (!res.ok) return { players: [] };
      return res.json();
    },
    enabled: !!teamId,
    staleTime: 30_000,
  });

  const roster = rosterData?.players ?? [];

  const PI_STATUS_LABELS: Record<string, string> = { ACTIVE: "Active", QUESTIONABLE: "Questionable", DOUBTFUL: "Doubtful", OUT: "Out" };
  const STATUS_COLORS: Record<string, string> = {
    ACTIVE: "bg-green-600 text-white",
    QUESTIONABLE: "bg-amber-600 text-white",
    DOUBTFUL: "bg-orange-600 text-white",
    OUT: "bg-red-700 text-white",
  };

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: object }) => {
      const res = await apiRequest("PUT", `/api/mod/player-impact/${id}`, { ...data, jobId: job?.id });
      if (!res.ok) throw new Error("Failed to update");
    },
    onSuccess: () => {
      refetchRoster();
      queryClient.invalidateQueries({ queryKey: ["/api/staff/completed-matches"] });
      setEditingId(null);
      toast({ title: "Player updated" });
    },
    onError: () => toast({ title: "Failed to update player", variant: "destructive" }),
  });

  const addMutation = useMutation({
    mutationFn: async (p: typeof newPlayer) => {
      const res = await apiRequest("POST", "/api/mod/player-impact", {
        teamId,
        playerName: p.name.trim(),
        status: p.status || "ACTIVE",
        position: p.position.trim() || null,
        rating: p.rating ? parseFloat(p.rating) : null,
        projectedMinutes: p.minutes ? parseFloat(p.minutes) : null,
        jobId: job?.id,
      });
      if (!res.ok) throw new Error("Failed to add");
    },
    onSuccess: () => {
      refetchRoster();
      setAddMode(false);
      setNewPlayer({ name: "", position: "", status: "ACTIVE", rating: "", minutes: "" });
      toast({ title: "Player added" });
    },
    onError: () => toast({ title: "Failed to add player", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/mod/player-impact/${id}`, { jobId: job?.id });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      refetchRoster();
      setDeleteTarget(null);
      toast({ title: "Player removed" });
    },
    onError: () => toast({ title: "Failed to remove player", variant: "destructive" }),
  });

  const bulkResetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/mod/player-impact-bulk-reset", { teamId, jobId: job?.id });
      if (!res.ok) throw new Error("Failed to reset");
      return res.json();
    },
    onSuccess: (data) => {
      refetchRoster();
      toast({ title: `Reset ${data.resetCount} player(s) to Active` });
    },
    onError: () => toast({ title: "Failed to reset", variant: "destructive" }),
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/mod/player-impact-jobs/${job?.id}/complete`, {});
      if (!res.ok) throw new Error("Failed to complete");
    },
    onSuccess: () => {
      onJobUpdated();
      toast({ title: "Job marked complete" });
    },
    onError: () => toast({ title: "Failed to complete job", variant: "destructive" }),
  });

  function startEdit(p: RosterPlayer) {
    setEditingId(p.id);
    setEditState({
      status: p.status,
      injuryDescription: p.injuryDescription ?? "",
      rating: p.rating != null ? String(p.rating) : "",
      projectedMinutes: p.projectedMinutes != null ? String(p.projectedMinutes) : "",
      position: p.position ?? "",
    });
  }

  function saveEdit(p: RosterPlayer) {
    if (!editState) return;
    updateMutation.mutate({
      id: p.id,
      data: {
        status: editState.status,
        injuryDescription: editState.injuryDescription || null,
        rating: editState.rating ? parseFloat(editState.rating) : null,
        projectedMinutes: editState.projectedMinutes ? parseFloat(editState.projectedMinutes) : null,
        position: editState.position || null,
      },
    });
  }

  const nonActive = roster.filter(p => p.status !== "ACTIVE");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-mono text-xs font-semibold tracking-widest uppercase">{teamName}</div>
        <div className="flex items-center gap-1.5">
          {job ? (
            <Badge
              className={`font-mono text-xs no-default-hover-elevate ${job.status === "COMPLETED" ? "bg-green-700 text-white" : "bg-amber-600 text-white"}`}
              data-testid={`badge-job-status-${teamId}`}
            >
              {job.status}
            </Badge>
          ) : (
            <Badge variant="outline" className="font-mono text-xs no-default-hover-elevate">NO JOB</Badge>
          )}
        </div>
      </div>

      {roster.length === 0 ? (
        <div className="font-mono text-xs text-muted-foreground italic">No roster data yet.</div>
      ) : (
        <div className="space-y-1">
          {roster.map((p) => (
            <div key={p.id} className="border border-border rounded-md p-2" data-testid={`row-roster-player-${p.id}`}>
              {editingId === p.id && editState ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={editState.status} onValueChange={(v) => setEditState(s => s ? { ...s, status: v } : s)}>
                      <SelectTrigger className="font-mono text-xs h-8" data-testid={`select-edit-status-${p.id}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["ACTIVE", "QUESTIONABLE", "DOUBTFUL", "OUT"].map(s => (
                          <SelectItem key={s} value={s}>{PI_STATUS_LABELS[s]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min="1"
                      max="10"
                      step="0.5"
                      value={editState.rating}
                      onChange={(e) => setEditState(s => s ? { ...s, rating: e.target.value } : s)}
                      placeholder="Rating 1–10"
                      className="font-mono text-xs h-8"
                      data-testid={`input-edit-rating-${p.id}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={editState.position}
                      onChange={(e) => setEditState(s => s ? { ...s, position: e.target.value } : s)}
                      placeholder="Position (e.g. PG, ST)"
                      className="font-mono text-xs h-8"
                      data-testid={`input-edit-position-${p.id}`}
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.5"
                      value={editState.projectedMinutes}
                      onChange={(e) => setEditState(s => s ? { ...s, projectedMinutes: e.target.value } : s)}
                      placeholder="Min/TOG"
                      className="font-mono text-xs h-8"
                      data-testid={`input-edit-minutes-${p.id}`}
                    />
                  </div>
                  <Input
                    value={editState.injuryDescription}
                    onChange={(e) => setEditState(s => s ? { ...s, injuryDescription: e.target.value } : s)}
                    placeholder="Injury note"
                    className="font-mono text-xs h-8"
                    data-testid={`input-edit-injury-${p.id}`}
                  />
                  <div className="flex gap-1.5 justify-end">
                    <Button size="sm" variant="outline" onClick={() => setEditingId(null)} data-testid={`button-cancel-edit-${p.id}`}>Cancel</Button>
                    <Button size="sm" onClick={() => saveEdit(p)} disabled={updateMutation.isPending} data-testid={`button-save-edit-${p.id}`}>
                      <Save className="w-3 h-3 mr-1" />Save
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className={`font-mono text-xs shrink-0 no-default-hover-elevate ${STATUS_COLORS[p.status] ?? "bg-muted"}`}>
                    {PI_STATUS_LABELS[p.status] ?? p.status}
                  </Badge>
                  {p.rating != null && (
                    <Badge variant="outline" className="font-mono text-xs shrink-0 no-default-hover-elevate">
                      {ratingToTier(p.rating)} · {p.rating}
                    </Badge>
                  )}
                  <span className="font-mono text-sm flex-1 min-w-0">{p.playerName}</span>
                  {p.position && (
                    <span className="font-mono text-xs text-muted-foreground">{p.position}</span>
                  )}
                  {p.projectedMinutes != null && p.projectedMinutes > 0 && (
                    <span className="font-mono text-xs text-muted-foreground">{p.projectedMinutes}m</span>
                  )}
                  {p.injuryDescription && (
                    <span className="font-mono text-xs text-muted-foreground truncate max-w-[120px]">{p.injuryDescription}</span>
                  )}
                  <div className="flex items-center gap-1 ml-auto shrink-0">
                    <Button size="icon" variant="ghost" onClick={() => startEdit(p)} data-testid={`button-edit-player-${p.id}`}>
                      <PenLine className="w-3 h-3" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => setDeleteTarget(p.id)} data-testid={`button-delete-player-${p.id}`}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add player */}
      {addMode ? (
        <div className="border border-border rounded-md p-3 space-y-2">
          <div className="font-mono text-xs text-muted-foreground">New Player</div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={newPlayer.name}
              onChange={(e) => setNewPlayer(p => ({ ...p, name: e.target.value }))}
              placeholder="Player name *"
              className="font-mono text-xs h-8"
              data-testid={`input-add-player-${teamId}`}
            />
            <Input
              value={newPlayer.position}
              onChange={(e) => setNewPlayer(p => ({ ...p, position: e.target.value }))}
              placeholder="Position (e.g. PG, ST)"
              className="font-mono text-xs h-8"
              data-testid={`input-add-position-${teamId}`}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Select value={newPlayer.status} onValueChange={(v) => setNewPlayer(p => ({ ...p, status: v }))}>
              <SelectTrigger className="font-mono text-xs h-8" data-testid={`select-add-status-${teamId}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["ACTIVE", "QUESTIONABLE", "DOUBTFUL", "OUT"].map(s => (
                  <SelectItem key={s} value={s}>{PI_STATUS_LABELS[s]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="number"
              min="1"
              max="10"
              step="0.5"
              value={newPlayer.rating}
              onChange={(e) => setNewPlayer(p => ({ ...p, rating: e.target.value }))}
              placeholder="Rating 1–10"
              className="font-mono text-xs h-8"
              data-testid={`input-add-rating-${teamId}`}
            />
            <Input
              type="number"
              min="0"
              step="0.5"
              value={newPlayer.minutes}
              onChange={(e) => setNewPlayer(p => ({ ...p, minutes: e.target.value }))}
              placeholder="Min/TOG"
              className="font-mono text-xs h-8"
              data-testid={`input-add-minutes-${teamId}`}
            />
          </div>
          <div className="flex gap-1.5 justify-end">
            <Button size="sm" variant="outline" onClick={() => { setAddMode(false); setNewPlayer({ name: "", position: "", status: "ACTIVE", rating: "", minutes: "" }); }}>
              <X className="w-3 h-3 mr-1" />Cancel
            </Button>
            <Button size="sm" onClick={() => newPlayer.name.trim() && addMutation.mutate(newPlayer)} disabled={addMutation.isPending} data-testid={`button-confirm-add-player-${teamId}`}>
              <Plus className="w-3 h-3 mr-1" />Add
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAddMode(true)} data-testid={`button-add-player-${teamId}`}>
          <Plus className="w-3 h-3 mr-1" />Add Player
        </Button>
      )}

      {/* Action buttons */}
      <div className="flex gap-2 pt-1 border-t border-border">
        {nonActive.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => bulkResetMutation.mutate()}
            disabled={bulkResetMutation.isPending}
            data-testid={`button-bulk-reset-${teamId}`}
          >
            <RefreshCw className="w-3 h-3 mr-1" />Reset All to Active
          </Button>
        )}
        {job?.status === "PENDING" && (
          <Button
            size="sm"
            onClick={() => completeMutation.mutate()}
            disabled={completeMutation.isPending}
            data-testid={`button-complete-job-${job.id}`}
          >
            <CheckSquare className="w-3 h-3 mr-1" />Mark Complete
          </Button>
        )}
      </div>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-mono">Remove Player?</AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-sm">
              This removes the player from the roster. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Roster Panel for Match ────────────────────────────────────────────────────
function RosterPanelForMatch({ match }: { match: CompletedMatch }) {
  const { data: jobsData, refetch: refetchJobs } = useQuery<{ pending: PlayerImpactJob[]; completed: PlayerImpactJob[] }>({
    queryKey: ["/api/mod/player-impact-jobs-by-match", match.id],
    queryFn: async () => {
      const [pendingRes, completedRes] = await Promise.all([
        apiRequest("GET", `/api/mod/player-impact-jobs?matchId=${match.id}&status=PENDING`),
        apiRequest("GET", `/api/mod/player-impact-jobs?matchId=${match.id}&status=COMPLETED`),
      ]);
      const pd = pendingRes.ok ? await pendingRes.json() : { jobs: [] };
      const cd = completedRes.ok ? await completedRes.json() : { jobs: [] };
      return { pending: pd.jobs ?? [], completed: cd.jobs ?? [] };
    },
  });

  const allJobs = [...(jobsData?.pending ?? []), ...(jobsData?.completed ?? [])];
  const homeJob = allJobs.find(j => j.teamId === match.homeTeamId) ?? null;
  const awayJob = allJobs.find(j => j.teamId === match.awayTeamId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap border border-border rounded-md px-3 py-2 bg-muted/30">
        <span className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Box Score</span>
        <span className="font-mono text-sm font-bold">{match.homeTeamName}</span>
        <span className="font-mono text-lg font-bold tabular-nums">{match.scoreHome ?? "–"}</span>
        <span className="font-mono text-sm text-muted-foreground">–</span>
        <span className="font-mono text-lg font-bold tabular-nums">{match.scoreAway ?? "–"}</span>
        <span className="font-mono text-sm font-bold">{match.awayTeamName}</span>
        <span className="font-mono text-xs text-muted-foreground ml-auto">{formatMatchTime(match.startTime)}</span>
      </div>
      <div className="font-mono text-xs text-muted-foreground">
        Edit player statuses, ratings, position, and minutes post-match. Mark jobs complete when done.
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <RosterTeamPanel
          teamId={match.homeTeamId}
          teamName={match.homeTeamName}
          job={homeJob}
          onJobUpdated={refetchJobs}
        />
        <div className="hidden md:block w-px bg-border" />
        <RosterTeamPanel
          teamId={match.awayTeamId}
          teamName={match.awayTeamName}
          job={awayJob}
          onJobUpdated={refetchJobs}
        />
      </div>
    </div>
  );
}

// ── Completed Game Panel (tabbed: Rosters + Stats) ────────────────────────────
function CompletedGamePanel({ match, onClose }: { match: CompletedMatch; onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<"rosters" | "stats">("rosters");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <SportBadge sport={match.sport} />
        <span className="font-mono text-sm font-bold">
          {match.homeTeamName} {match.scoreHome} – {match.scoreAway} {match.awayTeamName}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{formatMatchTime(match.startTime)}</span>
      </div>

      <div className="flex border-b border-border">
        {([
          { key: "rosters" as const, label: "Rosters", icon: UserCheck },
          { key: "stats" as const, label: "Player Stats", icon: Activity },
        ]).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            className={`flex items-center gap-1.5 px-4 py-2.5 font-mono text-xs border-b-2 transition-colors ${
              activeTab === key ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab(key)}
            data-testid={`tab-completed-${key}`}
          >
            <Icon className="w-3 h-3" />
            {label}
          </button>
        ))}
      </div>

      {activeTab === "rosters" && <RosterPanelForMatch match={match} />}
      {activeTab === "stats" && (
        <PlayerStatsForm match={match} onClose={onClose} hideHeader />
      )}
    </div>
  );
}

// ── Sourcing Guide Modal ─────────────────────────────────────────────────────
function SourcingGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useQuery<{ guide: string }>({
    queryKey: ["/api/staff/sourcing-guide"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/staff/sourcing-guide");
      return res.json();
    },
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-mono flex items-center gap-2">
            <BookOpen className="w-4 h-4" />
            Sourcing Guide
          </DialogTitle>
        </DialogHeader>
        {data?.guide ? (
          <pre className="font-mono text-xs whitespace-pre-wrap text-foreground leading-relaxed">
            {data.guide}
          </pre>
        ) : (
          <div className="font-mono text-sm text-muted-foreground">Loading...</div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Audit Log Tab ────────────────────────────────────────────────────────────
function AuditLogTab() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery<{
    entries: Array<{
      id: string;
      performedBy: string;
      performerUsername: string;
      actionType: string;
      targetId: string | null;
      detail: string | null;
      createdAt: string;
    }>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/staff/audit-log", page],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/staff/audit-log?page=${page}`);
      return res.json();
    },
  });

  const ACTION_LABELS: Record<string, string> = {
    SUBMIT_INTEL: "Submit Intel",
    UPDATE_INTEL: "Update Intel",
    SUBMIT_PLAYER_STATS: "Submit Stats",
    UPDATE_PLAYER_STATS: "Update Stats",
    DELETE_PLAYER_STATS: "Delete Stats",
  };

  return (
    <div className="space-y-4">
      <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Submission History</div>
      {isLoading ? (
        <div className="font-mono text-xs text-muted-foreground">Loading...</div>
      ) : (data?.entries ?? []).length === 0 ? (
        <div className="font-mono text-xs text-muted-foreground">No audit entries yet.</div>
      ) : (
        <div className="space-y-1">
          {(data?.entries ?? []).map((e) => (
            <div key={e.id} className="flex items-center gap-3 py-2 border-b border-border last:border-0 flex-wrap" data-testid={`row-audit-${e.id}`}>
              <span className="font-mono text-xs text-muted-foreground w-32 shrink-0">
                {new Date(e.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
              <span className="font-mono text-xs font-bold">{e.performerUsername ?? e.performedBy}</span>
              <Badge className="font-mono text-xs no-default-hover-elevate" variant="outline">
                {ACTION_LABELS[e.actionType] ?? e.actionType}
              </Badge>
              {e.detail && <span className="font-mono text-xs text-muted-foreground">{e.detail}</span>}
            </div>
          ))}
        </div>
      )}
      {data && data.pagination.totalPages > 1 && (
        <div className="flex gap-2 justify-center pt-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1}
            data-testid="button-audit-prev"
          >
            Previous
          </Button>
          <span className="font-mono text-xs text-muted-foreground self-center">
            {page} / {data.pagination.totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPage(p => Math.min(data.pagination.totalPages, p + 1))}
            disabled={page >= data.pagination.totalPages}
            data-testid="button-audit-next"
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────
export default function StaffDataManager() {
  const { user, isAdmin, isAnalyst, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const [activeTab, setActiveTab] = useState<"pre-match" | "completed" | "audit">("pre-match");
  const [sportFilter, setSportFilter] = useState<string>("ALL");
  const [selectedUpcoming, setSelectedUpcoming] = useState<UpcomingMatch | null>(null);
  const [selectedCompleted, setSelectedCompleted] = useState<CompletedMatch | null>(null);
  const [sourcingGuideOpen, setSourcingGuideOpen] = useState(false);

  const canAccess = isAdmin || isAnalyst;

  const { data: upcomingData, isLoading: upcomingLoading } = useQuery<{ matches: UpcomingMatch[] }>({
    queryKey: ["/api/staff/upcoming-matches", sportFilter],
    queryFn: async () => {
      const params = sportFilter !== "ALL" ? `?sport=${sportFilter}` : "";
      const res = await apiRequest("GET", `/api/staff/upcoming-matches${params}`);
      return res.json();
    },
    enabled: canAccess && activeTab === "pre-match",
  });

  const { data: completedData, isLoading: completedLoading } = useQuery<{ matches: CompletedMatch[] }>({
    queryKey: ["/api/staff/completed-matches", sportFilter],
    queryFn: async () => {
      const sport = sportFilter !== "ALL" && sportFilter !== "NBA" ? sportFilter : "";
      const params = sport ? `?sport=${sport}` : "";
      const res = await apiRequest("GET", `/api/staff/completed-matches${params}`);
      return res.json();
    },
    enabled: canAccess && activeTab === "completed",
  });

  const { data: todoData } = useQuery<{ upcomingNeedingIntel: number; completedNeedingRoster: number }>({
    queryKey: ["/api/staff/todo-summary"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/staff/todo-summary");
      if (!res.ok) return { upcomingNeedingIntel: 0, completedNeedingRoster: 0 };
      return res.json();
    },
    enabled: canAccess,
    refetchInterval: 120_000,
  });

  if (isLoading) {
    return (
      <div className="p-8 text-center font-mono text-muted-foreground">Loading...</div>
    );
  }

  if (!canAccess) {
    return (
      <div className="max-w-2xl mx-auto p-8 text-center space-y-4">
        <ShieldCheck className="w-12 h-12 mx-auto text-muted-foreground" />
        <div className="font-mono text-lg font-bold">Staff Access Required</div>
        <div className="font-mono text-sm text-muted-foreground">
          This area is only accessible to admin and analyst accounts.
        </div>
        <Button onClick={() => navigate("/")} variant="outline">Go Home</Button>
      </div>
    );
  }

  const upcomingMatches = upcomingData?.matches ?? [];
  const completedMatches = completedData?.matches ?? [];

  return (
    <div className="max-w-5xl mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="border border-border">
        <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <ClipboardList className="w-5 h-5 text-muted-foreground" />
            <div>
              <div className="font-mono font-bold text-sm">Staff Data Manager</div>
              <div className="font-mono text-xs text-muted-foreground">Pre-match intel &amp; player stats entry</div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSourcingGuideOpen(true)}
              data-testid="button-open-sourcing-guide"
            >
              <BookOpen className="w-4 h-4 mr-1" />
              Sourcing Guide
            </Button>
            {isAdmin && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate("/admin")}
                data-testid="button-go-admin"
              >
                Admin Panel
              </Button>
            )}
          </div>
        </div>

        {/* Todo Summary Strip */}
        {todoData && (todoData.upcomingNeedingIntel > 0 || todoData.completedNeedingRoster > 0) && (
          <div className="border-b border-border px-4 py-2 flex items-center gap-3 flex-wrap bg-amber-600/5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <div className="flex items-center gap-3 flex-wrap">
              {todoData.upcomingNeedingIntel > 0 && (
                <button
                  className="font-mono text-xs text-amber-700 hover:underline"
                  onClick={() => setActiveTab("pre-match")}
                  data-testid="link-todo-upcoming"
                >
                  {todoData.upcomingNeedingIntel} upcoming {todoData.upcomingNeedingIntel === 1 ? "match" : "matches"} need intel
                </button>
              )}
              {todoData.upcomingNeedingIntel > 0 && todoData.completedNeedingRoster > 0 && (
                <span className="font-mono text-xs text-muted-foreground">·</span>
              )}
              {todoData.completedNeedingRoster > 0 && (
                <button
                  className="font-mono text-xs text-amber-700 hover:underline"
                  onClick={() => setActiveTab("completed")}
                  data-testid="link-todo-completed"
                >
                  {todoData.completedNeedingRoster} completed {todoData.completedNeedingRoster === 1 ? "match" : "matches"} need roster review
                </button>
              )}
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="border-b border-border flex">
          {(
            [
              { key: "pre-match" as const, label: "Pre-Match Intel", icon: ClipboardList },
              { key: "completed" as const, label: "Completed Games", icon: CheckSquare },
              { key: "audit" as const, label: "Audit Log", icon: Activity },
            ] satisfies { key: "pre-match" | "completed" | "audit"; label: string; icon: typeof ClipboardList }[]
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className={`flex items-center gap-2 px-4 py-3 font-mono text-xs border-b-2 transition-colors ${
                activeTab === key
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setActiveTab(key)}
              data-testid={`tab-${key}`}
            >
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>

        {/* Sport Filter (not for audit) */}
        {activeTab !== "audit" && (
          <div className="px-4 py-3 flex items-center gap-3 border-b border-border">
            <span className="font-mono text-xs text-muted-foreground">Filter:</span>
            <div className="flex gap-2 flex-wrap">
              {["ALL", ...(activeTab === "completed" ? COMPLETED_SPORTS : SPORTS)].map((s) => (
                <button
                  key={s}
                  onClick={() => setSportFilter(s)}
                  className={`font-mono text-xs px-2 py-1 rounded-md transition-colors ${
                    sportFilter === s
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  data-testid={`filter-sport-${s}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Content */}
        <div className="p-4">
          {activeTab === "pre-match" && (
            <div className="space-y-3">
              {upcomingLoading ? (
                <div className="font-mono text-xs text-muted-foreground">Loading upcoming matches...</div>
              ) : upcomingMatches.length === 0 ? (
                <div className="font-mono text-xs text-muted-foreground">No upcoming matches in the next 72 hours.</div>
              ) : (
                upcomingMatches.map((m) => (
                  <div
                    key={m.id}
                    className="border border-border rounded-md p-3 hover-elevate cursor-pointer"
                    onClick={() => setSelectedUpcoming(m)}
                    data-testid={`card-upcoming-${m.id}`}
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3 flex-wrap">
                        <SportBadge sport={m.sport} />
                        <span className="font-mono text-sm font-semibold">
                          {m.homeTeamName} vs {m.awayTeamName}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {formatMatchTime(m.startTime)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {m.hasIntel ? (
                          <Badge className="font-mono text-xs bg-green-600 text-white no-default-hover-elevate">
                            INTEL ENTERED
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="font-mono text-xs no-default-hover-elevate">
                            PENDING
                          </Badge>
                        )}
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "completed" && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 p-3 border border-amber-600/30 bg-amber-600/5 rounded-md">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="font-mono text-xs text-muted-foreground">
                  NBA is excluded — player stats are collected automatically. Enter data for AFL, NFL, MLB, and EPL where gaps exist.
                </div>
              </div>
              {completedLoading ? (
                <div className="font-mono text-xs text-muted-foreground">Loading completed matches...</div>
              ) : completedMatches.length === 0 ? (
                <div className="font-mono text-xs text-muted-foreground">No completed matches in the last 7 days.</div>
              ) : (
                completedMatches.map((m) => (
                  <div
                    key={m.id}
                    className="border border-border rounded-md p-3 hover-elevate cursor-pointer"
                    onClick={() => setSelectedCompleted(m)}
                    data-testid={`card-completed-${m.id}`}
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3 flex-wrap">
                        <SportBadge sport={m.sport} />
                        <span className="font-mono text-sm font-semibold">
                          {m.homeTeamName} {m.scoreHome} – {m.scoreAway} {m.awayTeamName}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {formatMatchTime(m.startTime)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {m.playerStatsCount > 0 ? (
                          <Badge className="font-mono text-xs bg-blue-600 text-white no-default-hover-elevate">
                            {m.playerStatsCount} ENTRIES
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="font-mono text-xs no-default-hover-elevate">
                            NO STATS
                          </Badge>
                        )}
                        {(m.playerImpactPending > 0 || m.playerImpactCompleted > 0) && (
                          m.playerImpactPending > 0 ? (
                            <Badge className="font-mono text-xs bg-amber-600 text-white no-default-hover-elevate">
                              {m.playerImpactPending} IMPACT PENDING
                            </Badge>
                          ) : (
                            <Badge className="font-mono text-xs bg-green-700 text-white no-default-hover-elevate">
                              IMPACT REVIEWED
                            </Badge>
                          )
                        )}
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "audit" && <AuditLogTab />}
        </div>
      </div>

      {/* Intel Dialog */}
      <Dialog open={!!selectedUpcoming} onOpenChange={(open) => !open && setSelectedUpcoming(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono">Pre-Match Intel Entry</DialogTitle>
          </DialogHeader>
          {selectedUpcoming && (
            <IntelForm
              match={selectedUpcoming}
              onClose={() => setSelectedUpcoming(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Completed Game Dialog */}
      <Dialog open={!!selectedCompleted} onOpenChange={(open) => !open && setSelectedCompleted(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono">Completed Game</DialogTitle>
          </DialogHeader>
          {selectedCompleted && (
            <CompletedGamePanel
              match={selectedCompleted}
              onClose={() => setSelectedCompleted(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <SourcingGuideModal open={sourcingGuideOpen} onClose={() => setSourcingGuideOpen(false)} />
    </div>
  );
}
