import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { resolve } from "node:path";

import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

/**
 * Q1409 (docs/OPEN.md; owner decision 2026-10-05 ~21:45 CT): a booked crew's
 * free spot is RE-LISTED until its start, so new Helprs can apply.
 *
 * THE CLASS: a place that decides "is this job taking applicants" by
 * `status = 'open'` alone. A booked crew a member left (Q1378) is 'accepted',
 * so every such place hid its free spot: the four browse surfaces, the apply
 * RPC and the application-insert gate, and the applicant's own list.
 *
 * One rule, public.crew_spots_open(job), and every one of those places reads
 * it. The inventory is EXACT and two-way, read from the effective definitions:
 * every function that applies the early-access clock (the discovery surfaces
 * and the insert gate) plus the apply RPC and the applicant's list.
 *
 * Behaviour: src/test/pglite/crewFreeSpotRelisted.pglite.mjs (5 checks RED on
 * the old surfaces with --before, all green after, migration applied 3x).
 */

// @mutate supabase/migrations/20261007073145_crew_block_fee_ledger.sql |                  AND public.job_offer_cutoff(j.date_needed, j.start_time) > now() + interval '15 minutes') |                  )
// @mutate supabase/migrations/20261007073145_crew_block_fee_ledger.sql |            WHEN j.is_group_job IS NOT TRUE OR j.parent_job_id IS NOT NULL THEN 0 |            WHEN j.is_group_job IS NOT TRUE THEN 0
// @mutate supabase/migrations/20261027185146_card_hold_at_post.sql |   IF v_status != 'open' AND NOT (v_status = 'accepted' AND COALESCE(public.crew_spots_open(p_job_id), 0) > 0) THEN |   IF v_status != 'open' THEN
// @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql |      AND NOT (v_job.status = 'accepted' AND COALESCE(public.crew_spots_open(NEW.job_id), 0) > 0) THEN |      THEN
// @mutate supabase/migrations/20261217110240_job160_applicant_reads_no_poster_fees.sql |           OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0)\n | \n
// @mutate supabase/migrations/20261007073145_crew_block_fee_ledger.sql | GRANT EXECUTE ON FUNCTION public.crew_spots_open(uuid) TO service_role; | GRANT EXECUTE ON FUNCTION public.crew_spots_open(uuid) TO anon, authenticated, service_role;
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0)) | WHEN is_group_job IS NOT TRUE THEN 0 WHEN status = 'open'::job_status OR status = 'accepted'::job_status THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0))
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0)) | WHEN is_group_job IS NOT TRUE THEN 0 WHEN status = 'open'::job_status OR status = 'accepted'::job_status THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0))

