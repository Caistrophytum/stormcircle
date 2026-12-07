/**
 * exerciseComfort - pure scoring for outdoor activity comfort. v3 model.
 *
 * v4: smooth multiplicative model. Each factor (temp, gusts, sun/UV, AQI, rain)
 * maps to a 0..1 sub-score; score = round(100 × Π subScore^exponent).
 * Tune everything in COMFORT_CURVES. Debug table (walk / run / bike):
 *   12 °C, 17 km/h gusts, overcast, clean, dry       79 / 89 / 76
 *   (see exerciseComfort.test.ts "debug table" for the full printed set)
 *
 * Active warnings do not change the score; they show as restriction notes.
 */

import type { SPCRiskLevel } from "@/hooks/useHomeCityRisk";
import type { FireRiskLevel } from "@/hooks/useHomeCityFireRisk";
import { displayPrecipitationMm, displayTemp, displayWindSpeed, type UnitSystem } from "@/hooks/useUnitSystem";

export type Activity = "walk" | "run" | "bike" | "hike" | "calisthenics";

export type ComfortTier = "Ideal" | "Good" | "Fair" | "Poor" | "Dangerous";

export interface HourlyPoint {
  /** UTC ISO timestamp for the hour */
  time: string;
  /** °C */
  temperature: number | null;
  /** °C - Open-Meteo apparent temperature ("real feel") */
  apparentTemperature: number | null;
  /** % */
  humidity: number | null;
  /** 0..100 */
  precipProbability: number | null;
  /** mm/h */
  precipMm: number | null;
  /** m/s */
  windSpeed: number | null;
  /** m/s */
  windGusts: number | null;
  /** dimensionless */
  uvIndex: number | null;
  /** Total cloud cover (%) for the hour; scales UV impact down. */
  cloudCover?: number | null;
  /** WMO weather code */
  weatherCode: number | null;
}

export interface AQPoint {
  time: string;
  usAqi: number | null;
}

/**
 * A warning covering the home point. Accepts a bare event name (legacy) or an
 * object carrying the issuing severity - MeteoAlarm awareness levels map onto the same
 * Moderate / Severe / Extreme scale NWS uses, so both feeds score identically.
 */
export type ActiveWarning = string | { event: string; severity?: string | null };

export interface ComfortContext {
  hourly: HourlyPoint[];       // 7 hours: index 0 = current, 1..6 next 6
  airQuality: AQPoint[];       // aligned by time (best effort)
  activeWarnings: ActiveWarning[]; // NWS/MeteoAlarm events covering the home point
  spcRisk: SPCRiskLevel;
  fireRisk: FireRiskLevel;
  wrs: number;                 // 0–100 WRS threat from sounding panel
  unitSystem?: UnitSystem;     // display only; scoring remains in source SI units
}

export type HazardKey = "temp" | "wind" | "uv" | "aq" | "rain";

/** Per-hazard breakdown of a single hour's score (drives the UI drill-down). */
export interface ComfortFactor {
  key: HazardKey;
  label: string;
  /** 0..1 smooth sub-score (1 = no effect) */
  subScore: number;
  /** 0..100 raw severity of the hazard */
  penalty: number;
  /** Activity multiplier applied to the hazard's point budget */
  weight: number;
  /** Points actually deducted from 100 */
  points: number;
  /** Maximum points this hazard could deduct for this activity */
  maxPoints: number;
  /** Alias kept for older UI code - same as `points` */
  weighted: number;
  /** % of the total deducted points */
  share: number;
  /** Human-readable current reading, e.g. "32 °C real feel" */
  detail: string;
}

export interface HourResult {
  time: string;
  score: number;               // 0..100
  tier: ComfortTier;
  limiter: string;             // human-readable top limiting factor
  factors: ComfortFactor[];    // sorted, highest contribution first
}

export interface ActivityResult {
  activity: Activity;
  now: HourResult;
  best: HourResult;
  series: HourResult[];
}

