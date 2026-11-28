export interface GeocodeResult {
  id?: number;
  name: string;
  admin1?: string;
  country?: string;
  country_code?: string;
  latitude: number;
  longitude: number;
  [key: string]: unknown;
}

export function geocodingUrl(name: string, count = 5): string {
  return "https://geocoding-api.open-meteo.com/v1/search" +
    `?name=${encodeURIComponent(name.trim())}&count=${count}&language=en&format=json`;
}

export function geocodeResults(json: unknown): GeocodeResult[] {
  if (!json || typeof json !== "object") return [];
  const results = (json as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  return results.filter((result): result is GeocodeResult => {
    if (!result || typeof result !== "object") return false;
    const r = result as Record<string, unknown>;
    return typeof r.name === "string" &&
      typeof r.latitude === "number" && Number.isFinite(r.latitude) &&
      typeof r.longitude === "number" && Number.isFinite(r.longitude);
  });
}

export function placeTitle(place: GeocodeResult): string {
  return `${place.name}, ${place.country || place.country_code || "Unknown country"}`;
}
