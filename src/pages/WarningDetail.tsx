import { SiteFooter } from "@/components/legal/LegalLinks";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export default function WarningDetail() {
  const { alertId } = useParams();
  const [params] = useSearchParams();
  const { data: warning, isLoading, error } = useQuery({
    queryKey: ["warning-detail", alertId],
    enabled: Boolean(alertId),
    queryFn: async () => {
      if (!alertId || alertId.length > 512) return null;
      const { data, error } = await supabase.from("active_alerts")
        .select("event,headline,area_desc,severity,expires_at,properties")
        .eq("alert_id", alertId).abortSignal(AbortSignal.timeout(10_000)).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const properties = warning?.properties && typeof warning.properties === "object" && !Array.isArray(warning.properties) ? warning.properties : {};
  const description = typeof properties.description === "string" ? properties.description : "";
  const instruction = typeof properties.instruction === "string" ? properties.instruction : "";
  const expired = warning?.expires_at && new Date(warning.expires_at).getTime() <= Date.now();
  return (
    <>
    <main className="min-h-screen bg-background text-foreground">
      <Helmet><title>{warning?.event ?? "Warning details"} | StormCircle</title><meta name="robots" content="noindex" /></Helmet>
      <article className="mx-auto max-w-2xl px-5 py-8">
        <Button asChild variant="ghost" size="sm" className="mb-6"><Link to="/"><ArrowLeft /> Back to StormCircle</Link></Button>
        {isLoading ? <p className="text-muted-foreground">Loading warning…</p> : error ? <p className="text-destructive">Warning details are temporarily unavailable.</p> : !warning ? <p className="text-muted-foreground">This warning is no longer active.</p> : (
          <>
            <h1 className="break-words font-mono text-2xl font-bold text-primary">{warning.event}</h1>
            {params.get("partial") === "1" && <p className="mt-2 font-mono text-sm text-muted-foreground">Partial Cover</p>}
            <p className="mt-4 font-semibold">{warning.headline}</p>
            <dl className="mt-5 space-y-2 text-sm">
              <div><dt className="font-mono text-muted-foreground">Affected areas</dt><dd>{warning.area_desc}</dd></div>
              <div><dt className="font-mono text-muted-foreground">Severity</dt><dd>{warning.severity}</dd></div>
              {warning.expires_at && <div><dt className="font-mono text-muted-foreground">{expired ? "Expired" : "Expires"}</dt><dd>{new Date(warning.expires_at).toLocaleString()}</dd></div>}
            </dl>
            <p className="mt-6 whitespace-pre-wrap break-words text-sm leading-relaxed">{description}</p>
            {instruction && <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed">{instruction}</p>}
          </>
        )}
      </article>
    </main>
      <SiteFooter />
    </>
  );
}