// notify-dispatch: scheduled evaluator for alert / WRS / outlook notifications.
//
// Runs every 5 minutes. For every user who opted in it resolves their saved
// hometown, checks:
//   • new NWS/MeteoAlarm alerts covering that point, and severity upgrades
//   • rapid WRS swings (default 15 points inside 30 minutes)
//   • SPC convective outlook at ENH or above (and any upgrade)
//   • SPC fire weather outlook at Elevated or above (and any change)
// Matching events are written to public.notifications (in-app inbox, realtime)
// and pushed to the user's registered browsers via Web Push.
import { createClient } from "npm:@supabase/supabase-js@2";
import { pointInGeom, type Geom } from "../_shared/geo.ts";
import clip from "npm:polygon-clipping@0.15.7";
import { bounds, cityCoverage, partialWarningBody } from "../_shared/cityCoverage.ts";
import { resolveCityBoundary } from "../_shared/cityBoundary.ts";
import { geocodeHometown } from "../_shared/hometownGeocode.ts";
import { fetchSounding, wrsFromSounding } from "../_shared/wrs-server.ts";
import { sendPush, type VapidKeys } from "../_shared/webpush.ts";
import { computeComfort, type Activity, type HourlyPoint } from "./comfort.ts";
import { aOrAn, feelWord } from "./feel.ts";


// Every outbound request (external APIs, database, push services) gets a hard
// timeout so one slow upstream cannot hold the worker until the runtime kills it.
const _fetch = globalThis.fetch;
// Database calls get a longer allowance than third-party APIs.
const DB_HOST = (() => { try { return new URL(Deno.env.get("SUPABASE_URL") ?? "").host; } catch { return ""; } })();
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let ms = 10_000;
  try { if (DB_HOST && new URL(url).host === DB_HOST) ms = 30_000; } catch { /* keep default */ }
  return _fetch(input, { signal: AbortSignal.timeout(ms), ...init });
}) as typeof fetch;
const safeFeatures = async (r: Response): Promise<any[]> => {
  try { return (await r.json())?.features ?? []; } catch (e) { console.warn("[notify-dispatch] outlook body", String(e)); return []; }
};

// Stop starting new users after this much wall time; unprocessed users keep
// their previous state and are picked up on the next 5-minute run.
const RUN_BUDGET_MS = 90_000;
const USER_CONCURRENCY = 6;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const SPC_URL =
  "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/1/query?where=1%3D1&outFields=LABEL,ISSUE&returnGeometry=true&f=geojson";
const FIRE_URL =
  "https://mapservices.weather.noaa.gov/vector/rest/services/fire_weather/SPC_firewx/MapServer/1/query?where=1%3D1&outFields=*&returnGeometry=true&f=geojson";

const SPC_RANK: Record<string, number> = { TSTM: 0, MRGL: 1, SLGT: 2, ENH: 3, MDT: 4, HIGH: 5 };
const SPC_LABEL: Record<string, string> = {
  ENH: "Enhanced risk", MDT: "Moderate risk", HIGH: "High risk",
};
const FIRE_DN: Record<number, string> = { 5: "ELEV", 8: "CRIT", 10: "EXTM" };
const FIRE_RANK: Record<string, number> = { NONE: 0, ELEV: 1, CRIT: 2, EXTM: 3 };
const FIRE_LABEL: Record<string, string> = {
  ELEV: "Elevated", CRIT: "Critical", EXTM: "Extreme",
};
const SEV_RANK: Record<string, number> = {
  Unknown: 0, Minor: 1, Moderate: 2, Severe: 3, Extreme: 4,
};

// Rate limits (per user).
const MAX_PER_HOUR = 10;
// Chat reports: how far back a first-time user is caught up on, and the
// radius that counts as "local" for scope = local.
const CHAT_LOOKBACK_MS = 15 * 60 * 1000;
const INACTIVE_MS = 7 * 24 * 60 * 60 * 1000;
const CHAT_LOCAL_RADIUS_KM = 150;
const WRS_COOLDOWN_MS = 60 * 60 * 1000;
const WRS_WINDOW_MS = 30 * 60 * 1000;

interface Pending {
  title: string;
  body: string;
  category: string;
  severity: string | null;
  dedupe: string;
  payload: Record<string, unknown>;
}

// ─── helpers ────────────────────────────────────────────────────────────────

const geocode = geocodeHometown;

