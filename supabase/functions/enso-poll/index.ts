// enso-poll: scheduled refresh of the latest ENSO state.
// Writes to enso_state and posts the daily Climate Bot card (ENSO + ERA5 deviations).
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
import { createClient } from "npm:@supabase/supabase-js@2";
import { DAILY_URL, parseDailyN34 } from "./daily.ts";
import { SST_URL, parseWorldSst } from "./sst.ts";
import { ERA5_URL, CLIMATE_MARKER_PREFIX, buildClimateMessage, computeDeviations, parseEra5Csv, type ClimatePayload } from "./climate.ts";

const CLIMATE_BOT_ID = "00000000-0000-0000-0000-000000000003";

// Climate Bot: one card, replaced on each run. If ERA5 is unreachable the
// previous card's temperature values are kept and only ENSO is refreshed.
async function postClimate(supabase: any, enso: any) {
  const { data: prev } = await supabase.from("messages").select("id, content")
    .eq("user_id", CLIMATE_BOT_ID).order("created_at", { ascending: false }).limit(5);
  let temps: Omit<ClimatePayload, "baseline" | "enso"> | null = null;
  try {
    const res = await fetch(ERA5_URL, { headers: { "User-Agent": "StormCircle/1.0" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`era5 ${res.status}`);
    temps = computeDeviations(parseEra5Csv(await res.text()));
  } catch (e) {
    console.warn("[enso-poll] ERA5 failed, keeping last values:", e);
    const raw = prev?.[0]?.content?.split(CLIMATE_MARKER_PREFIX)[1]?.split("-->")[0];
    if (raw) { try { const old = JSON.parse(raw); temps = { daily: old.daily, month: old.month, year: old.year }; } catch { /* ignore */ } }
  }
  if (!temps) return;
  let sst: ClimatePayload["sst"] = null;
  try {
    const res = await fetch(SST_URL, { headers: { "User-Agent": "Mozilla/5.0 (compatible; StormCircle/1.0)" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`sst ${res.status}`);
    sst = parseWorldSst(await res.json());
  } catch (e) {
    console.warn("[enso-poll] SST failed, keeping last value:", e);
    const raw = prev?.[0]?.content?.split(CLIMATE_MARKER_PREFIX)[1]?.split("-->")[0];
    if (raw) { try { sst = JSON.parse(raw).sst ?? null; } catch { /* ignore */ } }
  }
  const payload: ClimatePayload = {
    baseline: "1850-1900", ...temps, sst,
    enso: enso ? { phase: enso.phase, lean: enso.lean, value: Number(enso.oni), label: enso.season } : null,
  };
  const { error } = await supabase.from("messages").insert({
    user_id: CLIMATE_BOT_ID, username: "Climate Bot", badge: "System", content: buildClimateMessage(payload),
  });
  if (error) { console.warn("[enso-poll] climate insert failed:", error); return; }
  const oldIds = (prev ?? []).map((m: any) => m.id);
  if (oldIds.length) await supabase.from("messages").delete().in("id", oldIds);
}

// Primary: daily OISST Niño 3.4 (see daily.ts). Fallback 0: CPC weekly OISSTv2 Niño-region SSTs (baseline 1991-2020). Rows:
//   DDMMMYYYY  N1+2 SST ANOM  N3 SST ANOM  N3.4 SST ANOM  N4 SST ANOM
// This is the most recent ENSO observation CPC publishes (updated Mondays).
const WEEKLY_URL = "https://www.cpc.ncep.noaa.gov/data/indices/wksst9120.for";
// Fallback 1: ERSSTv5 monthly Niño-region SSTs (official monthly product).
//   YR MON  N1+2 ANOM  N3 ANOM  N4 ANOM  N3.4 ANOM
const MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/data/indices/ersst5.nino.mth.91-20.ascii";
// Fallback 2: 3-month running ONI (also ERSSTv5, smoother).
const ONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt";

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function classify(v: number) {
  if (v >= 0.5) return { phase: "El Niño", lean: "warm" };
  if (v <= -0.5) return { phase: "La Niña", lean: "cool" };
  if (v > 0) return { phase: "Neutral", lean: "warm-leaning" };
  if (v < 0) return { phase: "Neutral", lean: "cool-leaning" };
  return { phase: "Neutral", lean: "neutral" };
}


// Weekly rows can print values without separating spaces when negative
// (e.g. "29.4-0.2"), so pull numbers with a regex rather than splitting.
async function fetchWeeklyN34() {
  const res = await fetch(WEEKLY_URL, { headers: { "User-Agent": "StratoOps/1.0" } });
  if (!res.ok) throw new Error(`weekly ${res.status}`);
  const lines = (await res.text()).split("\n").map((l) => l.trim()).filter(Boolean);
  const dataLines = lines.filter((l) => /^\d{2}[A-Z]{3}\d{4}/.test(l));
  const last = dataLines[dataLines.length - 1];
  if (!last) throw new Error("weekly: no data row");
  const week = last.slice(0, 9);
  const nums = (last.slice(9).match(/-?\d+\.\d+/g) ?? []).map(Number);
  if (nums.length < 8) throw new Error("weekly: short row");
  const anom = nums[5]; // Niño 3.4 anomaly (4th SST/ANOM pair is Niño 4)
  if (!isFinite(anom)) throw new Error("weekly: bad anom");
  const { phase, lean } = classify(anom);
  const day = week.slice(0, 2);
  const mon = week.slice(2, 5);
  const year = week.slice(5);
  const pretty = `week ending ${day} ${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${year}`;
  return {
    source: "weekly", region: "Niño 3.4", oni: anom, phase, lean,
    season: pretty, year,
  };
}


async function fetchDailyN34() {
  const res = await fetch(DAILY_URL, { headers: { "User-Agent": "Mozilla/5.0 (compatible; StratoOps/1.0)" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`daily ${res.status}`);
  const { anom, label, year } = parseDailyN34(await res.json());
  const { phase, lean } = classify(anom);
  return { source: "daily", region: "Niño 3.4", oni: anom, phase, lean, season: label, year };
}

async function fetchMonthlyN34() {
  const res = await fetch(MONTHLY_URL, { headers: { "User-Agent": "StratoOps/1.0" } });
  if (!res.ok) throw new Error(`monthly ${res.status}`);
  const lines = (await res.text()).split("\n").map((l) => l.trim()).filter(Boolean);
  // Last row that begins with a 4-digit year - last column pair is Niño 3.4.
  const dataLines = lines.filter((l) => /^\d{4}\s/.test(l));
  const last = dataLines[dataLines.length - 1];
  if (!last) throw new Error("monthly: no data row");
  const tok = last.split(/\s+/);
  if (tok.length < 10) throw new Error("monthly: short row");
  const year = parseInt(tok[0], 10);
  const month = parseInt(tok[1], 10);
  const anom = parseFloat(tok[9]); // Niño 3.4 anomaly
  if (!isFinite(anom)) throw new Error("monthly: bad anom");
  const { phase, lean } = classify(anom);
  return {
    source: "monthly", region: "Niño 3.4", oni: anom, phase, lean,
    season: `${MONTHS_SHORT[month - 1] ?? month} ${year}`, year: String(year),
  };
}

async function fetchONI() {
  const res = await fetch(ONI_URL, { headers: { "User-Agent": "StratoOps/1.0" } });
  if (!res.ok) throw new Error(`ONI ${res.status}`);
  const lines = (await res.text()).trim().split("\n").slice(1).filter(Boolean);
  const last = lines[lines.length - 1].trim().split(/\s+/);
  const anom = parseFloat(last[3]);
  if (!isFinite(anom)) throw new Error("ONI parse failed");
  const { phase, lean } = classify(anom);
  return { source: "oni", region: "ONI", oni: anom, phase, lean, season: last[0], year: last[1] };
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  const cronHeader = req.headers.get("x-cron-secret") ?? "";
  const authorized =
    auth === `Bearer ${SERVICE_KEY}` ||
    (CRON_SECRET && (cronHeader === CRON_SECRET || auth === `Bearer ${CRON_SECRET}`));
  if (!authorized) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY);
  try {
    let payload;
    try { payload = await fetchDailyN34(); }
    catch (e0) {
    console.warn("[enso-poll] daily failed, falling back to weekly:", e0);
    try { payload = await fetchWeeklyN34(); }
    catch (e1) {
      console.warn("[enso-poll] weekly failed, falling back to monthly:", e1);
      try { payload = await fetchMonthlyN34(); }
      catch (e2) { console.warn("[enso-poll] monthly failed, falling back to ONI:", e2); payload = await fetchONI(); }
    }
    }
    await supabase.from("enso_state").update({
      ...payload, last_run_at: new Date().toISOString(), last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", 1);
    try { await postClimate(supabase, payload); } catch (e) { console.error("[enso-poll] climate", e); }
    return new Response(JSON.stringify({ ok: true, ...payload }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[enso-poll]", e);
    await supabase.from("enso_state").update({
      last_run_at: new Date().toISOString(), last_error: String(e),
    }).eq("id", 1);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
