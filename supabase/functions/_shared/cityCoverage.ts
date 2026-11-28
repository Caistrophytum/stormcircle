import { pointInGeom, type Geom } from "./geo.ts";

type MultiPolygon = [number, number][][][];
interface Clipper {
  intersection(a: MultiPolygon, b: MultiPolygon): MultiPolygon;
  difference(a: MultiPolygon, b: MultiPolygon): MultiPolygon;
}
export type Coverage = "none" | "partial" | "full" | "point";
export function bounds(geom: Geom) {
  const polys = geom.type === "Polygon" ? [geom.coordinates as number[][][]] : geom.coordinates as number[][][][];
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const poly of polys) for (const ring of poly) for (const [lon, lat] of ring) {
    minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
  }
  return { minLon, maxLon, minLat, maxLat };
}
const polygons = (g: Geom): MultiPolygon =>
  (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as MultiPolygon;

/** Exact area overlap, not a radius or bounding-box approximation. Touching edges alone do not count. */
export function cityCoverage(city: Geom | null, warning: Geom | null, point: { lon: number; lat: number }, clip: Clipper): Coverage {
  if (!warning) return "none";
  if (!city) return pointInGeom(point.lon, point.lat, warning) ? "point" : "none";
  const a = bounds(city), b = bounds(warning);
  if (a.maxLon <= b.minLon || b.maxLon <= a.minLon || a.maxLat <= b.minLat || b.maxLat <= a.minLat) return "none";
  try {
    if (!clip.intersection(polygons(city), polygons(warning)).length) return "none";
    return clip.difference(polygons(city), polygons(warning)).length ? "partial" : "full";
  } catch {
    // A malformed outline cannot justify a claim of full-city coverage.
    return pointInGeom(point.lon, point.lat, warning) ? "point" : "none";
  }
}

export function partialWarningBody(event: string, city: string): string {
  const kind = event.replace(/\s+warning$/i, "").trim() || "weather";
  return `A new ${kind} warning has been issued in your area, and covers ${city} partially. Click for more information.`;
}