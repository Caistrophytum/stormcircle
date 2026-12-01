// Global surface temperature deviations for the Climate Bot.
// Source: Copernicus Climate Pulse, ERA5 daily global mean 2m temperature,
// anomalies vs 1991-2020. Converted to the pre-industrial (1850-1900)
// baseline with the C3S offset: 1991-2020 was 0.88 °C above 1850-1900.
export const ERA5_URL = "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv";
export const PREINDUSTRIAL_OFFSET = 0.88;
export const CLIMATE_MARKER_PREFIX = "<!--climate:";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const r2 = (v: number) => Math.round(v * 100) / 100;

export interface DailyAnomaly { date: string; anom: number; preliminary: boolean }

export interface ClimatePayload {
  baseline: "1850-1900";
  daily: { date: string; value: number; preliminary: boolean; rec?: number };
  month: { label: string; value: number; days: number; rec?: number };
  year: { label: string; value: number; days: number; rec?: number };
  enso: { phase: string; lean: string; value: number; label: string } | null;
  /** World SST 60°S-60°N (OISST), anomaly and sigma vs 1991-2020. */
  sst?: { date: string; value: number; anom: number; sigma: number; preliminary: boolean } | null;
}

export function parseEra5Csv(text: string): DailyAnomaly[] {
  const out: DailyAnomaly[] = [];
  for (const line of text.split("\n")) {
    if (!/^\d{4}-\d{2}-\d{2},/.test(line)) continue;
    const [date, , , ano, status] = line.trim().split(",");
    const anom = Number(ano);
    if (!Number.isFinite(anom)) continue;
    out.push({ date, anom, preliminary: (status ?? "").toUpperCase().startsWith("PRELIM") });
  }
  return out;
}

/** Latest day, month-to-date and year-to-date averages, vs pre-industrial. */
export function computeDeviations(rows: DailyAnomaly[]) {
  if (rows.length === 0) throw new Error("era5: no data");
  const last = rows[rows.length - 1];
  const ym = last.date.slice(0, 7), y = last.date.slice(0, 4);
  const avg = (xs: DailyAnomaly[]) => xs.reduce((s, x) => s + x.anom, 0) / xs.length + PREINDUSTRIAL_OFFSET;
  const monthRows = rows.filter((r) => r.date.startsWith(ym));
  const yearRows = rows.filter((r) => r.date.startsWith(y));
  // Records from earlier years: same calendar day, same month (full-month
  // average) and whole year. rec = current minus record (negative = below).
  const md = last.date.slice(5), mm = ym.slice(5);
  const prior = rows.filter((r) => r.date.slice(0, 4) < y);
  const best = (groups: Map<string, number[]>) => {
    let m = -Infinity;
    for (const xs of groups.values()) m = Math.max(m, xs.reduce((a, b) => a + b, 0) / xs.length);
    return m;
  };
  const group = (pred: (r: DailyAnomaly) => boolean) => {
    const g = new Map<string, number[]>();
    for (const r of prior) if (pred(r)) { const k = r.date.slice(0, 4); (g.get(k) ?? g.set(k, []).get(k)!).push(r.anom); }
    return g;
  };
  const dayRec = best(group((r) => r.date.slice(5) === md));
  const monRec = best(group((r) => r.date.slice(5, 7) === mm));
  const yrRec = best(group(() => true));
  const rec = (cur: number, recAnom: number) => Number.isFinite(recAnom) ? r2(cur - (recAnom + PREINDUSTRIAL_OFFSET)) : undefined;
  const dv = r2(last.anom + PREINDUSTRIAL_OFFSET), mv = r2(avg(monthRows)), yv = r2(avg(yearRows));
  return {
    daily: { date: last.date, value: dv, preliminary: last.preliminary, rec: rec(dv, dayRec) },
    month: { label: `${MONTHS[Number(mm) - 1]} ${y}`, value: mv, days: monthRows.length, rec: rec(mv, monRec) },
    year: { label: y, value: yv, days: yearRows.length, rec: rec(yv, yrRec) },
  };
}

const sign = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)} °C`;

export function prettyDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

export function buildClimateMessage(p: ClimatePayload): string {
  return [
    `🌍 CLIMATE STATUS`,
    `This Month's/Year's Deviation: ${sign(p.month.value)} / ${sign(p.year.value)}`,
    p.enso ? `ENSO: ${p.enso.phase} (Niño 3.4 ${sign(p.enso.value)}, ${p.enso.label})` : ``,
    `Daily deviation: ${sign(p.daily.value)} (${prettyDate(p.daily.date)}${p.daily.preliminary ? ", preliminary" : ""})`,
    `${p.month.label}: ${sign(p.month.value)} · ${p.year.label}: ${sign(p.year.value)}`,
    p.sst ? `Sea surface (60°S-60°N): ${p.sst.value.toFixed(2)} °C (${sign(p.sst.anom)}, ${p.sst.sigma >= 0 ? "+" : ""}${p.sst.sigma.toFixed(1)}σ vs 1991-2020)` : ``,
    `vs pre-industrial 1850-1900 · ERA5 (Copernicus)`,
    `${CLIMATE_MARKER_PREFIX}${JSON.stringify(p)}-->`,
  ].filter(Boolean).join("\n");
}
