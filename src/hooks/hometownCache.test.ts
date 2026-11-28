import { beforeEach, expect, it } from "vitest";
import { pruneHometownCache } from "./useHometownCoords";

const key = "home-coords-v1";
beforeEach(() => localStorage.clear());

it("removes redundant coordinates while leaving unrelated caches and preferences intact", () => {
  localStorage.setItem(key, JSON.stringify({ Haifa: { lat: 32.81303, lon: 34.99928 } }));
  localStorage.setItem("weather-test", "keep");
  pruneHometownCache(null);
  expect(localStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem("weather-test")).toBe("keep");
});

it("retains only the selected legacy city's valid coordinates", () => {
  localStorage.setItem(key, JSON.stringify({
    Haifa: { lat: 32.81303, lon: 34.99928, countryCode: "IL" },
    London: { lat: 51.50853, lon: -0.12574 },
  }));
  pruneHometownCache("Haifa");
  expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual({ Haifa: { lat: 32.81303, lon: 34.99928, countryCode: "IL" } });
});

it("discards corrupt or invalid coordinate entries", () => {
  localStorage.setItem(key, JSON.stringify({ Haifa: { lat: 100, lon: 34 } }));
  pruneHometownCache("Haifa");
  expect(localStorage.getItem(key)).toBeNull();
});