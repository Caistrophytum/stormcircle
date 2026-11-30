# Browser security on current hosting

Vite injects a Content Security Policy into the static HTML before any resources
load. `security-policy.ts` owns the allowlist and hashes existing inline scripts.
Published HTML disallows arbitrary inline scripts, inline event handlers, eval,
plugins, base URL injection, child frames and off-site form submissions. Known
weather services, map tiles, fonts, EmailJS, the backend, realtime and the push
worker remain allowed. Inline styles are intentionally allowed for Leaflet and
the UI controls. HTTPS pages upgrade insecure resource requests.

Development allows inline scripts for React Fast Refresh and local websocket
connections. These exceptions must never appear in published HTML. CSP changes
require publishing the website; they do not change the already-live deployment.

## Hosting limits

Lovable hosting does not process `_headers` or platform-specific header files.
The HTML policy is enforced by browsers, but header-only scanners may still
report CSP as missing. `X-Frame-Options`, CSP `frame-ancestors` and
`Permissions-Policy` require hosting response headers and cannot be implemented
by HTML meta tags. `frame-src 'none'` stops child frames; it does not prevent
other sites framing StormCircle. Do not claim clickjacking protection or camera
and microphone restrictions from this policy. Existing HSTS, nosniff and
Referrer-Policy headers remain hosting-managed.

When adding an external service, update only its necessary CSP source directive
and verify it in a browser. Do not broaden scripts or connections to all HTTPS
origins to hide a compatibility error.