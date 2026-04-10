import { Link } from "wouter";
import { Separator } from "@/components/ui/separator";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t mt-auto">
      <div className="container mx-auto px-4 py-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="text-sm text-muted-foreground font-mono">
            © {currentYear} PuntersForecast. All rights reserved.
          </div>
          
          <div className="flex flex-wrap items-center gap-4 text-sm font-mono">
            <Link 
              href="/privacy" 
              className="text-muted-foreground hover:text-foreground transition-colors"
              data-testid="link-privacy"
            >
              Privacy Policy
            </Link>
            <Separator orientation="vertical" className="h-4" />
            <Link 
              href="/terms" 
              className="text-muted-foreground hover:text-foreground transition-colors"
              data-testid="link-terms"
            >
              Terms of Service
            </Link>
            <Separator orientation="vertical" className="h-4" />
            <Link 
              href="/whitepaper" 
              className="text-muted-foreground hover:text-foreground transition-colors"
              data-testid="link-whitepaper"
            >
              Whitepaper
            </Link>
            <Separator orientation="vertical" className="h-4" />
            <Link 
              href="/developer" 
              className="text-muted-foreground hover:text-foreground transition-colors"
              data-testid="link-developer-api"
            >
              API
            </Link>
            <Separator orientation="vertical" className="h-4" />
            <a 
              href="mailto:admin@puntersforecast.com" 
              className="text-muted-foreground hover:text-foreground transition-colors"
              data-testid="link-contact"
            >
              Contact
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
