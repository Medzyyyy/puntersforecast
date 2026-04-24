import { Cpu } from "lucide-react";
import { cn } from "@/lib/utils";

interface MachineCallsignProps {
  className?: string;
  size?: "xs" | "sm";
  label?: string;
  testId?: string;
}

export function MachineCallsign({
  className,
  size = "sm",
  label = "THE MACHINE",
  testId = "machine-callsign",
}: MachineCallsignProps) {
  const textSize = size === "xs" ? "text-[9px]" : "text-[10px]";
  const iconSize = size === "xs" ? "w-2.5 h-2.5" : "w-3 h-3";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-mono tracking-[0.25em] font-bold text-foreground",
        textSize,
        className,
      )}
      data-testid={testId}
    >
      <Cpu className={cn(iconSize, "text-foreground")} />
      {label}
    </span>
  );
}