const ROOT = resolve(__dirname, "../..");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const EFFECTIVE = effectiveDefs(MIGRATIONS);
const body = (name: string) => blankSqlComments(EFFECTIVE.get(name)?.stmt ?? "");
const THIS = "20261006023437_crew_free_spot_relisted.sql";
/** lh-authz-rls review of c5785c40d: crew_spots_open is not client-callable; the view counts inline. */
const PRIVATE = "20261006031016_crew_spots_open_not_client_callable.sql";
/** Q1411 restated the same five on the crew-era bodies, plus its hide clause (banReviewHidesPostsOnCrewSurfaces.test.ts). */
const RESTATED = "20261006042617_ban_review_hides_posts_on_crew_surfaces.sql";
// Q552 restates the same bodies again, swapping only the seed-switch call (test accounts keep test jobs).
const SEED_SWITCH = "20261007033530_seed_switch_hides_test_profiles.sql";
/** Q1390: crew_spots_open and open_jobs_browse also count a spot a block closed. */
const BLOCK_FEE = "20261007073145_crew_block_fee_ledger.sql";
/** Q1401: the same bodies again, with the day test swapped for the listing's start (job_offer_cutoff). */
const LISTING_START = "20261012185633_listing_closes_at_start.sql";
/** Q1586(c): apply_to_job restated with the under-18 refusal first; the crew rule is unchanged. */
const UNDER_18 = "20261013010621_under_18_cannot_apply_or_post.sql";
/** Q1839: the ranked feed and the map restated with the fee stamp appended; the crew rule is unchanged. */
const FEE_STAMP = "20261017094018_browse_rpcs_carry_fee_stamp.sql";
/** Q1848: the ranked feed restated with the memberships switch on the poster boost; the crew rule is unchanged. */
const MEMBERSHIPS = "20261021062609_memberships_off_paid_perks.sql";
// Q2400 restates both browse RPCs and the view (bodies verbatim + helper_fee_percent).
const FEE_PERCENT = "20261025235701_browse_carries_helper_fee_percent.sql";
// Q2399 restates the listing surfaces (browse view and RPCs, apply_to_job) with 'held' as listed; bodies verbatim otherwise.
const CARD_HOLD = "20261027185146_card_hold_at_post.sql";
// Q2742 restates get_jobs_for_my_applications (private columns hidden from a caller who is not a party); crew rule untouched.
const PRIVATE_COLUMNS = "20261105102419_applicant_jobs_hide_private_columns.sql";
// Owner bug 2026-11-10: the map pins a job that never geocoded at its ZIP/parish centroid (restates get_open_jobs_for_map).
const MAP_AREA_PIN = "20261110210539_map_pins_ungeocoded_jobs.sql";
// Q2408 restates the map and ranked feed (window's-last-day filter + date_window_end), crew rule untouched.
const DATE_WINDOW = "20261104080753_map_and_ranked_read_date_window.sql";
// Q2408 part 4 restates the apply gate and the landing teaser (window's-last-day cutoff), crew rule untouched.
const DATE_WINDOW_APPLY = "20261104084501_apply_and_notices_read_date_window.sql";
// F268a (owner 11-12): open_jobs_browse and get_ranked_open_jobs restated to hand a guest the masked description.
const GUEST_DESCRIPTION = "20261112202620_guests_read_masked_job_description.sql";
const GUEST_TEXT = "20261114234033_guests_read_masked_job_text.sql"; // F268a follow-up: title, special requirements and materials note masked for a guest too
// Blocks hide jobs on the ranked feed and the map (CREATE OR REPLACE both from GUEST_TEXT's bodies, one added condition).
const HIDE_BLOCKED = "20261115063613_ranked_jobs_hide_blocked_keep_guest_mask.sql";
// Blocks also hide jobs on the landing teaser, a member's public page and the instant job match (get_public_open_jobs restated, one added condition).
const HIDE_BLOCKED_MORE = "20261115064940_teaser_profile_instant_match_hide_blocked.sql";
// FTU-1740 (fix queue 12-03): get_ranked_open_jobs restated with two far distance bands; crew spots unchanged.
const FAR_BANDS = "20261203214603_ranked_jobs_far_distance_bands.sql";
// JOB-007 (fix queue 12-03 Q4-35): the map restated to return the description.
const MAP_DESCRIPTION = "20261204004751_job_alerts_take_home_and_map_description.sql";
// JOB-154 (fix queue 12-03 Q4-38): the browse view, ranked feed, map and applications reader restated to mask the
// job text for everyone but the poster; crew spots unchanged.
const JOB_TEXT_MASKED = "20261208035957_job_text_masked_for_everyone_but_the_poster.sql";
// JOB-501 (12-15) restates get_jobs_for_my_applications: a series Helpr holding a date or a date offer keeps the series; crew rule untouched.
const SERIES_DATE_HOLDERS = "20261215234942_series_date_holders_keep_the_series.sql";
// JOB-160 (12-16): get_jobs_for_my_applications restated verbatim plus the poster's fee columns hidden from a non-party.
// JOB-028 (12-21): the map restated without its 100-row stop; crew rule untouched.
// JFI-21 (12-28): restated once more to say which pins are only an area; crew rule untouched.
const MAP_EVERY_JOB = "20261228061311_map_pins_say_when_only_the_area_is_known.sql";
const POSTER_FEES_HIDDEN = "20261217110240_job160_applicant_reads_no_poster_fees.sql";
// A2-B6 restates the browse view verbatim + scope_video_url (the poster's scope video).
const SCOPE_VIDEO = "20261029194021_browse_carries_scope_video.sql";
const RELISTED = "(j.status = 'open' OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0))";

