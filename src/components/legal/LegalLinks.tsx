import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** Small "Terms · Privacy" link pair, reused by the footer and overlay corners. */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={cn("flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground", className)}>
      <Link to="/terms" className="hover:text-primary transition-colors">Terms</Link>
      <span aria-hidden>·</span>
      <Link to="/privacy" className="hover:text-primary transition-colors">Privacy</Link>
    </nav>
  );
}

/** Site footer for content pages. */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background px-6 py-5">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">© 2026 StormCircle.net</span>
        <LegalLinks />
      </div>
    </footer>
  );
}
