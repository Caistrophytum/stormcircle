import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseWorldSst } from "./sst.ts";

Deno.test("world SST: anomaly and sigma vs 1991-2020 for latest day", () => {
  const series: { name: string; data: (number | null)[] }[] = [];
  for (let y = 1991; y <= 2020; y++) series.push({ name: String(y), data: [20 + (y % 2 ? 0.1 : -0.1), null] });
  series.push({ name: "2026", data: [20.3, null] });
  series.push({ name: "Preliminary", data: [null, null] });
  series.push({ name: "1991-2020", data: [20, 20] });
  const r = parseWorldSst(series);
  assertEquals(r.date, "2026-01-01");
  assertEquals(r.anom, 0.3);
  assertEquals(r.sigma, 3); // sd = 0.1
  assertEquals(r.preliminary, false);
});
