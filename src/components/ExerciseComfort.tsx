/**
 * ExerciseComfort - modal panel that scores outdoor activity comfort for the
 * user's home city over the next 6 hours. Reachable from a top-center button
 * on desktop and a bottom-nav icon on mobile.
 *
 * Score model lives in `@/lib/exerciseComfort`. This component only wires
 * data sources together:
 *   • Home city coords via `useHomeCityRisk` (already used elsewhere, so this
 *     component doesn't trigger a second geocode).
 *   • 6-hour weather + AQ via `useExerciseComfortData`.
 *   • Active alerts that CONTAIN the home point via `useWarningPolygons`
 *     (deduped by event, mirroring `CurrentLocationHazards`).
 *   • SPC categorical, SPC fire outlook, and WRS threat via existing hooks.
 */
import { useMemo, useState } from "react";
import { AlertTriangle, Bike, ChevronDown, Dumbbell, Footprints, Mountain, PersonStanding, X } from "lucide-react";

import FloatingWindow from "@/components/desktop/FloatingWindow";
import { useAuth } from "@/hooks/useAuth";
import { useMobile } from "@/hooks/useMobile";
import { useHomeCityRisk } from "@/hooks/useHomeCityRisk";
import { useHometownCoords } from "@/hooks/useHometownCoords";
import { useWarningCoords } from "@/hooks/useWarningCoords";
import { useHomeCityFireRisk } from "@/hooks/useHomeCityFireRisk";
import { useWarningPolygons } from "@/hooks/useWarningPolygons";
import { warningCoversPoint } from "../../supabase/functions/_shared/geo";
import WRSForecastSlider from "@/components/WRSForecastSlider";
import { useExerciseComfortData } from "@/hooks/useExerciseComfortData";
import { useUnitSystem } from "@/hooks/useUnitSystem";
import {
  computeAllActivities,
  describeWarningRestrictions,
  type Activity,
  type ActivityResult,
  type ComfortTier,
} from "@/lib/exerciseComfort";

interface Props {
  open: boolean;
  onClose: () => void;
  /** WRS threat number (0–100) from the caller. Optional; defaults to 0. */
  wrs?: number;
}

const TIER_COLOR: Record<ComfortTier, string> = {
  Ideal: "#00ff88",
  Good: "#a3e635",
  Fair: "#facc15",
  Poor: "#fb923c",
  Dangerous: "#ff4d4d",
};

const ACTIVITY_META: Record<Activity, { label: string; Icon: typeof Bike }> = {
  walk: { label: "Walk", Icon: Footprints },
  run: { label: "Run", Icon: PersonStanding },
  bike: { label: "Bike", Icon: Bike },
  hike: { label: "Hike", Icon: Mountain },
  calisthenics: { label: "Calisthenics", Icon: Dumbbell },
};

// Palette for the single-line contribution bar (mirrors the desktop WRS
// "Physical Parameters" strip).
const FACTOR_COLORS = ["#ff4d4d", "#ff9d00", "#facc15", "#00e5ff", "#00ff88", "#a78bfa", "#f472b6"];

