import { Calendar, Construction } from "lucide-react";

export default function Maintenance() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="max-w-2xl w-full text-center space-y-8">
        <div className="inline-flex items-center justify-center w-24 h-24 rounded-lg bg-primary/10 mb-4">
          <Construction className="w-12 h-12 text-primary" />
        </div>
        
        <div className="space-y-4">
          <h1 className="text-4xl font-bold tracking-tight">Under Construction</h1>
          <p className="text-xl text-muted-foreground">
            We're making some exciting improvements to PuntersForecast
          </p>
        </div>

        <div className="bg-card border rounded-lg p-6 space-y-3">
          <div className="inline-flex items-center gap-2 text-lg font-semibold">
            <Calendar className="w-5 h-5" />
            <span>Launching Soon</span>
          </div>
          <p className="text-2xl font-bold text-primary">
            Monday, December 1st, 2025
          </p>
          <p className="text-sm text-muted-foreground">
            We'll be back with enhanced features and improved performance
          </p>
        </div>

        <div className="pt-8 space-y-2 text-sm text-muted-foreground">
          <p>Thank you for your patience</p>
          <p className="font-mono">The Machine is upgrading...</p>
        </div>
      </div>
    </div>
  );
}
