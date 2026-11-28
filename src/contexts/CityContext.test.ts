import { describe, expect, it } from "vitest";
import { cityFromSearch } from "./CityContext";

describe("shared location links", () => {
  it("opens the resolved Discord location", () => {
    expect(cityFromSearch("?city=Haifa%2C%20Israel&lat=32.794&lon=34.99&country=il")).toEqual({
      name: "Haifa, Israel", lat: 32.794, lon: 34.99, countryCode: "IL",
    });
  });

  it("rejects missing or invalid coordinates", () => {
    expect(cityFromSearch("?city=Haifa")).toBeNull();
    expect(cityFromSearch("?city=Nowhere&lat=120&lon=34")).toBeNull();
  });
});
