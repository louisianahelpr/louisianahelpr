/**
 * Wanted notices try email (gap sweep D4-11; migration 20261030154707).
 *
 * The bug: "A seller has a match" made a bell row and a push and no email_send_log row, though the email switch exists.
 * (FTU-1310, 20261209120008: the reply is now titled "Offer on your Wanted post"; the checks follow the newest title.)
 * Reads the EFFECTIVE functions. Backend proof: src/test/pglite/declutterWantedEmail.pglite.mjs (3x; red without the
 * migration and on its planted defects).
 */
// DEC-421 (Q4-96, 20261211000500): a reply is an offer, emailed by trg_email_declutter_notice under the Offers switch.
// @mutate supabase/migrations/20261211000500_q4_96_wanted_offers_switch_and_strike_reasons.sql |     PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', v_message, | PERFORM public.declutter_notify(w.user_id, 'new_offers', 'Offer on your Wanted post', v_message,
// @mutate supabase/migrations/20261030154707_declutter_wanted_email.sql | IF v_id IS NOT NULL THEN\n    PERFORM public.declutter_wanted_email | IF true THEN\n    PERFORM public.declutter_wanted_email
// @mutate supabase/migrations/20261030154707_declutter_wanted_email.sql | 'type', 'declutter_wanted', 'link', p_link | 'type', 'new_offers', 'link', p_link
// @mutate supabase/migrations/20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql |   WHEN ((NEW.type IN ('declutter_offers', 'declutter_sales', | WHEN ((NEW.type IN ('declutter_sales',
// @mutate supabase/migrations/20261211000500_q4_96_wanted_offers_switch_and_strike_reasons.sql | 'Offer on your Wanted post', v_message, '/declutter?tab=buying', v_uid); | 'Offer on your Wanted post', v_message, '/declutter?view=offers', v_uid);
// @mutate supabase/migrations/20261030154707_declutter_wanted_email.sql | 'message', public.declutter_price_words(p_message) | 'message', p_message
// @mutate src/components/notificationPreferences/constants.tsx | description: "Matches for your Wanted posts and saved searches, and when someone near you wants an item like one you're selling.", icon: <Search className="w-3.5 h-3.5" /> }, | description: "Matches for your Wanted posts and saved searches, and when someone near you wants an item like one you're selling.", icon: <Search className="w-3.5 h-3.5" />, noEmailSwitch: NO_EMAIL },
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { declutterRows } from "@/components/notificationPreferences/constants";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("Wanted notices try email", () => {
  it("the helper posts to send-notification-email under the Wanted type, in the words the bell shows", () => {
    const h = flat(body("declutter_wanted_email"));
    expect(h.length).toBeGreaterThan(300);
    expect(h).toContain("/functions/v1/send-notification-email");
    expect(h).toContain("'type', 'declutter_wanted'");
    expect(h).toContain("'message', public.declutter_price_words(p_message)");
    expect(h).toContain("EXCEPTION WHEN OTHERS THEN");
    expect(h).toContain("public.log_cron_defect('declutter_wanted_email'");
  });
  it("the match alerts email only when the bell row landed", () => {
    expect(flat(body("declutter_wanted_notify"))).toContain("IF v_id IS NOT NULL THEN PERFORM public.declutter_wanted_email(p_user, p_title, p_message, p_link);");
  });
  // DEC-421 (Q4-96): a reply is a real offer, so it is filed as one (declutter_offers) and trg_email_declutter_notice
  // emails it under the Offers email switch; a second email through declutter_wanted_email would double it.
  it("a reply emails the poster as an offer, once", () => {
    const r = flat(body("declutter_wanted_reply"));
    expect(r).toContain("PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', v_message, '/declutter?tab=buying', v_uid);");
    expect(r).not.toContain("declutter_wanted_email(");
    const trg = flat(blankSqlComments(readFileSync(resolve(__dirname, "../../supabase/migrations/20261210150000_notice_switches_match_what_they_send.sql"), "utf8")));
    expect(trg).toContain("WHEN ((NEW.type IN ('declutter_offers', 'declutter_sales',");
  });
  it("Settings shows a real Email switch for it, so a member can turn it off", () => {
    const row = declutterRows.find((r) => r.key === "declutter_wanted");
    expect(row?.emailKey).toBe("email_declutter_wanted");
    expect(row?.noEmailSwitch).toBeUndefined();
  });
  it("a reply's notice opens the buyer's tab", () => {
    const r = body("declutter_wanted_reply");
    expect(r).not.toContain("?view=offers");
    expect(flat(r)).toContain("'Offer on your Wanted post', v_message, '/declutter?tab=buying', v_uid);");
  });
});
