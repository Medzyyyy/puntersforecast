import { MACHINE_NAME, MACHINE_VERSION } from "@shared/constants";

interface TerminalChassisProps {
  title: string;
  meta?: string;
  children: React.ReactNode;
  testId?: string;
  bare?: boolean;
}

export function TerminalChassis({
  title,
  meta,
  children,
  testId = "terminal-chassis",
  bare = false,
}: TerminalChassisProps) {
  return (
    <section
      className="relative border border-border bg-card"
      data-testid={testId}
      aria-label={title}
    >
      <span aria-hidden className="pointer-events-none absolute -top-px -left-px w-2.5 h-2.5 border-t-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -top-px -right-px w-2.5 h-2.5 border-t-2 border-r-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -left-px w-2.5 h-2.5 border-b-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -right-px w-2.5 h-2.5 border-b-2 border-r-2 border-foreground/70" />

      <header className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <h2 className="font-mono text-[10px] tracking-[0.25em] font-black truncate">
            {title}
          </h2>
        </div>
        {meta && (
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground tabular-nums shrink-0">
            {meta}
          </span>
        )}
      </header>

      <div className={bare ? "" : "p-3 sm:p-4"}>
        {children}
      </div>

      {!bare && (
        <footer className="px-3 py-1.5 border-t border-border bg-muted/40 flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground">
            {MACHINE_NAME} · {MACHINE_VERSION}
          </span>
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground/70">
            //EOF
          </span>
        </footer>
      )}
    </section>
  );
}
