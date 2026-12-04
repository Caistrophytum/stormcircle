import { describe, expect, it } from "vitest";
import { computeAllActivities, type HourlyPoint } from "./exerciseComfort";

const calm: HourlyPoint = {
  time: "2026-12-04T13:00", temperature: 18, apparentTemperature: 18,
  humidity: 50, precipProbability: 0, precipMm: 0,
  windSpeed: 0, windGusts: 0, uvIndex: 0, weatherCode: 0,
};

function scores(hours: HourlyPoint[]) {
  return computeAllActivities({
    hourly: hours, airQuality: [], activeWarnings: [],
    spcRisk: "NONE", fireRisk: "NONE", wrs: 0,
  });
}

describe("training comfort wind gusts", () => {
  it("uses gusts instead of sustained wind for every activity and forecast hour", () => {
    const results = scores([
      { ...calm, windSpeed: 110 / 3.6, windGusts: 0 },
      { ...calm, time: "2026-12-04T14:00", windSpeed: 0, windGusts: 110 / 3.6 },
    ]);
    for (const result of results) {
      expect(result.now.score).toBe(100);
      expect(result.series[1].score).toBe(0);
    }
  });

  it("falls back to sustained wind when gust data is missing, but not when gusts are zero", () => {
    for (const result of scores([{ ...calm, windSpeed: 110 / 3.6, windGusts: null }])) {
      expect(result.now.score).toBe(0);
    }
  });
});