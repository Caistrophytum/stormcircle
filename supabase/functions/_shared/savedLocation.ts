/** City weather and warning points are deliberately independent. */
export interface Coordinates { lat: number; lon: number }
export interface SavedLocation {
  lat?: number | null;
  lon?: number | null;
  city_lat?: number | null;
  city_lon?: number | null;
}

export function validCoordinates(lat: unknown, lon: unknown): Coordinates | null {
  return typeof lat === "number" && typeof lon === "number" &&
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon } : null;
}

export function weatherPoint(profile: SavedLocation | null | undefined): Coordinates | null {
  return validCoordinates(profile?.city_lat, profile?.city_lon);
}

export function warningPoint(profile: SavedLocation | null | undefined, city: Coordinates | null): Coordinates | null {
  return validCoordinates(profile?.lat, profile?.lon) ?? city;
}

export function savedLocationValues(label: string, city: Coordinates, countryCode?: string, gps?: Coordinates) {
  if (!validCoordinates(city.lat, city.lon) || (gps && !validCoordinates(gps.lat, gps.lon))) {
    throw new Error("Invalid location coordinates.");
  }
  return {
    location: label,
    lat: gps?.lat ?? city.lat,
    lon: gps?.lon ?? city.lon,
    city_lat: city.lat,
    city_lon: city.lon,
    location_country_code: countryCode?.toUpperCase() || null,
  };
}