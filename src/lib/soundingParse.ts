/** Website entry point for the sounding parser shared with backend functions. */
export {
  currentHourIndex,
  HOURLY_UPPER,
  hourlySurface,
  parseSounding,
  SURFACE_VARS,
  type HourlyRecord,
  type ParsedSounding,
} from "../../supabase/functions/_shared/soundingParse";
