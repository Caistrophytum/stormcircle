import { describe, expect, it } from "vitest";
import { savedLocationValues, warningPoint, weatherPoint } from "../../supabase/functions/_shared/savedLocation";
import { pointInGeom, type Geom } from "../../supabase/functions/_shared/geo";

describe("saved hometown coordinates", () => {
  const city = { lat: 32.81303, lon: 34.99928 };
  const gps = { lat: 32.8, lon: 34.99 };
  const outline: Geom = { type: "Polygon", coordinates: [[[34.98, 32.79], [34.995, 32.79], [34.995, 32.805], [34.98, 32.805], [34.98, 32.79]]] };

  it("Locate Me saves exact GPS for warnings and the city centre for weather", () => {
    const saved = savedLocationValues("Haifa, Haifa District, IL", city, "il", gps);
    expect(saved).toEqual({ location: "Haifa, Haifa District, IL", lat: 32.8, lon: 34.99, city_lat: 32.81303, city_lon: 34.99928, location_country_code: "IL" });
    expect(warningPoint(saved, city)).toEqual(gps);
    expect(weatherPoint(saved)).toEqual(city);
  });

  it("manual city selection assigns city-centre coordinates to warnings", () => {
    const saved = savedLocationValues("Haifa, Haifa District, IL", city, "IL");
    expect(warningPoint(saved, null)).toEqual({ lat: 32.81303, lon: 34.99928 });
    expect(weatherPoint(saved)).toEqual({ lat: 32.81303, lon: 34.99928 });
  });

  it("a warning covering the GPS point but not the city centre matches only the GPS user", () => {
    const located = warningPoint(savedLocationValues("Haifa", city, "IL", gps), city);
    const manual = warningPoint(savedLocationValues("Haifa", city, "IL"), city);
    expect(located && pointInGeom(located.lon, located.lat, outline)).toBe(true);
    expect(manual && pointInGeom(manual.lon, manual.lat, outline)).toBe(false);
  });

  it("old accounts fall back to the geocoded city centre, never zero coordinates", () => {
    expect(warningPoint({ lat: null, lon: null }, city)).toEqual(city);
    expect(warningPoint({ lat: null, lon: null }, null)).toBeNull();
    expect(warningPoint({ lat: 0, lon: 0 }, city)).toEqual({ lat: 0, lon: 0 });
  });

  it("rejects malformed saved points and invalid save coordinates", () => {
    expect(warningPoint({ lat: 91, lon: 34 }, city)).toEqual(city);
    expect(() => savedLocationValues("Haifa", city, "IL", { lat: NaN, lon: 34 })).toThrow();
  });
});