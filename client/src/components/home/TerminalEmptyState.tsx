import { Button } from "@/components/ui/button";
import { TerminalChassis } from "./TerminalChassis";

interface TerminalEmptyStateProps {
  countdown: string;
  scopeLabel: string;
  onSeeAll?: () => void;
  showSeeAll?: boolean;
}

export function TerminalEmptyState({
  countdown,
  scopeLabel,
  onSeeAll,
  showSeeAll,
}: TerminalEmptyStateProps) {
  return (
    <TerminalChassis title="STANDBY" meta="NO ACTIVE SLATE" testId="terminal-empty">
      <div className="py-6 text-center font-mono space-y-2" data-testid="terminal-empty-body">
        <div className="text-foreground text-sm tracking-[0.25em] font-bold">
          [ NO {scopeLabel.toUpperCase()} PLAYS ]
        </div>
        <div className="text-muted-foreground text-[11px] tracking-widest" data-testid="terminal-empty-countdown">
          NEXT IN {countdown.toUpperCase()}
        </div>
        <p className="text-muted-foreground text-[10px] tracking-wide pt-2">
          Predictions appear 12–48 hours before each match.
        </p>
        {showSeeAll && onSeeAll && (
          <div className="pt-3">
            <Button
              variant="outline"
              size="sm"
              className="font-mono tracking-widest"
              onClick={onSeeAll}
              data-testid="button-see-all-sports"
            >
              SEE ALL SPORTS →
            </Button>
          </div>
        )}
      </div>
    </TerminalChassis>
  );
}
