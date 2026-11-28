import { describe, expect, it } from "vitest";
import { pointInGeom, type Geom } from "../../supabase/functions/_shared/geo";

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
});