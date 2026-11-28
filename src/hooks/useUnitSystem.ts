import { useEffect, useState } from "react";
import type { UnitSystem } from "../../supabase/functions/_shared/units";

export type { DisplayValue, UnitSystem } from "../../supabase/functions/_shared/units";
export {
  displayTemp,
  displayLengthM,
  displayLengthKm,
  displayWindSpeed,
  displayPressure,
  displayPrecipitationMm,
  displayWindMs,
  displayLapseRate,
  displayLSRMagnitude,
} from "../../supabase/functions/_shared/units";

const SUBS = new Set<(s: UnitSystem) => void>();
const LS_KEY = "stormcircle-unit-system";

function isUnitSystem(value: string | null): value is UnitSystem {
  return value === "metric" || value === "imperial";
}

function detectInitialUnitSystem(): UnitSystem {
  if (typeof window === "undefined") return "imperial";
  try {
    const saved = window.localStorage.getItem(LS_KEY);
    if (isUnitSystem(saved)) return saved;
  } catch {
    // Ignore storage failures (private mode, blocked storage, etc.)
  }
  const locale = Intl.DateTimeFormat().resolvedOptions().locale || window.navigator.language || "en-US";
  const region = locale.split("-")[1]?.toUpperCase();
  return region && ["US", "LR", "MM"].includes(region) ? "imperial" : "metric";
}

let current: UnitSystem = detectInitialUnitSystem();

/** Stable global unit system shared by all weather displays. */
export function useUnitSystem(): UnitSystem {
  const [system, setSystem] = useState<UnitSystem>(current);
  useEffect(() => {
    SUBS.add(setSystem);
    return () => {
      SUBS.delete(setSystem);
    };
  }, []);
  return system;
}

function setUnitSystem(next: UnitSystem) {
  if (next === current) return;
  current = next;
  try {
    window.localStorage.setItem(LS_KEY, next);
  } catch {
    // Ignore storage failures
  }
  SUBS.forEach((fn) => fn(next));
}

export function toggleUnitSystem() {
  setUnitSystem(current === "metric" ? "imperial" : "metric");
}
