# Roadmap

- [x] Prune obsolete boundary code, fixtures and dependency; clear unused outline rows and redundant browser coordinates; preserve older-client compatibility. Verified signed-in weather/warnings and all 31 tests.

- [x] Save GPS and city-centre coordinates together, use saved points for warnings, and retain city coordinates for weather; verified manual/GPS/clear saves and live warning display in a signed-in test account.

- [x] Include partial hometown warning coverage in on-screen warnings and push notifications; verified mobile, desktop, and an automatically delivered Haifa notification.
- [x] Replace the blocked city-boundary warning dependency with saved warning coordinates (GPS or selected city centre); city-wide partial coverage is no longer the warning matching mode.

- [ ] Database usage v2 spreadsheet (before/after). Re-measure from 22 Oct 14:25 UTC, after the alerts-poll duplicate-id and shape-compare fixes; run when user asks on/after 23 Oct.