// ── Tier mapping ────────────────────────────────────────────────────────
function tierFor(score: number): ComfortTier {
  if (score >= 80) return "Ideal";
  if (score >= 60) return "Good";
  if (score >= 40) return "Fair";
  if (score >= 20) return "Poor";
  return "Dangerous";
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ── Smooth sub-score curves (each returns 0..1) ───────────────────────────
/**
 * Tuning config. Score = round(100 × Π subScore^exponent).
 * temp: asymmetric Gaussian on feels-like °C. gustHalf: gust km/h that halves the wind score.
 * aqHalf/aqSlope: logistic on US AQI. rainScale: mm for exp(-mm/scale).
 * exp: geometric-mean exponents; lower = gentler influence. Calibrated so feels-like 12 °C,
 * 17 km/h gusts, overcast, clean air, dry gives walk ≈80 and run ≈89.
 */
export const COMFORT_CURVES: Record<Activity, {
  ideal: number; coldWidth: number; hotWidth: number;
  gustHalf: number; aqHalf: number; aqSlope: number; rainScale: number;
  exp: Record<HazardKey, number>;
}> = {
  walk:         { ideal: 19, coldWidth: 12, hotWidth: 5,   gustHalf: 45, aqHalf: 115, aqSlope: 17.7, rainScale: 1.2, exp: { temp: 1, wind: 0.3, uv: 0.3, aq: 1, rain: 1 } },
  run:          { ideal: 12, coldWidth: 7,  hotWidth: 4.5, gustHalf: 50, aqHalf: 105, aqSlope: 16,   rainScale: 1.5, exp: { temp: 1, wind: 0.8, uv: 0.5, aq: 1, rain: 1 } },
  bike:         { ideal: 16, coldWidth: 9,  hotWidth: 5,   gustHalf: 38, aqHalf: 110, aqSlope: 17,   rainScale: 0.8, exp: { temp: 1, wind: 0.8, uv: 0.4, aq: 1, rain: 1 } },
  hike:         { ideal: 17, coldWidth: 10, hotWidth: 5,   gustHalf: 40, aqHalf: 115, aqSlope: 17.7, rainScale: 1.0, exp: { temp: 1, wind: 0.5, uv: 0.5, aq: 1, rain: 1 } },
  calisthenics: { ideal: 18, coldWidth: 10, hotWidth: 5,   gustHalf: 50, aqHalf: 110, aqSlope: 17,   rainScale: 1.0, exp: { temp: 1, wind: 0.4, uv: 0.4, aq: 1, rain: 1 } },
};

const SUN = { ideal: 0.6, width: 0.5, floor: 0.9, uvStart: 6, uvHalf: 4 };
const RAIN = { burstLo: 0.25, burstHi: 1, burstGain: 3, probCost: 0.15 };

const smoothstep = (x: number, lo: number, hi: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

export function tempSub(feelsC: number | null, a: Activity): number {
  if (feelsC == null) return 1;
  const c = COMFORT_CURVES[a];
  const w = feelsC < c.ideal ? c.coldWidth : c.hotWidth;
  return Math.exp(-((feelsC - c.ideal) ** 2) / (2 * w * w));
}

export function windSub(sustainedMs: number | null, gustsMs: number | null, a: Activity): number {
  const kph = Math.max(0, (gustsMs ?? sustainedMs ?? 0) * 3.6);
  return 1 / (1 + (kph / COMFORT_CURVES[a].gustHalf) ** 2);
}

/** Sun as a mild modifier, always within 0.9..1.0. */
export function sunSub(cloudPct: number | null | undefined, uv: number | null): number {
  const sunIndex = cloudPct == null ? SUN.ideal : 1 - clamp(cloudPct, 0, 100) / 100;
  const bell = Math.exp(-((sunIndex - SUN.ideal) ** 2) / (2 * SUN.width ** 2));
  const uvOver = Math.max(0, (uv ?? 0) - SUN.uvStart) * sunIndex;
  const uvF = 1 / (1 + (uvOver / SUN.uvHalf) ** 2);
  return SUN.floor + (1 - SUN.floor) * bell * uvF;
}

export function aqSub(aqi: number | null, a: Activity): number {
  if (aqi == null) return 1;
  const c = COMFORT_CURVES[a];
  return 1 / (1 + Math.exp((aqi - c.aqHalf) / c.aqSlope));
}

/** Probability-weighted effective rain; dry hours under 25% chance stay at 1.0. */
export function rainSub(mm: number | null, probPct: number | null, a: Activity): number {
  const burst = smoothstep(clamp((probPct ?? 0) / 100, 0, 1), RAIN.burstLo, RAIN.burstHi);
  const eff = Math.max(0, mm ?? 0) * (1 + RAIN.burstGain * burst);
  return Math.exp(-eff / COMFORT_CURVES[a].rainScale) * (1 - RAIN.probCost * burst);
}

const LABELS: Record<HazardKey, string> = {
  temp: "Temperature",
  wind: "Wind gusts",
  uv: "UV/sun",
  aq: "Air quality",
  rain: "Rain",
};

// ── Warning normalisation (NWS + MeteoAlarm) ───────────────────────────────────
/** 1 = advisory/moderate, 2 = severe, 3 = extreme. */
const SEV_RANK: Record<string, number> = {
  minor: 1,
  moderate: 1,
  severe: 2,
  extreme: 3,
};

interface NormWarning {
  event: string;
  /** 1..3 */
  sev: number;
}

function normalizeWarnings(list: ActiveWarning[]): NormWarning[] {
  return list.map((w) => {
    const event = typeof w === "string" ? w : w.event;
    const raw = typeof w === "string" ? null : w.severity;
    const fromFeed = raw ? SEV_RANK[raw.toLowerCase()] : undefined;
    // No feed severity (legacy string): infer from the product wording.
    const inferred = /emergency/i.test(event) ? 3 : /warning/i.test(event) ? 2 : 1;
    return { event, sev: fromFeed ?? inferred };
  });
}

/**
 * Category floors - a warning covering the home point forces its matching
 * hazard to at least this severity, regardless of the raw model data.
 */
const WARNING_CATEGORIES: { re: RegExp; key: HazardKey }[] = [
  { re: /heat|hot weather|high temperature|extreme temperature|sharav|warm/i, key: "temp" },
  { re: /cold|freeze|frost|wind chill|snow|ice|blizzard|winter/i, key: "temp" },
  { re: /wind|gale|gust|storm force|squall/i, key: "wind" },
  { re: /flood|rain|shower|hail|thunder|lightning/i, key: "rain" },
  { re: /dust|air quality|smoke|haze|sandstorm/i, key: "aq" },
];





// ── Readable current-value strings for the UI ───────────────────────────
function details(h: HourlyPoint, aqi: number | null, unitSystem: UnitSystem): Record<HazardKey, string> {
  const rf = h.apparentTemperature;
  // Show the same gust reading used for scoring, or identify the fallback.
  const shownTemp = displayTemp(rf, unitSystem);
  const windMs = h.windGusts ?? h.windSpeed;
  const shownWind = displayWindSpeed(windMs == null ? null : windMs * 3.6, unitSystem);
  const shownRain = displayPrecipitationMm(h.precipMm ?? 0, unitSystem);
  return {
    temp: shownTemp == null ? "no data" : `feels like ${Math.round(shownTemp.value)} ${shownTemp.unit}`,
    wind:
      shownWind == null
        ? "no data"
        : `${Math.round(shownWind.value)} ${shownWind.unit}` +
          (h.windGusts == null ? " (sustained fallback)" : ""),
    uv: h.uvIndex == null ? "no data" : `UV ${h.uvIndex.toFixed(1)}` + (h.cloudCover != null ? `, ${Math.round(h.cloudCover)}% clouds` : ""),
    aq: aqi == null ? "no data" : `AQI ${Math.round(aqi)}`,
    rain: shownRain == null ? "no data" : `${shownRain.value.toFixed(unitSystem === "metric" ? 1 : 2)} ${shownRain.unit}/h`,
  };
}

// ── Per-hour scorer ─────────────────────────────────────────────────────
function scoreHour(
  h: HourlyPoint,
  aqi: number | null,
  activity: Activity,
  ctx: Pick<ComfortContext, "activeWarnings" | "unitSystem">,
): HourResult {
  const exps = COMFORT_CURVES[activity].exp;
  // NOTE: active warnings deliberately do NOT affect the score - they are
  // surfaced separately in the UI header only.
  const sub: Record<HazardKey, number> = {
    temp: tempSub(h.apparentTemperature, activity),
    wind: windSub(h.windSpeed, h.windGusts, activity),
    uv: sunSub(h.cloudCover, h.uvIndex),
    aq: aqSub(aqi, activity),
    rain: rainSub(h.precipMm, h.precipProbability, activity),
  };
  const text = details(h, aqi, ctx.unitSystem ?? "metric");
  const keys: HazardKey[] = ["temp", "wind", "uv", "aq", "rain"];
  const combined = keys.reduce((p, k) => p * sub[k] ** exps[k], 1);
  // Safety ceiling: strong gusts cap the score regardless of the gentle wind exponent,
  // so storm-force gusts can never read as Good (cap falls 100→0 between 50 and 80 km/h).
  const gustKph = (h.windGusts ?? h.windSpeed ?? 0) * 3.6;
  const gustCap = clamp(100 * (80 - gustKph) / 30, 0, 100);
  const score = clamp(Math.min(100 * combined, gustCap), 0, 100);
  const raw = keys.map((k) => ({ key: k, eff: sub[k] ** exps[k], weight: exps[k], subScore: sub[k] }));
  const totalPoints = raw.reduce((t, f) => t + (1 - f.eff) * 100, 0);
  const factors: ComfortFactor[] = raw
    .map((f) => {
      const pts = (1 - f.eff) * 100;
      return {
        key: f.key, label: LABELS[f.key], subScore: f.subScore,
        penalty: Math.round((1 - f.subScore) * 100), weight: f.weight,
        points: Math.round(pts * 10) / 10, maxPoints: 100, weighted: pts,
        share: totalPoints > 0 ? (pts / totalPoints) * 100 : 0, detail: text[f.key],
      };
    })
    .sort((x, y) => y.weighted - x.weighted);
  const top = factors.filter((f) => f.weighted >= Math.max(3, factors[0].weighted * 0.6));
  const limiterLabel = factors[0]?.weighted >= 3 ? top.map((f) => f.label).join(" + ") : "None";

  return {
    time: h.time,
    score: Math.round(score),
    tier: tierFor(score),
    limiter: limiterLabel,
    factors,
  };
}

// ── Public entry ────────────────────────────────────────────────────────
function computeComfort(activity: Activity, ctx: ComfortContext): ActivityResult {
  const series: HourResult[] = ctx.hourly.slice(0, 7).map((h) => {
    const idx = ctx.airQuality.findIndex((a) => a.time === h.time);
    const aq = idx >= 0 ? ctx.airQuality[idx].usAqi : (ctx.airQuality[0]?.usAqi ?? null);
    return scoreHour(h, aq, activity, ctx);
  });
  const now: HourResult = series[0] ?? {
    time: "",
    score: 0,
    tier: "Dangerous",
    limiter: "No data",
    factors: [],
  };

  const best = series.reduce((a, b) => (b.score > a.score ? b : a), now);
  return { activity, now, best, series };
}

export function computeAllActivities(ctx: ComfortContext): ActivityResult[] {
  const activities: Activity[] = ["walk", "run", "bike", "hike", "calisthenics"];
  return activities.map((a) => computeComfort(a, ctx));
}

// ── Warning → restriction explainer (UI) ────────────────────────────────
export interface WarningRestriction {
  event: string;
  /** "Moderate" | "Severe" | "Extreme" - normalised severity label. */
  severityLabel: string;
  /** Plain-language effects, e.g. "Wind is counted as a major hazard". */
  effects: string[];
}

const SEV_LABEL: Record<number, string> = { 1: "Moderate", 2: "Severe", 3: "Extreme" };


export function describeWarningRestrictions(list: ActiveWarning[]): WarningRestriction[] {
  return normalizeWarnings(list).map((w) => {
    const effects: string[] = [];

    // Life-safety products first.
    if (/evacuation|shelter in place|tornado (warning|emergency)/i.test(w.event)) {
      effects.push("Outdoor exercise is not recommended - follow official instructions.");
      return { event: w.event, severityLabel: "Extreme", effects };
    }

    if (w.sev >= 3) {
      effects.push("Extreme alert in effect - conditions can be dangerous regardless of the score.");
    }

    const matched = WARNING_CATEGORIES.filter((c) => c.re.test(w.event));
    if (matched.length) {
      const categories = Array.from(new Set(matched.map((c) => LABELS[c.key].toLowerCase())));
      effects.push(
        `Take extra care with ${categories.join(" + ")} - readings may worsen quickly. ` +
          `The comfort score is based on measured conditions only and is not adjusted by this alert.`,
      );
    }

    if (!effects.length) effects.push("Advisory only - the comfort score is unaffected.");

    return { event: w.event, severityLabel: SEV_LABEL[w.sev] ?? "Moderate", effects };
  });
}
