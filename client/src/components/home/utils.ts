import { useQuery } from "@tanstack/react-query";
import type { SlateMatch } from "@/components/SlateGrid";

export interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

export interface AccuracySummary {
  recent7Days: { totalGraded: number; totalCorrect: number; accuracy: number };
  overall: { totalGraded: number; totalCorrect: number; accuracy: number };
  clv?: {
    overall?: { graded: number; beatClosePct: number; meanClv: number } | null;
  } | null;
}

export interface ResultRow {
  prediction_id: string;
  match_id: string;
  start_time: string;
  league: string;
  match_status: string;
  score_home: number | null;
  score_away: number | null;
  home_team_name: string;
  away_team_name: string;
  machine_pick: "HOME" | "AWAY" | "DRAW" | null;
  confidence_pct: number | null;
  is_machine_correct: boolean | null;
  post_mortem_analysis: string | null;
  finalized_at: string | null;
  home_moneyline: number | null;
  away_moneyline: number | null;
  draw_odds: number | null;
}

export interface ResultsResponse {
  data: ResultRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export function useMachineStats() {
  return useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
    staleTime: 60_000,
  });
}

export function useAccuracy() {
  return useQuery<AccuracySummary>({
    queryKey: ["/api/accuracy"],
    staleTime: 5 * 60_000,
  });
}

export function useYesterdayResults() {
  return useQuery<ResultsResponse>({
    queryKey: ["/api/results?status=completed&result=all&page=1"],
    staleTime: 5 * 60_000,
  });
}

export function americanToProfitUnits(american: number | null): number {
  if (american === null || isNaN(american) || american === 0) return 0;
  if (american >= 100) return american / 100;
  return 100 / Math.abs(american);
}

export function pickedOdds(row: ResultRow): number | null {
  if (row.machine_pick === "HOME") return row.home_moneyline;
  if (row.machine_pick === "AWAY") return row.away_moneyline;
  if (row.machine_pick === "DRAW") return row.draw_odds;
  return null;
}

export function pickedTeam(row: ResultRow): string {
  if (row.machine_pick === "HOME") return row.home_team_name;
  if (row.machine_pick === "AWAY") return row.away_team_name;
  if (row.machine_pick === "DRAW") return "DRAW";
  return "—";
}

export function unitsForRow(row: ResultRow): number {
  if (row.is_machine_correct === null) return 0;
  if (row.is_machine_correct) return americanToProfitUnits(pickedOdds(row));
  return -1;
}

export function pickedMoneyline(m: SlateMatch): number | null {
  if (m.machinePick === "HOME") return m.homeMoneyline ?? null;
  if (m.machinePick === "AWAY") return m.awayMoneyline ?? null;
  if (m.machinePick === "DRAW") return m.drawOdds ?? null;
  return null;
}

export function formatAmericanOdds(n: number | null): string {
  if (n === null || n === undefined || isNaN(n)) return "—";
  if (n >= 100) return `+${Math.round(n)}`;
  return `${Math.round(n)}`;
}

export function isWithinHours(iso: string, hours: number): boolean {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return false;
  return Date.now() - t <= hours * 3600_000;
}

export function isYesterdayRow(row: ResultRow, hours = 30): boolean {
  return isWithinHours(row.finalized_at ?? row.start_time, hours);
}

export function sessionNumber(): number {
  const epoch = Date.UTC(2024, 0, 1);
  return Math.floor((Date.now() - epoch) / (24 * 3600_000));
}

export function formatHeroTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();
  const pad = (n: number) => String(n).padStart(2, "0");
  const hh = d.getHours();
  const mm = pad(d.getMinutes());
  const period = hh >= 12 ? "pm" : "am";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const time = `${h12}:${mm}${period}`;
  if (sameDay) return `Today · ${time}`;
  if (isTomorrow) return `Tomorrow · ${time}`;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `${days[d.getDay()]} · ${time}`;
}
