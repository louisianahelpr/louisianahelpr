/**
 * MOQ-03 (audit 12-27): each later visit of a repeating job is a new job row (charge-recurring-visits), and it did not
 * copy the poster's photo choice, so from visit two on the Helpr had to upload photos the poster had switched off.
 * Every column the post form can write must be decided here: copied to the visit, set by the visit on purpose, or
 * copied by a trigger. A new choice on the form fails this test until someone decides.
 *
 * @mutate supabase/functions/charge-recurring-visits/index.ts |             require_photo_proof: parent.require_photo_proof !== false,\n |
 * @mutate supabase/functions/charge-recurring-visits/index.ts | photos, scope_video_url, require_photo_proof, credential_tier, department, | photos, scope_video_url, credential_tier, department,
 * @mutate supabase/migrations/20261228100813_series_keeps_its_visits_and_pets.sql |   INSERT INTO public.job_pets (job_id, pet_id) |   INSERT INTO public.job_pets_none (job_id, pet_id)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildJobInsertPayload } from "@/pages/post-job/jobSubmitHelpers";
import { blankComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

/** Everything the form can write: a series and a one-time job, every option on. */
const base = {
  userId: "u", businessId: "b", title: "Walk Pip", description: "Twice a day", category: "assembly", streetAddress: "1 Oak St", city: "Mandeville",
  addrState: "LA", zipCode: "70448", parish: "St. Tammany", dateNeeded: "2027-03-01", startTime: "10:00", isFlexibleSchedule: true, dateWindowEnd: "2027-03-03",
  estimatedHours: "2", budget: "50", materialsNote: "Leash by the door", taxKind: "item_repair" as const, recurrenceInterval: "weekly", recurrenceEndDate: "",
  recurrenceDays: [1], recurrenceWeeks: 4, seriesSplitOk: true, isGroupJob: false, helpersNeeded: "1", isUrgent: true, urgentFee: "10", salesTaxRate: 10,
  offerToHelperId: "h", department: "Ops", credentialTier: 2, requirePhotoProof: false,
};
const formColumns = new Set([true, false].flatMap((isRecurring) => Object.keys(buildJobInsertPayload({ ...base, isRecurring }))));

const NOT_COPIED: Record<string, string> = {
  materials_note: "copied by the jobs_route_notes trigger",
  recurrence_interval: "a visit is not a series", recurrence_end_date: "a visit is not a series", recurrence_days: "a visit is not a series",
  recurrence_weeks: "a visit is not a series", series_split_ok: "a visit is not a series",
  is_group_job: "a crew can't repeat", helpers_needed: "a crew can't repeat",
  expires_at: "a visit is booked, never listed", date_window_end: "a series has set days",
  offered_to_helper_id: "the visit is booked with the date's Helpr", direct_offer_status: "same", direct_offer_expires_at: "same",
};

const src = blankComments(readFileSync("supabase/functions/charge-recurring-visits/index.ts", "utf8"));
const at = src.indexOf("            customer_id: parent.customer_id,\n            business_id:");
const insert = src.slice(at, src.indexOf('.select("id")', at));
const visitColumns = new Set([...insert.matchAll(/^\s{12}(\w+):/gm)].map((m) => m[1]));
const seriesRead = /"(id, customer_id, business_id[^"]+)"/.exec(src)?.[1].split(", ") ?? [];

describe("a later visit keeps the poster's choices", () => {
  it("every column the form writes is on the visit, or has a written reason not to be", () => {
    expect(at).toBeGreaterThan(0);
    expect(formColumns.size).toBeGreaterThan(30);
    expect([...formColumns].filter((c) => !visitColumns.has(c) && !(c in NOT_COPIED))).toEqual([]);
    expect(Object.keys(NOT_COPIED).filter((c) => visitColumns.has(c))).toEqual([]);
  });

  it("every column the visit takes from the series is read with it", () => {
    const taken = [...insert.matchAll(/parent\.(\w+)/g)].map((m) => m[1]);
    expect(taken.length).toBeGreaterThan(20);
    expect(taken.filter((c) => !seriesRead.includes(c))).toEqual([]);
    expect(insert).toContain("require_photo_proof: parent.require_photo_proof !== false");
  });

  it("the access note and the pets come along by trigger", () => {
    const body = effectiveDefs("supabase/migrations").get("jobs_visit_inherits_access_notes")?.stmt ?? "";
    expect(body).toMatch(/INSERT INTO public\.job_access_notes /);
    expect(body).toMatch(/INSERT INTO public\.job_pets /);
  });
});
