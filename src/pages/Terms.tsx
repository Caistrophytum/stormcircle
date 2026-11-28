import { AlertTriangle } from "lucide-react";
import { Bullets, Email, LegalPage, Section } from "@/components/legal/LegalPage";

export default function Terms() {
  return (
    <LegalPage title="Terms of Service" path="/terms" description="The rules for using StormCircle.net and the StormCircle Discord bot.">
      <div role="note" className="flex gap-3 rounded-sm border border-destructive/60 bg-destructive/10 p-4">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-wider text-destructive">For information only</p>
          <p className="mt-1">
            StormCircle is not a replacement for official warnings from the National Weather Service, the Israel
            Meteorological Service or your local authorities. Always follow official guidance, and never rely on
            StormCircle alone to decide whether you are safe.
          </p>
        </div>
      </div>

      <Section title="Using StormCircle">
        <p>These terms apply to the StormCircle.net website and the StormCircle Discord bot. By using either, you agree to them. If you don't agree, please don't use the service.</p>
      </Section>

      <Section title="No guarantees">
        <p>Weather data, warnings and radar come from outside providers. They can be late, incomplete or wrong, and so can our scores and summaries. We don't promise that StormCircle will be accurate, available or online at any given moment.</p>
      </Section>

      <Section title="Acceptable use">
        <p>Please don't:</p>
        <Bullets items={[
          "Send spam, or abuse, harass or threaten other people.",
          "Try to overload, break, scrape heavily or get around the limits of the website or the Discord bot.",
          "Pretend to be someone else, or post false weather reports on purpose.",
        ]} />
        <p>We may limit, suspend or remove accounts or access for misuse.</p>
      </Section>

      <Section title="Community chat">
        <Bullets items={[
          "Be respectful and keep it about weather.",
          "Share what you actually observe, not rumours. Never put yourself in danger to make a report.",
          "Community posts are opinions and observations, not official warnings.",
          "We may remove messages that break these rules.",
        ]} />
        <p>Verified meteorologist badges show that we've checked a person's background. They don't mean any weather service or government agency endorses that person or their posts.</p>
      </Section>

      <Section title="Changes to the service">
        <p>We may change, pause or shut down the website or the Discord bot at any time, with or without notice. We may also update these terms. The date at the top shows the latest version.</p>
      </Section>

      <Section title="Limitation of liability">
        <p>StormCircle is provided "as is". To the fullest extent the law allows, we aren't responsible for any loss or damage that comes from using, or not being able to use, the service or its information.</p>
      </Section>

      <Section title="Governing law">
        <p>These terms are governed by the laws of the State of Israel.</p>
      </Section>

      <Section title="Contact">
        <p>Questions about these terms? Email <Email />.</p>
      </Section>
    </LegalPage>
  );
}
