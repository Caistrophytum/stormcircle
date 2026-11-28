import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ALERT_COLORS,
  alertsField,
  buildDiscordPayload,
  loadLocationReport,
  matchAlerts,
  wrsTrend,
  plainLanguageSummary,
  stormCircleLocationUrl,
} from "./report.ts";
import { parseForecastSoundings } from "../_shared/weather.ts";
import { wrsFromSounding } from "../_shared/wrs.ts";

const NOW = new Date("2026-11-28T17:30:00Z");
const TIMES = ["2026-11-28T17:00", "2026-11-28T18:00", "2026-11-28T19:00", "2026-11-28T20:00"];

function forecastJson() {
  return {
    hourly: {
      time: TIMES,
      temperature_2m: [20, 21, 22, 23],
      dewpoint_2m: [12, 13, 14, 15],
      relative_humidity_2m: [55, 60, 65, 70],
      cape: [200, 800, 1500, 2400],
      convective_inhibition: [50, 40, 30, 20],
      lifted_index: [1, 0, -2, -4],
      boundary_layer_height: [800, 900, 1000, 1100],
      relative_humidity_700hPa: [45, 50, 60, 70],
      vertical_velocity_700hPa: [0, 0, 0.1, 0.2],
      temperature_700hPa: [8, 8, 9, 9],
      temperature_500hPa: [-12, -12, -11, -10],
      geopotential_height_700hPa: [3000, 3000, 3000, 3000],
      geopotential_height_500hPa: [5600, 5600, 5600, 5600],
      wind_speed_850hPa: [5, 8, 10, 12],
      wind_direction_850hPa: [180, 180, 180, 180],
      wind_speed_500hPa: [10, 15, 22, 30],
      wind_direction_500hPa: [220, 230, 240, 250],
    },
  };
}

function currentJson() {
  return {
    current: {
      temperature_2m: 20,
      dewpoint_2m: 12,
      apparent_temperature: 21,
      relative_humidity_2m: 55,
      wind_speed_10m: 14,
      pressure_msl: 1014,
      cloud_cover: 40,
      weather_code: 2,
    },
    hourly: {
      time: TIMES,
      uv_index: [3, 2, 1, 0],
      pressure_msl: [1014, 1013, 1012, 1011],
    },
  };
}

function mockFetcher(countryCode: string, nwsCalls?: { count: number }): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://geocoding-api.open-meteo.com")) {
      return Response.json({
        results: [{
          name: countryCode === "US" ? "Austin" : "Haifa",
          country: countryCode === "US" ? "United States" : "Israel",
          country_code: countryCode,
          latitude: 32.5,
          longitude: 34.9,
        }],
      });
    }
    if (url.startsWith("https://api.weather.gov")) {
      if (nwsCalls) nwsCalls.count++;
      return Response.json({
        features: [
          { id: "minor", properties: { event: "Wind Advisory", severity: "Minor", expires: "2026-11-28T20:00:00Z" } },
          { id: "extreme", properties: { event: "Tornado Warning", severity: "Extreme", expires: "2026-11-28T18:00:00Z" } },
        ],
      });
    }
    if (url.startsWith("https://api.open-meteo.com")) {
      return Response.json(url.includes("&current=") ? currentJson() : forecastJson());
    }
    throw new Error(`Unexpected URL: ${url}`);
  }) as typeof fetch;
}

