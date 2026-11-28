import clip from "polygon-clipping";
import { cityCoverage, bounds, partialWarningBody } from "../../supabase/functions/_shared/cityCoverage";
import type { Geom } from "../../supabase/functions/_shared/geo";

export { bounds, partialWarningBody };
export function hometownCoverage(city: Geom | null, warning: Geom | null, point: { lon: number; lat: number }) {
  return cityCoverage(city, warning, point, clip);
}