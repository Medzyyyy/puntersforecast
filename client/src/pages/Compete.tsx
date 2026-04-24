import { useLocation, useSearch } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Trophy, Medal, Award, Gamepad2, Calendar } from "lucide-react";
import Leaderboards from "./Leaderboards";
import VictoryLog from "./VictoryLog";
import Achievements from "./Achievements";
import Play from "./Play";
import MonthlyCompetition from "./MonthlyCompetition";

const TABS = [
  { value: "leaderboards", label: "Leaderboards", icon: Trophy, component: Leaderboards },
  { value: "monthly", label: "Monthly", icon: Calendar, component: MonthlyCompetition },
  { value: "victory-log", label: "Victory Log", icon: Medal, component: VictoryLog },
  { value: "achievements", label: "Achievements", icon: Award, component: Achievements },
  { value: "arcade", label: "Arcade", icon: Gamepad2, component: Play },
] as const;

export default function Compete() {
  usePageMeta(
    "Compete — Leaderboards & Achievements | PuntersForecast",
    "Climb the leaderboards, track your victory log, unlock achievements, and play Hoop Shot.",
    "/compete"
  );

  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const initialTab = params.get("tab") ?? "leaderboards";
  const valid = TABS.find(t => t.value === initialTab) ? initialTab : "leaderboards";

  const handleChange = (next: string) => {
    setLocation(`/compete?tab=${next}`, { replace: true });
  };

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-border bg-background sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 pt-3">
          <h1 className="font-mono text-lg font-bold tracking-widest mb-2" data-testid="text-page-title-compete">
            COMPETE
          </h1>
        </div>
        <Tabs value={valid} onValueChange={handleChange} className="w-full">
          <div className="max-w-7xl mx-auto px-4">
            <TabsList className="h-9 w-full justify-start gap-1 bg-transparent p-0 overflow-x-auto scrollbar-none">
              {TABS.map(tab => {
                const Icon = tab.icon;
                return (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    className="font-mono text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background rounded-none border-b-2 border-transparent data-[state=active]:border-foreground"
                    data-testid={`tab-compete-${tab.value}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
          {TABS.map(tab => {
            const Component = tab.component;
            return (
              <TabsContent
                key={tab.value}
                value={tab.value}
                className="mt-0 focus-visible:outline-none"
                data-testid={`tab-content-compete-${tab.value}`}
              >
                <Component />
              </TabsContent>
            );
          })}
        </Tabs>
      </div>
    </div>
  );
}
