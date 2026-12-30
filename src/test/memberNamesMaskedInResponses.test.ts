/**
 * Members never see each other's last names, not even in a network response (owner rule 2026-10-21;
 * migration 20261021131322_member_names_first_and_initial.sql).
 *
 * The class: a SQL function or view a client role can call (EXECUTE / SELECT for authenticated or
 * anon) that reads profiles.full_name and hands it back. The client shortens names on screen
 * (formatName -> "First L."), but the surname was still in the response body. Q2292 covers the
 * notification text producers (src/test/notificationNamesAreFirstAndInitial.test.ts); this covers
 * every callable reader.
 *
 * How: replay every migration (src/test/helpers/effectiveFunctionDefs.ts, rewrites included) for the
 * EFFECTIVE body of each public function, and replay the function grants in file order (a new
 * function starts with EXECUTE for PUBLIC, anon and authenticated, Supabase's default privileges;
 * GRANT / REVOKE ... ON FUNCTION and ON ALL FUNCTIONS IN SCHEMA public move it; DROP removes it).
 * Every callable, non-trigger function whose body still reads `full_name` once each
 * display_name_for_viewer(...) / member_display_name(...) call is blanked is a failure, unless it
 * is listed in RAW_NAME_OK with why. The list is exact and two-way. Views: the newest CREATE VIEW
 * of every view must not read full_name at all (none does today).
 * Behaviour (each reader under the real roles, formatName parity, 3x replay):
 * src/test/pglite/memberNamesMaskedInResponses.pglite.mjs.
 *
 * @mutate supabase/migrations/20261228063351_public_page_counts_crews_and_live_badges.sql | p.user_id, public.display_name_for_viewer(p.full_name, p.user_id) AS full_name, p.avatar_url | p.user_id, p.full_name, p.avatar_url
 * @mutate supabase/migrations/20261226052633_blocks_views_pets_fees_private.sql | CROSS JOIN LATERAL (SELECT public.display_name_for_viewer(p.full_name, p.user_id) AS name) d | CROSS JOIN LATERAL (SELECT p.full_name AS name) d
 * @mutate supabase/migrations/20261226064903_quote_requests_reach_helprs_and_keep_their_terms.sql | SELECT q.id, q.quoter_id, public.display_name_for_viewer(p.full_name, q.quoter_id)::text, p.avatar_url::text, | SELECT q.id, q.quoter_id, p.full_name::text, p.avatar_url::text,
 * @mutate supabase/migrations/20261109174206_member_screens_short_names_for_admins_too.sql |            ELSE public.member_display_name(p_full_name, NULL) |            ELSE p_full_name
 * @mutate supabase/migrations/20261109174206_member_screens_short_names_for_admins_too.sql | GRANT EXECUTE ON FUNCTION public.display_name_for_viewer(text, uuid) TO service_role; | GRANT EXECUTE ON FUNCTION public.display_name_for_viewer(text, uuid) TO service_role, authenticated;
 * F136 (owner UI audit 2026-11-09): admins get "First L." on member screens too.
 * @mutate supabase/migrations/20261109174206_member_screens_short_names_for_admins_too.sql |            WHEN (SELECT public.is_server_context()) THEN p_full_name\n |            WHEN (SELECT public.is_server_context()) THEN p_full_name\n           WHEN public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN p_full_name\n
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";

const ROOT = process.cwd();
const DIR = join(ROOT, "supabase", "migrations");
const THIS = "20261021131322_member_names_first_and_initial.sql";

/** Callable functions that may hand back a full name. name -> why. Exact and two-way. */
const RAW_NAME_OK: Record<string, string> = {
  admin_app_signins_week: "admin only: RAISE admin_only unless has_role(auth.uid(), 'admin') (App sign-ins card, owner 2026-11-20, 20261120150247: names the members whose first app sign-in was this week, for the 25 Days bonus entry)",
  admin_ban_settlement_reviews: "admin only: RAISE admin_only unless has_role(v_uid, 'admin')",
  declutter_admin_orders: "admin only: RAISE not_admin unless has_role(auth.uid(), 'admin') (DEC-570, fix queue 12-03 Q1-05, 20261207103238: Admin > Declutter 'Find an order' searches the buyer's or seller's full_name (lower(...) LIKE in WHERE); the names it returns go through member_display_name, \"Ann S.\")",
  shops_admin_queue: "admin only: RAISE admin_only unless has_role(v_uid, 'admin') (SHO-464, 20261205191413: Admin > Shops orders names the struck member, 'member_name', instead of an 8-character id)",
  shops_admin_directory: "admin only: RAISE admin_only unless has_role(v_uid, 'admin') (SHO-444, fix queue 12-03 Q2-05, 20261207121604: Admin > Shops orders' 'Find a shop or order' searches and returns the shop owner's, the hiding admin's and the buyer's full_name; read only)",
  confirm_job_still_on:
    "Q4-08 JOB-238 (20261206043000): reads only the CALLER's own name (WHERE p.user_id = v_uid) and keeps its first word ((regexp_match(..., '\\S+'))[1]) for the notice to the other side, as create-notification does; it returns only the stamp, never a name",
  admin_audit_entries: "admin only: RAISE unless has_role(auth.uid(), 'admin') (ADM-01.., 20261228095709: Admin > Audit log names who did what)",
  admin_notification_log: "admin only: RAISE unless has_role(auth.uid(), 'admin') (20261228095709: Admin > Notification log names who was told)",
  admin_booking_sources: "admin only: RAISE admin_only unless has_role(auth.uid(), 'admin') (Growth links screen; F136 2026-11-09 moved its name off display_name_for_viewer, which no longer gives admins the full name)",
  admin_list_category_suggestions: "admin only: RAISE not_authorized unless has_role(auth.uid(), 'admin')",
  admin_support_queue: "admin only: has_role(auth.uid(), 'admin') in WHERE, a member gets no rows",
  admin_support_replies: "admin only: has_role(auth.uid(), 'admin') in WHERE, a member gets no rows; the name is the replying admin's",
  get_helper_tiers: "admin only: has_role(auth.uid(), 'admin') in WHERE, a member gets no rows",
  get_payout_batches: "admin only: has_role(auth.uid(), 'admin') in WHERE, a member gets no rows",
  get_pending_credentials: "admin only: has_role(auth.uid(), 'admin') in WHERE, a member gets no rows",
  apply_low_rating_flag: "returns only an action and a count; the name goes into the admins' fan-out notice",
  declutter_guest_seller_first_name:
    "BUY-16 (20261031062900, lead-approved): returns only the first word of the seller's name (left(split_part(...), 40)), never the last name, for a live, unhidden, non-seed listing while Declutter is open to everyone",
  declutter_listed_for_me:
    "LEAD-LIST-FOR-SELLER (20261101034159): returns only the first word of the Helpr's name (split_part(..., ' ', 1)), never the last name, and only to the seller the Helpr wrote the listings for (l.seller_id = auth.uid())",
  public_profile_by_handle:
    "LEAD-PROFILE-LINK (20261101041833, privacy review PASS 2026-11-01): the member's own name and each reviewer's leave only through member_display_name ('name' and 'reviewer_name', \"Eli B.\"); the raw full_name is read into locals and never returned",
  shops_my_talks:
    "Shops H1 (20261105185006, lh-authz-rls PASS 0bfb5cefb2): the shop owner's thread list labels each shopper by the first word of their name only (split_part(btrim(full_name), ' ', 1), else 'A shopper'), never the last name; a shopper sees the shop's name",
  shops_talk_view:
    "Shops H1 (20261105185006, lh-authz-rls PASS 0bfb5cefb2): one thread, only to its two sides (shop_talk_side); the shop sees the shopper's first word only (split_part(..., ' ', 1), else 'A shopper'), never the last name",
  shops_my_order_buyer_names:
    "Q2104 (20261106170629, lh-authz-rls PASS cc01cb4646): the Shop dashboard labels each order by the buyer's first word only (split_part(btrim(full_name), ' ', 1), else 'A shopper'), never the last name; only orders the caller sells (o.seller_id = auth.uid()) and never across a block",
  referral_my_friends:
    "FTUD M12 (20261211235100): the caller's own referrals list (r.referrer_id = auth.uid(), NULL caller returns nothing) labels each friend they invited by the first word of their name only (split_part(btrim(full_name), ' ', 1)), never the last name",
  rentals_my_talks:
    "Homes A-H1 (20261106182837): the caller's Homes threads label the other side by the first word of their name only (split_part(btrim(full_name), ' ', 1), else 'The owner' / 'A member'), never the last name; only threads the caller is a side of (member_id = v_uid OR owner_id = v_uid)",
  rentals_talk_view:
    "Homes A-H1 (20261106182837): one thread, only to its two sides (home_talk_side); each side sees the other's first word only (split_part(..., ' ', 1), else 'The owner' / 'A member'), never the last name",
  rpc_ensure_my_handle:
    "LEAD-PROFILE-LINK (20261101034834): reads only the CALLER's own full_name (WHERE p.user_id = auth.uid()) and returns a handle of the first word and the last word's initial (profile_handle_base: \"eli-b\"), the same as the public \"Eli B.\"; never the last name",
};
/** Functions no client may call that read full_name raw, which a callable function calls. name -> why. Exact and two-way. */
const INDIRECT_OK: Record<string, string> = {
  apply_consequence_ladder:
    "returns only an action and a count (RETURN jsonb_build_object('action', ..., 'prior_count', ...)); the name goes into the admins' fan-out notice",
};
/** The RAW_NAME_OK entries justified as admin-only: each body must carry the admin gate. */
const ADMIN_ONLY = Object.keys(RAW_NAME_OK).filter((k) => RAW_NAME_OK[k].startsWith("admin only"));

