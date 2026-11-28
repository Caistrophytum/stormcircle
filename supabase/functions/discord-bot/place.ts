import type { GeocodeResult } from "../_shared/geocode.ts";

const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho",
  IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia", PR: "Puerto Rico",
};
const COUNTRY_ALIASES: Record<string, string> = { USA: "US", UK: "GB", UAE: "AE" };

const norm = (v: unknown) =>
  typeof v === "string" ? v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\bcounty\b/g, "").replace(/[^a-z0-9]+/g, " ").trim() : "";

/** "Springfield, IL" -> { name: "Springfield", hints: ["IL"] }. */
export function parseLocationQuery(query: string): { name: string; hints: string[] } {
  const parts = query.split(",").map((p) => p.trim()).filter(Boolean);
  return { name: parts[0] ?? query.trim(), hints: parts.slice(1) };
}

function hintMatches(place: GeocodeResult, hint: string): boolean {
  const upper = hint.trim().toUpperCase();
  const h = norm(hint);
  if (!h) return true;
  const cc = String(place.country_code ?? "").toUpperCase();
  if (cc && (upper === cc || COUNTRY_ALIASES[upper] === cc)) return true;
  if (cc === "US" && US_STATES[upper] && norm(place.admin1) === norm(US_STATES[upper])) return true;
  return [place.admin1, place.admin2, place.admin3, place.country].some((v) => norm(v) === h);
}

/** Keeps API order (largest first) but only places matching every hint. */
export function pickPlaces(results: GeocodeResult[], hints: string[]): GeocodeResult[] {
  return results.filter((place) => hints.every((hint) => hintMatches(place, hint)));
}

/** Name, county, state/region and country, skipping blanks and repeats. */
export function placeFullTitle(place: GeocodeResult): string {
  const parts: string[] = [];
  for (const v of [place.name, place.admin2, place.admin1, place.country || place.country_code]) {
    if (typeof v === "string" && v && !parts.some((p) => norm(p) === norm(v))) parts.push(v);
  }
  return parts.join(", ");
}

/** Short label used to tell same-named places apart. */
export function placeRegionLabel(place: GeocodeResult): string {
  return placeFullTitle(place).split(", ").slice(1).join(", ") || place.name;
}
