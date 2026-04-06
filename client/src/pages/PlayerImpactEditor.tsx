import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Activity, ChevronLeft, ClipboardCheck, ClipboardList, Clock, Edit2, Plus, Trash2, CheckCircle, RotateCcw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Shield } from "lucide-react";

// ── Types ──────────────────────────────────────────────────────────────────────

interface JobRow {
  id: string;
  matchId: string;
  teamId: string;
  league: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  completedBy: string | null;
  completedByUsername: string | null;
  homeTeamName: string;
  awayTeamName: string;
  teamName: string;
  teamShortCode: string;
  scoreHome: number;
  scoreAway: number;
  startTime: string;
}

interface RosterPlayer {
  id: string;
  teamId: string;
  playerName: string;
  position: string | null;
  status: string;
  injuryDescription: string | null;
  rating: number | null;
  projectedMinutes: number;
  updatedAt: string | null;
}

interface AuditEntry {
  id: string;
  action: string;
  performedAt: string;
  summary: string | null;
  jobId: string | null;
  playerImpactId: string | null;
  performedByUsername: string | null;
}

interface JobDetail {
  job: JobRow & {
    homeTeamId: string;
    awayTeamId: string;
    homeTeamShort: string;
    awayTeamShort: string;
    completedByUsername: string | null;
  };
  roster: RosterPlayer[];
  audit: AuditEntry[];
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "bg-green-700 text-white",
  OUT: "bg-red-700 text-white",
  QUESTIONABLE: "bg-amber-600 text-white",
  DOUBTFUL: "bg-orange-700 text-white",
};

const ACTION_LABELS: Record<string, string> = {
  PLAYER_ADDED: "ADDED",
  PLAYER_UPDATED: "UPDATED",
  PLAYER_REMOVED: "REMOVED",
  JOB_COMPLETED: "COMPLETED",
};