function ScoreRow({ r }: { r: ActivityResult }) {
  const [open, setOpen] = useState(false);
  const meta = ACTIVITY_META[r.activity];
  const Icon = meta.Icon;
  const color = TIER_COLOR[r.now.tier];
  const bestColor = TIER_COLOR[r.best.tier];
  const bestTimeLabel = (() => {
    if (!r.best.time || r.best.time === r.now.time) return "this hour";
    // "2026-07-01T14:00" → "14:00Z"
    return r.best.time.slice(11, 16) + "Z";
  })();

  // Every factor is shown, even at 1.00, so the multiplicative maths is legible.
  const factors = r.now.factors;

  return (
    <div style={{ borderTop: "1px solid rgba(255,157,0,0.15)" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          width: "100%",
          display: "grid",
          gridTemplateColumns: "auto 1fr auto auto",
          gap: "12px",
          alignItems: "center",
          padding: "12px 14px",
          background: open ? "rgba(255,157,0,0.05)" : "transparent",
          border: "none",
          textAlign: "left",
          color: "inherit",
          font: "inherit",
          cursor: "pointer",
        }}
      >
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 8,
            border: `1px solid ${color}66`,
            background: `${color}12`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color,
            flexShrink: 0,
          }}
        >
          <Icon size={22} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 700, letterSpacing: "0.03em" }}>{meta.label.toUpperCase()}</span>
            <span style={{ fontSize: 11, color: "#a1a1aa" }}>
              best next 6 h:{" "}
              <span style={{ color: bestColor, fontWeight: 700 }}>
                {r.best.score} {r.best.tier}
              </span>{" "}
              @ {bestTimeLabel}
            </span>
          </div>
          <div
            style={{
              fontSize: 10.5,
              color: "#d4d4d8",
              marginTop: 3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={r.now.limiter}
          >
            Limiter: <span style={{ color }}>{r.now.limiter}</span>
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1 }}>{r.now.score}</div>
          <div style={{ fontSize: 10, color, textTransform: "uppercase", letterSpacing: "0.08em" }}>{r.now.tier}</div>
        </div>
        <ChevronDown
          size={16}
          style={{
            color: "#a1a1aa",
            flexShrink: 0,
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 200ms ease",
          }}
        />
      </button>

      {open && (
        <div style={{ padding: "0 12px 12px 12px" }}>
          <div
            style={{
              fontSize: 9,
              textTransform: "uppercase",
              letterSpacing: "0.14em",
              color: "#71717a",
              marginBottom: 6,
            }}
          >
            Sub-scores (1.00 = no effect) multiply to {r.now.score}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {factors.map((f, i) => {
              const col = FACTOR_COLORS[i % FACTOR_COLORS.length];
              const fill = (1 - f.subScore) * 100;
              return (
                <div key={f.key}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 8,
                      fontSize: 10,
                    }}
                  >
                    <span style={{ color: "#d4d4d8", textTransform: "uppercase" }}>
                      {f.label}
                      <span style={{ color: "#71717a", textTransform: "none" }}> · {f.detail}</span>
                    </span>
                    <span style={{ color: f.points > 0 ? col : "#52525b", fontWeight: 700 }}>
                      {f.subScore.toFixed(2)}
                      <span style={{ color: "#71717a", fontWeight: 400 }}> (−{f.points.toFixed(1)} pts)</span>
                    </span>
                  </div>
                  <div
                    style={{
                      marginTop: 3,
                      height: 6,
                      borderRadius: 999,
                      overflow: "hidden",
                      background: "rgba(255,255,255,0.05)",
                      border: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div
                      style={{
                        width: `${fill}%`,
                        height: "100%",
                        background: col,
                        boxShadow: `inset 0 0 10px ${col}, 0 0 5px ${col}`,
                        transition: "width 600ms ease",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 8, fontSize: 9.5, color: "#71717a", lineHeight: 1.5 }}>
            {factors[0] && factors[0].points >= 1 ? (
              <>
                Biggest drag: <span style={{ color: FACTOR_COLORS[0], fontWeight: 700 }}>{factors[0].label}</span> ...{" "}
                sub-score {factors[0].subScore.toFixed(2)} for {meta.label.toLowerCase()}.
              </>
            ) : (
              <>No meaningful hazards right now - conditions are clean.</>
            )}
          </div>

          {/* Next 6 hours - one score chip per forecast hour. */}
          {r.series.length > 1 && (
            <div style={{ marginTop: 12 }}>
              <div
                style={{
                  fontSize: 9,
                  textTransform: "uppercase",
                  letterSpacing: "0.14em",
                  color: "#71717a",
                  marginBottom: 6,
                }}
              >
                Next 6 hours
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(64px, 1fr))",
                  gap: 6,
                }}
              >
                {r.series.slice(1, 7).map((h, i) => {
                  const c = TIER_COLOR[h.tier];
                  return (
                    <div
                      key={h.time || i}
                      title={`${h.time.slice(11, 16)}Z · ${h.tier} · Limiter: ${h.limiter}`}
                      style={{
                        borderRadius: 8,
                        border: `1px solid ${c}55`,
                        background: `${c}10`,
                        padding: "6px 4px",
                        textAlign: "center",
                      }}
                    >
                      <div style={{ fontSize: 9, color: "#a1a1aa", letterSpacing: "0.06em" }}>
                        +{i + 1} h
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: c, lineHeight: 1.15 }}>{h.score}</div>
                      <div
                        style={{
                          fontSize: 8,
                          color: c,
                          textTransform: "uppercase",
                          letterSpacing: "0.06em",
                        }}
                      >
                        {h.tier}
                      </div>
                      <div style={{ fontSize: 8, color: "#71717a", marginTop: 2 }}>
                        {h.time ? `${h.time.slice(11, 16)}Z` : ""}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
}

export default function ExerciseComfort({ open, onClose, wrs = 0 }: Props) {
  const { profile } = useAuth();
  const location = profile?.location ?? null;
  const home = useHomeCityRisk(location);
  const hometown = useHometownCoords();
  const warningCoords = useWarningCoords();
  const fire = useHomeCityFireRisk(location);
  const polygons = useWarningPolygons();
  const data = useExerciseComfortData(hometown);
  const unitSystem = useUnitSystem();
  // 0-24h scrubber: scores the selected hour as "now" and the 6 h after it as "best".
  const [offset, setOffset] = useState(0);

  // Dedupe warnings by event (keeping the highest severity), using the shared
  // exact-point and nearby-coastal-water coverage rule for every alert feed.
  const activeWarnings = useMemo(() => {
    if (!warningCoords) return [] as { event: string; severity?: string | null }[];
    const { lat, lon } = warningCoords;
    const RANK: Record<string, number> = { minor: 1, moderate: 2, severe: 3, extreme: 4 };
    const map = new Map<string, { event: string; severity?: string | null }>();
    for (const p of polygons.polygons) {
      if (!p.geometry) continue;
      if (!warningCoversPoint(lon, lat, p.geometry, p.event)) continue;
      const prev = map.get(p.event);
      const rank = (s?: string | null) => (s ? (RANK[s.toLowerCase()] ?? 0) : 0);
      if (!prev || rank(p.severity) > rank(prev.severity)) {
        map.set(p.event, { event: p.event, severity: p.severity });
      }
    }
    return Array.from(map.values());
  }, [polygons.polygons, warningCoords]);

  // What each active warning concretely does to the score (shown in header).
  const restrictions = useMemo(() => describeWarningRestrictions(activeWarnings), [activeWarnings]);

  const results = useMemo(() => {
    const hourly = data.hourly.slice(offset, offset + 7);
    if (!hourly.length) return [] as ActivityResult[];
    return computeAllActivities({
      hourly,
      airQuality: data.airQuality,
      activeWarnings,
      spcRisk: home.risk,
      fireRisk: fire.risk,
      wrs,
      unitSystem,
    });
  }, [offset, data.hourly, data.airQuality, activeWarnings, home.risk, fire.risk, wrs, unitSystem]);

  const hasLocation = !!location;
  const loading = data.loading && !data.hourly.length;
  const isMobile = useMobile();

  const subtitle = hasLocation ? offset === 0 ? `${location} - now + next 6 h` : `${location} - +${offset} h + next 6 h` : "Set a hometown to compute local comfort";

  const body = (
    <div style={{ fontFamily: "'JetBrains Mono', monospace", color: "#e8e8e8" }}>
      {!hasLocation && (
        <div style={{ padding: 20, fontSize: 12, color: "#d4d4d8" }}>
          Open your Account Center and set a hometown. Exercise comfort scores use your home coordinates for weather,
          air quality, and local hazard checks.
        </div>
      )}
      {hasLocation && loading && <div style={{ padding: 20, fontSize: 12, color: "#a1a1aa" }}>Loading forecast…</div>}
      {hasLocation && !loading && !results.length && (
        <div style={{ padding: 20, fontSize: 12, color: "#ff6b6b" }}>
          Couldn't load the forecast - try again in a minute.
        </div>
      )}
      {activeWarnings.length > 0 && (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "flex-start",
            padding: "10px 14px",
            background: "rgba(255,77,77,0.08)",
            borderBottom: "1px solid rgba(255,77,77,0.25)",
            color: "#ffb4b4",
            fontSize: 11,
          }}
        >
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: "#ff9d9d" }}>Active alerts at your location</div>
            <div style={{ marginTop: 3, color: "#ffcdcd", lineHeight: 1.45 }}>
              Alerts raise the minimum hazard level for the weather factors they cover. Even if the live reading looks
              okay, the score is pulled down to reflect the warning.
            </div>
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 7 }}>
              {restrictions.map((r) => (
                <div key={r.event}>
                  <div style={{ color: "#ffd0d0", fontWeight: 600 }}>
                    {r.event}
                    <span style={{ color: "#ff8a8a", fontWeight: 400 }}> · {r.severityLabel}</span>
                  </div>
                  <ul style={{ margin: "3px 0 0", paddingLeft: 14, color: "#ffb4b4", fontSize: 10, lineHeight: 1.4 }}>
                    {r.effects.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {hasLocation && data.hourly.length > 0 && (
        <WRSForecastSlider
          className="px-3.5 py-2.5"
          value={offset}
          onChange={setOffset}
          time={offset > 0 ? (data.hourly[offset]?.time ?? null) : null}
          loading={offset > 0 && !data.hourly[offset]}
          ariaLabel="Exercise comfort forecast hour"
        />
      )}
      {results.map((r) => (
        <ScoreRow key={r.activity} r={r} />
      ))}
      <div
        style={{
          padding: "8px 14px",
          borderTop: "1px solid rgba(255,157,0,0.18)",
          fontSize: 9.5,
          color: "#71717a",
          lineHeight: 1.5,
        }}
      >
        Score = 100 × the product of smooth 0-1 sub-scores for feels-like temperature, wind gusts, sun and UV, air
        quality and rain (Ideal ≥ 80, Good ≥ 60, Fair ≥ 40, Poor ≥ 20, Dangerous &lt; 20). Each activity has its own
        curves. Rain counts chance of rain as well as amount. Active alerts are shown as notes and do not change the score.
      </div>
    </div>
  );

  // Mobile: render inline full-width inside the MobileScreen shell - the
  // desktop FloatingWindow anchors to #desktop-dock which doesn't exist on
  // mobile, so its geometry would collapse to a thin column.
  if (isMobile) {
    if (!open) return null;
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          background: "rgba(10,10,14,0.96)",
          color: "#e8e8e8",
          fontFamily: "'JetBrains Mono', monospace",
        }}
      >
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid rgba(255,157,0,0.25)" }}
        >
          <div className="min-w-0">
            <div className="truncate text-xs font-bold uppercase tracking-widest" style={{ color: "rgb(255,157,0)" }}>
              Exercise Comfort
            </div>
            <div className="mt-0.5 truncate text-[10px] text-muted-foreground">{subtitle}</div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
            style={{
              border: "1px solid rgba(255,157,0,0.35)",
              color: "rgb(255,157,0)",
              background: "rgba(0,0,0,0.4)",
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>{body}</div>
      </div>
    );
  }

  return (
    <FloatingWindow open={open} onClose={onClose} title="Exercise Comfort" subtitle={subtitle} accent="255,157,0">
      {body}
    </FloatingWindow>
  );
}
