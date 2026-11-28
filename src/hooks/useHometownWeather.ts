import { useEffect, useRef, useState } from "react";
import { fetchJsonCached } from "@/lib/apiCache";
import { useRefreshTick } from "./useRefreshTick";
import {
  airQualityUrl,
  currentWeatherUrl,
  parseCurrentWeather,
} from "../../supabase/functions/_shared/weather";

export interface HometownWeather {
  temperatureC: number | null;
  dewpointC: number | null;
  apparentTemperatureC: number | null;
  windSpeedKmh: number | null;
  uvIndex: number | null;
  /** Current total cloud cover (%), null when unavailable. */
  cloudCoverPct: number | null;
  /** Mean sea level pressure (hPa / mb). */
  pressureHpa: number | null;
  /** Change in MSLP over the past 3 hours (hPa), null when unavailable. */
  pressureTrend3hHpa: number | null;
  /** Current US AQI at the hometown, null when unavailable. */
  aqiUs: number | null;
  loading: boolean;
  error: boolean;
}

const EMPTY: HometownWeather = {
  temperatureC: null,
  dewpointC: null,
  apparentTemperatureC: null,
  windSpeedKmh: null,
  uvIndex: null,
  cloudCoverPct: null,
  pressureHpa: null,
  pressureTrend3hHpa: null,
  aqiUs: null,
  loading: false,
  error: false,
};

export interface LatLon {
  lat: number;
  lon: number;
}

/**
 * Open-Meteo current conditions for the hometown banner.
 * Returns temp, dew point, real feel (apparent temp), wind, and UV index.
 * Refreshes every 60s.
 */
export function useHometownWeather(location: LatLon | null): HometownWeather {
  const [data, setData] = useState<HometownWeather>(EMPTY);
  const isFetchingRef = useRef(false);
  // Location the currently-held values belong to; a change invalidates them.
  const lastKeyRef = useRef<string | null>(null);
  const tick = useRefreshTick();

  useEffect(() => {
    if (!location) {
      setData(EMPTY);
      lastKeyRef.current = null;
      return;
    }

    let cancelled = false;
    const { lat, lon } = location;

    const url = currentWeatherUrl(lat, lon);

    const fetchNow = async (showLoading: boolean) => {
      // A location change (showLoading) always wins over the in-flight guard:
      // the superseded request is already `cancelled` and will not write state.
      if (isFetchingRef.current && !showLoading) return;
      isFetchingRef.current = true;
      if (showLoading) {
        setData((prev) => ({ ...prev, loading: true, error: false }));
      }
      try {
        // Shared 4-minute cache, deduped against the other Open-Meteo hooks.
        // AQI comes from a separate endpoint and must not fail the block.
        const aqiUrl = airQualityUrl(lat, lon);
        const [json, aqiJson] = await Promise.all([
          fetchJsonCached<any>(url, 4 * 60_000),
          fetchJsonCached<any>(aqiUrl, 4 * 60_000).catch(() => null),
        ]);
        const parsed = parseCurrentWeather(json, aqiJson);
        if (cancelled) return;
        setData({
          temperatureC: parsed.temperatureC,
          dewpointC: parsed.dewpointC,
          apparentTemperatureC: parsed.apparentTemperatureC,
          windSpeedKmh: parsed.windSpeedKmh,
          uvIndex: parsed.uvIndex,
          cloudCoverPct: parsed.cloudCoverPct,
          pressureHpa: parsed.pressureHpa,
          pressureTrend3hHpa: parsed.pressureTrend3hHpa,
          aqiUs: parsed.aqiUs,
          loading: false,
          error: false,
        });
      } catch (err) {
        console.error("[useHometownWeather] fetch failed", err);
        if (cancelled) return;
        setData((prev) => ({ ...prev, loading: false, error: true }));
      } finally {
        // A superseded request must not clear the flag for the newer one.
        if (!cancelled) isFetchingRef.current = false;
      }
    };

    // New location ⇒ discard the previous city's values and show loading.
    const key = `${lat},${lon}`;
    const isNewLocation = lastKeyRef.current !== key;
    if (isNewLocation) {
      lastKeyRef.current = key;
      setData({ ...EMPTY, loading: true });
    }
    fetchNow(isNewLocation);
    return () => {
      cancelled = true;
      isFetchingRef.current = false;
    };
  }, [location?.lat, location?.lon, tick]);

  return data;
}

/** 3-hour barometric tendency wording. */
export function pressureTrendDescriptor(deltaHpa: number | null): string | null {
  if (deltaHpa == null) return null;
  if (deltaHpa >= 5) return "Climbing Sharply";
  if (deltaHpa >= 2) return "Climbing";
  if (deltaHpa <= -5) return "Falling Sharply";
  if (deltaHpa <= -2) return "Falling";
  return "Stable";
}
