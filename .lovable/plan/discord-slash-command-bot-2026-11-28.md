# Discord slash command bot

- Move the existing sounding parsing, WRS scoring, and weather request/response helpers into shared modules usable by both the website and backend functions; replace the duplicate server scorer.
- Add `discord-bot` with Ed25519 verification, PING handling, deferred `/stormcircle location:` responses, background follow-up edits, two-minute location caching, and five-requests-per-minute per-user limiting.
- Build the response from Open-Meteo geocoding/current conditions, NWS point alerts for US locations, and the shared WRS model at +1/+2/+3 hours. Return a severeity-coloured embed, plain-language summary, StormCircle location link, and footer.
- Add `discord-register`, protected by `REGISTER_KEY`, to install the global command with the requested integration types and contexts.
- Add focused tests for signatures, rate limits, caching, forecast scoring, response formatting, and command registration; deploy and test both endpoints.
- Request the four Discord secrets securely and provide the Discord Developer Portal and Lovable secret setup steps. Live Discord delivery remains unverified until those credentials and the public interaction URL are configured.

## Technical notes

Shared backend-importable code will live under `supabase/functions/_shared/`; website modules will re-export it rather than maintain copies. Discord signature verification will use `tweetnacl` through an npm specifier. No database schema change is needed.