/** The member-facing readers the migration masks: each must call display_name_for_viewer. */
const MASKED_READERS = ["get_safe_profiles", "search_profiles_by_name", "get_my_saved_helpers", "get_quotes_for_request", "get_public_profile_reviews"];
/** The first-name readers / builders: each takes the first word of member_display_name. */
const FIRST_NAME_READERS = ["helpr_task_view", "nudge_confirm", "record_backout_notice", "notify_message_recipient"];
/** A first-name reader restated verbatim by a later migration for another reason (its name line unchanged). EXACT. */
/** Member-facing readers restated after THIS with the name read verbatim. name -> the migration that runs. */
const MASKED_RESTATED_LATER: Record<string, string> = {
  // Q2390 packet 2: only the not-found ERRCODE changed (P0002 -> PT404); the name read is verbatim.
  get_quotes_for_request: "20261226064903_quote_requests_reach_helprs_and_keep_their_terms.sql",
  // Blockers 10 (lead 2026-11-03): one column added (tip_waits_on_id); the name read is verbatim.
  // PRO-10 (audit 12-27): only the license and insurance status lines changed (expired once the date passes); the name read is verbatim.
  get_safe_profiles: "20261228063351_public_page_counts_crews_and_live_badges.sql",
  // Q1088 (train 7): the review tags column is read (review_text(feedback, tags)); the reviewer name read is verbatim.
  get_public_profile_reviews: "20261105184337_profile_review_list_same_person.sql",
  // Fix queue 12-03 Q5-116 (FTU-0633): one column added (job_categories); the name read is verbatim.
  get_my_saved_helpers: "20261207040425_saved_helprs_job_categories.sql",
  // Fix queue 12-03 Q4-27 (FTU-0679): two columns added (location, member_since); the name read is verbatim.
  // SEC-09 (audit 12-25): a blocked pair is left out; the name read is verbatim.
  search_profiles_by_name: "20261226052633_blocks_views_pets_fees_private.sql",
};

