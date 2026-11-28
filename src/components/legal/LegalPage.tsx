import type { ReactNode } from "react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { SiteFooter } from "./LegalLinks";

export const CONTACT_EMAIL = "stormcirclecontact@gmail.com";
export const LAST_UPDATED = "November 28, 2026";

export function LegalPage({ title, path, description, children }: { title: string; path: string; description: string; children: ReactNode }) {
  const url = `https://stormcircle.net${path}`;
  return (
    <>
      <Helmet>
        <title>{`${title} - StormCircle`}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={url} />
        <meta property="og:title" content={`${title} - StormCircle`} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
      </Helmet>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        <main className="flex-1 px-5 py-10 sm:px-6">
          <article className="mx-auto max-w-3xl">
            <Link to="/" className="mb-6 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-primary transition-colors">
              <ArrowLeft className="size-3" /> Back to StormCircle
            </Link>
            <h1 className="font-mono text-2xl font-bold text-primary sm:text-3xl">{title}</h1>
            <p className="mt-2 font-mono text-xs text-muted-foreground">Last updated: {LAST_UPDATED}</p>
            <div className="mt-8 space-y-8 text-sm leading-relaxed text-card-foreground">{children}</div>
          </article>
        </main>
        <SiteFooter />
      </div>
    </>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-mono text-base font-bold uppercase tracking-wide text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return <ul className="list-disc space-y-1.5 pl-5 marker:text-primary">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>;
}

export function Email() {
  return <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary underline underline-offset-2">{CONTACT_EMAIL}</a>;
}
