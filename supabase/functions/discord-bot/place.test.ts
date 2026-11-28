import { assertEquals } from "jsr:@std/assert@1";
import { parseLocationQuery, pickPlaces, placeFullTitle } from "./place.ts";

const P = (name: string, admin1: string, admin2: string, country: string, country_code: string) =>
  ({ name, admin1, admin2, country, country_code, latitude: 0, longitude: 0 });
const RESULTS = [
  P("Springfield", "Missouri", "Greene", "United States", "US"),
  P("Springfield", "Illinois", "Sangamon", "United States", "US"),
  P("Springfield", "Queensland", "Ipswich", "Australia", "AU"),
];

Deno.test("parses name and comma hints", () => {
  assertEquals(parseLocationQuery(" Springfield , IL "), { name: "Springfield", hints: ["IL"] });
});

Deno.test("hints pick state, abbreviation, county or country", () => {
  for (const q of ["Springfield, Illinois", "Springfield, IL", "Springfield, Sangamon County", "Springfield, il, usa"]) {
    const { hints } = parseLocationQuery(q);
    assertEquals(pickPlaces(RESULTS, hints)[0].admin1, "Illinois", q);
  }
  assertEquals(pickPlaces(RESULTS, ["Australia"])[0].admin1, "Queensland");
  assertEquals(pickPlaces(RESULTS, ["Texas"]), []);
  assertEquals(pickPlaces(RESULTS, [])[0].admin1, "Missouri");
});

Deno.test("full title shows county, state and country", () => {
  assertEquals(placeFullTitle(RESULTS[1]), "Springfield, Sangamon, Illinois, United States");
  assertEquals(placeFullTitle(P("Haifa", "Haifa", "", "Israel", "IL")), "Haifa, Israel");
});
