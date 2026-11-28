import {
  currentHourIndex,
  HOURLY_UPPER,
  hourlySurface,
  parseSounding,
  SURFACE_VARS,
  type HourlyRecord,
  type ParsedSounding,
} from "./soundingParse.ts";

const FORECAST_API = "https://api.open-meteo.com/v1/forecast";
const AIR_QUALITY_API = "https://air-quality-api.open-meteo.com/v1/air-quality";

export interface CurrentWeatherData {
  temperatureC: number | null;
  dewpointC: number | null;
  apparentTemperatureC: number | null;
  humidity: number | null;
  windSpeedKmh: number | null;
  uvIndex: number | null;
  cloudCoverPct: number | null;
  pressureHpa: number | null;
  pressureTrend3hHpa: number | null;
  weatherCode: number | null;
  aqiUs: number | null;
}

export interface ForecastSounding {
  time: string;
  sounding: ParsedSounding;
}

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function currentWeatherUrl(lat: number, lon: number): string {
  return `${FORECAST_API}?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,dewpoint_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,pressure_msl,cloud_cover,weather_code" +
    "&hourly=uv_index,pressure_msl&past_days=1&timezone=UTC";
}

export function airQualityUrl(lat: number, lon: number): string {
  return `${AIR_QUALITY_API}?latitude=${lat}&longitude=${lon}&current=us_aqi&timezone=UTC`;
}

export function liveSoundingUrl(lat: number, lon: number): string {
  return `${FORECAST_API}?latitude=${lat}&longitude=${lon}` +
    `&current=${SURFACE_VARS}&hourly=${HOURLY_UPPER}` +
    "&wind_speed_unit=ms&forecast_days=1&timezone=UTC";
}

export function forecastSoundingUrl(lat: number, lon: number): string {
  return `${FORECAST_API}?latitude=${lat}&longitude=${lon}` +
    `&hourly=${SURFACE_VARS},${HOURLY_UPPER}` +
    "&wind_speed_unit=ms&past_hours=1&forecast_hours=26&timezone=UTC";
}

export function parseCurrentWeather(
  json: any,
  aqiJson?: any,
  now = new Date(),
): CurrentWeatherData {
  const c = json?.current ?? {};
  const hourly = json?.hourly ?? {};
  const times: string[] = hourly.time ?? [];
  const hourIso = `${now.toISOString().slice(0, 13)}:00`;
  const hourIdx = times.indexOf(hourIso);
  const uvValues = hourly.uv_index ?? [];
  const uvIndex = times.length > 0
    ? uvValues[Math.max(0, hourIdx)] ?? uvValues[0] ?? null
    : null;
  const mslpValues: Array<number | null> = hourly.pressure_msl ?? [];
  const pressureHpa = num(c.pressure_msl) ??
    (hourIdx >= 0 ? num(mslpValues[hourIdx]) : null);
  const past = hourIdx >= 3 ? num(mslpValues[hourIdx - 3]) : null;

  return {
    temperatureC: num(c.temperature_2m),
    dewpointC: num(c.dewpoint_2m),
    apparentTemperatureC: num(c.apparent_temperature),
    humidity: num(c.relative_humidity_2m),
    windSpeedKmh: num(c.wind_speed_10m),
    uvIndex: num(uvIndex),
    cloudCoverPct: num(c.cloud_cover),
    pressureHpa,
    pressureTrend3hHpa: pressureHpa != null && past != null ? pressureHpa - past : null,
    weatherCode: num(c.weather_code),
    aqiUs: num(aqiJson?.current?.us_aqi),
  };
}

export function parseLiveSounding(json: any, now = new Date()): ParsedSounding {
  const times: string[] = json?.hourly?.time ?? [];
  return parseSounding(
    json?.current ?? {},
    json?.hourly as HourlyRecord | undefined,
    currentHourIndex(times, now),
  );
}

export function parseForecastSoundings(json: any, now = new Date()): ForecastSounding[] {
  const hourly = json?.hourly as HourlyRecord | undefined;
  const times = (hourly?.time ?? []) as string[];
  const start = currentHourIndex(times, now);
  const hours: ForecastSounding[] = [];
  for (let i = start; i < times.length && hours.length < 25; i++) {
    hours.push({
      time: times[i],
      sounding: parseSounding(hourlySurface(hourly, i), hourly, i),
    });
  }
  return hours;
}

/** Server-side live sounding fetch with a deadline covering headers and body. */
export async function fetchSounding(lat: number, lon: number): Promise<ParsedSounding | null> {
  try {
    const response = await fetch(liveSoundingUrl(lat, lon), { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    return parseLiveSounding(await response.json());
  } catch {
    return null;
  }
}
