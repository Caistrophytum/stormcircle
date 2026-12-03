import { createHash } from "node:crypto";

// Only build-time code imports this module. Do not ship Node APIs to browsers.
export function contentSecurityPolicy(html: string, development = false): string {
  const hashes = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter((match) => match[1].trim())
    .map((match) => `'sha256-${createHash("sha256").update(match[1]).digest("base64")}'`);
  const backend = "https://cmugqctuyqsimhfxruap.supabase.co";
  const directives = [
    "default-src 'self'",
    `script-src 'self' ${development ? "'unsafe-inline'" : hashes.join(" ")}`.trim(),
    "script-src-attr 'none'",
    // Leaflet, Radix and animated panels need inline styles, not inline scripts.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${backend} https://server.arcgisonline.com https://mesonet.agron.iastate.edu https://*.rainviewer.com`,
    `connect-src 'self' ${backend} wss://cmugqctuyqsimhfxruap.supabase.co https://api.open-meteo.com https://geocoding-api.open-meteo.com https://air-quality-api.open-meteo.com https://api.weather.gov https://mapservices.weather.noaa.gov https://mesonet.agron.iastate.edu https://api.bigdatacloud.net https://nominatim.openstreetmap.org https://api.rainviewer.com https://api.emailjs.com${development ? " ws://localhost:8080 ws://127.0.0.1:8080" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self'",
    ...(!development ? ["upgrade-insecure-requests"] : []),
  ];
  // frame-ancestors and Permissions-Policy require real response headers.
  // Do not put ineffective versions of those directives in a meta tag.
  return directives.join("; ");
}

export function secureHtml(html: string, development = false): string {
  const policy = contentSecurityPolicy(html, development);
  return html.replace("<!-- STORMCIRCLE_CSP -->", `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
}