const GEOM = { type: "Polygon", coordinates: [[[34, 32], [36, 32], [36, 33], [34, 33], [34, 32]]] };
const ROWS = [
  { alert_id: "minor", event: "Wind Advisory", severity: "Minor", expires_at: "2026-11-28T20:00:00Z", geometry: GEOM },
  { alert_id: "extreme", event: "Tornado Warning", severity: "Extreme", expires_at: "2026-11-28T18:00:00Z", geometry: GEOM },
  { alert_id: "expired", event: "Old Warning", severity: "Severe", expires_at: "2026-11-28T17:00:00Z", geometry: GEOM },
  { alert_id: "elsewhere", event: "Far Warning", severity: "Severe", expires_at: null, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
];
const lookup = (lat: number, lon: number, now: Date) => Promise.resolve(matchAlerts(ROWS, lat, lon, now));

Deno.test("any region uses the site warning store, sorted by severity, six WRS hours", async () => {
  const report = await loadLocationReport("Haifa", mockFetcher("IL"), NOW, lookup);
  assert(report);
  assertEquals(report.alerts?.map((a) => a.event), ["Tornado Warning", "Wind Advisory"]);
  assertEquals(report.outlook.length, 6);
  const expected = parseForecastSoundings(forecastJson(), NOW);
  assertEquals(report.outlook.slice(0, 3).map((hour) => hour?.score), [1, 2, 3].map((i) => wrsFromSounding(expected[i].sounding)));
  const payload = buildDiscordPayload(report);
  assertEquals(payload.embeds[0].color, ALERT_COLORS.Extreme);
  assertEquals(payload.embeds[0].footer.text, "StormCircle.net");
  assertEquals(payload.components[0].components[1].url, "https://stormcircle.net/");
  assert(plainLanguageSummary(report).length <= 260);
  assert(plainLanguageSummary(report).includes("Weather Risk Score"));
  assert(!plainLanguageSummary(report).toLowerCase().includes("storm potential"));
  assert(stormCircleLocationUrl(report.place).includes("lat=32.5"));
});

Deno.test("no matching warnings shows the green no-warning state", async () => {
  const report = await loadLocationReport("Haifa", mockFetcher("IL"), NOW, () => Promise.resolve([]));
  assert(report);
  assertEquals(alertsField(report), "No active warnings for this location.");
  assertEquals(buildDiscordPayload(report).embeds[0].color, 0x57f287);
});

const hrs = (scores: number[]) => scores.map((score, i) => ({ offset: i + 1, time: "", score }));
Deno.test("WRS trend: peaks and dips, then per-hour slope bands", () => {
  assertEquals(wrsTrend(hrs([0, 15, 36, 67, 13, 0])), "Destabilizing until +4h, then stabilizing");
  assertEquals(wrsTrend(hrs([60, 40, 20, 40, 60, 60])), "Stabilizing until +3h, then destabilizing");
  assertEquals(wrsTrend(hrs([10, 12, 14, 16, 18, 20])), "Staying the same"); // 2.0/h
  assertEquals(wrsTrend(hrs([10, 13, 16, 19, 22, 25])), "Destabilizing"); // 3/h
  assertEquals(wrsTrend(hrs([10, 14, 18, 22, 26, 30])), "Destabilizing"); // 4.0/h
  assertEquals(wrsTrend(hrs([10, 15, 20, 25, 30, 35])), "Rapidly destabilizing"); // 5/h
  assertEquals(wrsTrend(hrs([25, 22, 19, 16, 13, 10])), "Stabilizing");
  assertEquals(wrsTrend(hrs([35, 30, 25, 20, 15, 10])), "Rapidly stabilizing");
  assertEquals(wrsTrend(hrs([20])), null);
});

Deno.test("unknown locations return null for a friendly follow-up", async () => {
  const fetcher = (async () => Response.json({ results: [] })) as typeof fetch;
  assertEquals(await loadLocationReport("not-a-real-place", fetcher, NOW), null);
});

Deno.test("one stalled request per provider stage is retried before reporting an error", async () => {
  const base = mockFetcher("IL");
  const failed = new Set<string>();
  const attempts = new Map<string, number>();
  const flakyFetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const stage = url.startsWith("https://geocoding-api.open-meteo.com")
      ? "place"
      : url.includes("&current=") ? "current" : "forecast";
    attempts.set(stage, (attempts.get(stage) ?? 0) + 1);
    if (!failed.has(stage)) {
      failed.add(stage);
      throw new DOMException("The operation timed out", "TimeoutError");
    }
    return await base(input, init);
  }) as typeof fetch;

  const report = await loadLocationReport("Haifa", flakyFetcher, NOW, lookup);
  assert(report);
  assertEquals(Object.fromEntries(attempts), { place: 2, current: 2, forecast: 2 });
});
