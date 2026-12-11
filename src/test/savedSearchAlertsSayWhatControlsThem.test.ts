/**
 * BUY-51: the sheet said in-app alerts were "Always on for saved searches", yet the sender obeys a notification switch.
 * Q2464 (lead 2026-11-01): a Declutter saved search alerts as "Wanted matches" (type declutter_wanted, gated by
 * notification_preferences.declutter_wanted), no longer under the Jobs "New matches" switch (job_matches). A Jobs
 * search still follows New matches. Backend proof: src/test/pglite/declutterSavedSearchWantedMatches.pglite.mjs.
 * DEC-458 (fix queue 12-03): declutter_wanted is the App (push) column, so gating the whole send on it also dropped the
 * bell row and the email. The sender no longer reads it; push and email keep their own gates in their senders. Proof:
 * src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs.
 *
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | ? t("srch.ss.appDecl") : t("srch.ss.appJobs") | ? t("srch.ss.appJobs") : t("srch.ss.appJobs")
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | : t("srch.ss.appJobs")} | : "Always on for saved searches"}
 * @mutate src/components/notificationPreferences/constants.tsx | label: "New job alerts", description: | label: "Job matches", description:
 * @mutate src/components/notificationPreferences/constants.tsx | description: "Matches for your Wanted posts and saved searches, and when someone near you wants an item like one you're selling.", |
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | AND NOT COALESCE(np.saved_searches_paused, false) | AND COALESCE(np.declutter_wanted, true) IS TRUE AND NOT COALESCE(np.saved_searches_paused, false)
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | PERFORM public.declutter_notify(r.user_id, 'declutter_wanted', | PERFORM public.declutter_notify(r.user_id, 'job_match',
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | 'type', 'declutter_wanted', | 'type', 'job_match',
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("saved-search alerts name the setting that controls them", () => {
  it("the Declutter sender sends declutter_wanted on the bell and the email, and the App switch alone never stops the send (DEC-458)", () => {
    const defs = effectiveDefs(join(process.cwd(), "supabase", "migrations"));
    expect(defs.size).toBeGreaterThan(500);
    const fn = flat(blankSqlComments(defs.get("deliver_saved_search_item_alerts")?.stmt ?? ""));
    expect(fn.length).toBeGreaterThan(2000);
    expect(fn).toContain("AND NOT COALESCE(np.saved_searches_paused, false)");
    expect(fn).not.toContain("np.declutter_wanted");
    expect(fn).not.toContain("job_matches");
    expect(fn).not.toContain("'job_match'");
    expect(fn).toContain("PERFORM public.declutter_notify(r.user_id, 'declutter_wanted', v_title");
    expect(fn).toContain("'type', 'declutter_wanted',");
  });

  it("the sheet names Wanted matches for a Declutter search and New matches for a Jobs search", () => {
    const sheet = src("src/components/savedSearches/SaveSearchSheet.tsx");
    // FTU-0487: the Jobs row is "New job alerts" now, and the sheet names it the same way. DEC-035: the words moved to
    // srch.ss.* and name the rows "Wanted and saved searches" / "New job alerts".
    expect(sheet).toContain('section === "declutter" ? t("srch.ss.appDecl") : t("srch.ss.appJobs")');
    expect(sheet).not.toContain("Always on");
  });

  it("the settings rows say what each switch covers", () => {
    const c = src("src/components/notificationPreferences/constants.tsx");
    expect(c).toContain('{ key: "job_matches", emailKey: "email_job_matches", label: "New job alerts"');
    expect(c).toContain("label: \"Wanted and saved searches\", description: \"Matches for your Wanted posts and saved searches, and when someone near you wants an item like one you're selling.\",");
  });
});
