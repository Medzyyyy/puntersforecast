import { Link, useLocation } from "wouter";
import { Home, Trophy, CheckSquare, MessageSquare, Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/", label: "Home", icon: Home, testId: "link-home" },
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy, testId: "link-leaderboards" },
  { href: "/completed", label: "Completed", icon: CheckSquare, testId: "link-completed" },
  { href: "/achievements", label: "Achievements", icon: Award, testId: "link-achievements" },
];

interface NavigationMenuProps {
  onNavigate?: () => void;
}

export function NavigationMenu({ onNavigate }: NavigationMenuProps) {
  const [location] = useLocation();

  return (
    <nav className="flex flex-col gap-2 p-4">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = location === item.href;

        return (
          <Link key={item.href} href={item.href}>
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3 hover-elevate active-elevate-2",
                isActive && "bg-accent"
              )}
              onClick={onNavigate}
              data-testid={item.testId}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Button>
          </Link>
        );
      })}
    </nav>
  );
}
