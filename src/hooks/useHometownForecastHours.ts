/**
 * useHometownForecastHours - hourly forecast (index 0 = current hour .. +24h)
 * shaped like HometownWeather, for the conditions card's 24h slider.
 * Lazy: fetches nothing until `enabled` (first slider touch), then uses the
 * shared 10-minute Open-Meteo cache.
 */
import { useEffect, useState } from "react";
import { fetchJsonCached } from "@/lib/apiCache";
import type { HometownWeather, LatLon } from "./useHometownWeather";

export interface ForecastConditionsHour {
  time: string;
  weather: HometownWeather;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function useHometownForecastHours(location: LatLon | null, enabled: boolean) {
  const [state, setState] = useState<{ key: string | null; hours: ForecastConditionsHour[]; loading: boolean }>({
    key: null, hours: [], loading: false,
  });
  const key = location ? `${location.lat},${location.lon}` : null;

  useEffect(() => {
    if (!enabled || !location || !key) return;
    let cancelled = false;
    const { lat, lon } = location;
    const wxUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&hourly=temperature_2m,dewpoint_2m,apparent_temperature,wind_speed_10m,uv_index,cloud_cover,pressure_msl` +
      `&past_days=1&forecast_days=2&timezone=UTC`;
    const aqUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
      `&hourly=us_aqi&forecast_days=2&timezone=UTC`;
    setState((s) => ({ ...s, key, loading: s.key !== key || !s.hours.length }));
    (async () => {
      try {
        const [wx, aq] = await Promise.all([
          fetchJsonCached<any>(wxUrl, 10 * 60_000),
          fetchJsonCached<any>(aqUrl, 10 * 60_000).catch(() => null),
        ]);
        if (cancelled) return;
        const h = wx?.hourly ?? {};
        const times: string[] = h.time ?? [];
        const now = Date.now();
        let start = times.findIndex((t) => Date.parse(t + "Z") + 3_600_000 > now);
        if (start < 0) start = 0;
        const aTimes: string[] = aq?.hourly?.time ?? [];
        const hours: ForecastConditionsHour[] = [];
        for (let i = 0; i <= 24 && start + i < times.length; i++) {
          const j = start + i;
          const p = num(h.pressure_msl?.[j]);
          const p3 = j >= 3 ? num(h.pressure_msl?.[j - 3]) : null;
          const ai = aTimes.indexOf(times[j]);
          hours.push({
            time: times[j],
            weather: {
              temperatureC: num(h.temperature_2m?.[j]),
              dewpointC: num(h.dewpoint_2m?.[j]),
              apparentTemperatureC: num(h.apparent_temperature?.[j]),
              windSpeedKmh: num(h.wind_speed_10m?.[j]),
              uvIndex: num(h.uv_index?.[j]),
              cloudCoverPct: num(h.cloud_cover?.[j]),
              pressureHpa: p,
              pressureTrend3hHpa: p != null && p3 != null ? Math.round((p - p3) * 10) / 10 : null,
              aqiUs: ai >= 0 ? num(aq?.hourly?.us_aqi?.[ai]) : null,
              loading: false,
              error: false,
            },
          });
        }
        setState({ key, hours, loading: false });
      } catch (err) {
        console.error("[useHometownForecastHours] fetch failed", err);
        if (!cancelled) setState({ key, hours: [], loading: false });
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, key]);

  return state.key === key ? state : { key, hours: [], loading: enabled };
}