/** Great-circle distance in km. */
function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** True when the user's local hour falls inside their quiet-hours window. */
function inQuietHours(tz: string | null, start: number | null, end: number | null): boolean {
  if (start == null || end == null) return false;
  let hour: number;
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-US", {
        hour: "numeric", hour12: false, timeZone: tz || "UTC",
      }).format(new Date()),
    );
  } catch {
    hour = new Date().getUTCHours();
  }
  return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
}

// ─── same-day recap ─────────────────────────────────────────────────────────

const ACTIVITIES: Activity[] = ["walk", "run", "bike", "hike", "calisthenics"];
const ACTIVITY_LABEL: Record<Activity, string> = {
  walk: "Walk", run: "Run", bike: "Bike", hike: "Hike", calisthenics: "Calisthenics",
};

interface TomorrowForecast {
  date: string;
  hours: HourlyPoint[]; // local-time hours of the recap day, 00..23
}

/** Local hour and YYYY-MM-DD in the user's timezone. */
function localHourDate(tz: string | null): { hour: number; date: string } {
  const d = new Date();
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "numeric", hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return { hour: Number(get("hour")) % 24, date: `${get("year")}-${get("month")}-${get("day")}` };
  } catch {
    return { hour: d.getUTCHours(), date: d.toISOString().slice(0, 10) };
  }
}

