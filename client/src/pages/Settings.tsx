import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTheme } from "@/contexts/ThemeContext";

export default function Settings() {
  const { theme, setTheme } = useTheme();
  const darkMode = theme === "dark";

  return (
    <div className="container mx-auto py-8 px-4 max-w-2xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Settings
      </h1>

      <Card>
        <CardHeader>
          <CardTitle className="font-mono">Appearance</CardTitle>
          <CardDescription>Customize how PuntersForecast looks</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="dark-mode" className="font-mono">
                Dark Mode
              </Label>
              <div className="text-sm text-muted-foreground">
                Toggle between light and dark theme
              </div>
            </div>
            <Switch
              id="dark-mode"
              checked={darkMode}
              onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
              data-testid="switch-dark-mode"
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
