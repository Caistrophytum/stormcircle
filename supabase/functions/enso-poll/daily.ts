// Daily Niño 3.4 from Climate Reanalyzer (NOAA OISST v2.1), anomaly vs 1991-2020.
// JSON: [{name:"2026", data:[...]}, {name:"Preliminary", data:[...]}, {name:"1991-2020", data:[...]}]
// Year arrays are indexed by day of year with no Feb 29 slot in non-leap years;
// the climatology array always has 366 slots (Feb 29 at index 59).
export const DAILY_URL = "https://climatereanalyzer.org/clim/sst_daily/json_2clim/oisst2.1_nino3.4_sst_day.json";
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function parseDailyN34(series: { name: string; data: (number | null)[] }[]) {
  const byName = new Map(series.map((s) => [String(s.name), s.data]));
  const clim = byName.get("1991-2020");
  if (!clim) throw new Error("daily: no 1991-2020 climatology");
  const year = Math.max(...series.map((s) => Number(s.name)).filter((n) => Number.isInteger(n) && n > 1900));
  const lastIdx = (a?: (number | null)[]) => {
    if (!a) return -1;
    for (let i = a.length - 1; i >= 0; i--) if (typeof a[i] === "number" && isFinite(a[i] as number)) return i;
    return -1;
  };
  const final = byName.get(String(year));
  const prelim = byName.get("Preliminary");
  const fi = lastIdx(final), pi = lastIdx(prelim);
  const preliminary = pi > fi;
  const idx = preliminary ? pi : fi;
  if (idx < 0) throw new Error("daily: no data");
  const sst = (preliminary ? prelim! : final!)[idx] as number;
  const climIdx = !isLeap(year) && idx >= 59 ? idx + 1 : idx;
  const base = clim[climIdx];
  if (typeof base !== "number") throw new Error("daily: no climatology for day");
  const anom = Math.round((sst - base) * 100) / 100;
  const date = new Date(Date.UTC(year, 0, 1 + idx));
  const label = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${year}`;
  return { anom, label: preliminary ? `${label}, preliminary` : label, year: String(year) };
}