/** Every place that decides whether a job takes applicants, and how it must read the rule. */
const TAKES_APPLICANTS: Record<string, string> = {
  get_ranked_open_jobs: `WHERE ${RELISTED}`,
  get_open_jobs_for_map: `WHERE ${RELISTED}`,
  get_public_open_jobs: `WHERE ${RELISTED}`,
  // JFI-26 (12-28): "this job is for licensed pros", said for a relisted crew spot too.
  get_open_job_license_need: `AND ${RELISTED}`,
  enforce_application_job_state: "AND NOT (v_job.status = 'accepted' AND COALESCE(public.crew_spots_open(NEW.job_id), 0) > 0) THEN",
  apply_to_job: "IF v_status != 'open' AND NOT (v_status = 'accepted' AND COALESCE(public.crew_spots_open(p_job_id), 0) > 0) THEN",
  get_jobs_for_my_applications: "OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0)",
};

/**
 * Places that apply the browse clock but decided a booked crew's free spot is NOT theirs, with why. Two-way: each must
 * still apply the clock (else it is stale here) and must still refuse a job that is not 'open'.
 */
const NOT_FOR_BOOKED_CREWS: Record<string, string> = {
  // Job visits (20261209235000, decided 12-09): a visit is asked and kept only while the job is 'open' (answer_job_visit,
  // the messaging gates and the street read all require it, and close_job_visits_on_job_change closes every visit when
  // the job leaves 'open'), so a booked crew, whose day and team are set, takes no visits; its free spot is still
  // relisted for applicants by the surfaces above.
  request_job_visit: "IF v_job.customer_id IS NULL OR v_job.status::text <> 'open'",
};

