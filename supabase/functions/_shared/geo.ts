// Shared point-in-polygon helpers for notification / outlook functions.
// Coordinates are [lon, lat]; handles GeoJSON Polygon and MultiPolygon.

export interface Geom {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
}

export function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const hit =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function pointInGeom(lon: number, lat: number, geom: Geom | null): boolean {
  if (!geom || !geom.coordinates) return false;
  const polys =
    geom.type === "Polygon"
      ? [geom.coordinates as number[][][]]
      : (geom.coordinates as number[][][][]);
  for (const rings of polys) {
    if (!rings.length || !pointInRing(lon, lat, rings[0])) continue;
    let inHole = false;
    for (let i = 1; i < rings.length; i++) {
      if (pointInRing(lon, lat, rings[i])) { inHole = true; break; }
    }
    if (!inHole) return true;
  }
  return false;
}

/** Marine warnings apply to coastal places within this distance of their outline. */
export const COASTAL_WARNING_DISTANCE_KM = 25;

const COASTAL_EVENT =
  /\b(marine|small craft|gale|hurricane force wind|high surf|coastal|lakeshore|beach hazards?|rip currents?|tsunami|storm surge|heavy freezing spray|lake wind)\b/i;
const TROPICAL_EVENT = /^(hurricane|typhoon|tropical storm) (warning|watch|advisory|statement)$/i;
const MARINE_STORM_EVENT = /^storm (warning|watch|advisory|statement)$/i;

/** Only explicitly marine/coastal products receive the coastal proximity buffer. */
export function isCoastalWarningEvent(event: string | null | undefined): boolean {
  const value = event?.trim() ?? "";
  return COASTAL_EVENT.test(value) || TROPICAL_EVENT.test(value) || MARINE_STORM_EVENT.test(value);
}

function geometryRings(geom: Geom): number[][][] {
  if (!geom.coordinates) return [];
  return geom.type === "Polygon"
    ? (geom.coordinates as number[][][])
    : (geom.coordinates as number[][][][]).flat();
}

/** Approximate point-to-outline distance, accurate enough for a local 25 km buffer. */
export function distanceToGeomKm(lon: number, lat: number, geom: Geom | null): number {
  if (!geom || !geom.coordinates) return Infinity;
  const kmPerDegree = 111.195;
  const lonScale = kmPerDegree * Math.cos(lat * Math.PI / 180);
  const wrap = (degrees: number) => ((degrees + 540) % 360) - 180;
  let bestSquared = Infinity;
  for (const ring of geometryRings(geom)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (!a || !b || a.length < 2 || b.length < 2) continue;
      const ax = wrap(a[0] - lon) * lonScale;
      const ay = (a[1] - lat) * kmPerDegree;
      const segmentX = wrap(b[0] - a[0]) * lonScale;
      const segmentY = (b[1] - a[1]) * kmPerDegree;
      const lengthSquared = segmentX * segmentX + segmentY * segmentY;
      const t = lengthSquared > 0
        ? Math.max(0, Math.min(1, -(ax * segmentX + ay * segmentY) / lengthSquared))
        : 0;
      const dx = ax + t * segmentX;
      const dy = ay + t * segmentY;
      bestSquared = Math.min(bestSquared, dx * dx + dy * dy);
      if (bestSquared === 0) return 0;
    }
  }
  return Math.sqrt(bestSquared);
}

/** Exact land/area match, plus nearby coastal waters for marine products. */
export function warningCoversPoint(
  lon: number,
  lat: number,
  geom: Geom | null,
  event: string | null | undefined,
): boolean {
  if (pointInGeom(lon, lat, geom)) return true;
  return isCoastalWarningEvent(event) &&
    distanceToGeomKm(lon, lat, geom) <= COASTAL_WARNING_DISTANCE_KM;
}

/** Bounding box for the database prefilter; exact geometry is checked afterwards. */
export function warningCandidateBounds(lon: number, lat: number) {
  const latPad = COASTAL_WARNING_DISTANCE_KM / 111.195;
  const lonPad = latPad / Math.max(0.01, Math.cos(lat * Math.PI / 180));
  return {
    minLon: Math.max(-180, lon - lonPad),
    maxLon: Math.min(180, lon + lonPad),
    minLat: Math.max(-90, lat - latPad),
    maxLat: Math.min(90, lat + latPad),
  };
}
