/**
 * Review N1 (12-28): a street address went to every member. Two alerts each cut the town out of the address with a
 * pattern of their own, and "12 Main St, St. Martinville" gave "12 Main St". THE CLASS: something outside the masking
 * functions takes an address apart to say where a job is.
 *
 * Inventory: the newest definition of every database function, every view, and every edge function and api file. Each
 * place that takes a location or address apart is listed below with what it does, exactly (a new one fails, and so does
 * a listed one that is gone). To SAY a place: public.job_place_label(address, parish) in SQL, mask_job_location for the
 * masked address, getCity (src/lib/locationUtils.ts) in the app on an address already masked.
 *
 * Behaviour: src/test/pglite/alertsNeverShowTheStreet.pglite.mjs.
 *
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |     \|\| COALESCE(' in ' \|\| public.job_place_label(v_job.location, v_job.parish), '') |     \|\| COALESCE(' in ' \|\| split_part(v_job.location, ',', 1), '')
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |     \|\| COALESCE(' in ' \|\| public.job_place_label(v_req.location, v_req.parish), '') |     \|\| COALESCE(' in ' \|\| v_req.location, '')
 * @mutate src/lib/jobShareContent.ts | /\d/.test(town) | false
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { jobShareContent } from "@/lib/jobShareContent";

/** A text-cutting call whose own arguments name an address, or an alias one is copied to. */
const CUT = /\b(split_part|regexp_match|regexp_matches|regexp_replace|regexp_split_to_array|regexp_split_to_table|string_to_array|substring|substr|left|position|strpos)\s*\([^;]*?(\b\w*location\b|address|\bv_loc\b|\bv_town\b|\bv_city\b|\bloc\b)/i;
/** An address put straight into words: ' in ' || x.location. */
const RAW = /\|\|\s*(?:\w+\s*\(\s*)*\w+\.(?:location|pickup_address|dropoff_address|street_address)\b/i;

const lineHits = (body: string) => body.split("\n").some((l) => CUT.test(l) || RAW.test(l));

/** Function -> why it may take an address apart or print one. None of these writes a town for a stranger to read. */
// @two-way src/test/townComesFromOnePlace.test.ts:"stale: no longer takes an address apart
const SQL_ALLOWED: Record<string, string> = {
  job_place_label: "the one that says a place",
  mask_job_location: "the masking itself",
  declutter_area_label_problem: "refuses a seller's area words that repeat their street",
  declutter_confirm_pickup_spot: "matches an address to itself, ignoring spaces and case",
  declutter_haul_away_state: "a one-way mark that two items share a pickup address",
  declutter_link_haul_away: "counts how many pickup addresses the items have",
  declutter_in_louisiana: "reads the state and ZIP: is this in Louisiana",
  detail_change_address_in_louisiana: "reads the state and ZIP: is this in Louisiana",
  jobs_address_in_louisiana: "reads the state and ZIP: is this in Louisiana",
  jobs_location_rederives_place: "sets the job's own ZIP and parish; says nothing",
  find_helprs: "cleans the town a member typed into search",
  notify_saved_searches_on_new_job: "matches a saved search; the notice names the search, not the place",
  saved_search_new_counts: "counts matches of a saved search",
  sbs_service_create: "caps the length of a shop's own town",
  helpr_task_create: "stores a delivery's addresses for the hired Helpr",
  shop_delivery_on_task_event: "caps a sentence that holds a distance, no address",
  rentals_lease_send: "the lease's own address, to its two parties",
  rentals_set_forwarding_address: "tidies the renter's own forwarding address",
  new_member_summary_message: "the admins' daily list of new members",
  is_fake_special_message: "refuses a typed message that copies the app's own location card",
  ops_alert_sentry_source: "a code file's location in an error, not a place",
};

describe("only the masking functions take an address apart to say where", () => {
  const defs = effectiveDefs("supabase/migrations");
  const found = [...defs].filter(([, d]) => lineHits(blankSqlComments(d.stmt))).map(([n]) => n).sort();

  it("every database function that cuts up or prints an address is listed, and every listed one still does", () => {
    expect(defs.size).toBeGreaterThan(1000);
    const stale = Object.keys(SQL_ALLOWED).filter((n) => !found.includes(n));
    expect(stale, "stale: no longer takes an address apart (or is gone); remove it from SQL_ALLOWED").toEqual([]);
    expect(found.filter((n) => !(n in SQL_ALLOWED)), "ask public.job_place_label(address, parish) instead").toEqual([]);
  });

  it("the alerts and the buyer's town ask job_place_label", () => {
    for (const fn of ["deliver_parish_match_alert", "deliver_quote_request_alert", "declutter_order_buyer_town"]) {
      const body = blankSqlComments(defs.get(fn)?.stmt ?? "");
      expect(body, fn).toMatch(/public\.job_place_label\(\w+\.location, /);
      expect(body.match(/\.location\b/g), fn).toHaveLength(1);
    }
    expect(blankSqlComments(defs.get("job_place_label")?.stmt ?? "")).toContain("public.mask_job_location(");
  });

  it("no edge function or shared page cuts a town out of an address", () => {
    const files = ["supabase/functions", "api"].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).map((f) => `${d}/${f}`)).filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(100);
    const cuts = files.filter((f) => /\b(location|address)\b[\w?.!)]*\s*\.(split|match|matchAll|slice|substring)\(/i.test(blankComments(readFileSync(f, "utf8"))));
    // The one that takes the unit OUT, for a map lookup; it writes no place.
    expect(cuts).toEqual(["supabase/functions/_shared/addressWithoutUnit.ts"]);
  });

  it("a shared job never carries a house number, even when its address names no town", () => {
    const share = (location: string) => jobShareContent({ id: "j", title: "Mow", location } as never).text;
    expect(share("12 Main St, LA 70501")).not.toContain("Main St");
    expect(share("12 Main St")).not.toContain("Main St");
    expect(share("12 Main St, St. Martinville, LA 70582")).toContain("St. Martinville");
  });
});
