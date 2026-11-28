import { geocodeResults, geocodingUrl, placeTitle, type GeocodeResult } from "../_shared/geocode.ts";
import {
  currentWeatherUrl,
  forecastSoundingUrl,
  parseCurrentWeather,
  parseForecastSoundings,
  type CurrentWeatherData,
} from "../_shared/weather.ts";
import { wrsFromSounding, wrsRiskWord } from "../_shared/wrs.ts";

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
  alerts: ActiveAlert[] | null;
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

export async function fetchUsAlerts(
  fetcher: Fetcher,
  lat: number,
  lon: number,
  now = new Date(),
): Promise<ActiveAlert[]> {
  const url = `https://api.weather.gov/alerts/active?point=${lat},${lon}`;
  const json = await fetchJson(fetcher, url, {
    headers: {
      Accept: "application/geo+json",
      "User-Agent": "StormCircle/1.0 (https://stormcircle.net)",
    },
  });
  const byId = new Map<string, ActiveAlert>();
  for (const feature of json?.features ?? []) {
    const p = feature?.properties ?? {};
    if (!p.event || (p.expires && new Date(p.expires).getTime() <= now.getTime())) continue;
    const id = String(feature.id ?? p.id ?? `${p.event}:${p.expires ?? ""}`);
    byId.set(id, {
      id,
      event: String(p.event),
      severity: alertSeverity(p.severity),
      expires: typeof p.expires === "string" ? p.expires : null,
    });
  }
  const rank = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1, Unknown: 0 };
  return [...byId.values()].sort((a, b) => rank[b.severity] - rank[a.severity]);
}

/** Resolves a place, then loads current weather and WRS using the site model. */
export async function loadLocationReport(
  location: string,
  fetcher: Fetcher = fetch,
  now = new Date(),
): Promise<LocationReport | null> {
  const geocodeJson = await fetchJson(fetcher, geocodingUrl(location, 1));
  const place = geocodeResults(geocodeJson)[0];
  if (!place) return null;

  const isUs = place.country_code?.toUpperCase() === "US";
  const [weatherJson, forecastJson, alertResult] = await Promise.all([
    fetchJson(fetcher, currentWeatherUrl(place.latitude, place.longitude)),
    fetchJson(fetcher, forecastSoundingUrl(place.latitude, place.longitude)),
    isUs
      ? fetchUsAlerts(fetcher, place.latitude, place.longitude, now)
        .then((alerts) => ({ alerts, failed: false }))
        .catch((error) => {
          console.warn("[discord-bot] NWS alerts failed", String(error));
          return { alerts: [] as ActiveAlert[], failed: true };
        })
      : Promise.resolve({ alerts: [] as ActiveAlert[], failed: false }),
  ]);

  const forecast = parseForecastSoundings(forecastJson, now);
  return {
    place,
    weather: parseCurrentWeather(weatherJson, undefined, now),
    alerts: isUs ? alertResult.alerts : null,
    alertFetchFailed: alertResult.failed,
    outlook: [1, 2, 3].map((offset) => {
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
  if (report.alerts == null) return "No alert feed available for this region";
  if (report.alertFetchFailed) return "Active alerts are temporarily unavailable.";
  if (!report.alerts.length) return "No active NWS alerts for this location.";
  const lines = report.alerts.slice(0, 5).map((alert) => `• **${alert.event}** (${alert.severity})`);
  if (report.alerts.length > 5) lines.push(`• Plus ${report.alerts.length - 5} more active alerts`);
  return lines.join("\n").slice(0, 1024);
}

export function outlookField(outlook: Array<WRSOutlookHour | null>): string {
  return outlook.map((hour, index) => hour
    ? `**+${hour.offset}h:** ${hour.score}/100 (${wrsRiskWord(hour.score)})`
    : `**+${index + 1}h:** unavailable`).join("\n");
}

export function plainLanguageSummary(report: LocationReport): string {
  const temp = report.weather.temperatureC == null
    ? "Current temperature is unavailable"
    : `It is ${Math.round(report.weather.temperatureC)}°C with ${weatherWord(report.weather.weatherCode)}`;
  const top = report.alerts?.length ? mostSevere(report.alerts) : null;
  const alertSentence = top
    ? `A ${top.severity.toLowerCase()} weather alert is active.`
    : report.alerts == null
    ? "No regional alert feed is available."
    : report.alertFetchFailed
    ? "Active alerts are temporarily unavailable."
    : "No weather alerts are active.";
  const valid = report.outlook.filter((hour): hour is WRSOutlookHour => hour !== null);
  let outlookSentence = "The three-hour storm outlook is unavailable.";
  if (valid.length) {
    const first = wrsRiskWord(valid[0].score).toLowerCase();
    const last = wrsRiskWord(valid[valid.length - 1].score).toLowerCase();
    outlookSentence = first === last
      ? `Storm potential stays ${first} over the next three hours.`
      : `Storm potential changes from ${first} to ${last} over the next three hours.`;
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
        { name: "Weather Risk Score · next 3 hours", value: outlookField(report.outlook).slice(0, 1024) },
      ],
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
      }],
    }],
  };
}
