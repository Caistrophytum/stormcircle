import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, secureHtml } from "../../security-policy";

const html = '<head><!-- STORMCIRCLE_CSP --><script type="application/ld+json">{"name":"StormCircle"}</script></head>';
const directives = (policy: string) => Object.fromEntries(policy.split("; ").map((entry) => {
  const [name, ...sources] = entry.split(" ");
  return [name, sources];
}));

describe("published browser security policy", () => {
  const rules = directives(contentSecurityPolicy(html));
  it("rejects arbitrary inline scripts and evaluation while hashing known inline data", () => {
    expect(rules["script-src"]).not.toContain("'unsafe-inline'");
    expect(rules["script-src"]).not.toContain("'unsafe-eval'");
    expect(rules["script-src"].some((source) => source.startsWith("'sha256-"))).toBe(true);
    expect(contentSecurityPolicy(html.replace("StormCircle", "Modified"))).not.toBe(contentSecurityPolicy(html));
    expect(rules["script-src-attr"]).toEqual(["'none'"]);
  });
  it("disallows plugins, injected base URLs and embedded frames", () => {
    expect(rules["object-src"]).toEqual(["'none'"]);
    expect(rules["base-uri"]).toEqual(["'none'"]);
    expect(rules["frame-src"]).toEqual(["'none'"]);
    expect(rules["form-action"]).toEqual(["'self'"]);
  });
  it("keeps weather, radar, realtime, email, fonts and push available", () => {
    for (const source of ["https://api.open-meteo.com", "https://geocoding-api.open-meteo.com", "https://air-quality-api.open-meteo.com", "https://api.rainviewer.com", "https://api.emailjs.com", "wss://cmugqctuyqsimhfxruap.supabase.co"]) {
      expect(rules["connect-src"]).toContain(source);
    }
    expect(rules["img-src"]).toContain("https://*.rainviewer.com");
    expect(rules["font-src"]).toContain("https://fonts.gstatic.com");
    expect(rules["worker-src"]).toEqual(["'self'"]);
    expect(rules["connect-src"]).not.toContain("https:");
  });
  it("limits development exceptions to the local preview", () => {
    expect(directives(contentSecurityPolicy(html, true))["script-src"]).toContain("'unsafe-inline'");
    expect(rules["connect-src"]).not.toContain("ws://localhost:8080");
    expect(rules).toHaveProperty("upgrade-insecure-requests");
  });
  it("inserts an early policy without unsupported meta directives", () => {
    const result = secureHtml(html);
    expect(result.indexOf('http-equiv="Content-Security-Policy"')).toBeLessThan(result.indexOf("<script"));
    expect(result).not.toContain("frame-ancestors");
    expect(result).not.toContain("Permissions-Policy");
  });
});