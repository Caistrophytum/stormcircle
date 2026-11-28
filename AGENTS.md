# Project architecture rules

- Use semantic color tokens and shadcn controls for interactive UI so the dark StormCircle theme remains consistent.
- Mobile secondary destinations stay lazily mounted as `MobileScreen` overlays so hidden screens do not run subscriptions.
- Mobile navigation state stays in `MobileLayout`; the command rail only presents destinations and emits selections.
- Notification preference persistence stays centralized in `NotificationSettings` and its existing `notification_prefs` row.
- Desktop hazard/chat expansion state stays in `Index`; only Top 10 Hazards controls the handoff to chat.
- Mobile WRS presentation stays isolated in `MobileWRSPanel`; scoring and unit conversion remain in the shared WRS model so desktop and mobile cannot drift.
- Urgent notifications are event-driven: warning pollers and a chat insert trigger kick scoped notify-dispatch runs (mode alerts/chat); the cron sweep stays as the full backstop, avoiding high-frequency polling.
- External cached JSON and geocoding share deduplication and body-inclusive deadlines so a stalled download cannot block all later refreshes.
- Weather and exercise resolve hometown through `useHometownCoords`; WRS uses selected city or hometown directly rather than waiting for radar initialization or outlook polling.
- Username sign-in resolves the email inside the `username-login` function (server-side) because profiles are private to their owner and emails must never reach the browser.
- Users inactive 7+ days (profiles.last_active_at, touched daily via `touch_last_active`) are skipped by notify-dispatch, lose push registrations in maintenance, and are signed out on return, so stale devices get no ghost notifications.
- Saved location writes atomically persist city weather coordinates and a separate warning point (GPS for Locate Me, city centre for manual selection); shared savedLocation helpers keep frontend and dispatch aligned without repeated geocoding.
- notify-dispatch finds alert candidates via trigger-maintained bbox columns on `active_alerts` containing each distinct saved warning point, then runs exact polygon tests; never group different GPS points by city or page full geometry.
- Weather, WRS and recaps use saved city-centre coordinates; warning UI, exercise restrictions and warning notifications use the separate saved warning point, with geocoded centre fallback for legacy accounts, so GPS does not change city weather.
- Keep the retired city-boundary endpoint as an authenticated null-geometry compatibility response for older published clients; it must never geocode, read or repopulate the deprecated outline cache.
- Browser hometown coordinate caching retains only the current legacy city; remove it when profile city coordinates exist, preserving other weather, map and authentication caches.
- Live WRS, the 24h forecast slider, notifications, and Discord share parsing and scoring under `supabase/functions/_shared/`; website files only re-export them, and the forecast fetch stays lazy until the first slider touch.
- Discord interactions verify Ed25519 signatures before parsing, defer valid `/stormcircle` commands immediately, and use per-user throttling plus two-minute location caching so external weather work stays bounded.
