import { describe, expect, it } from "vitest";
import { computeWRS, wrsFromSounding, wrsRiskWord } from "./wrs";

const sounding = {
  cape: 2400,
  cin: -35,
  shear: 18,
  lcl: 850,
  el: 12000,
  rhSurface: 68,
  rhMid: 62,
  lapseMid: 7.2,
};

describe("shared WRS scoring", () => {
  it("score-only callers return the exact website threat level", () => {
    const displayed = computeWRS({
      sounding: { ...sounding, loading: false },
      hasStation: true,
      unitSystem: "metric",
    });
    expect(wrsFromSounding(sounding)).toBe(displayed.threatLevel);
  });

  it("uses the site's score bands", () => {
    expect(wrsRiskWord(30)).toBe("Low");
    expect(wrsRiskWord(31)).toBe("Moderate");
    expect(wrsRiskWord(61)).toBe("High");
    expect(wrsRiskWord(86)).toBe("Very high");
  });
});
