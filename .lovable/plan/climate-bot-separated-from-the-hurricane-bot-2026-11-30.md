# Climate Bot, separated from the Hurricane Bot

## What changes for members
- **Hurricane Bot** reports only active Atlantic and Pacific tropical storms. The El Niño line is removed from its status card.
- **New Climate Bot** appears first in the bots list (desktop Bots tab and mobile feed), with its own globe icon and accent color.
- All temperature deviations are shown against the pre-industrial era (1850 to 1900).
- The Climate Bot card is collapsible:
  - **Collapsed:** one line, "This Month's/Year's Deviation: +X.XX °C / +Y.YY °C".
  - **Expanded:** El Niño / La Niña (daily Niño 3.4), today's global deviation, this month's deviation, this year's deviation, with dates and data source.
- Collapsed is the default. The choice is remembered on the device.
- Refreshes once a day, updating the same card instead of posting new messages.

## Data
- Daily Niño 3.4: the existing daily reading (NOAA OISST), unchanged.
- Daily, month-to-date and year-to-date global deviation: daily global surface temperature from Copernicus ERA5 (the source the Climate Dashboard uses), converted to the 1850 to 1900 baseline. Month and year values are averages of the daily values so far.
- If the global temperature source is unreachable, the card keeps the last good values and marks them with their date.

## Technical details
- New edge function `climate-poll` (daily cron), reusing `enso-poll` parsing via `_shared/`; stores results in a new single-row `climate_state` table (public read, service-role write, RLS + grants) and upserts one Climate Bot system message keyed by a marker.
- First step: confirm a reliable machine-readable ERA5 daily global series (Copernicus Climate Pulse CSV) and its baseline offset to 1850 to 1900; adjust the source if it is not reachable from the edge runtime.
- `nhc-poll`: drop `buildEnsoLine` and the `ENSO:` refresh condition.
- New bot identity in the bot migration data; `BotsTab.tsx` and `MobileMain.tsx` order Climate Bot first; `SystemMessageCard.tsx` gets a collapsible Climate card (shadcn Collapsible, semantic tokens).
- Tests: deviation averaging (month/year from daily values) and baseline conversion.
