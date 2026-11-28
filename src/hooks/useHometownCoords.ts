/**
 * useHometownCoords - resolves the lat/lon of the signed-in user's saved
 * hometown (profile.location). The geocode result is cached in localStorage so
 * the lookup runs at most once per label per browser.
 */
import { useEffect, useState } from "react";
import { geocodeLabel } from "@/lib/openMeteo";
import { useAuth } from "@/hooks/useAuth";
import { useRefreshTick } from "@/hooks/useRefreshTick";
import { weatherPoint } from "../../supabase/functions/_shared/savedLocation";

const CACHE_KEY = "home-coords-v1";

export interface HomeCoords {
  lat: number;
  lon: number;
  countryCode?: string;
}

function readCache(): Record<string, HomeCoords> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, value]) =>
      value && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90 &&
      Number.isFinite(value.lon) && Math.abs(value.lon) <= 180,
    ));
  } catch {
    return {};
  }
}

/** Retain only the current legacy hometown; saved profiles need no browser coordinate cache. */
export function pruneHometownCache(legacyLabel: string | null): void {
  try {
    const value = legacyLabel ? readCache()[legacyLabel] : null;
    if (legacyLabel && value) localStorage.setItem(CACHE_KEY, JSON.stringify({ [legacyLabel]: value }));
    else localStorage.removeItem(CACHE_KEY);
  } catch { /* storage may be unavailable */ }
}

export function useHometownCoords(): HomeCoords | null {
  const { profile } = useAuth();
  const label = profile?.location ?? null;
  const saved = weatherPoint(profile);
  const tick = useRefreshTick();
  const [coords, setCoords] = useState<HomeCoords | null>(() =>
    label ? (readCache()[label] ?? null) : null,
  );

  useEffect(() => {
    pruneHometownCache(saved ? null : label);
    if (saved) {
      setCoords(null);
      return;
    }
    if (!label) {
      setCoords(null);
      return;
    }
    const cached = readCache()[label];
    if (cached) {
      setCoords(cached);
      return;
    }
    setCoords(null);
    let cancelled = false;
    void (async () => {
      const res = await geocodeLabel(label);
      if (cancelled || !res) return;
      const value: HomeCoords = {
        lat: res.lat,
        lon: res.lon,
        countryCode: res.countryCode,
      };
      setCoords(value);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ [label]: value }));
      } catch {
        /* quota - ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [label, tick, saved?.lat, saved?.lon]);

  return label && saved ? { ...saved, countryCode: profile?.location_country_code ?? undefined } : coords;
}
