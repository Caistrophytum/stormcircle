import { assertEquals } from "jsr:@std/assert@1";
import { computeDeviations, parseEra5Csv, buildClimateMessage } from "./climate.ts";

const csv = `# header
date,2t,clim_91-20,ano_91-20,status
2025-12-31,14,13,0.50,FINAL
2026-01-01,14,13,0.40,FINAL
2026-11-29,14,13,1.00,FINAL
2026-11-30,14,13,1.20,PRELIMINARY
`;

Deno.test("deviations use the 1850-1900 baseline and average month/year days", () => {
  const d = computeDeviations(parseEra5Csv(csv));
  assertEquals(d.daily, { date: "2026-11-30", value: 2.08, preliminary: true });
  assertEquals(d.month, { label: "November 2026", value: 1.98, days: 2 });
  assertEquals(d.year, { label: "2026", value: r(0.4, 1.0, 1.2), days: 3 });
});
function r(...xs: number[]) { return Math.round((xs.reduce((a, b) => a + b, 0) / xs.length + 0.88) * 100) / 100; }

Deno.test("collapsed line shows month and year deviations", () => {
  const d = computeDeviations(parseEra5Csv(csv));
  const msg = buildClimateMessage({ baseline: "1850-1900", ...d, enso: null });
  assertEquals(msg.split("\n")[1], "This Month's/Year's Deviation: +1.98 °C / +1.75 °C");
});