function fmt(dt: string) {
  return new Date(dt).toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

function extractAuditPlayerName(action: string, summary: string | null): string | null {
  if (!summary) return null;
  if (action === "PLAYER_ADDED") {
    const m = summary.match(/^Added (.+?)(?:\s+\(| —|$)/);
    return m ? m[1] : null;
  }
  if (action === "PLAYER_UPDATED") {
    const m = summary.match(/^Updated (.+?) —/);
    return m ? m[1] : null;
  }
  if (action === "PLAYER_REMOVED") {
    const m = summary.match(/^Removed (.+?) from/);
    return m ? m[1] : null;
  }
  return null;
}

function extractAuditDetail(action: string, summary: string | null): string | null {
  if (!summary) return null;
  if (action === "PLAYER_ADDED" || action === "PLAYER_UPDATED") {
    const idx = summary.indexOf(" — ");
    return idx >= 0 ? summary.slice(idx + 3) : summary;
  }
  if (action === "PLAYER_REMOVED") {
    const m = summary.match(/^Removed .+? (from.*)$/);
    return m ? m[1] : null;
  }
  return summary;
}

function fmtDate(dt: string) {
  return new Date(dt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "2-digit" });
}

// ── Inline edit row ────────────────────────────────────────────────────────────

function PlayerRow({
  player,
  jobId,
  onSaved,
}: {
  player: RosterPlayer;
  jobId: string;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState(player.status);
  const [injury, setInjury] = useState(player.injuryDescription ?? "");
  const [rating, setRating] = useState(player.rating != null ? String(player.rating) : "");
  const [minutes, setMinutes] = useState(player.projectedMinutes != null ? String(player.projectedMinutes) : "");

  const updateMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/mod/player-impact/${player.id}`, {
        status, injuryDescription: injury || null,
        rating: rating !== "" ? parseFloat(rating) : null,
        projectedMinutes: minutes !== "" ? parseFloat(minutes) : 0,
        jobId,
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Failed"); }
      return res.json();
    },
    onSuccess: () => { setEditing(false); onSaved(); toast({ title: "Player updated" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", `/api/mod/player-impact/${player.id}`, { jobId });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Failed"); }
      return res.json();
    },
    onSuccess: () => { onSaved(); toast({ title: "Player removed" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  return (
    <div className="border border-border" data-testid={`row-player-${player.id}`}>
      <div className="flex items-center gap-2 px-3 py-2 flex-wrap">
        <span className="font-mono font-bold text-sm flex-1 min-w-0 truncate" data-testid={`text-player-name-${player.id}`}>
          {player.playerName}
        </span>
        {player.position && (
          <Badge className="font-mono text-[10px] no-default-hover-elevate bg-muted text-foreground" data-testid={`badge-position-${player.id}`}>
            {player.position}
          </Badge>
        )}
        <Badge className={`font-mono text-[10px] no-default-hover-elevate ${STATUS_COLORS[player.status] ?? "bg-muted text-foreground"}`} data-testid={`badge-status-${player.id}`}>
          {player.status}
        </Badge>
        {player.rating != null && (
          <span className="font-mono text-xs text-muted-foreground" data-testid={`text-rating-${player.id}`}>{player.rating.toFixed(1)} rating</span>
        )}
        {player.projectedMinutes > 0 && (
          <span className="font-mono text-xs text-muted-foreground" data-testid={`text-minutes-${player.id}`}>{player.projectedMinutes} min</span>
        )}
        <div className="flex items-center gap-1 ml-auto">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setEditing(e => !e)}
            data-testid={`button-edit-player-${player.id}`}
          >
            <Edit2 className="w-3 h-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => deleteMut.mutate()}
            disabled={deleteMut.isPending}
            data-testid={`button-delete-player-${player.id}`}
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>

      {player.injuryDescription && !editing && (
        <div className="px-3 pb-2">
          <span className="font-mono text-xs text-muted-foreground">{player.injuryDescription}</span>
        </div>
      )}

      {editing && (
        <div className="border-t border-border px-3 py-3 space-y-3 bg-muted/20">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="font-mono text-xs">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger data-testid={`select-status-${player.id}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                  <SelectItem value="OUT">OUT</SelectItem>
                  <SelectItem value="QUESTIONABLE">QUESTIONABLE</SelectItem>
                  <SelectItem value="DOUBTFUL">DOUBTFUL</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="font-mono text-xs">Injury Note</Label>
              <Input
                value={injury}
                onChange={e => setInjury(e.target.value)}
                placeholder="e.g. Ankle — day-to-day"
                data-testid={`input-injury-${player.id}`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="font-mono text-xs">Rating (1-10)</Label>
              <Input
                type="number"
                min="0"
                max="10"
                step="0.1"
                value={rating}
                onChange={e => setRating(e.target.value)}
                placeholder="e.g. 7.5"
                data-testid={`input-rating-${player.id}`}
              />
            </div>
            <div className="space-y-1">
              <Label className="font-mono text-xs">Proj. Minutes</Label>
              <Input
                type="number"
                min="0"
                step="0.5"
                value={minutes}
                onChange={e => setMinutes(e.target.value)}
                placeholder="e.g. 28"
                data-testid={`input-minutes-${player.id}`}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => updateMut.mutate()}
              disabled={updateMut.isPending}
              data-testid={`button-save-player-${player.id}`}
            >
              {updateMut.isPending ? "Saving..." : "Save"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} data-testid={`button-cancel-edit-${player.id}`}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Add Player Dialog ─────────────────────────────────────────────────────────

function AddPlayerDialog({
  teamId,
  jobId,
  open,
  onClose,
  onAdded,
}: {
  teamId: string;
  jobId: string;
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [rating, setRating] = useState("");
  const [minutes, setMinutes] = useState("");
  const [injury, setInjury] = useState("");

  const addMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/mod/player-impact", {
        teamId, playerName: name.trim(), position: position || null,
        status, injuryDescription: injury || null,
        rating: rating !== "" ? parseFloat(rating) : null,
        projectedMinutes: minutes !== "" ? parseFloat(minutes) : 0,
        jobId,
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Failed"); }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: `${name} added to roster` });
      setName(""); setPosition(""); setStatus("ACTIVE");
      setRating(""); setMinutes(""); setInjury("");
      onAdded(); onClose();
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-mono tracking-widest">ADD PLAYER</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label className="font-mono text-xs">Player Name *</Label>
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Marcus Stoinis"
              data-testid="input-add-player-name"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="font-mono text-xs">Position</Label>
              <Input
                value={position}
                onChange={e => setPosition(e.target.value)}
                placeholder="e.g. BAT, GK, CB, QB"
                data-testid="input-add-player-position"
              />
            </div>
            <div className="space-y-1">
              <Label className="font-mono text-xs">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger data-testid="select-add-player-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                  <SelectItem value="OUT">OUT</SelectItem>
                  <SelectItem value="QUESTIONABLE">QUESTIONABLE</SelectItem>
                  <SelectItem value="DOUBTFUL">DOUBTFUL</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="font-mono text-xs">Injury Note</Label>
            <Input
              value={injury}
              onChange={e => setInjury(e.target.value)}
              placeholder="e.g. Ankle — day-to-day"
              data-testid="input-add-player-injury"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="font-mono text-xs">Rating (1-10)</Label>
              <Input
                type="number"
                min="0"
                max="10"
                step="0.1"
                value={rating}
                onChange={e => setRating(e.target.value)}
                placeholder="e.g. 7.5"
                data-testid="input-add-player-rating"
              />
            </div>
            <div className="space-y-1">
              <Label className="font-mono text-xs">Proj. Minutes</Label>
              <Input
                type="number"
                min="0"
                step="0.5"
                value={minutes}
                onChange={e => setMinutes(e.target.value)}
                placeholder="e.g. 28"
                data-testid="input-add-player-minutes"
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} data-testid="button-add-player-cancel">Cancel</Button>
          <Button onClick={() => addMut.mutate()} disabled={!name.trim() || addMut.isPending} data-testid="button-add-player-save">
            {addMut.isPending ? "Adding..." : "Add Player"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Job Detail View ────────────────────────────────────────────────────────────

function JobDetailView({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const { toast } = useToast();
  const [addOpen, setAddOpen] = useState(false);

  const { data, isLoading, refetch } = useQuery<JobDetail>({
    queryKey: ["/api/mod/player-impact-jobs", jobId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/mod/player-impact-jobs/${jobId}`);
      if (!res.ok) throw new Error("Failed to load job");
      return res.json();
    },
  });

  const matchId = data?.job?.matchId;
  const { data: staffStats } = useQuery<{ total: number; byTeam: { teamName: string; count: number }[] }>({
    queryKey: ["/api/mod/match-staff-stats", matchId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/mod/match-staff-stats/${matchId}`);
      if (!res.ok) return { total: 0, byTeam: [] };
      return res.json();
    },
    enabled: !!matchId,
  });

  const completeMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/mod/player-impact-jobs/${jobId}/complete`, {});
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Failed"); }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Job marked complete" });
      queryClient.invalidateQueries({ queryKey: ["/api/mod/player-impact-jobs"] });
      refetch();
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="font-mono text-xs text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-20">
        <div className="font-mono text-xs text-muted-foreground">Job not found.</div>
      </div>
    );
  }

  const { job, roster, audit } = data;
  const isPending = job.status === "PENDING";

  return (
    <div className="space-y-4">
      {/* Back + header */}
      <div className="flex items-center gap-3">
        <Button size="icon" variant="ghost" onClick={onBack} data-testid="button-back-to-jobs">
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <div className="font-mono font-bold text-sm truncate">
            {job.homeTeamName} vs {job.awayTeamName}
          </div>
          <div className="font-mono text-xs text-muted-foreground">
            {job.league} · {fmtDate(job.startTime)}
          </div>
        </div>
        {isPending ? (
          <Button
            size="sm"
            onClick={() => completeMut.mutate()}
            disabled={completeMut.isPending}
            data-testid="button-complete-job"
          >
            <CheckCircle className="w-3 h-3 mr-1" />
            {completeMut.isPending ? "Completing..." : "Mark Complete"}
          </Button>
        ) : (
          <Badge className="font-mono text-xs no-default-hover-elevate bg-green-700 text-white">
            COMPLETED
          </Badge>
        )}
      </div>

      {/* Match info card */}
      <div className="border border-border p-4 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono font-bold text-base">{job.homeTeamShort} <span className="text-muted-foreground text-sm">{job.scoreHome} – {job.scoreAway}</span> {job.awayTeamShort}</div>
          <Badge className="font-mono text-[10px] no-default-hover-elevate">{job.league}</Badge>
        </div>
        <div className="font-mono text-xs text-muted-foreground">
          Editing: <span className="text-foreground">{job.teamName}</span>
        </div>
        {job.completedByUsername && (
          <div className="font-mono text-xs text-muted-foreground">
            Completed by <span className="text-foreground">{job.completedByUsername}</span> on {fmt(job.completedAt!)}
          </div>
        )}
      </div>

      {/* Staff box score reference */}
      <div className="border border-border p-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardList className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="font-mono text-xs text-muted-foreground">
            {staffStats && staffStats.total > 0 ? (
              <>
                <span className="text-foreground font-semibold">{staffStats.total}</span>
                {" analyst stat entries for this match"}
                {staffStats.byTeam.length > 0 && (
                  <span className="ml-1">
                    ({staffStats.byTeam.map(t => `${t.teamName}: ${t.count}`).join(", ")})
                  </span>
                )}
              </>
            ) : (
              "No analyst stats entered yet for this match"
            )}
          </span>
        </div>
        <a
          href="/staff/data"
          className="font-mono text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors shrink-0"
          data-testid="link-staff-data-from-job"
        >
          View in Staff Data Manager
        </a>
      </div>

      {/* Roster */}
      <div className="border border-border">
        <div className="border-b border-border px-4 py-3 flex items-center gap-2 flex-wrap">
          <Users className="w-4 h-4 text-muted-foreground" />
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground flex-1">ROSTER ({roster.length} players)</span>
          {isPending && (
            <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)} data-testid="button-open-add-player">
              <Plus className="w-3 h-3 mr-1" />
              Add Player
            </Button>
          )}
        </div>
        <div className="divide-y divide-border">
          {roster.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-xs text-muted-foreground">
              No players yet. Add players to build the roster.
            </div>
          ) : (
            roster.map(p => (
              <PlayerRow key={p.id} player={p} jobId={job.id} onSaved={() => refetch()} />
            ))
          )}
        </div>
      </div>

      {/* Job audit trail */}
      <div className="border border-border">
        <div className="border-b border-border px-4 py-3 flex items-center gap-2">
          <Clock className="w-4 h-4 text-muted-foreground" />
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">ACTIVITY LOG</span>
        </div>
        <div className="divide-y divide-border">
          {audit.length === 0 ? (
            <div className="px-4 py-6 font-mono text-xs text-muted-foreground text-center">No activity yet.</div>
          ) : (
            audit.map(e => {
              const playerName = extractAuditPlayerName(e.action, e.summary);
              const detail = extractAuditDetail(e.action, e.summary);
              return (
                <div key={e.id} className="px-4 py-2.5 space-y-0.5" data-testid={`row-audit-${e.id}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className="font-mono text-[10px] no-default-hover-elevate shrink-0">
                      {ACTION_LABELS[e.action] ?? e.action}
                    </Badge>
                    {playerName && (
                      <span className="font-mono text-xs font-semibold truncate" data-testid={`text-audit-player-${e.id}`}>
                        {playerName}
                      </span>
                    )}
                  </div>
                  {detail && (
                    <div className="font-mono text-xs text-foreground/80 pl-0.5" data-testid={`text-audit-detail-${e.id}`}>
                      {detail}
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-muted-foreground pl-0.5">
                    {e.performedByUsername} · {fmt(e.performedAt)}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <AddPlayerDialog
        teamId={job.teamId}
        jobId={job.id}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => refetch()}
      />
    </div>
  );
}

// ── Jobs List ─────────────────────────────────────────────────────────────────

function JobsList({
  status,
  onSelect,
}: {
  status: "PENDING" | "COMPLETED";
  onSelect: (id: string) => void;
}) {
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery<{
    jobs: JobRow[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/mod/player-impact-jobs", status, page],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/mod/player-impact-jobs?status=${status}&page=${page}`);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="font-mono text-xs text-muted-foreground">Loading...</div>
      </div>
    );
  }

  const jobs = data?.jobs ?? [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-3">
      {jobs.length === 0 ? (
        <div className="border border-border p-8 text-center font-mono text-xs text-muted-foreground">
          No {status.toLowerCase()} jobs found.
        </div>
      ) : (
        <div className="border border-border divide-y divide-border">
          {jobs.map(job => (
            <div
              key={job.id}
              className="px-4 py-3 hover-elevate cursor-pointer flex items-center gap-3 flex-wrap"
              onClick={() => onSelect(job.id)}
              data-testid={`row-job-${job.id}`}
            >
              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-sm" data-testid={`text-job-teams-${job.id}`}>
                    {job.homeTeamName} vs {job.awayTeamName}
                  </span>
                  <Badge className="font-mono text-[10px] no-default-hover-elevate">{job.league}</Badge>
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  Team: <span className="text-foreground">{job.teamName}</span>
                  <span className="mx-1">·</span>
                  {job.scoreHome} – {job.scoreAway}
                  <span className="mx-1">·</span>
                  {fmtDate(job.startTime)}
                </div>
              </div>
              {status === "COMPLETED" && job.completedAt && (
                <div className="font-mono text-[10px] text-muted-foreground shrink-0 text-right">
                  <div>Done {fmtDate(job.completedAt)}</div>
                  {job.completedByUsername && (
                    <div className="text-muted-foreground">by {job.completedByUsername}</div>
                  )}
                </div>
              )}
              {status === "PENDING" && (
                <Badge className="font-mono text-[10px] no-default-hover-elevate bg-amber-600 text-white shrink-0">
                  PENDING
                </Badge>
              )}
            </div>
          ))}
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 justify-end">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(p => p - 1)} data-testid="button-jobs-prev">
            Prev
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            {page} / {pagination.totalPages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pagination.totalPages} onClick={() => setPage(p => p + 1)} data-testid="button-jobs-next">
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Global Audit Log ──────────────────────────────────────────────────────────

function GlobalAuditLog() {
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery<{
    entries: AuditEntry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/mod/player-impact-audit", page],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/mod/player-impact-audit?page=${page}`);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="font-mono text-xs text-muted-foreground">Loading...</div>
      </div>
    );
  }

  const entries = data?.entries ?? [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-3">
      {entries.length === 0 ? (
        <div className="border border-border p-8 text-center font-mono text-xs text-muted-foreground">
          No audit entries yet.
        </div>
      ) : (
        <div className="border border-border divide-y divide-border">
          {entries.map(e => {
            const playerName = extractAuditPlayerName(e.action, e.summary);
            const detail = extractAuditDetail(e.action, e.summary);
            return (
              <div key={e.id} className="px-4 py-2.5 space-y-0.5" data-testid={`row-global-audit-${e.id}`}>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="font-mono text-[10px] no-default-hover-elevate shrink-0">
                    {ACTION_LABELS[e.action] ?? e.action}
                  </Badge>
                  {playerName && (
                    <span className="font-mono text-xs font-semibold truncate" data-testid={`text-global-audit-player-${e.id}`}>
                      {playerName}
                    </span>
                  )}
                </div>
                {detail && (
                  <div className="font-mono text-xs text-foreground/80 pl-0.5" data-testid={`text-global-audit-detail-${e.id}`}>
                    {detail}
                  </div>
                )}
                <div className="font-mono text-[10px] text-muted-foreground pl-0.5">
                  {e.performedByUsername} · {fmt(e.performedAt)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 justify-end">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(p => p - 1)} data-testid="button-audit-prev">
            Prev
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            {page} / {pagination.totalPages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pagination.totalPages} onClick={() => setPage(p => p + 1)} data-testid="button-audit-next">
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

type ActiveTab = "pending" | "completed" | "audit";

export default function PlayerImpactEditor() {
  const { user, isAdmin, isModerator, isSuperAdmin, isAnalyst } = useAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>("pending");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const isMod = isModerator || isAdmin || isSuperAdmin || isAnalyst;

  const { data: pendingCountData } = useQuery<{ pendingCount: number }>({
    queryKey: ["/api/mod/player-impact-jobs/pending-count"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/mod/player-impact-jobs/pending-count");
      if (!res.ok) return { pendingCount: 0 };
      return res.json();
    },
    refetchInterval: 60000,
    enabled: !!isMod,
  });

  const pendingCount = pendingCountData?.pendingCount ?? 0;

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-muted-foreground">Please log in.</div>
      </div>
    );
  }

  if (!isMod) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-2xl mx-auto mt-20">
          <div className="border border-border p-8 text-center">
            <Shield className="w-12 h-12 text-destructive mx-auto mb-4" />
            <div className="font-mono text-xl font-bold mb-2">ACCESS DENIED</div>
            <div className="font-mono text-sm text-muted-foreground">
              Moderator or admin access required.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // If a job is selected, show the detail view
  if (selectedJobId) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-4">
          <JobDetailView jobId={selectedJobId} onBack={() => setSelectedJobId(null)} />
        </div>
      </div>
    );
  }

  const TABS: { key: ActiveTab; label: string }[] = [
    { key: "pending", label: "PENDING" },
    { key: "completed", label: "COMPLETED" },
    { key: "audit", label: "AUDIT LOG" },
  ];

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-b border-foreground px-4 py-5 flex items-center gap-4">
          <Activity className="w-7 h-7" />
          <div>
            <h1 className="text-2xl font-mono font-bold tracking-widest" data-testid="text-pi-title">PLAYER IMPACT EDITOR</h1>
            <p className="font-mono text-xs text-muted-foreground tracking-widest mt-0.5">ROSTER MANAGEMENT BY MATCH</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-0 border border-border">
          {TABS.map(tab => (
            <button
              key={tab.key}
              className={`flex-1 px-4 py-3 font-mono text-xs tracking-widest border-r last:border-r-0 border-border transition-colors ${
                activeTab === tab.key
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover-elevate"
              }`}
              onClick={() => setActiveTab(tab.key)}
              data-testid={`tab-${tab.key}`}
            >
              {tab.label}
              {tab.key === "pending" && pendingCount > 0 && (
                <Badge className="font-mono text-[10px] no-default-hover-elevate ml-2 bg-amber-600 text-white">
                  {pendingCount}
                </Badge>
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {activeTab === "pending" && (
          <JobsList status="PENDING" onSelect={setSelectedJobId} />
        )}
        {activeTab === "completed" && (
          <JobsList status="COMPLETED" onSelect={setSelectedJobId} />
        )}
        {activeTab === "audit" && (
          <GlobalAuditLog />
        )}
      </div>
    </div>
  );
}
