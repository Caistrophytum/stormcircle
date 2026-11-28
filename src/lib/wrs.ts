/**
 * Website entry point for the shared WRS model. Backend functions import the
 * same implementation directly from supabase/functions/_shared/wrs.ts.
 */
export {
  computeWRS,
  wrsFromSounding,
  wrsRiskWord,
  type WeatherCondition,
  type WRSNode,
  type WRSResult,
  type WRSSounding,
} from "../../supabase/functions/_shared/wrs";
