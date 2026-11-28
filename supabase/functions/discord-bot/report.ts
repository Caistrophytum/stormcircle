import { geocodeResults, geocodingUrl, placeTitle, type GeocodeResult } from "../_shared/geocode.ts";
import {
  currentWeatherUrl,
  forecastSoundingUrl,
  parseCurrentWeather,
  parseForecastSoundings,
  type CurrentWeatherData,
} from "../_shared/weather.ts";
import { wrsFromSounding, wrsRiskWord } from "../_shared/wrs.ts";
import { pointInGeom, type Geom } from "../_shared/geo.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

export const OUTLOOK_HOURS = [1, 2, 3, 4, 5, 6];

export interface ActiveAlert {
  id: string;
  event: string;
  severity: "Extreme" | "Severe" | "Moderate" | "Minor" | "Unknown";
  expires: string | null;
}

export interface WRSOutlookHour {
  offset: number;
  time: string;
  score: number;
}

export interface LocationReport {
  place: GeocodeResult;
  weather: CurrentWeatherData;
  alerts: ActiveAlert[];
  alertFetchFailed: boolean;
  outlook: Array<WRSOutlookHour | null>;
}

type Fetcher = typeof fetch;

async function fetchJson(fetcher: Fetcher, url: string, init: RequestInit = {}): Promise<any> {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Weather provider returned HTTP ${response.status}`);
  return await response.json();
}

function alertSeverity(value: unknown): ActiveAlert["severity"] {
  return value === "Extreme" || value === "Severe" || value === "Moderate" || value === "Minor"
    ? value
    : "Unknown";
}

export type AlertLookup = (lat: number, lon: number, now: Date) => Promise<ActiveAlert[]>;

const SEVERITY_RANK = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1, Unknown: 0 };

/** Keeps only unexpired alerts whose polygon covers the point, most severe first. */
export function matchAlerts(
  rows: Array<{ alert_id: string; event: string | null; severity: string | null; expires_at: string | null; geometry: unknown }>,
  lat: number,
  lon: number,
  now: Date,
): ActiveAlert[] {
  const byId = new Map<string, ActiveAlert>();
  for (const row of rows) {
    if (!row.event) continue;
    if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) continue;
    if (!pointInGeom(lon, lat, row.geometry as Geom)) continue;
    byId.set(row.alert_id, {
      id: row.alert_id,
      event: row.event,
      severity: alertSeverity(row.severity),
      expires: row.expires_at,
    });
  }
  return [...byId.values()].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
}

/** Reads the same warning store the website uses (NWS, MeteoAlarm and Israel). */
export const siteAlertLookup: AlertLookup = async (lat, lon, now) => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Alert store unavailable");
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await db
    .from("active_alerts")
    .select("alert_id, event, severity, expires_at, geometry")
    .lte("bbox_min_lon", lon).gte("bbox_max_lon", lon)
    .lte("bbox_min_lat", lat).gte("bbox_max_lat", lat)
    .or(`expires_at.is.null,expires_at.gte.${now.toISOString()}`)
    .limit(200);
  if (error) throw new Error(error.message);
  return matchAlerts(data ?? [], lat, lon, now);
};

/** Resolves a place, then loads current weather and WRS using the site model. */
export async function loadLocationReport(
  location: string,
  fetcher: Fetcher = fetch,
  now = new Date(),
  alertLookup: AlertLookup = siteAlertLookup,
): Promise<LocationReport | null> {
  const geocodeJson = await fetchJson(fetcher, geocodingUrl(location, 1));
  const place = geocodeResults(geocodeJson)[0];
  if (!place) return null;

  const [weatherJson, forecastJson, alertResult] = await Promise.all([
    fetchJson(fetcher, currentWeatherUrl(place.latitude, place.longitude)),
    fetchJson(fetcher, forecastSoundingUrl(place.latitude, place.longitude)),
    alertLookup(place.latitude, place.longitude, now)
      .then((alerts) => ({ alerts, failed: false }))
      .catch((error) => {
        console.warn("[discord-bot] alert lookup failed", String(error));
        return { alerts: [] as ActiveAlert[], failed: true };
      }),
  ]);

  const forecast = parseForecastSoundings(forecastJson, now);
  return {
    place,
    weather: parseCurrentWeather(weatherJson, undefined, now),
    alerts: alertResult.alerts,
    alertFetchFailed: alertResult.failed,
    outlook: OUTLOOK_HOURS.map((offset) => {
      const hour = forecast[offset];
      return hour
        ? { offset, time: hour.time, score: wrsFromSounding(hour.sounding) }
        : null;
    }),
  };
}

const WEATHER_WORDS: Record<number, string> = {
  0: "clear sky", 1: "mostly clear sky", 2: "partly cloudy sky", 3: "overcast sky",
  45: "fog", 48: "icy fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
  56: "freezing drizzle", 57: "freezing drizzle", 61: "light rain", 63: "rain",
  65: "heavy rain", 66: "freezing rain", 67: "heavy freezing rain", 71: "light snow",
  73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers",
  81: "showers", 82: "heavy showers", 85: "snow showers", 86: "heavy snow showers",
  95: "thunderstorms", 96: "thunderstorms with hail", 99: "thunderstorms with hail",
};

export function weatherWord(code: number | null): string {
  return code == null ? "current conditions" : WEATHER_WORDS[code] ?? "cloudy or changing conditions";
}

export const ALERT_COLORS = {
  Extreme: 0xed4245,
  Severe: 0xf97316,
  Moderate: 0xfee75c,
  Minor: 0x3498db,
  Unknown: 0x95a5a6,
} as const;

function mostSevere(alerts: ActiveAlert[]): ActiveAlert | null {
  return alerts[0] ?? null;
}

function number(value: number | null, digits = 0): string {
  return value == null ? "unavailable" : value.toFixed(digits);
}

export function currentConditionsField(weather: CurrentWeatherData): string {
  const c = number(weather.temperatureC, 1);
  const f = weather.temperatureC == null ? "unavailable" : (weather.temperatureC * 9 / 5 + 32).toFixed(1);
  const feelsC = number(weather.apparentTemperatureC, 1);
  const wind = number(weather.windSpeedKmh);
  const humidity = number(weather.humidity);
  const clouds = number(weather.cloudCoverPct);
  return [
    `**${weatherWord(weather.weatherCode)}**`,
    `Temperature: ${c}°C / ${f}°F`,
    `Feels like: ${feelsC}°C`,
    `Wind: ${wind} km/h · Humidity: ${humidity}%`,
    `Cloud cover: ${clouds}%`,
  ].join("\n");
}

export function alertsField(report: LocationReport): string {
  if (report.alertFetchFailed) return "Active alerts are temporarily unavailable.";
  if (!report.alerts.length) return "No active warnings for this location.";
  const lines = report.alerts.slice(0, 5).map((alert) => `• **${alert.event}** (${alert.severity})`);
  if (report.alerts.length > 5) lines.push(`• Plus ${report.alerts.length - 5} more active alerts`);
  return lines.join("\n").slice(0, 1024);
}

export type WRSTrend =
  | "Rapidly stabilizing"
  | "Stabilizing"
  | "Staying the same"
  | "Destabilizing"
  | "Rapidly destabilizing";

/** Trend from the six-hour average compared with the first hour, so one late spike cannot dominate. */
export function wrsTrend(outlook: Array<WRSOutlookHour | null>): WRSTrend | null {
  const valid = outlook.filter((hour): hour is WRSOutlookHour => hour !== null);
  if (valid.length < 2) return null;
  const average = valid.reduce((sum, hour) => sum + hour.score, 0) / valid.length;
  const delta = average - valid[0].score;
  if (delta <= -15) return "Rapidly stabilizing";
  if (delta <= -5) return "Stabilizing";
  if (delta < 5) return "Staying the same";
  if (delta < 15) return "Destabilizing";
  return "Rapidly destabilizing";
}

export function outlookField(outlook: Array<WRSOutlookHour | null>): string {
  const lines = outlook.map((hour, index) => hour
    ? `**+${hour.offset}h:** ${hour.score}/100 (${wrsRiskWord(hour.score)})`
    : `**+${OUTLOOK_HOURS[index] ?? index + 1}h:** unavailable`);
  const trend = wrsTrend(outlook);
  if (trend) lines.push(`**Trend:** ${trend}`);
  return lines.join("\n");
}

export function plainLanguageSummary(report: LocationReport): string {
  const temp = report.weather.temperatureC == null
    ? "Current temperature is unavailable"
    : `It is ${Math.round(report.weather.temperatureC)}°C with ${weatherWord(report.weather.weatherCode)}`;
  const top = report.alerts?.length ? mostSevere(report.alerts) : null;
  const alertSentence = top
    ? `${top.event} is in effect.`
    : report.alertFetchFailed
    ? "Warnings are temporarily unavailable."
    : "No weather warnings are active.";
  const valid = report.outlook.filter((hour): hour is WRSOutlookHour => hour !== null);
  let outlookSentence = "The six-hour Weather Risk Score is unavailable.";
  if (valid.length) {
    const first = wrsRiskWord(valid[0].score).toLowerCase();
    const last = wrsRiskWord(valid[valid.length - 1].score).toLowerCase();
    outlookSentence = first === last
      ? `Weather Risk Score stays ${first} over the next six hours.`
      : `Weather Risk Score goes from ${first} to ${last} over the next six hours.`;
  }
  const summary = `${temp}. ${alertSentence} ${outlookSentence}`;
  return summary.length <= 260 ? summary : `${summary.slice(0, 257).trimEnd()}...`;
}

export function stormCircleLocationUrl(place: GeocodeResult): string {
  const url = new URL("https://stormcircle.net/");
  url.searchParams.set("city", placeTitle(place));
  url.searchParams.set("lat", String(place.latitude));
  url.searchParams.set("lon", String(place.longitude));
  if (place.country_code) url.searchParams.set("country", place.country_code.toUpperCase());
  return url.toString();
}

export function buildDiscordPayload(report: LocationReport) {
  const top = report.alerts?.length ? mostSevere(report.alerts) : null;
  return {
    embeds: [{
      title: placeTitle(report.place).slice(0, 256),
      description: plainLanguageSummary(report),
      color: top ? ALERT_COLORS[top.severity] : 0x57f287,
      fields: [
        { name: "Current conditions", value: currentConditionsField(report.weather).slice(0, 1024) },
        { name: "Active warnings", value: alertsField(report) },
        { name: "Weather Risk Score (WRS) · next 6 hours", value: outlookField(report.outlook).slice(0, 1024) },
      ],
      url: "https://stormcircle.net/",
      footer: { text: "StormCircle.net" },
      timestamp: new Date().toISOString(),
    }],
    components: [{
      type: 1,
      components: [{
        type: 2,
        style: 5,
        label: "Open this location in StormCircle",
        url: stormCircleLocationUrl(report.place),
      }, {
        type: 2,
        style: 5,
        label: "Visit StormCircle.net",
        url: "https://stormcircle.net/",
      }],
    }],
  };
}