async function fetchToday(lat: number, lon: number): Promise<TomorrowForecast | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,` +
      `precipitation,wind_speed_10m,wind_gusts_10m,uv_index,weather_code,cloud_cover` +
      `&wind_speed_unit=ms&timezone=auto&forecast_days=1`;
    const ctrl = AbortSignal.timeout(8000);
    const res = await fetch(url, { signal: ctrl });
    if (!res.ok) return null;
    const j = await res.json();
    const h = j?.hourly;
    if (!h?.time?.length) return null;
    const times: string[] = h.time;
    const date = times[0].slice(0, 10);
    const hours: HourlyPoint[] = [];
    times.forEach((t, i) => {
      if (!t.startsWith(date)) return;
      hours.push({
        time: t,
        temperature: h.temperature_2m?.[i] ?? null,
        apparentTemperature: h.apparent_temperature?.[i] ?? null,
        humidity: h.relative_humidity_2m?.[i] ?? null,
        precipProbability: h.precipitation_probability?.[i] ?? null,
        precipMm: h.precipitation?.[i] ?? null,
        windSpeed: h.wind_speed_10m?.[i] ?? null,
        windGusts: h.wind_gusts_10m?.[i] ?? null,
        uvIndex: h.uv_index?.[i] ?? null,
        weatherCode: h.weather_code?.[i] ?? null,
        cloudCover: h.cloud_cover?.[i] ?? null,
      });
    });
    return hours.length ? { date, hours } : null;
  } catch {
    return null;
  }
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const maxOf = (xs: number[]) => (xs.length ? Math.max(...xs) : null);
const hourOf = (t: string) => Number(t.slice(11, 13));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-09-28" -> "Sep 28" (the string is already local, so no timezone parsing). */
const shortDate = (iso: string) => {
  const m = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10));
  return `${MONTHS[(m || 1) - 1]} ${d || 1}`;
};



/** Beaufort wording from sustained wind in m/s. */
function beaufort(ms: number): string {
  const scale: Array<[number, string]> = [
    [0.5, "calm winds"], [1.6, "light air"], [3.4, "a light breeze"], [5.5, "a gentle breeze"],
    [8.0, "a moderate breeze"], [10.8, "a fresh breeze"], [13.9, "a strong breeze"],
    [17.2, "near-gale winds"], [20.8, "gale-force winds"], [24.5, "strong gale-force winds"],
    [28.5, "storm-force winds"], [32.7, "violent storm-force winds"],
  ];
  for (const [lim, w] of scale) if (ms < lim) return w;
  return "hurricane-force winds";
}

function uvWord(uv: number): string {
  if (uv < 3) return "low UV";
  if (uv < 6) return "moderate UV";
  if (uv < 8) return "high UV";
  if (uv < 11) return "very high UV";
  return "extreme UV";
}

/** Verbal sky description from mean cloud cover (%). */
function cloudWord(pct: number): string {
  if (pct < 10) return "clear skies";
  if (pct < 30) return "mostly clear skies";
  if (pct < 60) return "partly cloudy skies";
  if (pct < 85) return "mostly cloudy skies";
  return "overcast skies";
}

function rainPhrase(prob: number, maxRate: number): string {
  if (prob < 20 || maxRate < 0.1) return "no rain expected";
  const chance = prob < 40 ? "a low" : prob < 70 ? "a medium" : "a high";
  const kind = maxRate < 2.5 ? "light" : maxRate < 7.6 ? "mild" : maxRate < 30 ? "heavy" : "torrential";
  return `${chance} chance of ${kind} rain`;
}

function buildRecap(fc: TomorrowForecast, acts: Activity[], fromHour: number): { body: string } {
  const num = (v: number | null): v is number => v != null && Number.isFinite(v);
  const feelIn = (lo: number, hi: number) =>
    avg(fc.hours.filter((h) => hourOf(h.time) >= lo && hourOf(h.time) < hi)
      .map((h) => h.apparentTemperature).filter(num));
  // Only describe and suggest hours that are still ahead of the send time.
  const morning = fromHour < 11 ? feelIn(Math.max(6, fromHour), 12) : null;
  const afternoon = feelIn(Math.max(12, fromHour), 18);
  let feel = "";
  if (morning != null && afternoon != null) {
    const m = feelWord(morning), a = feelWord(afternoon);
    feel = m === a
      ? `${aOrAn(m)} ${m} day`
      : `${aOrAn(m)} ${m} morning turning into ${aOrAn(a)} ${a} afternoon`;
  } else if (afternoon != null) {
    feel = `${aOrAn(feelWord(afternoon))} ${feelWord(afternoon)} afternoon`;
  } else if (morning != null) {
    feel = `${aOrAn(feelWord(morning))} ${feelWord(morning)} day`;
  }

  // Cloud cover, split morning/afternoon like the temperature phrase.
  const cloudIn = (lo: number, hi: number) =>
    avg(fc.hours.filter((h) => hourOf(h.time) >= lo && hourOf(h.time) < hi)
      .map((h) => h.cloudCover ?? null).filter(num));
  const cloudMorning = fromHour < 11 ? cloudIn(Math.max(6, fromHour), 12) : null;
  const cloudAfternoon = cloudIn(Math.max(12, fromHour), 18);
  let cloud = "";
  if (cloudMorning != null && cloudAfternoon != null) {
    const m = cloudWord(cloudMorning), a = cloudWord(cloudAfternoon);
    cloud = m === a
      ? `${m} all day`
      : `${m} in the morning turning ${a.replace(/ skies$/, "")} by afternoon`;
  } else if (cloudAfternoon != null) {
    cloud = `${cloudWord(cloudAfternoon)} this afternoon`;
  } else if (cloudMorning != null) {
    cloud = `${cloudWord(cloudMorning)} today`;
  }

  const wind = maxOf(fc.hours.map((h) => h.windSpeed).filter(num));
  const uv = maxOf(fc.hours.map((h) => h.uvIndex).filter(num));
  const prob = maxOf(fc.hours.map((h) => h.precipProbability).filter(num)) ?? 0;
  const rate = maxOf(fc.hours.map((h) => h.precipMm).filter(num)) ?? 0;

  const bits = [feel, cloud, wind != null ? beaufort(wind) : "", uv != null ? uvWord(uv) : "", rainPhrase(prob, rate)]
    .filter(Boolean);
  let body = bits.length
    ? bits.slice(0, -1).join(", ") + (bits.length > 1 ? ", and " : "") + bits[bits.length - 1] + "."
    : "Forecast unavailable.";
  body = body.charAt(0).toUpperCase() + body.slice(1);

  if (acts.length) {
    const daytime = fc.hours.filter((h) => hourOf(h.time) >= Math.max(5, fromHour) && hourOf(h.time) <= 21);
    const lines: string[] = [];
    for (const act of acts) {
      const res = computeComfort(act, {
        hourly: daytime, airQuality: [], activeWarnings: [], spcRisk: "NONE", fireRisk: "NONE", wrs: 0,
      }, daytime.length);
      const s = res.series;
      let bestI = -1, bestScore = -1;
      for (let i = 0; i + 1 < s.length; i++) {
        const v = (s[i].score + s[i + 1].score) / 2;
        if (v > bestScore) { bestScore = v; bestI = i; }
      }
      if (bestI < 0) continue;
      const start = hourOf(daytime[bestI].time);
      const pad = (n: number) => String(n % 24).padStart(2, "0");
      lines.push(`${ACTIVITY_LABEL[act]} ${pad(start)}:00-${pad(start + 2)}:00 (${Math.round(bestScore)})`);
    }
    if (lines.length) body += `\nBest times: ${lines.join(", ")}.`;
  }
  return { body };
}

// ─── entrypoint ─────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  const cronHeader = req.headers.get("x-cron-secret") ?? "";
  const authorized = auth === `Bearer ${SERVICE_KEY}` ||
    (CRON_SECRET && (cronHeader === CRON_SECRET || auth === `Bearer ${CRON_SECRET}`));
  // Scoped runs ("chat" / "alerts") are kicked the moment new data lands and
  // only do the cheap work for that category. The cron sweep runs "full".
  let mode: "full" | "chat" | "alerts" = "full";
  try {
    const b = await req.json();
    if (b?.mode === "chat" || b?.mode === "alerts") mode = b.mode;
  } catch { /* empty body = full sweep */ }
  const doFull = mode === "full";
  const doAlerts = mode !== "chat";
  const doChat = mode !== "alerts";

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY);

  // Chat kicks come from a database trigger using the public key, so they are
  // allowed without the cron secret but bail out unless a real report just landed.
  if (!authorized) {
    const fresh = mode === "chat" && (await supabase
      .from("messages").select("id", { count: "exact", head: true })
      .neq("badge", "System")
      .gte("created_at", new Date(Date.now() - 60_000).toISOString())).count;
    if (!fresh) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  let vapid: VapidKeys | null = null;
  try {
    const jwk = Deno.env.get("VAPID_PRIVATE_JWK");
    const pub = Deno.env.get("VAPID_PUBLIC_KEY");
    const sub = Deno.env.get("VAPID_SUBJECT");
    if (jwk && pub && sub) vapid = { privateJwk: JSON.parse(jwk), publicKey: pub, subject: sub };
  } catch { vapid = null; }

  try {
    // 1. Users who opted in, with their saved hometown.
    const { data: allPrefs } = await supabase
      .from("notification_prefs")
      .select("*")
      .eq("enabled", true);
    const prefs = (allPrefs ?? []).filter((p) =>
      mode === "chat" ? p.chat_messages : mode === "alerts" ? (p.alerts_new || p.alerts_upgrade) : true
    );
    if (!prefs?.length) {
      return new Response(JSON.stringify({ ok: true, users: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userIds = prefs.map((p) => p.user_id);
    const [{ data: profiles }, { data: states }] = await Promise.all([
      supabase.from("profiles").select("id, username, location, last_active_at").in("id", userIds),
      supabase.from("notification_state").select("*").in("user_id", userIds),
    ]);
    // Chat: read only after the oldest subscriber cursor (max 60 min back).
    let chatSinceMs = Date.now() - CHAT_LOOKBACK_MS;
    for (const s of states ?? []) {
      if (s.last_chat_at) chatSinceMs = Math.min(chatSinceMs, new Date(s.last_chat_at).getTime());
    }
    chatSinceMs = Math.max(chatSinceMs, Date.now() - 60 * 60 * 1000);
    const { data: chatRows } = doChat
      ? await supabase
        .from("messages")
        .select("id, user_id, username, content, created_at, place_lat, place_lon")
        .neq("badge", "System")
        .gt("created_at", new Date(chatSinceMs).toISOString())
        .order("created_at", { ascending: true })
      : { data: [] as never[] };
    const chatMessages = chatRows ?? [];

    const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
    const stateById = new Map((states ?? []).map((s) => [s.user_id, s]));

    // 2. Outlook layers, fetched once per run and shared by all users.
    const [spcRes, fireRes] = doFull
      ? await Promise.allSettled([fetch(SPC_URL), fetch(FIRE_URL)])
      : [{ status: "rejected" as const, reason: null }, { status: "rejected" as const, reason: null }];
    const spcFeats: Array<{ properties: Record<string, unknown>; geometry: Geom }> =
      spcRes.status === "fulfilled" && spcRes.value.ok ? await safeFeatures(spcRes.value) : [];
    const fireFeats: Array<{ properties: Record<string, unknown>; geometry: Geom }> =
      fireRes.status === "fulfilled" && fireRes.value.ok ? await safeFeatures(fireRes.value) : [];

    const now = Date.now();

    const geoCache = new Map<string, { lat: number; lon: number } | null>();
    const boundaryCache = new Map<string, Geom | null>();
    const boundaryStarted = Date.now();
    const wrsCache = new Map<string, number | null>();
    const forecastCache = new Map<string, TomorrowForecast | null>();
    let delivered = 0;

    // Resolve every subscriber's hometown point up front, so alert geometry
    // can be streamed once and matched against all of them.
    const points = new Map<string, { lat: number; lon: number }>();
    for (const pref of prefs) {
      const prof = profileById.get(pref.user_id);
      // Users away for 7+ days get no notifications (they are signed out on
      // return). Without a point, processUser skips them entirely.
      if (prof?.last_active_at && now - new Date(prof.last_active_at).getTime() > INACTIVE_MS) continue;
      const location = prof?.location ?? null;
      if (!location) continue;
      if (!geoCache.has(location)) geoCache.set(location, await geocode(location));
      const pt = geoCache.get(location);
      if (pt) {
        points.set(pref.user_id, pt);
        if (doAlerts && !boundaryCache.has(location) && Date.now() - boundaryStarted < 20_000) {
          try { boundaryCache.set(location, await resolveCityBoundary(supabase, location, pt)); }
          catch (e) { console.warn("[notify-dispatch] city outline unavailable", String(e)); boundaryCache.set(location, null); }
        }
      }
    }

    // PERF: the alert table carries ~16MB of GeoJSON. Loading it whole killed
    // the worker (HTTP 546). Stream it in small pages, keep only the matches
    // per user, and let each page be garbage collected.
    interface CoveringAlert {
      alert_id: string;
      event: string | null;
      severity: string | null;
      headline: string | null;
      area_desc: string | null;
      partial: boolean;
    }
    const coveringByUser = new Map<string, CoveringAlert[]>();
    if (points.size && doAlerts) {
      // PERF: ask the database only for alerts whose bounding box contains
      // each distinct subscriber point (bbox columns are kept by a trigger),
      // then run the exact polygon test on those few candidates.
      const usersByPoint = new Map<string, { lat: number; lon: number; city: Geom | null; uids: string[] }>();
      for (const [uid, pt] of points) {
        const location = profileById.get(uid)?.location ?? "";
        const k = location || `${pt.lat.toFixed(4)},${pt.lon.toFixed(4)}`;
        const e = usersByPoint.get(k) ?? { lat: pt.lat, lon: pt.lon, city: boundaryCache.get(location) ?? null, uids: [] };
        e.uids.push(uid);
        usersByPoint.set(k, e);
      }
      const nowIso = new Date().toISOString();
      const entries = [...usersByPoint.values()];
      const CONC = 4;
      for (let i = 0; i < entries.length; i += CONC) {
        await Promise.all(entries.slice(i, i + CONC).map(async (e) => {
          const box = e.city ? bounds(e.city) : { minLon: e.lon, maxLon: e.lon, minLat: e.lat, maxLat: e.lat };
          const { data: cands, error: cErr } = await supabase
            .from("active_alerts")
            .select("alert_id, event, severity, headline, area_desc, expires_at, geometry")
            .lte("bbox_min_lon", box.maxLon).gte("bbox_max_lon", box.minLon)
            .lte("bbox_min_lat", box.maxLat).gte("bbox_max_lat", box.minLat)
            .or(`expires_at.is.null,expires_at.gte.${nowIso}`)
            .limit(200);
          if (cErr) {
            console.error("[notify-dispatch] alert candidates failed", cErr.message);
            return;
          }
          for (const a of cands ?? []) {
            if (a.expires_at && new Date(a.expires_at).getTime() <= now) continue;
            const coverage = cityCoverage(e.city, a.geometry as unknown as Geom, e, clip);
            if (coverage === "none") continue;
            for (const uid of e.uids) {
              const list = coveringByUser.get(uid) ?? [];
              list.push({
                alert_id: a.alert_id,
                event: a.event,
                severity: a.severity,
                headline: a.headline,
                area_desc: a.area_desc,
                partial: coverage === "partial",
              });
              coveringByUser.set(uid, list);
            }
          }
        }));
      }
    }

    const processUser = async (pref: (typeof prefs)[number]): Promise<void> => {
      const profile = profileById.get(pref.user_id);
      const location = profile?.location ?? null;
      if (!location) return;

      const pt = points.get(pref.user_id);
      if (!pt) return;

      const state = stateById.get(pref.user_id) ?? null;
      const pending: Pending[] = [];
      const cityLabel = location.split(",")[0]?.trim() || location;

      // ── 2a. Alerts covering the hometown point ──────────────────────────
      const covering = coveringByUser.get(pref.user_id) ?? [];
      const prevAlerts = (state?.active_alerts ?? {}) as Record<string, string>;
      const nextAlerts: Record<string, string> = doAlerts ? {} : { ...prevAlerts };
      for (const a of covering) {
        const sev = a.severity ?? "Unknown";
        nextAlerts[a.alert_id] = sev;
        const prevSev = prevAlerts[a.alert_id];
        if (prevSev === undefined) {
          if (pref.alerts_new) {
            pending.push({
              title: `${a.event ?? "Weather alert"} - ${cityLabel}`,
              body: a.partial ? partialWarningBody(a.event ?? "Weather warning", cityLabel) : a.headline || a.area_desc || `${a.event} in effect for your area.`,
              category: "alert_new",
              severity: sev,
              dedupe: `alert:new:${a.alert_id}`,
              payload: { alertId: a.alert_id, event: a.event, severity: sev, partial: a.partial, url: `/warnings/${encodeURIComponent(a.alert_id)}${a.partial ? "?partial=1" : ""}` },
            });
          }
        } else if (pref.alerts_upgrade && (SEV_RANK[sev] ?? 0) > (SEV_RANK[prevSev] ?? 0)) {
          pending.push({
            title: `${a.event ?? "Alert"} upgraded to ${sev}`,
            body: a.partial ? `${a.event} severity increased in your area, and covers ${cityLabel} partially. Click for more information.` : a.headline || `${a.event} severity increased in ${cityLabel}.`,
            category: "alert_upgrade",
            severity: sev,
            dedupe: `alert:upg:${a.alert_id}:${sev}`,
            payload: { alertId: a.alert_id, event: a.event, severity: sev, partial: a.partial, url: `/warnings/${encodeURIComponent(a.alert_id)}${a.partial ? "?partial=1" : ""}` },
          });
        }
      }

      // ── 2b. WRS swings ──────────────────────────────────────────────────
      const key = `${pt.lat.toFixed(2)},${pt.lon.toFixed(2)}`;
      if (doFull && !wrsCache.has(key)) {
        const s = await fetchSounding(pt.lat, pt.lon);
        wrsCache.set(key, s ? wrsFromSounding(s) : null);
      }
      const wrs = wrsCache.get(key) ?? null;
      if (wrs != null && pref.wrs_swings) {
        const prev = state?.last_wrs != null ? Number(state.last_wrs) : null;
        const prevAt = state?.last_wrs_at ? new Date(state.last_wrs_at).getTime() : 0;
        const lastNotified = state?.last_wrs_notified_at
          ? new Date(state.last_wrs_notified_at).getTime()
          : 0;
        const delta = prev != null ? wrs - prev : 0;
        const fresh = now - prevAt <= WRS_WINDOW_MS;
        if (
          prev != null && fresh &&
          Math.abs(delta) >= (pref.wrs_delta ?? 15) &&
          now - lastNotified >= WRS_COOLDOWN_MS
        ) {
          const dir = delta > 0 ? "rising" : "easing";
          pending.push({
            title: `Storm risk ${dir} in ${cityLabel}`,
            body: `Weather Risk Score moved ${delta > 0 ? "+" : ""}${Math.round(delta)} points to ${wrs}/100.`,
            category: "wrs_swing",
            severity: wrs >= 60 ? "Severe" : "Moderate",
            dedupe: `wrs:${new Date().toISOString().slice(0, 13)}:${wrs}`,
            payload: { wrs, delta: Math.round(delta) },
          });
        }
      }

      // ── 2c. SPC convective outlook ──────────────────────────────────────
      let spcLevel = "NONE";
      for (const f of spcFeats) {
        const label = String(f.properties?.label ?? f.properties?.LABEL ?? "").toUpperCase();
        if (!(label in SPC_RANK)) continue;
        if (!pointInGeom(pt.lon, pt.lat, f.geometry)) continue;
        if ((SPC_RANK[label] ?? -1) > (SPC_RANK[spcLevel] ?? -1)) spcLevel = label;
      }
      if (pref.spc_outlook && (SPC_RANK[spcLevel] ?? -1) >= 3) {
        const prev = state?.last_spc ?? "NONE";
        if ((SPC_RANK[spcLevel] ?? -1) > (SPC_RANK[prev] ?? -1)) {
          pending.push({
            title: `SPC ${SPC_LABEL[spcLevel] ?? spcLevel} - ${cityLabel}`,
            body: `Your area is now in an SPC ${(SPC_LABEL[spcLevel] ?? spcLevel).toLowerCase()} for severe thunderstorms.`,
            category: "spc_outlook",
            severity: spcLevel === "HIGH" ? "Extreme" : "Severe",
            dedupe: `spc:${new Date().toISOString().slice(0, 10)}:${spcLevel}`,
            payload: { level: spcLevel },
          });
        }
      }

      // ── 2d. Fire weather outlook ────────────────────────────────────────
      let fireLevel = "NONE";
      for (const f of fireFeats) {
        const lvl = FIRE_DN[Number(f.properties?.dn)];
        if (!lvl) continue;
        if (!pointInGeom(pt.lon, pt.lat, f.geometry)) continue;
        if (FIRE_RANK[lvl] > FIRE_RANK[fireLevel]) fireLevel = lvl;
      }
      if (pref.fire_outlook && fireLevel !== "NONE" && fireLevel !== (state?.last_fire ?? "NONE")) {
        pending.push({
          title: `${FIRE_LABEL[fireLevel]} fire weather - ${cityLabel}`,
          body: `SPC lists your area at ${FIRE_LABEL[fireLevel].toLowerCase()} fire weather risk today.`,
          category: "fire_outlook",
          severity: fireLevel === "EXTM" ? "Extreme" : "Severe",
          dedupe: `fire:${new Date().toISOString().slice(0, 10)}:${fireLevel}`,
          payload: { level: fireLevel },
        });
      }

      // ── 2e. Chat reports (all / local) ─────────────────────────
      const chatCutoff = state?.last_chat_at
        ? new Date(state.last_chat_at).getTime()
        : now - CHAT_LOOKBACK_MS;
      let freshChat: typeof chatMessages = [];
      if (pref.chat_messages && doChat) {
        freshChat = chatMessages.filter((m) => {
          if (m.user_id === pref.user_id) return false;
          if (new Date(m.created_at as string).getTime() <= chatCutoff) return false;
          if (pref.chat_scope !== "local") return true;
          if (m.place_lat == null || m.place_lon == null) return false;
          return haversineKm(pt.lat, pt.lon, Number(m.place_lat), Number(m.place_lon)) <=
            CHAT_LOCAL_RADIUS_KM;
        });
        if (freshChat.length) {
          const latest = freshChat[freshChat.length - 1];
          const extra = freshChat.length - 1;
          pending.push({
            title: freshChat.length === 1
              ? `New chat report from ${latest.username}`
              : `${freshChat.length} new chat reports`,
            body: extra > 0
              ? `${latest.username}: ${latest.content} (+${extra} more)`
              : `${latest.username}: ${latest.content}`,
            category: "chat_message",
            severity: null,
            dedupe: `chat:${pref.user_id}:${latest.id}`,
            payload: { messageId: latest.id, count: freshChat.length, scope: pref.chat_scope },
          });
        }
      }

      // ── 2f. Same-day weather recap (once per local day at chosen hour) ──
      let recapDate: string | null = state?.last_recap_date ?? null;
      if (pref.daily_recap && doFull) {
        const { hour, date } = localHourDate(pref.timezone);
        const target = pref.recap_hour ?? 7;
        // Send at the first run at/after the chosen hour, unless quiet hours
        // are active. Quiet hours postpone rather than consume the recap, so
        // it still goes out once the quiet window ends.
        const quietNow = inQuietHours(pref.timezone, pref.quiet_start, pref.quiet_end);
        if (hour >= target && !quietNow && recapDate !== date) {
          const fkey = `${pt.lat.toFixed(2)},${pt.lon.toFixed(2)}`;
          if (!forecastCache.has(fkey)) forecastCache.set(fkey, await fetchToday(pt.lat, pt.lon));
          const fc = forecastCache.get(fkey);
          if (fc) {
            const acts = pref.recap_exercise
              ? ((pref.recap_activities ?? []) as string[]).filter((a): a is Activity =>
                ACTIVITIES.includes(a as Activity))
              : [];
            const { body } = buildRecap(fc, acts, hour + 1);
            pending.push({
              title: `Today, ${shortDate(fc.date)} in ${cityLabel}`,
              body,
              category: "daily_recap",
              severity: null,
              dedupe: `recap:${date}`,
              payload: { date: fc.date },
            });
            recapDate = date;
          }
        }
      }

      // ── 3. Persist the snapshot only AFTER delivery, so a run killed
      //       mid-way never marks alerts as seen without notifying.
      const wrsChanged = wrs != null;
      const notifiedWrs = pending.some((p) => p.category === "wrs_swing");
      const persist = async () => {
        const next = {
          user_id: pref.user_id,
          last_wrs: wrsChanged ? wrs : state?.last_wrs ?? null,
          last_wrs_at: wrsChanged ? new Date().toISOString() : state?.last_wrs_at ?? null,
          last_wrs_notified_at: notifiedWrs
            ? new Date().toISOString()
            : state?.last_wrs_notified_at ?? null,
          last_spc: doFull ? spcLevel : state?.last_spc ?? null,
          last_fire: doFull ? fireLevel : state?.last_fire ?? null,
          active_alerts: nextAlerts,
          last_chat_at: freshChat.length
            ? freshChat[freshChat.length - 1].created_at
            : state?.last_chat_at ?? new Date(now - CHAT_LOOKBACK_MS).toISOString(),
          last_recap_date: recapDate,
        };
        // PERF: skip the write when nothing meaningful changed. last_wrs_at
        // only matters when the score itself moved.
        if (state && !notifiedWrs) {
          const sameAlerts = JSON.stringify(Object.entries(next.active_alerts).sort()) ===
            JSON.stringify(Object.entries((state.active_alerts ?? {}) as Record<string, string>).sort());
          // Same score keeps the old baseline only while it is still well
          // inside the swing window, so swing detection behaves as before.
          const baselineAge = state.last_wrs_at ? now - new Date(state.last_wrs_at).getTime() : Infinity;
          const sameWrs = !wrsChanged ||
            (Number(state.last_wrs) === Number(wrs) && baselineAge < WRS_WINDOW_MS / 2);
          if (
            sameAlerts && sameWrs &&
            next.last_spc === state.last_spc && next.last_fire === state.last_fire &&
            next.last_chat_at === state.last_chat_at &&
            next.last_recap_date === state.last_recap_date
          ) return;
          if (sameWrs) {
            next.last_wrs = state.last_wrs;
            next.last_wrs_at = state.last_wrs_at;
          }
        }
        const { error: stErr } = await supabase.from("notification_state").upsert({
          ...next,
          updated_at: new Date().toISOString(),
        });
        if (stErr) console.error("[notify-dispatch] state save failed", stErr.message);
      };

      if (!pending.length) return persist();

      // Quiet hours suppress delivery (state is still tracked above).
      if (inQuietHours(pref.timezone, pref.quiet_start, pref.quiet_end)) return persist();

      // Hourly cap.
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", pref.user_id)
        .gte("created_at", new Date(now - 60 * 60 * 1000).toISOString());
      let budget = Math.max(0, MAX_PER_HOUR - (count ?? 0));
      if (!budget) return persist();

      const { data: subs } = await supabase
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth_key")
        .eq("user_id", pref.user_id);

      for (const item of pending) {
        if (!budget) break;
        const { data: inserted, error } = await supabase
          .from("notifications")
          .insert({
            user_id: pref.user_id,
            title: item.title,
            body: item.body,
            category: item.category,
            severity: item.severity,
            payload: item.payload,
            dedupe_key: item.dedupe,
          })
          .select("id")
          .maybeSingle();
        // Unique violation = already delivered for this dedupe key.
        if (error || !inserted) continue;
        budget--;
        delivered++;

        if (!vapid || !subs?.length) continue;
        const body = JSON.stringify({
          title: item.title,
          body: item.body,
          category: item.category,
          severity: item.severity,
          id: inserted.id,
          url: typeof item.payload.url === "string" ? item.payload.url : "/",
        });
        for (const s of subs) {
          try {
            const r = await sendPush(
              { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key },
              body,
              vapid,
            );
            if (r.expired) await supabase.from("push_subscriptions").delete().eq("id", s.id);
          } catch (e) {
            console.error("[notify-dispatch] push failed", String(e));
          }
        }
      }
      await persist();
    };

    // Bounded concurrency plus a wall-clock budget keep the run well inside
    // the runtime limit as the subscriber list grows.
    const started = Date.now();
    let cursor = 0, skipped = 0;
    const worker = async () => {
      while (cursor < prefs.length) {
        const pref = prefs[cursor++];
        if (Date.now() - started > RUN_BUDGET_MS) { skipped++; continue; }
        try {
          await processUser(pref);
        } catch (e) {
          console.error("[notify-dispatch] user failed", pref.user_id, String(e));
        }
      }
    };
    await Promise.all(Array.from({ length: USER_CONCURRENCY }, worker));
    if (skipped) console.warn(`[notify-dispatch] budget hit, ${skipped} users deferred`);

    return new Response(JSON.stringify({ ok: true, mode, users: prefs.length, delivered }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[notify-dispatch] failed", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