const RESTATED_LATER: Record<string, string> = {
  // Q2390 packet 3: only the not-found ERRCODE changed (P0002 -> PT404); the name read is verbatim.
  nudge_confirm: "20261217110650_job14_notice_words_say_the_next_step.sql", // JOB-633 (12-16): restated again (no repost line for a series visit or crew job), same first-name read
  // Whole-dollar delivery take-home (owner 2026-10-21); only take_home_cents changed.
  // Audit 1c #1/#4 (2026-10-29): handed_over_at and problem_open added; the name read is verbatim.
  // BUY-36 (20261031231150): the stuck/return fields added; the name read is verbatim (member_display_name).
  // FTU-0982 (12-03 Q4-15, 20261203235910): seller_moved_pickup added; the name read is verbatim.
  // FTU-1275 / FTU-0998 (12-03 Q3-19, 20261209105003): the Helpr's photo, ID verified and vehicle added; no name read added.
  // DEC-207 (12-03 Q4-11, 20261209160000 then 20261209170000): the Helpr's finished-delivery count and star rating added; no name read added.
  helpr_task_view: "20261209210500_task_view_end_reason.sql", // after FTU-1274 (12-03 Q4-62, end_reason), after DEC-202 (12-03 Q1-07, stuck_choice for the pickup contact) after Q2390 packet 13 (20261103061500)
  // Q2399 card hold at post: the offer branch's money gate reads job_payment_is_listed; the name read is verbatim.
  // A2-B15 (2026-10-29): the poster's own reopen files no backout notice; the name read is verbatim.
  // Train 7 (20261103210601): a banned offeree files no declined notice; the name read is verbatim.
  // Walk 3 (20261202015407): a support cancel stores the fixed words 'Helpr support'; the member name read is verbatim.
  // JOBS-12 / JOBS-13 (20261226064431): the email's words after the name; the name read is verbatim.
  record_backout_notice: "20261226064431_backout_reopens_the_applicants.sql",
  // Messages audit H1/M4/M6 (owner 2026-10-30): mute, 15-minute throttle, preview switch, email; the name read is verbatim.
  // F443 (20261111194802): a system row's bell message names the job; the name read is verbatim.
  // Q3-22 (20261207173929): a job thread's bell title and email name the job; the name read is verbatim.
  // Q4-61 JOB-541/JOB-542 (20261209214117): a read alert no longer holds back the next one; a job chat is not emailed
  // per message; the name read is verbatim.
  // MNO-07/12/20/24 (20261228084052): which alert holds back the next, and what a photo is called; the name read is verbatim.
  notify_message_recipient: "20261228084052_every_message_gets_its_alert.sql",
};

/** Blank every call to the masking helpers, balanced parentheses, so what is left reads names raw. */
function withoutMaskCalls(body: string): string {
  let out = body;
  for (;;) {
    const m = /\b(?:display_name_for_viewer|member_display_name)\s*\(/i.exec(out);
    if (!m) return out;
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < out.length; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")" && --depth === 0) break;
    }
    out = out.slice(0, m.index) + " ".repeat(i + 1 - m.index) + out.slice(i + 1);
  }
}

