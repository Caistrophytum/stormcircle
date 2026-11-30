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
  assertEquals(d.daily.value, 2.08);
  assertEquals(d.month.value, 1.98);
  assertEquals(d.year.value, r(0.4, 1.0, 1.2));
});
function r(...xs: number[]) { return Math.round((xs.reduce((a, b) => a + b, 0) / xs.length + 0.88) * 100) / 100; }

Deno.test("collapsed line shows month and year deviations", () => {
  const d = computeDeviations(parseEra5Csv(csv));
  const msg = buildClimateMessage({ baseline: "1850-1900", ...d, enso: null });
  assertEquals(msg.split("\n")[1], "This Month's/Year's Deviation: +1.98 °C / +1.75 °C");
});

Deno.test("record gap is current minus best earlier year (negative = below record)", () => {
  const rows = parseEra5Csv(`2024-11-30,0,0,1.50,FINAL
2025-11-30,0,0,1.00,FINAL
2026-11-30,0,0,1.20,FINAL
`);
  const d = computeDeviations(rows);
  assertEquals(d.daily.rec, -0.3);
  assertEquals(computeDeviations(rows.filter((r) => r.date !== "2024-11-30")).daily.rec, 0.2);
});
