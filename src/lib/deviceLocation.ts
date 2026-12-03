/**
 * deviceLocation - resolve the device's GPS position into a city label that
 * Open-Meteo can geocode back to coordinates.
 *
 * Shared by the mobile "Locate Me" button and the chat composer's
 * "My location" place option.
 */
import { searchGeocode } from "@/lib/openMeteo";

interface AdminEntry {
  name?: string;
  adminLevel?: number;
}

interface ReverseGeocodeResult {
  city?: string;
  locality?: string;
  localityInfo?: { administrative?: AdminEntry[] };
}

/** Match LocationPicker's formatCity so downstream label parsing is consistent. */
export function formatCity(name: string, admin1?: string, countryCode?: string): string {
  const cc = (countryCode ?? "").toUpperCase();
  if (cc && cc !== "US") return [name, admin1, cc].filter(Boolean).join(", ");
  return admin1 ? `${name}, ${admin1}` : name;
}

/** Great-circle distance (km) - guards against same-named cities elsewhere. */
export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Walk candidate names (city → locality → admin hierarchy) for a resolvable one. */
async function pickResolvableCity(
  data: ReverseGeocodeResult,
  lat: number,
  lon: number,
): Promise<{ label: string; cityLat: number; cityLon: number; countryCode?: string } | null> {
  const admins = (data.localityInfo?.administrative ?? [])
    .filter((a): a is AdminEntry & { name: string } => !!a.name)
    .sort((a, b) => (b.adminLevel ?? 0) - (a.adminLevel ?? 0))
    .map((a) => a.name);

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const c of [data.city, data.locality, ...admins]) {
    if (!c) continue;
    const key = c.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(c);
  }

  for (const name of candidates) {
    try {
      const results = await searchGeocode(name, 5);
      if (!results.length) continue;
      const nearest = results
        .map((r) => ({ r, d: haversineKm(lat, lon, r.latitude, r.longitude) }))
        .sort((a, b) => a.d - b.d)[0];
      if (nearest.d > 150) continue;
      return {
        label: formatCity(nearest.r.name, nearest.r.admin1, nearest.r.country_code),
        cityLat: nearest.r.latitude,
        cityLon: nearest.r.longitude,
        countryCode: nearest.r.country_code,
      };
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

/** Reverse geocode via OpenStreetMap Nominatim, falling back to BigDataCloud. */
async function reverseGeocode(lat: number, lon: number): Promise<ReverseGeocodeResult> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=en`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (res.ok) {
      const j = (await res.json()) as { name?: string; address?: Record<string, string> };
      const a = j.address ?? {};
      const admins = [a.county, a.state_district, a.state]
        .map((name, i) => ({ name, adminLevel: 6 - i }));
      return {
        city: a.city ?? a.town ?? a.village ?? a.municipality ?? j.name,
        locality: a.suburb ?? a.hamlet,
        localityInfo: { administrative: admins },
      };
    }
  } catch { /* fall through */ }
  const res = await fetch(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) throw new Error("Could not look up your city. Please try again.");
  return (await res.json()) as ReverseGeocodeResult;
}

/** Browser geolocation -> reverse geocode -> validated city label plus coords. */
export async function resolveDeviceCityDetailed(): Promise<{
  label: string;
  lat: number;
  lon: number;
  cityLat: number;
  cityLon: number;
  countryCode?: string;
}> {
  if (!("geolocation" in navigator)) throw new Error("Geolocation is not available on this device.");

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 60_000,
    });
  }).catch((err: GeolocationPositionError) => {
    throw new Error(
      err.code === err.PERMISSION_DENIED
        ? "Location permission denied."
        : "Unable to retrieve your location.",
    );
  });

  const { latitude, longitude } = pos.coords;
  const data = await reverseGeocode(latitude, longitude);
  const city = await pickResolvableCity(data, latitude, longitude);
  if (!city) throw new Error("Could not identify a nearby known city.");
  return { ...city, lat: latitude, lon: longitude };
}

/** Label-only variant kept for callers that do not need coordinates. */
export async function resolveDeviceCity(): Promise<string> {
  return (await resolveDeviceCityDetailed()).label;
}

