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
  it("reduces comfort noticeably at 37 km/h gusts, especially for cycling", () => {
    const result = scores([{ ...calm, windGusts: 37 / 3.6 }]);
    expect(result.find((r) => r.activity === "walk")?.now.score).toBe(67);
    expect(result.find((r) => r.activity === "bike")?.now.score).toBe(54);
  });

  it("keeps light gusts comfortable and steadily lowers scores as gusts strengthen", () => {
    const hours = [0, 10, 20, 30, 40, 60, 80].map((kph) => ({ ...calm, windGusts: kph / 3.6 }));
    const result = scores(hours);
    expect(result.find((r) => r.activity === "walk")?.series.map((h) => h.score)).toEqual([100, 100, 90, 78, 63, 19, 0]);
    expect(result.find((r) => r.activity === "bike")?.series.map((h) => h.score)).toEqual([100, 100, 86, 69, 48, 0, 0]);
  });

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