/** A raw read: the full_name token, not an output alias (`AS full_name`) and not a quoted json key. */
const RAW_READ = /(?<!\bAS\s+)(?<!['"])\bfull_name\b(?!['"])/i;

/** The body between the dollar quotes of a CREATE FUNCTION statement, comments blanked. */
function bodyOf(stmt: string): string {
  const code = blankSqlComments(stmt);
  const open = /\bAS\s+(\$\w*\$)/i.exec(code);
  if (!open) return "";
  const start = open.index + open[0].length;
  return code.slice(start, code.indexOf(open[1], start));
}
const returnsTrigger = (stmt: string) => /\breturns\s+(?:event_)?trigger\b/i.test(blankSqlComments(stmt).slice(0, 600));
const readsRaw = (body: string) => RAW_READ.test(withoutMaskCalls(body));

type Acl = { pub: boolean; anon: boolean; auth: boolean };
/** name -> who may EXECUTE it, replaying CREATE / DROP / GRANT / REVOKE in migration order. */
function replayFunctionGrants(): Map<string, Acl> {
  const acl = new Map<string, Acl>();
  const NAME = /(?:\bpublic\.)?"?(\w+)"?\s*\(/g;
  for (const file of migrationFiles(DIR)) {
    const code = blankSqlComments(readFileSync(join(DIR, file), "utf8"));
    const events: { at: number; apply: () => void }[] = [];
    for (const m of code.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?(\w+)"?\s*\(/gi)) {
      const name = m[1].toLowerCase();
      events.push({ at: m.index!, apply: () => void (acl.has(name) || acl.set(name, { pub: true, anon: true, auth: true })) });
    }
    for (const m of code.matchAll(/\bdrop\s+function\s+(?:if\s+exists\s+)?([^;]*);/gi)) {
      const names = [...m[1].matchAll(/(?:\bpublic\.)?"?(\w+)"?\s*(?:\(|,|$|\s+cascade|\s+restrict)/gi)].map((x) => x[1].toLowerCase());
      events.push({ at: m.index!, apply: () => names.forEach((nm) => acl.delete(nm)) });
    }
    for (const m of code.matchAll(/\b(grant|revoke)\s+(?:all(?:\s+privileges)?|execute)\s+on\s+(all\s+functions\s+in\s+schema\s+public|(?:function|routine)s?\s+[\s\S]*?)\s+(to|from)\s+([^;]*);/gi)) {
      const grant = m[1].toLowerCase() === "grant";
      const roles = m[4].toLowerCase();
      const all = /^all\s+functions/i.test(m[2]);
      const names = all ? null : [...m[2].replace(/^(?:function|routine)s?\s+/i, "").matchAll(NAME)].map((x) => x[1].toLowerCase());
      events.push({
        at: m.index!,
        apply: () => {
          for (const nm of names ?? [...acl.keys()]) {
            const a = acl.get(nm);
            if (!a) continue;
            if (/\bpublic\b/.test(roles)) a.pub = grant;
            if (/\banon\b/.test(roles)) a.anon = grant;
            if (/\bauthenticated\b/.test(roles)) a.auth = grant;
          }
        },
      });
    }
    events.sort((x, y) => x.at - y.at).forEach((e) => e.apply());
  }
  return acl;
}

const defs = effectiveDefs(DIR);
const acl = replayFunctionGrants();
const callable = (name: string) => {
  const a = acl.get(name);
  return !!a && (a.pub || a.anon || a.auth);
};
/** Callable, non-trigger functions whose effective body mentions full_name at all. */
const inventory = [...defs.entries()]
  .filter(([name, d]) => callable(name) && !returnsTrigger(d.stmt) && /\bfull_name\b/i.test(bodyOf(d.stmt)))
  .map(([name]) => name)
  .sort();
const rawReaders = inventory.filter((name) => readsRaw(bodyOf(defs.get(name)!.stmt)));

/**
 * The two shapes the body scan above cannot see (lh-authz-rls review, finding 3): a callable function that
 * gets the name from a function a client cannot call, and one that serialises a whole profiles row.
 */
const internalRawReaders = [...defs.entries()]
  .filter(([name, d]) => !callable(name) && !returnsTrigger(d.stmt) && readsRaw(bodyOf(d.stmt)))
  .map(([name]) => name);
function indirectReads(body: string): string[] {
  return internalRawReaders.filter((fn) => new RegExp(`\\b${fn}\\s*\\(`, "i").test(body));
}
function dumpsProfileRows(stmt: string): boolean {
  const code = blankSqlComments(stmt);
  if (/\breturns\s+setof\s+(?:public\.)?profiles\b/i.test(code)) return true;
  const body = bodyOf(stmt);
  const aliases = [
    ...[...body.matchAll(/\b(?:from|join)\s+(?:public\.)?profiles\s+(?:as\s+)?(\w+)/gi)].map((m) => m[1]),
    ...[...body.matchAll(/\b(\w+)\s+(?:public\.)?profiles(?:%rowtype)?\s*;/gi)].map((m) => m[1]),
  ].filter((a) => !/^(where|on|using|join|left|inner|cross|limit|order|group)$/i.test(a));
  return aliases.some((a) => new RegExp(`\\b(?:to_jsonb|row_to_json|to_json|jsonb_agg|json_agg)\\s*\\(\\s*${a}\\s*\\)|\\b${a}\\.\\*`, "i").test(body));
}
const callableBodies = [...defs.entries()].filter(([name, d]) => callable(name) && !returnsTrigger(d.stmt));

/** name -> newest CREATE VIEW statement text (comments blanked) of every view no later DROP VIEW removed. */
function newestViews(): Map<string, string> {
  const views = new Map<string, string>();
  for (const file of migrationFiles(DIR)) {
    const code = blankSqlComments(readFileSync(join(DIR, file), "utf8"));
    const events: { at: number; apply: () => void }[] = [];
    for (const m of code.matchAll(/\bcreate\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?[\s\S]*?(?:;|\$\w*\$)/gi)) {
      events.push({ at: m.index!, apply: () => void views.set(m[1].toLowerCase(), m[0]) });
    }
    for (const m of code.matchAll(/\bdrop\s+(?:materialized\s+)?view\s+(?:if\s+exists\s+)?([^;]*);/gi)) {
      const names = [...m[1].matchAll(/(?:\bpublic\.)?"?(\w+)"?\s*(?:,|$|\s+cascade|\s+restrict)/gi)].map((x) => x[1].toLowerCase());
      events.push({ at: m.index!, apply: () => names.forEach((nm) => views.delete(nm)) });
    }
    events.sort((x, y) => x.at - y.at).forEach((e) => e.apply());
  }
  return views;
}

describe("members never see another member's last name in a response", () => {
  it("reads the inventories (floors)", () => {
    expect(defs.size).toBeGreaterThan(1000);
    expect(inventory.length).toBe(100); // exact: a new reader of full_name must be looked at. 100: rentals_rent_ledger's names moved into the server-only rentals_rent_ledger_of, still through member_display_name (2026-12-30, 20261230171103). 101 with rentals_accept_invite (2026-12-28, HOM-02, 20261228141430: the joiner's own name, through member_display_name, in the notice to the landlord whose invite they took). 100 with rpc_answer_dispute (2026-12-28, JWO-23, 20261228154153: a crew member's side names the CALLER to the poster through member_display_name). 99 with the two admin logs (2026-12-28). 97 with the Homes audit (2026-12-28, 20261228141430 and 20261228141837: rentals_invite gives a member with a live invite link the landlord first word only, rentals_my_people gives each side of a tenancy the other side by member_display_name, and the rent ledger names both people to those two people for the receipt); 94 with get_crew_roster (2026-12-22, FTU-0540, 20261221211103: an accepted crew member reads the first word of each teammate's member_display_name, none across a block); 93 with rpc_request_fix (20261221202009: the notice to the Helpr names the poster by member_display_name); 92 with shops_my_custom_requests (2026-12-21, SHO-334, 20261221210830: the shop reads the asker's first word of member_display_name, none across a block); 91 with the Helpr notices that name the poster (2026-12-17, FTU-0334, 20261217120000: notify_helper_application_viewed and offer_series_dates give the Helpr the poster's first word of member_display_name, the way sibling notices do); 90 with the review notices (2026-12-16, jobs train, lander read: JOB-378 20261217110500 respond_to_review names the reviewee to the reviewer, and JOB-373 20261217110700 admin_delete_review names the reviewee to the reviewer whose review was removed, both through member_display_name, "Ann S."); 88 with the date-change notices (2026-12-16, JOB-248, 20261217110310: request_job_schedule_change and withdraw_job_schedule_change name the CALLER to the other party by the first word of member_display_name, the role words only when there is none); 86 with the strike appeals queue (2026-12-15, DEC-492, 20261215195441: declutter_admin_strike_appeals is admin only (has_role admin, else not_admin) and names the struck member through member_display_name, "Ann S."); 85 with the free Wanted answer (2026-12-15, DEC-430, 20261215211502: declutter_wanted_point_free names the CALLER (the seller giving it away) to the poster through member_display_name, "Sam S."); 84 with the FTUD admin shipping and managers cards and the referral friends list (2026-12-12, land #5259: 20261212024256 FTUD H8: declutter_admin_claimable_orders, declutter_admin_member_managers, declutter_admin_order_extras and declutter_admin_shipping_trouble are admin only (has_role admin, else not_admin) and name sellers and managers through member_display_name, "Ann S."; 20261211235100 FTUD M12: referral_my_friends gives the referrer each invited friend's first word only, listed in RAW_NAME_OK); 79 with the cart's seller (2026-12-11, FTUD-13, 20261212030000: declutter_my_cart names the SELLER to the buyer on the buyer's own lines through member_display_name, "Ann S.", NULL across a block or ban (declutter_names_hidden), and never on the seller's own lines; the train tree already read 78 before it); 76 with the bundle ask names (2026-12-09, fix queue 12-03 Q4-53, 20261209210000: declutter_my_bundle_buyer_names gives the seller the buyer of each of their OWN open bundle asks through member_display_name, "Ann S.", NULL across a block or ban (declutter_names_hidden), DEC-092; declutter_withdraw_bundle names the CALLER (the buyer taking the ask back) to the seller through member_display_name, NULL across a block or ban, DEC-091) (merged onto the train 2026-12-09); 74 with the running-late notice (2026-12-09, fix queue 12-03 Q4-61 JOB-610, 20261209214119: helper_running_late names the CALLER, the hired Helpr, to the poster through member_display_name, "Ann S."); 73 with the admin listings-to-review card (2026-12-09, fix queue 12-03 Q4-55 DEC-578, 20261209205500: declutter_admin_pending_items is admin only (has_role admin, else not_admin) and names the seller through member_display_name, "Ann S."); 72 with two train readers (2026-12-09, measured on the merged Q4-18 tree: declutter_manage, 20261209082211, names the buyer to the seller in the offer-answer notice through member_display_name, "Ann S."; declutter_wanted_reply, 20261209120008, names the CALLER (the replying seller) to the poster through member_display_name); 70 with the order card's other party (2026-12-08, fix queue 12-03 Q4-18 DEC-172, 20261208010200: declutter_order_other_first_name gives an order's party the OTHER party's first word of member_display_name, NULL across a block or ban (declutter_names_hidden), nothing to a non-party); 69 with the crew notices and the Shops admin directory (land #5177, 2026-12-07: fix queue 12-03 Q1-29, 20261206175918 JOB-497: rpc_group_member_confirm, rpc_group_member_on_the_way, rpc_group_member_mark_arrival, rpc_group_member_mark_done and rpc_poster_confirm_member_arrival name the member or the poster in their notices through member_display_name, "Ann A."; 20261206175919 JOB-495: rpc_poster_remove_crew_member names the poster to the removed member through member_display_name; fix queue 12-03 Q2-05, 20261207121604 SHO-444: shops_admin_directory is admin only (has_role admin, else admin_only) and returns owner, hiding admin and buyer full_name, listed in RAW_NAME_OK); 62 with the admin Declutter order lookup and flagged sales (2026-12-07, fix queue 12-03 Q1-05: declutter_admin_orders, 20261207103238, is admin only (has_role admin, else not_admin), searches buyer and seller full_name and returns them through member_display_name, listed in RAW_NAME_OK; declutter_admin_flagged_sales, 20261207102543, is admin only and names buyer and seller through member_display_name, "Ann S."); 60 with the Wanted alert's post (20261206172031, 2026-12-06, fix queue 12-03 Q1-26 DEC-414: declutter_wanted_for_answer gives the seller who owns the matched listing the post's poster through member_display_name, "Ann S.", the same column declutter_wanted_browse returns, under the same block / ban / hidden gates); 59 with the day-before confirm and the Shops admin strikes (land #5157, 2026-12-06: confirm_job_still_on, 20261206043000, reads only the CALLER's own first word for the notice to the other side; shops_admin_queue, 20261205191413, is admin only and names the struck member; both listed in RAW_NAME_OK); 57 with the admin's waiting Declutter orders (20261203201745, 2026-12-03, fix queue 12-03: declutter_admin_waiting_orders is admin only (has_role admin, else not_admin) and names buyer and seller through member_display_name, "Ann S."); 56 with the app sign-ins card (20261120150247, 2026-11-20, owner: admin_app_signins_week is admin only and gives the admin each new app member's full name and town, listed in RAW_NAME_OK); 55 with the offer to savers (20261120010630, 2026-11-19, Declutter top 5 #1: declutter_send_saver_offer names the SELLER to each saver through member_display_name, "Sam S.", never across a block or ban (declutter_names_hidden); fresh pricing+authz review 2026-11-19: AUTHZ clean); 54 with S052 (20261112201612, 2026-11-12: shops_shop_reviews names each reviewer through member_display_name, "First L.", under the profile reviews' name rules; lh-authz-rls PASS-with-notes); 53 with the bundle request (20261112004748, 2026-11-11, owner "everywhere": declutter_request_bundle names the buyer to the seller through member_display_name, "Ann S."); 52 with the trade cards (20261112004253, 2026-11-11, owner "everywhere": declutter_my_trade_buyer_names names the trader to the seller only, through member_display_name, "Ann S."); 51 with the F356 follow-up (20261112003050, 2026-11-11, owner: declutter_make_offer and declutter_respond_offer name the buyer to the seller in offer notices through member_display_name, "Ann S."; never on a Wanted reply); 49 with the guest seller card (20261111205821, 2026-11-11, owner F227/F319: declutter_guest_seller_card gives a guest "Ann S." through member_display_name only); 48 with F356 (20261111223500, 2026-11-11: declutter_my_offers names the buyer to the seller only, through member_display_name, "Ann S."); 47 with the missed continue day (20261108214605, 2026-11-08, owner #4: report_continue_day_missed names the reporter to the other party by the first word of member_display_name); 46 with the Shop dashboard's who-ordered (20261106170629, 2026-11-06, Q2104: shops_my_order_buyer_names gives the shop the buyer's first word only, listed in RAW_NAME_OK); 45 with Homes messages (20261106182837, 2026-11-06: rentals_my_talks and rentals_talk_view give each side the other's first word only, listed in RAW_NAME_OK); 43 with Declutter trades (20261106163703, 2026-11-06: declutter_offer_swap names the buyer to the seller and declutter_respond_swap names the seller to the buyer, both through member_display_name, "Ann S."); 41 with Shops H1 (20261105185006, 2026-11-05: shops_my_talks and shops_talk_view give the shop the shopper's first word only, listed in RAW_NAME_OK); 39 with Helprs near you (20261104062747, 2026-11-04, Q2008: get_helprs_near_me names each neighbour through display_name_for_viewer, "Ann S."); 38 with the poster's Withdraw offer (20261102103429, 2026-11-02, Q2604: rpc_poster_withdraw_offer names the poster to the Helpr by the first word of member_display_name); 37 with continue another day (20261101231015, 2026-11-01: propose_job_continue_day and answer_job_continue_day name the other party by the first word of member_display_name); 35 with CMP-4 instant book (20261101063725, 20261101065105, 2026-11-01: instant_book_candidates, rpc_instant_book and rpc_instant_book_decline name the other party through member_display_name, "Ann S."); 32 with the profile link (20261101034834/20261101041833, 2026-11-01: public_profile_by_handle and rpc_ensure_my_handle, both listed in RAW_NAME_OK); 30 with list-for-seller (20261101034159, 2026-11-01: declutter_listed_for_me gives the seller the Helpr's first word only, listed in RAW_NAME_OK; declutter_decline_listed_for_me names the seller to the Helpr through member_display_name, "Ann S."); 28 with BUY-16's guest first-name read (20261031062900, 2026-10-31: declutter_guest_seller_first_name returns the first word only, listed in RAW_NAME_OK); 27 with Wanted photos and replies (20261030064727, 2026-10-30, B77/B82: declutter_my_wanted names the seller of each reply to the poster through member_display_name, "Ann S."); 26 with the Free change (20261030064021, 2026-10-30, Q2487: declutter_request_free names the asker to the giver and declutter_free_requests_for_item lists who asked, both through member_display_name, "Ann S."); 24 with admin_booking_sources (20261030013347, 2026-10-29, B59: admin-only, names each Helpr through display_name_for_viewer); 23 with declutter_admin_open_problems (20261028195212, 2026-10-28: admin-only, names buyer and seller through member_display_name, "Ann S."); 22 with find_helprs (20261027201848, 2026-10-27, Q2437: Find a Helpr names each Helpr through display_name_for_viewer); 21 with declutter_checkout_free (20261027170717, 2026-10-27: names the taker to the giver through member_display_name); 20 with admin_support_replies (20261023200521, 2026-10-23: admin-only, names the replying admin); 19 with board 141 (20261021102943, 2026-10-21: its three refund-request RPCs name the other party through member_display_name); 16 on the TRAIN K tree (2026-10-21): TRAIN J added the Declutter Wanted readers (declutter_wanted_browse names the poster through member_display_name)
    expect([...newestViews().keys()].sort()).toEqual(["analytics_events_real", "jobs_helper_safe", "open_jobs_browse"]); // prod pg_class, 2026-10-21
  });

  it("the inventory holds every callable function prod showed reading full_name (2026-10-21)", () => {
    // Live: pg_get_functiondef ILIKE '%full_name%' AND has_function_privilege('authenticated', oid, 'EXECUTE').
    // member_display_name is not here: its body reads only its p_full_name argument.
    for (const name of ["admin_ban_settlement_reviews", "admin_list_category_suggestions", "admin_support_queue", "apply_low_rating_flag",
      "claim_series_dates", "get_helper_tiers", "get_my_saved_helpers", "get_payout_batches", "get_pending_credentials",
      "get_public_profile_reviews", "get_quotes_for_request", "get_safe_profiles", "helpr_task_view", "nudge_confirm", "search_profiles_by_name"]) {
      expect(inventory, name).toContain(name);
    }
  });

  it("the grant replay agrees with prod for the functions that read full_name (pg_proc.proacl, 2026-10-21)", () => {
    // Measured live with has_function_privilege('authenticated', oid, 'EXECUTE') before this migration.
    for (const name of ["get_safe_profiles", "search_profiles_by_name", "get_my_saved_helpers", "get_quotes_for_request",
      "get_public_profile_reviews", "helpr_task_view", "nudge_confirm", "member_display_name", "claim_series_dates", ...Object.keys(RAW_NAME_OK)]) {
      expect(callable(name), name).toBe(true);
    }
    for (const name of ["complete_job_accept", "detect_stuck_payments", "purge_user_data", "retain_ban_for_user", "sweep_expired_auto_bans",
      "wipe_pre_verification_account", "notify_admins_new_member", "apply_consequence_ladder", "display_name_for_viewer"]) {
      expect(callable(name), name).toBe(false);
    }
    expect(acl.get("get_safe_profiles")!.anon).toBe(true);
  });

  it("the checker strips a mask call and still sees a raw read", () => {
    expect(readsRaw("SELECT public.display_name_for_viewer(p.full_name, p.user_id) AS full_name")).toBe(false);
    expect(readsRaw("SELECT public.member_display_name(p.full_name, NULL) INTO v")).toBe(false);
    expect(readsRaw("jsonb_build_object('full_name', public.member_display_name(p.full_name, NULL))")).toBe(false);
    expect(readsRaw("SELECT p.user_id, p.full_name, p.avatar_url")).toBe(true);
    expect(readsRaw("SELECT split_part(btrim(p.full_name), ' ', 1)")).toBe(true);
    expect(readsRaw("WHERE p.full_name ILIKE '%' || q || '%'")).toBe(true);
    expect(readsRaw("public.display_name_for_viewer(p.full_name, p.user_id) || full_name")).toBe(true);
  });

  it("every callable function reads full_name only through the masking helpers (or is listed with why)", () => {
    expect(rawReaders.filter((name) => !(name in RAW_NAME_OK))).toEqual([]);
  });

  it("no callable function reads a name through a function a client cannot call", () => {
    expect(internalRawReaders.length).toBeGreaterThan(5);
    expect(indirectReads("SELECT public.apply_consequence_ladder(x)")).toContain("apply_consequence_ladder");
    const reads = callableBodies
      .filter(([name]) => !(name in RAW_NAME_OK))
      .flatMap(([name, d]) => indirectReads(bodyOf(d.stmt)).map((fn) => ({ name, fn })));
    expect(reads.filter((r) => !(r.fn in INDIRECT_OK)).map((r) => `${r.name} -> ${r.fn}`)).toEqual([]);
    // Two-way: every listed internal reader is still one, and a callable function still reaches it.
    for (const fn of Object.keys(INDIRECT_OK)) {
      expect(internalRawReaders, fn).toContain(fn);
      expect(reads.some((r) => r.fn === fn), fn).toBe(true);
    }
  });

  it("no callable function hands back a whole profiles row", () => {
    expect(dumpsProfileRows("CREATE FUNCTION f() RETURNS jsonb AS $$ SELECT to_jsonb(p) FROM public.profiles p $$;")).toBe(true);
    expect(dumpsProfileRows("CREATE FUNCTION f() RETURNS jsonb AS $$ DECLARE v public.profiles; BEGIN RETURN to_jsonb(v); END $$;")).toBe(true);
    expect(dumpsProfileRows("CREATE FUNCTION f() RETURNS SETOF public.profiles AS $$ SELECT 1 $$;")).toBe(true);
    expect(dumpsProfileRows("CREATE FUNCTION f() RETURNS jsonb AS $$ SELECT to_jsonb(p.user_id) FROM public.profiles p $$;")).toBe(false);
    expect(callableBodies.length).toBeGreaterThan(350);
    // The admin-only RAW_NAME_OK entries may (get_pending_credentials does); everyone else may not.
    expect(callableBodies.filter(([name, d]) => !(name in RAW_NAME_OK) && dumpsProfileRows(d.stmt)).map(([name]) => name)).toEqual([]);
    expect(dumpsProfileRows(defs.get("get_pending_credentials")!.stmt)).toBe(true);
  });

  it("every listed exception is still callable and still reads full_name raw (two-way)", () => {
    for (const name of Object.keys(RAW_NAME_OK)) {
      expect(rawReaders, name).toContain(name);
    }
  });

  it("every admin-only exception carries the admin gate in its body", () => {
    expect(ADMIN_ONLY.length).toBe(14); // 12 with shops_admin_directory (SHO-444 Find a shop or order, fix queue 12-03 Q2-05, 2026-12-07); 11 with declutter_admin_orders (DEC-570 order lookup, fix queue 12-03 Q1-05, 2026-12-07); 10 with shops_admin_queue (SHO-464 strike names, land #5157, 2026-12-06); 9 with admin_app_signins_week (owner app sign-ins, 2026-11-20); 8 with admin_booking_sources (F136, 2026-11-09); 7 with admin_support_replies (2026-10-23)
    for (const name of ADMIN_ONLY) {
      expect(bodyOf(defs.get(name)!.stmt), name).toMatch(/\bhas_role\s*\([^;]*?'admin'/i);
    }
  });

  it("the member-facing readers return display_name_for_viewer, the first-name readers member_display_name", () => {
    expect(Object.keys(MASKED_RESTATED_LATER).every((n) => MASKED_READERS.includes(n))).toBe(true);
    for (const name of MASKED_READERS) {
      expect(defs.get(name)!.file, name).toBe(MASKED_RESTATED_LATER[name] ?? THIS);
      expect(bodyOf(defs.get(name)!.stmt), name).toMatch(/\bpublic\.display_name_for_viewer\(\s*\w+\.full_name\s*,/);
    }
    expect(Object.keys(RESTATED_LATER).every((n) => FIRST_NAME_READERS.includes(n))).toBe(true);
    for (const name of FIRST_NAME_READERS) {
      expect(defs.get(name)!.file, name).toBe(RESTATED_LATER[name] ?? THIS);
      expect(readsRaw(bodyOf(defs.get(name)!.stmt)), name).toBe(false);
      expect(bodyOf(defs.get(name)!.stmt), name).toMatch(/\bpublic\.member_display_name\(\s*(?:\w+\.)?full_name\s*,/);
    }
  });

  // F136 (owner UI audit 2026-11-09): the owner, an admin, saw surnames on /helprs. Admins read full names on admin
  // screens (profiles under the admin RLS policy); member screens give everyone but the owner of the row "First L.".
  it("display_name_for_viewer shows the full name only to the owner or the server (not an admin), and no client may call it", () => {
    const d = defs.get("display_name_for_viewer");
    expect(d?.file).toBe("20261109174206_member_screens_short_names_for_admins_too.sql");
    const body = bodyOf(d!.stmt);
    expect(body).toMatch(/WHEN p_owner_id IS NOT NULL AND p_owner_id = \(SELECT auth\.uid\(\)\) THEN p_full_name/);
    expect(body).toMatch(/WHEN \(SELECT public\.is_server_context\(\)\) THEN p_full_name/);
    expect(body).not.toMatch(/has_role/);
    expect(body.match(/THEN p_full_name/g)?.length).toBe(2);
    expect(body).toMatch(/ELSE public\.member_display_name\(p_full_name, NULL\)/);
    expect(callable("display_name_for_viewer")).toBe(false);
  });

  it("member_display_name splits on formatName's exact whitespace set, never the locale's \\s", () => {
    const body = bodyOf(defs.get("member_display_name")!.stmt);
    // 20261121233442 (Jobs audit 11-21, G9) restates it to skip a name suffix and bracketed text, same whitespace set.
    expect(defs.get("member_display_name")!.file).toBe("20261121233442_member_display_name_skips_suffixes.sql");
    expect(body).not.toMatch(/\\s/);
    expect(body.match(/\[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff\]\+/g)?.length).toBe(3);
  });

  it("no view reads full_name", () => {
    const bad = [...newestViews().entries()].filter(([, sql]) => /\bfull_name\b/i.test(sql)).map(([name]) => name);
    expect(bad).toEqual([]);
  });
});
