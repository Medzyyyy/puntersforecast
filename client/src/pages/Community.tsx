import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Users, MessageSquare, Mail } from "lucide-react";
import Socials from "./Socials";
import Chats from "./Chats";
import Messages from "./Messages";

const TABS = [
  { value: "feed", label: "Social Feed", icon: Users, component: Socials },
  { value: "chats", label: "Match Chats", icon: MessageSquare, component: Chats },
  { value: "messages", label: "Messages", icon: Mail, component: Messages },
] as const;

export default function Community() {
  usePageMeta(
    "Community — Feed, Chats & Messages | PuntersForecast",
    "Follow the social feed, chat live during matches, send DMs, and post to the community bulletin.",
    "/community"
  );

  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const initialTab = params.get("tab") ?? "feed";

  // Back-compat: legacy /community?tab=bulletin links → standalone /community-board route.
  useEffect(() => {
    if (initialTab === "bulletin") {
      setLocation("/community-board", { replace: true });
    }
  }, [initialTab, setLocation]);

  const valid = TABS.find(t => t.value === initialTab) ? initialTab : "feed";

  const handleChange = (next: string) => {
    setLocation(`/community?tab=${next}`, { replace: true });
  };

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-border bg-background sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 pt-3">
          <h1 className="font-mono text-lg font-bold tracking-widest mb-2" data-testid="text-page-title-community">
            COMMUNITY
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
                    data-testid={`tab-community-${tab.value}`}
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
                data-testid={`tab-content-community-${tab.value}`}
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
