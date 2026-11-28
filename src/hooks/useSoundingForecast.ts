import { useEffect, useState } from "react";
import { fetchJsonCached } from "@/lib/apiCache";
import type { LatLon, SoundingData } from "@/hooks/useSoundingData";
import { forecastSoundingUrl, parseForecastSoundings } from "../../supabase/functions/_shared/weather";

export interface ForecastHour {
  /** ISO UTC hour, e.g. "2026-11-06T18:00". */
  time: string;
  sounding: SoundingData;
}

/**
 * Next 24 hourly soundings for the WRS forecast slider. Lazy: fetches only
 * while `enabled` (first slider touch), shares a 30-minute cache.
 * Index 0 is the current hour, index 24 is +24h.
 */
export function useSoundingForecast(location: LatLon | null, enabled: boolean) {
  const [state, setState] = useState<{ key: string; hours: ForecastHour[]; loading: boolean }>({
    key: "",
    hours: [],
    loading: false,
  });
  const key = location ? `${location.lat},${location.lon}` : "";

  useEffect(() => {
    if (!enabled || !location) return;
    let cancelled = false;
    setState((s) => (s.key === key && s.hours.length ? s : { key, hours: [], loading: true }));
    const url = forecastSoundingUrl(location.lat, location.lon);
    fetchJsonCached<any>(url, 30 * 60_000)
      .then((json) => {
        if (cancelled) return;
        const hours: ForecastHour[] = parseForecastSoundings(json).map((hour) => ({
          time: hour.time,
          sounding: { ...hour.sounding, loading: false, error: false },
        }));
        setState({ key, hours, loading: false });
      })
      .catch(() => {
        if (!cancelled) setState({ key, hours: [], loading: false });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  const fresh = state.key === key;
  return { hours: fresh ? state.hours : [], loading: fresh && state.loading };
}
