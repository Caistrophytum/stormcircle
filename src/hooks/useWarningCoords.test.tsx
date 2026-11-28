import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useHometownCoords } from "./useHometownCoords";
import { useWarningCoords } from "./useWarningCoords";

const { state, geocode } = vi.hoisted(() => ({
  state: { profile: { location: "Haifa, Haifa District, IL" as string | null, lat: 32.8 as number | null, lon: 34.99 as number | null, city_lat: 32.81303, city_lon: 34.99928, location_country_code: "IL" } },
  geocode: vi.fn(),
}));
vi.mock("./useAuth", () => ({ useAuth: () => state }));
vi.mock("./useRefreshTick", () => ({ useRefreshTick: () => 0 }));
vi.mock("@/lib/openMeteo", () => ({ geocodeLabel: geocode }));

beforeEach(() => { vi.clearAllMocks(); state.profile.location = "Haifa, Haifa District, IL"; state.profile.lat = 32.8; state.profile.lon = 34.99; });

it("uses saved city coordinates for weather and saved GPS for warnings without a lookup", () => {
  const { result } = renderHook(() => ({ weather: useHometownCoords(), warnings: useWarningCoords() }));
  expect(result.current.weather).toEqual({ lat: 32.81303, lon: 34.99928, countryCode: "IL" });
  expect(result.current.warnings).toEqual({ lat: 32.8, lon: 34.99 });
  expect(geocode).not.toHaveBeenCalled();
});

it("falls back to the saved centre when GPS is missing and clears warnings when hometown is removed", () => {
  state.profile.lat = null; state.profile.lon = null;
  const { result, rerender } = renderHook(() => useWarningCoords());
  expect(result.current).toEqual({ lat: 32.81303, lon: 34.99928, countryCode: "IL" });
  state.profile.location = null;
  rerender();
  expect(result.current).toBeNull();
});