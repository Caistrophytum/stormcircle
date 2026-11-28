import { describe, expect, it } from "vitest";
import { hometownCoverage } from "./cityCoverage";
import type { Geom } from "../../supabase/functions/_shared/geo";
import haifa from "./fixtures/haifaCoverage.json";

const rectangle = (left: number, bottom: number, right: number, top: number): Geom => ({
  type: "Polygon", coordinates: [[[left,bottom],[right,bottom],[right,top],[left,top],[left,bottom]]],
});
const city = rectangle(0,0,10,10);
const point = { lon: 5, lat: 5 };

describe("hometown warning area coverage", () => {
  it("includes a warning over part of the city even when the centre is outside", () => {
    expect(hometownCoverage(city, rectangle(8,0,12,10), point)).toBe("partial");
  });
  it("marks partial cover even when the centre is inside", () => {
    expect(hometownCoverage(city, rectangle(4,0,12,10), point)).toBe("partial");
  });
  it("keeps full coverage unmarked", () => {
    expect(hometownCoverage(city, rectangle(-1,-1,11,11), point)).toBe("full");
  });
  it("excludes nearby warnings and edge-only contact", () => {
    expect(hometownCoverage(city, rectangle(10,0,12,10), point)).toBe("none");
    expect(hometownCoverage(city, rectangle(11,0,12,10), point)).toBe("none");
  });
  it("does not count an area inside a warning polygon's hole", () => {
    const warning = rectangle(-2,-2,12,12);
    (warning.coordinates as number[][][]).push([[0,0],[0,10],[10,10],[10,0],[0,0]]);
    expect(hometownCoverage(city, warning, point)).toBe("none");
  });
  it("uses point detection without inventing an area when no city boundary is available", () => {
    expect(hometownCoverage(null, rectangle(4,0,12,10), point)).toBe("point");
    expect(hometownCoverage(null, rectangle(8,0,12,10), point)).toBe("none");
  });
  it("classifies the real Haifa Carmel/Galilee warning as partial", () => {
    const centre = { lon: 34.99928, lat: 32.81303 };
    expect(hometownCoverage(null, haifa.warning as Geom, centre)).toBe("none");
    expect(hometownCoverage(haifa.city as Geom, haifa.warning as Geom, centre)).toBe("partial");
  });
});