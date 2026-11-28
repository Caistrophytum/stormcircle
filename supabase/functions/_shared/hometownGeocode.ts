export async function geocodeHometown(label: string): Promise<{ lat: number; lon: number } | null> {
  const tokens = label.split(",").map(t => t.trim()).filter(Boolean);
  if (!tokens[0]) return null;
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(tokens[0])}&count=5&language=en&format=json`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) { console.warn("[hometown-geocode] upstream status", res.status); return null; }
  const json = await res.json();
  const results = (json?.results ?? []) as { latitude: number; longitude: number; country_code?: string; admin1?: string }[];
  const country = tokens.at(-1)?.toLowerCase();
  const admin = tokens[1]?.toLowerCase();
  const match = (country?.length === 2 && results.find(r => r.country_code?.toLowerCase() === country)) ||
    (admin && results.find(r => r.admin1?.toLowerCase() === admin)) || results[0];
  return match && Number.isFinite(match.latitude) && Number.isFinite(match.longitude) ? { lat: match.latitude, lon: match.longitude } : null;
}