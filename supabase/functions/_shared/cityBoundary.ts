import { createClient } from "npm:@supabase/supabase-js@2";
import { pointInGeom, type Geom } from "./geo.ts";
import { cityBoundarySeeds } from "./cityBoundarySeeds.ts";

const pending = new Map<string, Promise<Geom | null>>();
let nextRequestAt = 0;

/** City outlines are cached separately from warning regions, so warning pollers never load them. */
export async function resolveCityBoundary(client: ReturnType<typeof createClient>, label: string, point: { lat: number; lon: number }): Promise<Geom | null> {
  const key = label.trim().toLowerCase();
  const existing = pending.get(key);
  if (existing) return existing;
  const task = (async () => {
    const { data, error } = await client.from("city_boundary_cache").select("geometry, updated_at").eq("label", key).maybeSingle();
    if (error) throw new Error(`City boundary cache: ${error.message}`);
    const ttl = data?.geometry ? 90 * 86400_000 : 86400_000;
    if (data && Date.now() - new Date(data.updated_at).getTime() < ttl) return data.geometry as Geom | null;
    const seed = cityBoundarySeeds[key];
    if (seed && pointInGeom(point.lon, point.lat, seed)) {
      const { error: saveError } = await client.from("city_boundary_cache").upsert({ label: key, geometry: seed, updated_at: new Date().toISOString() });
      if (saveError) console.warn("[city-boundary] verified outline cache save failed", saveError.message);
      return seed;
    }
    const tokens = label.split(",").map(t => t.trim()).filter(Boolean);
    const city = tokens[0];
    if (!city || label.length > 256) return null;
    const country = tokens.at(-1) ?? "";
    const params = new URLSearchParams({ city, format: "jsonv2", polygon_geojson: "1", polygon_threshold: "0.0001", limit: "5" });
    if (/^[a-z]{2}$/i.test(country)) params.set("countrycodes", country.toLowerCase());
    // Nominatim's public service permits at most one request per second.
    const slot = Math.max(Date.now(), nextRequestAt);
    nextRequestAt = slot + 1100;
    if (slot > Date.now()) await new Promise(r => setTimeout(r, slot - Date.now()));
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { "User-Agent": "StormCircle/1.0 (weather alerts; https://stormcircle.net)", "Accept": "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) { console.warn("[city-boundary] upstream status", res.status); return (data?.geometry as Geom | null) ?? null; }
      const rows = await res.json() as { geojson?: Geom; addresstype?: string }[];
      const match = rows.find(r => ["city", "town", "village", "municipality"].includes(r.addresstype ?? "") &&
        ["Polygon", "MultiPolygon"].includes(r.geojson?.type ?? "") && pointInGeom(point.lon, point.lat, r.geojson ?? null));
      const geometry = match?.geojson ?? null;
      const { error: saveError } = await client.from("city_boundary_cache").upsert({ label: key, geometry, updated_at: new Date().toISOString() });
      if (saveError) console.warn("[city-boundary] cache save failed", saveError.message);
      return geometry;
    } catch (error) {
      console.warn("[city-boundary] upstream unavailable", error instanceof Error ? error.message : "Unknown error");
      return (data?.geometry as Geom | null) ?? null;
    }
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}