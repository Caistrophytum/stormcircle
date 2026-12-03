import { describe, expect, it } from "vitest";
import {
  COASTAL_WARNING_DISTANCE_KM,
  distanceToGeomKm,
  isCoastalWarningEvent,
  pointInGeom,
  warningCandidateBounds,
  warningCoversPoint,
  type Geom,
} from "../../supabase/functions/_shared/geo";

describe("point-based warning coverage", () => {
  const box: Geom = { type: "Polygon", coordinates: [[[0,0],[10,0],[10,10],[0,10],[0,0]]] };
  it("matches inside points and excludes outside points", () => {
    expect(pointInGeom(5, 5, box)).toBe(true);
    expect(pointInGeom(11, 5, box)).toBe(false);
  });
  it("excludes warning holes", () => {
    const hole: Geom = { type: "Polygon", coordinates: [...box.coordinates as number[][][], [[4,4],[6,4],[6,6],[4,6],[4,4]]] };
    expect(pointInGeom(5, 5, hole)).toBe(false);
    expect(pointInGeom(2, 2, hole)).toBe(true);
  });
  it("handles every MultiPolygon part and missing outlines", () => {
    const multi: Geom = { type: "MultiPolygon", coordinates: [box.coordinates as number[][][], [[[20,20],[30,20],[30,30],[20,30],[20,20]]]] };
    expect(pointInGeom(25, 25, multi)).toBe(true);
    expect(pointInGeom(15, 15, multi)).toBe(false);
    expect(pointInGeom(5, 5, null)).toBe(false);
  });

  it("treats marine warnings within 25 km of the coast as local", () => {
    const offshore: Geom = { type: "Polygon", coordinates: [[[0,0],[10,0],[10,1],[0,1],[0,0]]] };
    const coastalPoint = { lon: 5, lat: 1.1 }; // About 11 km from the nearest edge.
    expect(warningCoversPoint(coastalPoint.lon, coastalPoint.lat, offshore, "Gale Warning")).toBe(true);
    expect(warningCoversPoint(coastalPoint.lon, coastalPoint.lat, offshore, "Small Craft Advisory")).toBe(true);
    expect(distanceToGeomKm(coastalPoint.lon, coastalPoint.lat, offshore)).toBeLessThan(COASTAL_WARNING_DISTANCE_KM);
  });

  it("does not extend ordinary land warnings beyond their outlines", () => {
    const offshore: Geom = { type: "Polygon", coordinates: [[[0,0],[10,0],[10,1],[0,1],[0,0]]] };
    expect(warningCoversPoint(5, 1.1, offshore, "Wind Advisory")).toBe(false);
    expect(warningCoversPoint(5, 1.1, offshore, "Winter Storm Warning")).toBe(false);
  });

  it("rejects marine warnings beyond the coastal buffer", () => {
    const offshore: Geom = { type: "Polygon", coordinates: [[[0,0],[10,0],[10,1],[0,1],[0,0]]] };
    expect(warningCoversPoint(5, 1.3, offshore, "Gale Warning")).toBe(false);
  });

  it("recognizes NWS and MeteoAlarm coastal products and expands the query bounds", () => {
    expect(isCoastalWarningEvent("Coastal Event Warning")).toBe(true);
    expect(isCoastalWarningEvent("Storm Warning")).toBe(true);
    expect(isCoastalWarningEvent("Winter Storm Warning")).toBe(false);
    const bounds = warningCandidateBounds(34.9, 32.5);
    expect(bounds.minLon).toBeLessThan(34.9);
    expect(bounds.maxLon).toBeGreaterThan(34.9);
    expect(bounds.minLat).toBeLessThan(32.5);
    expect(bounds.maxLat).toBeGreaterThan(32.5);
  });
});