describe("Q1409: a booked crew's free spot is re-listed until its start", () => {
  it.each(Object.entries(NOT_FOR_BOOKED_CREWS))("%s applies the browse clock and still refuses a job that is not open", (fn, rule) => {
    expect(body(fn)).toMatch(/\bearly_access_cutoff\s*\(\)/);
    expect(body(fn).replace(/\s+/g, " ")).toContain(rule.replace(/\s+/g, " "));
  });

  it("every discovery surface and the insert gate is in the inventory (exact, two-way)", () => {
    const clock = [...EFFECTIVE.keys()]
      .filter((n) => n !== "early_access_cutoff" && !(n in NOT_FOR_BOOKED_CREWS) && /\bearly_access_cutoff\s*\(\)/.test(body(n)))
      .sort();
    expect(clock.length, "the inventory read nothing: the parser is broken").toBeGreaterThan(3);
    expect(clock, "a new place applies the browse clock: decide whether it lists a booked crew's free spot").toEqual(
      Object.keys(TAKES_APPLICANTS).filter((n) => !["apply_to_job", "get_jobs_for_my_applications"].includes(n)).sort(),
    );
  });

  it.each(Object.entries(TAKES_APPLICANTS))("%s reads crew_spots_open", (fn, rule) => {
    expect([THIS, RESTATED, SEED_SWITCH, LISTING_START, UNDER_18, FEE_STAMP, MEMBERSHIPS, FEE_PERCENT, CARD_HOLD, DATE_WINDOW, DATE_WINDOW_APPLY, PRIVATE_COLUMNS, MAP_AREA_PIN, GUEST_DESCRIPTION, GUEST_TEXT, HIDE_BLOCKED, HIDE_BLOCKED_MORE, FAR_BANDS, MAP_DESCRIPTION, JOB_TEXT_MASKED, SERIES_DATE_HOLDERS, POSTER_FEES_HIDDEN, MAP_EVERY_JOB, "20261228061358_licensed_job_link_says_so.sql", "20261221211101_guests_read_no_job_photos.sql" /* JOB-014: no photos without a session */], `${fn} is not the Q1409 definition or its Q1411/Q552/Q1401/Q1586/Q1839/Q1848/Q2400/Q2399/Q2408/Q2742/map-area-pin/F268a/F268a-text/hide-blocked/far-bands/map-description/job-text-masked/JOB-501/JOB-160 restatement`).toContain(EFFECTIVE.get(fn)?.file);
    expect(body(fn).replace(/\s+/g, " ")).toContain(rule.replace(/\s+/g, " "));
  });

  it("crew_spots_open: a staffing crew's empty spots; a booked crew's until 15 minutes before its start; else 0", () => {
    const fn = body("crew_spots_open");
    expect([THIS, BLOCK_FEE]).toContain(EFFECTIVE.get("crew_spots_open")?.file);
    expect(fn).toMatch(/SECURITY DEFINER\s+SET search_path TO 'public'/);
    expect(fn).toMatch(/WHEN j\.is_group_job IS NOT TRUE OR j\.parent_job_id IS NOT NULL THEN 0/);
    expect(fn).toMatch(/j\.status::text = 'accepted'\s+AND public\.job_offer_cutoff\(j\.date_needed, j\.start_time\) > now\(\) \+ interval '15 minutes'/);
    // Q1390: a spot a block closed (crew_block_fees) is taken too.
    expect(fn).toMatch(/GREATEST\(0, COALESCE\(j\.helpers_needed, 1\)\s+- \(SELECT count\(\*\)::int FROM public\.group_job_helpers g WHERE g\.job_id = j\.id\)\s+- \(SELECT count\(\*\)::int FROM public\.crew_block_fees b WHERE b\.job_id = j\.id\)\)/);
    // A count only: it never returns who is on the roster.
    expect(fn).not.toMatch(/helper_id/);
    // Not client-callable (lh-authz-rls review of c5785c40d): it carries none of
    // the browse exclusions, so it must never answer for an arbitrary job id.
    // The NEWEST grant statement on it, across the ledger, is service_role only.
    const grants = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()
      .flatMap((f) => blankSqlComments(readFileSync(resolve(MIGRATIONS, f), "utf8")).match(/GRANT EXECUTE ON FUNCTION public\.crew_spots_open\(uuid\) TO [^;]*;/g) ?? []);
    expect(grants.pop()).toBe("GRANT EXECUTE ON FUNCTION public.crew_spots_open(uuid) TO service_role;");
    const priv = blankSqlComments(readFileSync(resolve(MIGRATIONS, PRIVATE), "utf8"));
    expect(priv).toContain("REVOKE ALL ON FUNCTION public.crew_spots_open(uuid) FROM PUBLIC, anon, authenticated;");
    const allow = JSON.parse(readFileSync(resolve(ROOT, "scripts/ci/definer-exec-allowlist.json"), "utf8"));
    for (const s of ["anon", "authenticated", "unscoped"]) expect(allow[s]["crew_spots_open(uuid)"], `allowlist ${s}`).toBeUndefined();
    // Every remaining caller runs it as its owner.
    for (const caller of Object.keys(TAKES_APPLICANTS)) expect(body(caller), `${caller} must be SECURITY DEFINER to call it`).toMatch(/SECURITY DEFINER/);
  });

  it("open_jobs_browse lists the re-listed spot, counts it INLINE (the same rule), and stays a definer view", () => {
    const newestView = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /CREATE OR REPLACE VIEW public\.open_jobs_browse/.test(blankSqlComments(readFileSync(resolve(MIGRATIONS, f), "utf8")))).pop();
    expect([PRIVATE, RESTATED, SEED_SWITCH, "20261007062739_open_jobs_browse_seed_switch_plus_materials_note.sql", BLOCK_FEE, LISTING_START, "20261015034054_open_jobs_browse_fee_stamp.sql", FEE_PERCENT, CARD_HOLD, SCOPE_VIDEO, "20261031000945_guests_get_no_poster_id_or_street.sql", "20261104074500_browse_reads_date_window.sql", GUEST_DESCRIPTION, GUEST_TEXT, "20261120221545_browse_and_detail_change_address_after_accept.sql" /* owner 11-20: location masked for the offeree too */, JOB_TEXT_MASKED, "20261217110150_open_jobs_browse_hides_blocked.sql", "20261221211101_guests_read_no_job_photos.sql" /* JOB-026: blocks hidden server-side */]).toContain(newestView);
    const sql = readFileSync(resolve(MIGRATIONS, newestView as string), "utf8");
    const at = sql.indexOf("CREATE OR REPLACE VIEW public.open_jobs_browse");
    // The view statement only: up to its `$v$;` (a DO-wrapped restatement) or its own `;` (a plain one, which may
    // share the file with RPCs that DO call crew_spots_open, as 20261025235701 does).
    const dollar = sql.indexOf("$v$;", at);
    const view = blankSqlComments(sql.slice(at, dollar > -1 ? dollar : sql.indexOf(";", at)));
    expect(view).toMatch(/WITH \(security_invoker = false\)/);
    // The view calls no client-uncallable helper (a definer view checks function EXECUTE as the caller).
    expect(view).not.toMatch(/crew_spots_open\s*\(/);
    // crew_spots_open's rule, piece by piece, both in the column and in the row filter.
    const SPOTS = "(CASE WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END)";
    expect(view).toContain(`WHEN is_group_job IS TRUE THEN ${SPOTS}`);
    expect(view).toContain(`WHERE (status = 'open'::job_status OR (status = 'accepted'::job_status AND is_group_job IS TRUE AND ${SPOTS} > 0)) AND parent_job_id IS NULL`);
    // ...and it is the function's rule: same exclusion, cutoff and count.
    const fn = body("crew_spots_open");
    expect(fn).toMatch(/j\.is_group_job IS NOT TRUE OR j\.parent_job_id IS NOT NULL THEN 0/);
    expect(fn).toMatch(/interval '15 minutes'/);
    expect(body("job_offer_cutoff")).toMatch(/WHEN p_start_time IS NULL THEN \(\(p_date_needed \+ 1\)::timestamp AT TIME ZONE 'America\/Chicago'\)\s+ELSE \(\(p_date_needed \+ p_start_time\)::timestamp AT TIME ZONE 'America\/Chicago'\)/);
  });

  it("the card says how many spots are open, read from the view after the main list (a missing column never breaks browse)", () => {
    const chip = blankComments(readFileSync(resolve(ROOT, "src/components/job-card/JobHelprsChip.tsx"), "utf8"));
    expect(chip).toMatch(/spot\$\{open === 1 \? "" : "s"\} open/);
    const card = blankComments(readFileSync(resolve(ROOT, "src/components/dashboard/JobCard.tsx"), "utf8"));
    expect(card).toMatch(/<JobHelprsChip\s+helpersNeeded=\{job\.helpers_needed\}\s+spotsOpen=\{job\.crew_spots_open\}/);
    const helper = blankComments(readFileSync(resolve(ROOT, "src/lib/crewSpots.ts"), "utf8"));
    expect(helper).toMatch(/\.from\("open_jobs_browse"\)\s+\.select\("id, crew_spots_open"\)/);
    for (const f of ["src/hooks/useDashboardData.ts", "src/pages/home/fetchGuestJobs.ts"]) {
      const src = blankComments(readFileSync(resolve(ROOT, f), "utf8"));
      expect(src, `${f} does not read the open-spot counts`).toMatch(/fetchCrewSpotsOpen\(/);
    }
    for (const f of ["src/hooks/useDashboardData.ts", "src/lib/guestJobsQuery.ts", "src/boot/guestJobsPrefetch.ts", "src/components/browseMap/fetchJobForPin.ts", "src/pages/home/fetchGuestJobs.ts"]) {
      const src = blankComments(readFileSync(resolve(ROOT, f), "utf8"));
      expect(src, `${f} selects crew_spots_open in a main list (a deploy before db-deploy would fail the whole feed)`).not.toMatch(/"id, title, description[^"\n]*\bcrew_spots_open\b/);
    }
  });

  it("Q1464: the map pin's card and the job detail dialog say the open spots too, not the crew's size", () => {
    // The detail dialog's Helprs tile reads the same rule as the browse chip.
    const tiles = blankComments(readFileSync(resolve(ROOT, "src/components/dashboard/jobDetailDialog/JobStatTiles.tsx"), "utf8"));
    expect(tiles).toMatch(/openCrewSpots\(job\.helpers_needed, job\.crew_spots_open\)/);
    const chip = blankComments(readFileSync(resolve(ROOT, "src/components/job-card/JobHelprsChip.tsx"), "utf8"));
    expect(chip).toMatch(/const open = openCrewSpots\(count, spotsOpen\)/);
    // A pin opened from the map (not in the loaded feed) reads the count after its row.
    const pin = blankComments(readFileSync(resolve(ROOT, "src/components/browseMap/fetchJobForPin.ts"), "utf8"));
    expect(pin).toMatch(/fetchCrewSpotsOpen\(\[job\.id\]\)/);
    expect(pin, "never in the row's own select (a missing column would fail the whole lookup)").not.toMatch(/BROWSE_COLUMNS =[^;]*crew_spots_open/);
    // The pin's popup card (the map RPC has no count) gets it from its own read.
    const map = blankComments(readFileSync(resolve(ROOT, "src/components/BrowseMap.tsx"), "utf8"));
    // The popup itself moved to browseMap/PinPreview.tsx (Q806); BrowseMap still reads the count and passes it in.
    const popup = blankComments(readFileSync(resolve(ROOT, "src/components/browseMap/PinPreview.tsx"), "utf8"));
    expect(popup).toMatch(/job=\{mapJobToEnrichedJob\(selectedJob, selectedCrewSpots\)\}/);
    expect(map).toMatch(/selectedCrewSpots=\{selectedCrewSpots\}/);
    expect(map).toMatch(/useSelectedCrewSpots\(selectedJob\?\.is_group_job \? selectedJob\.id : null\)/);
    const hook = blankComments(readFileSync(resolve(ROOT, "src/components/browseMap/useSelectedCrewSpots.ts"), "utf8"));
    expect(hook).toMatch(/fetchCrewSpotsOpen\(\[selectedCrewId\]\)/);
    const adapter = blankComments(readFileSync(resolve(ROOT, "src/components/browseMap/mapJobToEnrichedJob.ts"), "utf8"));
    expect(adapter).toMatch(/crew_spots_open: crewSpotsOpen \?\? null/);
  });

  it("has a PGlite proof that is red on the old surfaces", () => {
    const proof = resolve(ROOT, "src/test/pglite/crewFreeSpotRelisted.pglite.mjs");
    expect(existsSync(proof)).toBe(true);
    const src = readFileSync(proof, "utf8");
    expect(src).toContain(`const THIS = "${THIS}"`);
    expect(src).toContain("effectiveDefs(DIR, { before: THIS })");
    for (const c of ["B1 open_jobs_browse lists", "B2 never a full crew", "B3 the ranked, map and public lists", "A1 a new Helpr applies",
      "A2 a direct application insert", "M1 the applicant still sees", "const expected = 5;"]) {
      expect(src).toContain(c);
    }
    const priv = readFileSync(resolve(ROOT, "src/test/pglite/crewSpotsOpenPrivate.pglite.mjs"), "utf8");
    expect(priv).toContain(`const THIS = "${PRIVATE}"`);
    for (const c of ["P1 anon cannot call crew_spots_open", "P2 authenticated cannot call", "P3 as ${role}", "P4 the view's count equals", "SET ROLE ${role}", "const expected = 2;"]) {
      expect(priv).toContain(c);
    }
  });
});
