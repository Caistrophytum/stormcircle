import { assertEquals } from "jsr:@std/assert@1";
import { parseDailyN34 } from "./daily.ts";

const clim = Array.from({ length: 366 }, (_, i) => 26 + i / 1000);

Deno.test("uses preliminary day when newer, aligned to non-leap climatology", () => {
  const y = Array(366).fill(null); y[100] = 27;
  const p = Array(366).fill(null); p[101] = 28;
  const r = parseDailyN34([{ name: "2026", data: y }, { name: "Preliminary", data: p }, { name: "1991-2020", data: clim }]);
  assertEquals(r.anom, Math.round((28 - clim[102]) * 100) / 100);
  assertEquals(r.label, "12 Apr 2026, preliminary");
});

Deno.test("uses final day before Feb 29 without shift", () => {
  const y = Array(366).fill(null); y[10] = 27;
  const r = parseDailyN34([{ name: "2026", data: y }, { name: "1991-2020", data: clim }]);
  assertEquals(r.anom, Math.round((27 - clim[10]) * 100) / 100);
  assertEquals(r.label, "11 Jan 2026");
});
