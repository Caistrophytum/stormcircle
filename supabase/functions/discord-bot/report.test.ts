import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ALERT_COLORS,
  alertsField,
  buildDiscordPayload,
  loadLocationReport,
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

Deno.test("US report uses NWS severity and exact shared WRS forecast hours", async () => {
  const nwsCalls = { count: 0 };
  const report = await loadLocationReport("Austin", mockFetcher("US", nwsCalls), NOW);
  assert(report);
  assertEquals(nwsCalls.count, 1);
  assertEquals(report.alerts?.[0].event, "Tornado Warning");
  const expected = parseForecastSoundings(forecastJson(), NOW);
  assertEquals(report.outlook.map((hour) => hour?.score), [1, 2, 3].map((i) => wrsFromSounding(expected[i].sounding)));

  const payload = buildDiscordPayload(report);
  assertEquals(payload.embeds[0].title, "Austin, United States");
  assertEquals(payload.embeds[0].color, ALERT_COLORS.Extreme);
  assertEquals(payload.embeds[0].footer.text, "StormCircle.net");
  assert(plainLanguageSummary(report).length <= 260);
  assert(!plainLanguageSummary(report).includes("WRS"));
  assert(stormCircleLocationUrl(report.place).includes("lat=32.5"));
});

Deno.test("non-US report uses the requested no-feed wording and skips NWS", async () => {
  const nwsCalls = { count: 0 };
  const report = await loadLocationReport("Haifa", mockFetcher("IL", nwsCalls), NOW);
  assert(report);
  assertEquals(nwsCalls.count, 0);
  assertEquals(report.alerts, null);
  assertEquals(alertsField(report), "No alert feed available for this region");
  assertEquals(buildDiscordPayload(report).embeds[0].color, 0x57f287);
});

Deno.test("unknown locations return null for a friendly follow-up", async () => {
  const fetcher = (async () => Response.json({ results: [] })) as typeof fetch;
  assertEquals(await loadLocationReport("not-a-real-place", fetcher, NOW), null);
});
