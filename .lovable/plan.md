# Smooth Exercise Comfort curves

Replace the current "100 minus points" Exercise Comfort score with smooth 0-1 sub-scores per factor, combined by a weighted geometric mean, so mild but imperfect weather lands around 80 instead of the 90s. The layout of the Exercise Comfort panel stays the same.

## What changes for the user
- Scores change smoothly. No jumps at thresholds and no flat point penalties.
- Walk, run and cycle each get their own curves. Hike and calisthenics, which the app also has, get their own values too (see below).
- The existing expandable breakdown shows each factor as a sub-score (for example "Temperature 0.86, Wind gusts 0.93"), with the lowest one marked as the limiter.
- Rain now considers chance of rain together with amount, so 1 mm/h at 80% costs clearly more than 1 mm/h at 20%. It changes smoothly as the chance goes from 0 to 100%.
- Active warnings work as they do today: life-safety warnings still limit activity through the restriction notes. They do not change the score.

## Curves (all in one tuning config at the top of the scoring file)
- Temperature (feels-like): uneven bell curve with a separate cold and hot width. Starting ideals: walk 19 °C, run 12 °C, cycle 16 °C, hike 17 °C, calisthenics 18 °C.
- Wind gusts: 1 / (1 + (gust / g50)²) with g50 walk 45, run 50, cycle 38, hike 40, calisthenics 50 km/h.
- Sun, UV and cloud: wide bell on a sun index (0 overcast, 1 clear), ideal 0.6, width 0.5, with extra UV effect above UV 6. Always stays between 0.90 and 1.00.
- Air quality: falling S-shaped curve. About 1.0 up to AQI 40, about 0.7 at 100, under 0.3 at 150. Running is the most sensitive.
- Rain: burst = smoothstep(p, 0.25, 1.0), effective mm = mm × (1 + 3 × burst), sub-score = exp(−effective mm / scale) × (1 − 0.15 × burst). Scales: walk 1.2, run 1.5, cycle 0.8, hike 1.0, calisthenics 1.0. Dry hours under 25% chance stay at 1.0.
- Score = round(100 × weighted geometric mean), using factor weights from the config.

## A conflict in the brief, and how the plan resolves it
The suggested numbers don't add up to the requested results. With walk ideal 19 °C and cold width 7, the temperature score at 12 °C is about 0.61, not 0.85. Multiplying that with the gust and overcast scores gives about 55-60 for a walk, not 80. Even with a 0.85 temperature score, the plain product lands near 71.
The plan treats the acceptance check as the goal and fine-tunes widths and factor weights to hit it:
- Walking cold-side width is widened to about 12 so 12 °C scores about 0.85.
- Factor weights in the geometric mean are set so the example lands at walk about 80 and run about 88-90.
- The final values are recorded in the config and in the test table.

## Checks
- The example (12 °C feels-like, 17 km/h gusts, overcast, good air, dry): walk 78-82, run 87-91.
- 1 mm/h at 80% scores clearly lower than at 20%. Sliding the chance from 0 to 100% never makes the score go up and has no jumps.
- Dry hours under 25% chance get a rain score of exactly 1.0.
- Every sub-score stays between 0 and 1, and the sun factor stays between 0.9 and 1.0.
- A debug table of about 6 cases (the example, a hot humid afternoon, a windy cold day, poor air, a light-shower chance, heavy rain) with walk, run and cycle scores. It's printed from the test file and listed in the file's header comment.

## Technical details
- `src/lib/exerciseComfort.ts`: replace the severity/point functions with sub-score curves and a `COMFORT_CURVES` config keyed by activity. `ComfortFactor` gains `subScore` (0-1) and `weight` (exponent). The old `points`/`penalty` fields stay, derived from the new values (points = how much that factor pulls the score down), so existing UI code keeps compiling. Limiter = lowest weighted sub-score.
- Gusts arrive in m/s and are converted to km/h. Sustained wind remains the fallback only when gust data is missing. The cloud cover and UV fields already exist on `HourlyPoint`.
- `src/components/ExerciseComfort.tsx`: the breakdown rows show sub-scores instead of points. No layout change.
- `src/lib/exerciseComfort.test.ts`: rewrite the expectations for the new model (the old gust ladder numbers no longer apply) and add the acceptance and debug-table cases.
- Humidity currently only reaches scoring through feels-like temperature, and that stays the same.
