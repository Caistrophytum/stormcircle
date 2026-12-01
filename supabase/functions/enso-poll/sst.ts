// World sea surface temperature (60°S-60°N) from Climate Reanalyzer (NOAA OISST v2.1).
// Same JSON layout as the Niño 3.4 file: year arrays without a Feb 29 slot in
// non-leap years, 366-slot climatology. sigma = anomaly vs 1991-2020 divided by
// the 1991-2020 year-to-year standard deviation for that calendar day.
export const SST_URL = "https://climatereanalyzer.org/clim/sst_daily/json_2clim/oisst2.1_world2_sst_day.json";
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const r2 = (v: number) => Math.round(v * 100) / 100;
/** Day-of-year index in a year array mapped to the 366-slot calendar index. */
const cal = (year: number, idx: number) => (!isLeap(year) && idx >= 59 ? idx + 1 : idx);

export interface SstReading { date: string; value: number; anom: number; sigma: number; preliminary: boolean }

export function parseWorldSst(series: { name: string; data: (number | null)[] }[]): SstReading {
  const by = new Map(series.map((s) => [String(s.name), s.data]));
  const clim = by.get("1991-2020");
  if (!clim) throw new Error("sst: no 1991-2020 climatology");
  const year = Math.max(...series.map((s) => Number(s.name)).filter((n) => Number.isInteger(n) && n > 1900));
  const lastIdx = (a?: (number | null)[]) => {
    if (!a) return -1;
    for (let i = a.length - 1; i >= 0; i--) if (typeof a[i] === "number") return i;
    return -1;
  };
  const final = by.get(String(year)), prelim = by.get("Preliminary");
  const fi = lastIdx(final), pi = lastIdx(prelim);
  const preliminary = pi > fi;
  const idx = preliminary ? pi : fi;
  if (idx < 0) throw new Error("sst: no data");
  const value = (preliminary ? prelim! : final!)[idx] as number;
  const ci = cal(year, idx);
  const base = clim[ci];
  if (typeof base !== "number") throw new Error("sst: no climatology for day");
  const vals: number[] = [];
  for (let y = 1991; y <= 2020; y++) {
    const arr = by.get(String(y));
    if (!arr) continue;
    const i = !isLeap(y) && ci >= 59 ? ci - 1 : ci;
    if (!isLeap(y) && ci === 59) continue; // Feb 29
    if (typeof arr[i] === "number") vals.push(arr[i] as number);
  }
  if (vals.length < 10) throw new Error("sst: too few baseline years");
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
  const d = new Date(Date.UTC(year, 0, 1 + idx));
  return {
    date: d.toISOString().slice(0, 10), value: r2(value), anom: r2(value - base),
    sigma: Math.round(((value - base) / sd) * 10) / 10, preliminary,
  };
}
