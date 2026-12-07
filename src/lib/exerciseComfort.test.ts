import { describe, expect, it } from "vitest";
import { computeAllActivities, rainSub, sunSub, type HourlyPoint } from "./exerciseComfort";

const base: HourlyPoint = {
  time: "2026-12-04T13:00", temperature: 12, apparentTemperature: 12,
  humidity: 60, precipProbability: 0, precipMm: 0,
  windSpeed: 3, windGusts: 17 / 3.6, uvIndex: 1, cloudCover: 100, weatherCode: 3,
};
const aqi = (v: number) => [{ time: base.time, usAqi: v }];

function run(h: Partial<HourlyPoint>, air = aqi(20)) {
  const r = computeAllActivities({ hourly: [{ ...base, ...h }], airQuality: air, activeWarnings: [], spcRisk: "NONE", fireRisk: "NONE", wrs: 0 });
  return Object.fromEntries(r.map((x) => [x.activity, x.now.score])) as Record<string, number>;
}

describe("smooth exercise comfort", () => {
  it("acceptance example: 12 °C feels-like, 17 km/h gusts, overcast, clean, dry", () => {
    const s = run({});
    expect(s.walk).toBeGreaterThanOrEqual(78); expect(s.walk).toBeLessThanOrEqual(82);
    expect(s.run).toBeGreaterThanOrEqual(87); expect(s.run).toBeLessThanOrEqual(91);
  });

  it("1 mm/h at 80% costs clearly more than at 20%", () => {
    expect(run({ precipMm: 1, precipProbability: 20 }).walk - run({ precipMm: 1, precipProbability: 80 }).walk).toBeGreaterThan(15);
  });

  it("rain score falls smoothly and never rises as probability climbs", () => {
    let prev = Infinity;
    for (let p = 0; p <= 100; p++) {
      const v = rainSub(1, p, "walk");
      expect(v).toBeLessThanOrEqual(prev);
      if (prev !== Infinity) expect(prev - v).toBeLessThan(0.03);
      prev = v;
    }
  });

  it("dry hours under 25% chance keep a rain score of 1", () => {
    expect(rainSub(0, 24, "walk")).toBe(1);
  });

  it("sun factor stays within 0.9..1.0", () => {
    for (const c of [0, 30, 60, 100]) for (const uv of [0, 6, 9, 12]) {
      const v = sunSub(c, uv);
      expect(v).toBeGreaterThanOrEqual(0.9); expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("debug table", () => {
    const cases: [string, Partial<HourlyPoint>, number][] = [
      ["12C, 17kmh gusts, overcast, clean, dry", {}, 20],
      ["hot humid 33C feels, sunny UV 9", { apparentTemperature: 33, cloudCover: 10, uvIndex: 9 }, 30],
      ["windy cold 2C, 55kmh gusts", { apparentTemperature: 2, windGusts: 55 / 3.6 }, 20],
      ["poor air AQI 130", {}, 130],
      ["light shower chance 0.2mm @60%", { precipMm: 0.2, precipProbability: 60 }, 20],
      ["heavy rain 4mm @90%", { precipMm: 4, precipProbability: 90 }, 20],
    ];
    const rows = cases.map(([n, h, a]) => { const s = run(h, aqi(a)); return `${n.padEnd(40)} walk ${s.walk} run ${s.run} bike ${s.bike}`; });
    console.log(rows.join("\n"));
    expect(rows).toHaveLength(6);
  });
});

describe("storm-force gust ceiling", () => {
  it("80 km/h gusts on a mild day make every activity Dangerous (0)", () => {
    const s = run({ apparentTemperature: 19, windGusts: 80 / 3.6 });
    for (const v of Object.values(s)) expect(v).toBe(0);
  });
  it("65 km/h gusts cap walking at 50", () => {
    expect(run({ apparentTemperature: 19, windGusts: 65 / 3.6 }).walk).toBeLessThanOrEqual(50);
  });
});
