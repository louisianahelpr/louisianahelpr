/**
 * GUARD (Q290): "Download My Data" covers every table that holds a person.
 *
 * Derived from the schema, not from a hand list: every public column that
 * references a person (by name in the generated types, or by a migration's
 * foreign key to auth.users / profiles) must be either a column the NEWEST
 * export_my_data() scopes rows by, or a reasoned EXEMPT entry. Two-way: an
 * entry naming a table or column the schema no longer has as a person column
 * fails too, so the lists cannot go stale. Also checks that every section is
 * filtered to the caller (no unscoped read), that the columns the inventory
 * says are stripped really are, that anon cannot execute it, and that the
 * client, the edge function and the privacy journey all agree on the sections.
 *
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('thread_pins', | v_out := v_out \|\| v_t; PERFORM ('thread_pins',
 * Shops audit 11-12 S014: reviews (blind rule, writer stripped), requests (buyer stripped), the problem note to the buyer only.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('shop_reviews', | v_out := v_out \|\| v_t; PERFORM ('shop_reviews',
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('shop_item_files', | v_out := v_out \|\| v_t; PERFORM ('shop_item_files',
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | - 'problem_note' - 'shop_side_note' - 'shop_side_photo_path' ORDER BY | - 'problem_note' ORDER BY
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE t.shop_side_note IS NOT NULL AND EXISTS (SELECT 1 FROM public.shop_orders o WHERE o.id = t.order_id AND o.seller_id = v_uid) | WHERE t.shop_side_note IS NOT NULL AND EXISTS (SELECT 1 FROM public.shop_orders o WHERE o.id = t.order_id AND v_uid IN (o.buyer_id, o.seller_id))
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_agg(to_jsonb(t) - 'problem_note' - 'shop_side_note' | jsonb_agg(to_jsonb(t) - 'shop_side_note'
 * Quotes (Q1866, 20261030081455): requests by poster, quotes by quoter, the quotes on the member's requests
 * without the quoter's id, and the counter-offers on a quote the member is a side of.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('job_quotes', | v_out := v_out \|\| v_t; PERFORM ('job_quotes',
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | to_jsonb(t) - 'quoter_id' - 'photo_paths' | to_jsonb(t) - 'photo_paths'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE r.poster_id = v_uid))); | WHERE r.poster_id = v_uid OR true)));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE q.quoter_id = v_uid OR r.poster_id = v_uid))); | WHERE q.quoter_id = v_uid OR true)));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.poster_id = v_uid)); |       WHERE true));
 * Bundle requests (Q2268, 20261104123305): the member's own asks as either side, and the items on them.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.buyer_id = v_uid OR t.seller_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_bundle_request_items' |       WHERE true));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_bundle_request_items'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | AND v_uid IN (r.buyer_id, r.seller_id)))); | AND v_uid IN (r.buyer_id, r.seller_id) OR true)));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_bundle_requests', | v_out := v_out \|\| v_t; PERFORM ('declutter_bundle_requests',
 * Shipping S5: the buyer's own shipments (20261103202529).
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('shipments', | v_out := v_out \|\| v_t; PERFORM ('shipments',
 * Remembered listing choices: the seller's own row (20261030153635).
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.member_id = v_uid)); |       WHERE true));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_seller_defaults', | v_out := v_out \|\| v_t; PERFORM ('declutter_seller_defaults',
 * Porch days: the seller's own porch-days section (20261029223949).
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.seller_id = v_uid));\n  -- Q2278 | WHERE true));\n  -- Q2278
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_seller_porch_days', | v_out := v_out \|\| v_t; PERFORM ('declutter_seller_porch_days',
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |         OR (t.reviewee_id = v_uid AND t.status = 'published' |         OR (t.reviewee_id = v_uid AND true
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | CASE WHEN t.customer_id = v_uid OR public.user_may_see_job_address(t.id, v_uid) | CASE WHEN true
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_agg(to_jsonb(t) - 'flag_reason') | jsonb_agg(to_jsonb(t))
 * Q1232: the applicant's own application rows keep flag_reason again.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | CASE WHEN t.helper_id = v_uid THEN to_jsonb(t) - 'flag_reason' | CASE WHEN t.helper_id = v_uid THEN to_jsonb(t)
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.user_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('nps_responses' |       WHERE true));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('nps_responses'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | AND t.user_id IS NULL AND t.created_at | AND t.created_at
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | = v_email AND t.recipient_id IS NULL) | = v_email)
 * @mutate supabase/migrations/20261106191100_homes_talk_report_and_export.sql | GRANT EXECUTE ON FUNCTION public.export_my_data(uuid) TO service_role; | GRANT EXECUTE ON FUNCTION public.export_my_data(uuid) TO service_role, authenticated;
 * @mutate supabase/migrations/20261106191100_homes_talk_report_and_export.sql | DROP FUNCTION IF EXISTS public.export_my_data(); | SELECT 1;
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE lower(t.email) = v_email AND t.created_at >= v_created)); |       WHERE lower(t.email) = v_email));
 * @mutate src/test/helpers/dataExportInventory.ts |   "profiles.email": { reason: | "profiles.no_such_column": { reason:
 * @mutate src/test/helpers/dataExportInventory.ts |   "retained_bans.email_sha256": { reason: | "retained_banz.email_sha256": { reason:
 * A3-I6 (2026-10-29): helper_shadowbans left the export, and with it the created_by strip; this one now puts the section (staff id and all) back.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('payout_holds', |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('helper_shadowbans', (SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM public.helper_shadowbans t\n      WHERE t.helper_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('payout_holds',
 * @mutate supabase/functions/export-my-data/index.ts |       storage_objects: storageObjects, |       files: storageObjects,
 * @mutate scripts/lib/privacyJourney.mjs | KNOWN_NOT_EXPORTED = []; | KNOWN_NOT_EXPORTED = ["reports"];
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.payer_id = v_uid OR t.helper_id = v_uid)); |       WHERE t.helper_id = v_uid));
 * Q2109: a sub-select section's residue may hold only AND / OR / brackets: NOT and OR 1=1 each turn it red.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | FROM public.shop_order_lines t\n      WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR o.seller_id = v_uid))); | FROM public.shop_order_lines t\n      WHERE NOT t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR o.seller_id = v_uid)));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | FROM public.shop_order_lines t\n      WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR o.seller_id = v_uid))); | FROM public.shop_order_lines t\n      WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR o.seller_id = v_uid) OR 1=1));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.helper_id = v_uid OR t.parent_job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('recurring_visit_payments' |       WHERE t.helper_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('recurring_visit_payments'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | CASE WHEN t.helper_id = v_uid THEN to_jsonb(t) ELSE to_jsonb(t) - 'stripe_transfer_id' - 'status' - 'paid_at' - 'failure_reason' - 'failed_transfer_ids' END | to_jsonb(t)
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | AND NOT public.are_users_blocked(t.helper_id, v_uid)))); | )));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | ELSE jsonb_build_object('id', t.id, 'job_id', t.job_id, 'helper_id', t.helper_id, 'status', t.status, | ELSE to_jsonb(t) - 'flag_reason' \|\| jsonb_build_object('status', t.status,
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | ELSE jsonb_build_object('id', t.id, 'job_id', t.job_id, 'helper_id', t.helper_id, 'slot_no', t.slot_no, 'status', t.status, | ELSE to_jsonb(t) \|\| jsonb_build_object('status', t.status,
 * Homes rent + deposit (20261019083350): tenancy-keyed sections scoped by the rental_tenancies sub-select.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE tn.landlord_id = v_uid OR tn.tenant_id = v_uid)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('rental_rent_charges' | WHERE tn.landlord_id = v_uid OR true)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('rental_rent_charges'
 * Reconcile (20261015084728, restated by 20261016053541, 20261017044046, the train's 20261017055501/055506/061157, Rentals' 20261017205607 and Shops' 20261018164443): the export keeps main's category_suggestions AND the Declutter sections.
 * Shops M1 (20261018164443): the member's shop orders (either side) and their lines, Stripe ids and error text dropped.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.buyer_id = v_uid OR t.seller_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('shop_order_lines' |       WHERE true));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('shop_order_lines'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | FROM public.shop_order_lines t\n      WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR o.seller_id = v_uid))); | FROM public.shop_order_lines t\n      WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.buyer_id = v_uid OR true)));
 * Lane J (20261017055501): the second declutter_problems section stays scoped to the member's own orders and strips the reporter.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | AND (o.buyer_id = v_uid OR o.seller_id = v_uid) | AND (o.buyer_id = v_uid OR true)
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE t.reporter_id IS DISTINCT FROM v_uid | WHERE true OR t.reporter_id IS DISTINCT FROM v_uid
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | - 'reporter_id' - 'photo_paths' | - 'photo_paths'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_build_object('category_suggestions', | jsonb_build_object('category_suggestionz',
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_build_object('declutter_bookings', | jsonb_build_object('declutter_bookingz',
 * Reconcile (20261017205607, carried by Shops' 20261018164443): the export also keeps the Rentals S1 sections (20261017205605).
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_build_object('rental_tenancies', | jsonb_build_object('rental_tenancyz',
 * Owner 2026-10-17: the landlord never sees which admin reviewed the proof; the invite token hash never leaves.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_agg(to_jsonb(t) - 'ownership_reviewed_by') | jsonb_agg(to_jsonb(t))
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | jsonb_agg(to_jsonb(t) - 'invite_token_sha256') | jsonb_agg(to_jsonb(t))
 * Q1233: a renamed live policy, and a read policy calling an unclassified function.
 * @mutate supabase/migrations/20261005061536_restate_policies_made_outside_migrations.sql | CREATE POLICY "disputes parties select" ON public.disputes | CREATE POLICY "disputes parties read" ON public.disputes
 * Q1329: a replayed policy whose roles (or PERMISSIVE) differ from prod's, and an unmodelled role loop.
 * @mutate supabase/migrations/20261005061536_restate_policies_made_outside_migrations.sql |   AS PERMISSIVE FOR UPDATE TO authenticated\n |   AS PERMISSIVE FOR UPDATE TO authenticated, anon\n
 * @mutate supabase/migrations/20261005061536_restate_policies_made_outside_migrations.sql |   AS PERMISSIVE FOR UPDATE TO authenticated\n |   AS RESTRICTIVE FOR UPDATE TO authenticated\n
 * @mutate src/test/helpers/dataExportInventory.ts |     to: "service_role", |     to: "authenticated",
 * @mutate src/test/helpers/dataExportInventory.ts |   "20260506000000_scope_service_role_policies_to_service_role.sql": { |   "20260506000000_no_such_migration.sql": {
 * @mutate supabase/migrations/20261005061536_restate_policies_made_outside_migrations.sql | (lower(recipient_email) = lower(( SELECT auth.email() AS email))) | public.zz_mail_owner(recipient_email)
 * Q1235: a Helpr-side job sub-select on the poster's refunds.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.customer_id = v_uid));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('chargeback_clawbacks' |       WHERE t.customer_id = v_uid OR t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.helper_id = v_uid)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('chargeback_clawbacks'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('str_calendar_connections' | WHERE t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid OR true)));\n  v_out := v_out \|\| v_t; v_t := jsonb_build_object('str_calendar_connections'
 * Q2262 (spec B42): a seller's own export never carries the private price-drop stop.
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | to_jsonb(t) - 'ai_flag_reason' - 'drop_stop_cents' | to_jsonb(t) - 'ai_flag_reason'
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql | WHERE h.buyer_id = v_uid OR h.seller_id = v_uid))); | WHERE h.buyer_id = v_uid OR true)));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.helpr_id = v_uid OR t.released_helpr_id = v_uid)); |       WHERE t.helpr_id = v_uid));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |       WHERE t.seller_id = v_uid OR t.manager_id = v_uid OR t.ended_by = v_uid)); |       WHERE true));
 * @mutate supabase/migrations/20261217024427_export_my_data_shops_money_and_details.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_manager_payouts', |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('declutter_manager_payouts_x',
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { anonExecuteRevoked, latestFunctionDefs } from "./helpers/rpcErrorInventory";
import {
  EXEMPT,
  EXPORTED,
  EXTRA_SECTIONS,
  POSTER_SIDE_EXEMPT,
  exportSections,
  helperReadableViaJob,
  posterReadableViaJob,
  publicTables,
  replayedPolicies,
  ROLE_SCOPING_LOOPS,
  userKeyedColumns,
} from "./helpers/dataExportInventory";
import { EXPORT_SECTIONS, KNOWN_NOT_EXPORTED } from "../../scripts/lib/privacyJourney.mjs";
import { readdirSync } from "./helpers/trackedFiles";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "supabase", "migrations");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const tables = publicTables();
const userCols = userKeyedColumns(tables);
const defs = latestFunctionDefs(MIGRATIONS);
// SHO-502: the body prod runs, with in-place rewrites (pg_get_functiondef + regexp_replace) replayed, so a section added
// that way (20261221210909 shop_specials) is read, and one removed that way is missed here too.
// Comments blanked: words in a comment are neither a filter nor a leftover (20261228141836 has one inside a WHERE).
const body = blankSqlComments(effectiveDefs(MIGRATIONS).get("export_my_data")?.stmt ?? "");
const sections = exportSections(body);
const sectionOf = (table: string) => EXPORTED[table]?.section ?? table;
/** An EXTRA_SECTIONS section's WHERE, whitespace-flattened, its closing parens dropped. */
const extraWhere = (text: string) =>
  text.slice(text.search(/\bWHERE\b/i)).replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").replace(/\)+\s*$/, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** `t.<col> IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid [OR j.helper_id = v_uid])`, closed right there. */
const posterClause = (col: string) =>
  new RegExp(
    `\\bt\\.${esc(col)}\\s+IN\\s*\\(\\s*SELECT\\s+j\\.id\\s+FROM\\s+public\\.jobs\\s+j\\s+WHERE\\s+j\\.customer_id\\s*=\\s*v_uid\\s*(?:OR\\s+j\\.helper_id\\s*=\\s*v_uid\\s*)?\\)`,
    "i",
  );

describe("export_my_data covers every user-keyed table (Q290)", () => {
  it("the schema inventory is real (floors)", () => {
    expect(tables.size).toBeGreaterThan(80);
    expect(userCols.size).toBeGreaterThan(100);
    expect(sections.length).toBeGreaterThan(55);
  });

  it("every person column is exported-by or exempt", () => {
    const uncovered = [...userCols]
      .filter((k) => {
        const [t, c] = k.split(".");
        return !EXPORTED[t]?.by.includes(c) && !EXEMPT[k];
      })
      .sort();
    expect(uncovered, "add each to EXPORTED (and export_my_data) or EXEMPT with a reason").toEqual([]);
  });

  it("no stale entry: every EXPORTED/EXEMPT column is a live person column", () => {
    const stale: string[] = [];
    for (const [t, { by }] of Object.entries(EXPORTED)) {
      if (!tables.has(t)) stale.push(`${t} (table gone)`);
      for (const c of by) if (!userCols.has(`${t}.${c}`)) stale.push(`${t}.${c}`);
    }
    for (const k of Object.keys(EXEMPT)) if (!userCols.has(k)) stale.push(k);
    expect(stale.sort()).toEqual([]);
  });

  it("no column is both exported-by and exempt", () => {
    const both = Object.keys(EXEMPT).filter((k) => {
      const [t, c] = k.split(".");
      return EXPORTED[t]?.by.includes(c);
    });
    expect(both).toEqual([]);
  });

  it("the NEWEST export_my_data has exactly one section per EXPORTED table, scoped by each column", () => {
    expect(body, "export_my_data() not found in the migrations").not.toBe("");
    const names = sections.map((s) => s.name).sort();
    expect(names).toEqual([...Object.keys(EXPORTED).map(sectionOf), ...Object.keys(EXTRA_SECTIONS)].sort());
    const missing: string[] = [];
    for (const [t, { by }] of Object.entries(EXPORTED)) {
      const s = sections.find((x) => x.name === sectionOf(t));
      if (!s || s.table !== t) {
        missing.push(`${sectionOf(t)} reads public.${s?.table}, not public.${t}`);
        continue;
      }
      for (const c of by) {
        const re = new RegExp(`(?:lower\\()?\\bt\\.${c}\\)?\\s*=\\s*v_(?:uid|email)\\b`);
        if (!re.test(s.text)) missing.push(`${t}.${c}`);
      }
    }
    expect(missing, "export_my_data does not filter these by the caller").toEqual([]);
  });

  it("an EXTRA section reads its table, carries exactly its registered scope, and strips the reporter's fields", () => {
    expect(Object.keys(EXTRA_SECTIONS).length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const [name, { table, scope, stripped, noPersonColumn }] of Object.entries(EXTRA_SECTIONS)) {
      // A table with no person column at all (keyed by its parent row) is exported ONLY by its EXTRA section.
      if (noPersonColumn) expect(EXPORTED[table], `${name}: a no-person-column table has no EXPORTED entry`).toBeUndefined();
      else expect(EXPORTED[table], `${name}: its table must also have its own EXPORTED section`).toBeDefined();
      const s = sections.find((x) => x.name === name);
      if (!s) { wrong.push(`${name}: no section`); continue; }
      if (s.table !== table) wrong.push(`${name} reads public.${s.table}, not public.${table}`);
      if (extraWhere(s.text) !== extraWhere(scope)) wrong.push(`${name}: WHERE is "${extraWhere(s.text)}"`);
      for (const c of stripped) if (!new RegExp(`-\\s*'${c}'`).test(s.text)) wrong.push(`${name}: ${c} must be stripped`);
    }
    expect(wrong).toEqual([]);
  });

  it("every section is filtered to the caller: its WHERE compares only to v_uid / v_email", () => {
    const unscoped = sections.filter((s) => {
      // An EXTRA section is scoped through its parent row: it must carry its
      // registered WHERE exactly (the test above); anything else is unscoped.
      const extra = EXTRA_SECTIONS[s.name];
      if (extra) return extraWhere(s.text) !== extraWhere(extra.scope);
      const where = s.text.slice(s.text.search(/\bWHERE\b/i));
      if (!/\bWHERE\b/i.test(s.text)) return true;
      // Every top-level comparison in the WHERE is to the caller. Strip the
      // caller comparisons and the sub-selects that are themselves scoped;
      // whatever is left must not be a bare predicate.
      const residue = where
        // Only the known caller-scoped sub-selects, spelled out: a generic
        // "(SELECT ... v_uid ...)" strip also swallowed `... = v_uid OR true)`, a
        // section handed to every caller (lh-authz-rls review of Q739).
        .replace(
          /\(SELECT j\.id FROM public\.jobs j WHERE j\.(?:customer_id|helper_id) = v_uid(?: OR j\.(?:customer_id|helper_id) = v_uid)?\)|\(SELECT g\.job_id FROM public\.group_job_helpers g WHERE g\.helper_id = v_uid\)|\(SELECT i\.id FROM public\.declutter_items i WHERE i\.seller_id = v_uid\)|\(SELECT s\.lease_id FROM public\.rental_lease_signers s WHERE s\.user_id = v_uid\)|\(SELECT o\.id FROM public\.shop_orders o WHERE o\.buyer_id = v_uid OR o\.seller_id = v_uid\)|\(SELECT tn\.id FROM public\.rental_tenancies tn WHERE tn\.landlord_id = v_uid OR tn\.tenant_id = v_uid\)|\(SELECT h\.id FROM public\.declutter_handover_talks h WHERE h\.buyer_id = v_uid OR h\.seller_id = v_uid\)|\(SELECT ot\.id FROM public\.declutter_order_talks ot JOIN public\.declutter_orders o ON o\.id = ot\.order_id\s+WHERE v_uid IN \(o\.buyer_id, o\.seller_id\)\)|\(SELECT l\.id FROM public\.rental_listings l WHERE l\.owner_id = v_uid\)|\(SELECT ht\.id FROM public\.home_talks ht JOIN public\.rental_listings l ON l\.id = ht\.listing_id\s+WHERE ht\.member_id = v_uid OR l\.owner_id = v_uid\)|\(SELECT tn\.id FROM public\.rental_tenancies tn WHERE tn\.landlord_id = v_uid\)|\(SELECT ht\.id FROM public\.home_talks ht\s+WHERE public\.home_talk_side\(ht\.id, v_uid\) IS NOT NULL\)|\(SELECT s\.id FROM public\.shops s WHERE s\.owner_id = v_uid\)|\(SELECT o\.id FROM public\.shop_orders o WHERE o\.seller_id = v_uid\)|\(SELECT i\.id FROM public\.shop_items i WHERE i\.owner_id = v_uid\)|\(SELECT st\.id FROM public\.shop_talks st JOIN public\.shops s ON s\.id = st\.shop_id\s+WHERE st\.buyer_id = v_uid OR s\.owner_id = v_uid\)/g,
          "",
        )
        // declutter_questions: the seller's answers on their own items (20261014200728).
        // applications: the poster's branch mirrors its policy's block rule.
        .replace(/AND NOT public\.are_users_blocked\(t\.helper_id, v_uid\)/g, "")
        .replace(/(?:lower\()?\bt\.\w+\)?\s*=\s*v_(?:uid|email)\b/g, "")
        .replace(/NOT coalesce\(t\.flagged_hidden, false\)/g, "")
        .replace(/AND t\.created_at >= v_created/g, "")
        .replace(/AND t\.(?:user_id|recipient_id) IS NULL/g, "")
        .replace(/AND t\.status = 'published'\s+AND t\.feedback_visible_at IS NOT NULL AND t\.feedback_visible_at <= now\(\)/g, "")
        // declutter_reviews (20261015042253): a review ABOUT the caller is theirs once public (both sides
        // reviewed, or 14 days after handover); the blind-period rule is this exact sub-select.
        .replace(/AND\s+EXISTS\s+\(SELECT\s+1\s+FROM\s+public\.declutter_orders\s+o\s+WHERE\s+o\.id\s+=\s+t\.order_id\s+AND\s+\(o\.handed_over_at\s+<=\s+now\(\)\s+-\s+interval\s+'14 days'\s+OR\s+\(SELECT\s+count\(\*\)\s+FROM\s+public\.declutter_reviews\s+r2\s+WHERE\s+r2\.order_id\s+=\s+t\.order_id\)\s+=\s+2\)\)/g, "")
        // shop_reviews (S014, 20261112081700): the same blind rule on shop orders.
        .replace(/AND\s+EXISTS\s+\(SELECT\s+1\s+FROM\s+public\.shop_orders\s+o\s+WHERE\s+o\.id\s+=\s+t\.order_id\s+AND\s+\(o\.handed_over_at\s+<=\s+now\(\)\s+-\s+interval\s+'14 days'\s+OR\s+\(SELECT\s+count\(\*\)\s+FROM\s+public\.shop_reviews\s+r2\s+WHERE\s+r2\.order_id\s+=\s+t\.order_id\)\s+=\s+2\)\)/g, "")
        // helpr_task_reviews (DEC-207, 20261211020100): a review ABOUT the Helpr is theirs once public, 14 days after "I got
        // it" (get_public_profile_stats' blind rule); this exact sub-select.
        .replace(/AND\s+EXISTS\s+\(SELECT\s+1\s+FROM\s+public\.helpr_tasks\s+ht\s+WHERE\s+ht\.id\s+=\s+t\.task_id\s+AND\s+ht\.status\s+=\s+'confirmed'\s+AND\s+ht\.confirmed_at\s+<=\s+now\(\)\s+-\s+interval\s+'14 days'\)/g, "")
        .replace(/\bt\.(?:id|job_id|parent_job_id|item_id|order_id|tenancy_id|talk_id|listing_id|shop_id) IN\b/g, "");
      // Every legitimate sub-select was stripped above, so a SELECT left over is
      // unknown (`t.job_id IN (SELECT j.id ... WHERE j.status = 'open')` would
      // hand every caller those rows).
      // Q2109: and what is left may only join those comparisons (AND / OR, brackets, the statement's end). A leftover
      // NOT (everyone else's rows) or `OR 1=1` passed the old bare-predicate check.
      const left = residue.replace(/^WHERE/i, "");
      return /\bt\.\w+|\btrue\b|\bSELECT\b/i.test(left) || !/^[\s();]*(?:(?:AND|OR)[\s();]*)*$/i.test(left);
    });
    expect(unscoped.map((s) => s.name)).toEqual([]);
    expect(body).toMatch(/v_uid\s+uuid\s*:=\s*p_user_id;/);
    expect(body).toMatch(/IF v_uid IS NULL THEN\s*RAISE EXCEPTION/);
  });

  it("Q739: a row the poster may read on their own job is in the poster's export", () => {
    // Derived from RLS, not a list: every table whose SELECT policy admits the
    // job's poster AS the poster (a jobs subquery on customer_id, or
    // is_series_party) must return those rows to the poster, the disputes
    // section's shape: `t.<job column> IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid`.
    const viaJob = posterReadableViaJob();
    // EXACT (2026-10-03: 14, equal to the live policies' set measured by the
    // lh-authz-rls review): a table joining or leaving must be classified here.
    // 14 -> 13 (2026-10-04, Q1230): job_views is server-only, its poster
    // SELECT policy dropped (20261004185317).
    // 13 -> 12 (2026-10-04, Q1168): the row-blind realtime-topic copy on
    // public.messages is dropped (20261004192943).
    // 12 -> 13 (2026-10-06, Q1461): job_access_notes, the poster's Access &
    // Parking notes (exported to the poster in their own section).
    expect(viaJob.size).toBe(18); // 18: +1 crew_dispute_sides (20261228154153, JWO-23). 17: +1 job_visits (20261209235000). 16: +1 job_missed_returns (20261108214605). 15: +2 continue another day (20261101231015): job_continue_days, job_continue_events (both exported to the poster by 20261102030000, LEAD-EXPORT-CONTINUE-DAY)
    expect(viaJob.has("job_views"), "Q1230: the poster reads view counts through get_job_view_counts, never the rows").toBe(false);
    expect(viaJob.get("applications")).toBe("job_id"); // the auth.uid() IN (SELECT customer_id ...) spelling
    expect(viaJob.get("disputes")).toBe("job_id");
    expect(viaJob.get("series_visit_holds")).toBe("parent_job_id");
    const missing: string[] = [];
    for (const [t, col] of viaJob) {
      if (POSTER_SIDE_EXEMPT[t]) continue;
      const s = sections.find((x) => x.table === t);
      if (!s || !posterClause(col).test(s.text)) missing.push(`${t} (job column ${col}${s ? "" : ", no section"})`);
    }
    expect(missing, "the poster can read these rows on their own jobs, but their export leaves them out").toEqual([]);
    const stale = Object.keys(POSTER_SIDE_EXEMPT).filter((t) => !viaJob.has(t));
    expect(stale, "POSTER_SIDE_EXEMPT entries that no longer name a poster-readable table").toEqual([]);
    const coveredAnyway = Object.keys(POSTER_SIDE_EXEMPT).filter((t) => {
      const s = sections.find((x) => x.table === t);
      return s && viaJob.has(t) && posterClause(viaJob.get(t)!).test(s.text);
    });
    expect(coveredAnyway, "POSTER_SIDE_EXEMPT entries whose section already gives the poster their rows: remove them").toEqual([]);
  });

  it("Q739: never wider, only a table whose RLS lets the poster read the row gives the poster that row", () => {
    const viaJob = posterReadableViaJob();
    const wider = sections
      .filter((s) => /\(\s*SELECT\s+j\.id\s+FROM\s+public\.jobs\s+j\s+WHERE\s+[^()]*\bj\.customer_id\s*=\s*v_uid\b[^()]*\)/i.test(s.text))
      .filter((s) => !viaJob.has(s.table))
      .map((s) => s.table);
    expect(wider, "these sections give the poster rows the app's own SELECT rules never show them").toEqual([]);
  });

  it("Q1235: never wider on the Helpr's side, a job's Helpr gets a row through the job only where RLS shows it to them", () => {
    // Derived from RLS as the poster side is: every table whose SELECT/ALL policy
    // admits the job's hired Helpr through a jobs sub-select on helper_id (or
    // is_series_party). A section that hands the Helpr rows through
    // `(SELECT j.id FROM public.jobs j WHERE ... j.helper_id = v_uid ...)` must be
    // one of those tables, else the export shows the Helpr rows (a poster's
    // refunds, say) the app never does.
    const viaJob = helperReadableViaJob();
    expect(viaJob.size, "no Helpr-readable-via-job table parsed from the policies").toBeGreaterThan(3);
    expect(viaJob.get("disputes")).toBe("job_id");
    expect(viaJob.has("payment_refunds"), "payment_refunds is the poster's; no policy shows it to the Helpr").toBe(false);
    const helperSide = sections.filter((s) =>
      /\(\s*SELECT\s+j\.id\s+FROM\s+public\.jobs\s+j\s+WHERE\s+[^()]*\bj\.helper_id\s*=\s*v_uid\b[^()]*\)/i.test(s.text),
    );
    // EXACT (2026-10-05): the sections that use the Helpr's job sub-select today. +2 (20261102030000,
    // LEAD-EXPORT-CONTINUE-DAY): job_continue_days and job_continue_events, both read by the job's Helpr in the app. +1 (20261226052635, SEC-13): job_missed_returns, the same.
    expect(helperSide.map((s) => s.table).sort()).toEqual(["disputes", "job_continue_days", "job_continue_events", "job_missed_returns", "job_revisions"]);
    const wider = helperSide.filter((s) => !viaJob.has(s.table)).map((s) => s.table);
    expect(wider, "these sections give the Helpr rows the app's own SELECT rules never show them").toEqual([]);
  });

  it("Q1233: the policy replay equals the live policies (two-way, by table, name, command, roles and PERMISSIVE/RESTRICTIVE)", () => {
    // The never-wider/never-narrower checks above derive readability from the
    // policies the MIGRATIONS leave. That is only prod's truth while the files
    // describe prod: 2026-10-05 four policies had been changed outside them
    // (restated by 20261005061536). Live list: the write-contract snapshot of prod.
    // Q1329: roles and PERMISSIVE/RESTRICTIVE too, so a policy re-scoped (or made
    // restrictive) outside the migrations fails here. USING / WITH CHECK text is
    // not compared: the snapshot does not carry it.
    const snap = JSON.parse(read("scripts/audit/write-contract.snapshot.json")) as {
      tables: Record<string, { policies?: { name: string; cmd: string; roles: string[]; permissive: string }[] }>;
    };
    const live = new Set<string>();
    for (const [t, v] of Object.entries(snap.tables))
      for (const p of v.policies ?? []) live.add(`${t}: "${p.name}" ${p.cmd} TO ${[...p.roles].sort().join(",")} ${p.permissive}`);
    const replay = new Set<string>();
    for (const [k, v] of replayedPolicies()) {
      if (!snap.tables[v.table]) continue; // a dropped table, or a view/other schema the snapshot does not cover
      const cmd = (/\bfor\s+(all|select|insert|update|delete)\b/i.exec(v.text)?.[1] ?? "all").toUpperCase();
      replay.add(`${v.table}: "${k.slice(k.indexOf(":") + 1)}" ${cmd} TO ${v.roles.join(",")} ${v.permissive}`);
    }
    expect(live.size, "no policy in the write-contract snapshot").toBeGreaterThan(150);
    expect([...live].filter((x) => / RESTRICTIVE$/.test(x)).length, "the snapshot carries no RESTRICTIVE policy: is permissive read?").toBeGreaterThan(0);
    expect([...live].filter((x) => !replay.has(x)).sort(), "live on prod but in no migration: restate it in one").toEqual([]);
    expect([...replay].filter((x) => !live.has(x)).sort(), "in the migrations but not live: a migration must drop it, or prod lost it").toEqual([]);
  });

  it("Q1329: every migration that re-scopes policy roles in a loop is modelled by the replay (two-way)", () => {
    const loops = readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith(".sql"))
      .filter((f) => /'alter\s+policy[^']*\bto\s+\w+/i.test(blankSqlComments(readFileSync(join(MIGRATIONS, f), "utf8"))))
      .sort();
    expect(loops.length, "no role-scoping loop found: is the pattern still read?").toBeGreaterThan(1);
    expect(loops, "a migration re-scopes policy roles in a loop the replay does not model").toEqual(Object.keys(ROLE_SCOPING_LOOPS).sort());
  });

  it("Q1233: every function a SELECT/ALL policy calls is a known one", () => {
    // The readability derivations read policy TEXT; a helper function hides
    // who it admits. Each one a read policy calls is classified here (EXACT).
    // seed_review_hidden (Q552): hides test-account reviews from real readers once the launch switch is on; it never widens what a reader sees.
    // can_read_job_access_notes (Q1461): the poster, the job's helper_id, the
    // series' recurring_helper_id and the crew roster, for job_access_notes;
    // its policy spells the poster out, so the poster derivation still sees it.
    // can_read_job_detail_change (Q1254): the poster who asked and the Helprs
    // the request asked (their answer rows), for job_detail_change_requests and
    // _answers; both policies spell the person's own column out beside it.
    // feature_enabled_for (Declutter, 20261014193955): the hidden-switch audience
    // check for the CALLER; it only narrows (switch off -> no live listing), and
    // the declutter_items policy spells the seller's own column out beside it.
    // shop_publicly_visible (Shops, 20261017061155): a non-owner's view of a shop; only narrows (owner column spelled out beside it).
    // rentals_caller_is_active_tenant_of (Rentals S1, 20261017205605): is the
    // CALLER an active tenant of this property (no user argument); the
    // rental_properties/rental_units policies spell owner_id out beside it.
    // rentals_tenancy_party (Homes rent tracker, 20261019073106): is the CALLER the landlord or tenant of this
    // tenancy (no user argument); it only narrows, and the rent tables hold no person column of their own.
    // seed_hidden_in_discovery (Declutter D1 seed boundary, 20261020033623): no argument; true while the launch
    // switch hides test accounts from a non-test CALLER. It only narrows (NOT is_seed OR NOT ...); the seller's own column is spelled out beside it.
    // declutter_open_to_guests (BUY-16, 20261031060656): no argument; true while the declutter switch's audience is
    // everyone. It only narrows the anon guest reads (live/reserved, not hidden, NOT is_seed); no person column.
    // two_step_satisfied (SEC-05, 20261226052632): no argument; restrictive only, so it only narrows.
    // private.my_block_partners (Q1888, 20261102022901; private since 20261226052633, SEC-07): no argument; the CALLER's block partners (either direction).
    // The items policy uses it only inside NOT (seller_id = ANY (...)), so it only narrows; seller_id is spelled out beside it.
    // @two-way src/test/dataExportCoversEveryUserTable.test.ts:stale KNOWN entry: no read policy calls it any more
    const KNOWN = new Set(["are_users_blocked", "can_read_job_access_notes", "can_read_job_detail_change", "declutter_open_to_guests", "feature_enabled_for", "has_role", "helpr_task_position_viewer", "is_series_party", "private.my_block_partners", "rentals_caller_is_active_tenant_of", "rentals_tenancy_party", "seed_hidden_in_discovery", "seed_review_hidden", "shop_publicly_visible", "two_step_satisfied", "user_may_see_job_address"]);
    const BUILTIN = new Set(["auth.uid", "auth.email", "auth.role", "lower", "now", "coalesce"]);
    const KEYWORD = /^(?:and|or|in|not|exists|using|check|where|any|all|select|from|on|as|case|when|then|else|end|is|null)$/i;
    const used = new Set<string>();
    for (const v of replayedPolicies().values()) {
      if (!tables.has(v.table)) continue;
      const cmd = (/\bfor\s+(all|select|insert|update|delete)\b/i.exec(v.text)?.[1] ?? "all").toLowerCase();
      if (cmd !== "select" && cmd !== "all") continue;
      for (const m of v.text.matchAll(/\b(?:(\w+)\.)?(\w+)\s*\(/g)) {
        if (KEYWORD.test(m[2])) continue;
        const name = m[1] && m[1].toLowerCase() !== "public" ? `${m[1]}.${m[2]}` : m[2];
        if (!BUILTIN.has(name.toLowerCase())) used.add(name);
      }
    }
    expect([...used].filter((f) => !KNOWN.has(f)).sort(), "a read policy calls a function no check has classified").toEqual([]);
    expect([...KNOWN].filter((f) => !used.has(f)).sort(), "stale KNOWN entry: no read policy calls it any more").toEqual([]);
  });

  it("Q739: a fee share's Stripe transfer id stays the crew member's", () => {
    const flat = (sections.find((x) => x.name === "crew_cancellation_fee_shares")?.text ?? "").replace(/\s+/g, " ");
    expect(flat).toContain("CASE WHEN t.helper_id = v_uid THEN to_jsonb(t) ELSE to_jsonb(t) - 'stripe_transfer_id' - 'status' - 'paid_at' - 'failure_reason' - 'failed_transfer_ids' END");
  });

  it("Q739: the poster's copies of an application and a roster row hold the poster's data only, and the block rule holds", () => {
    const flat = (name: string) => (sections.find((x) => x.name === name)?.text ?? "").replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")");
    const apps = flat("applications");
    expect(apps).toContain(
      // Q1206: the poster's own withheld offer text and its flag ride along; the applicant's note never does.
      "ELSE jsonb_build_object('id', t.id, 'job_id', t.job_id, 'helper_id', t.helper_id, 'status', t.status, 'offer_message', t.offer_message, 'offer_message_withheld', t.offer_message_withheld, 'offer_message_flagged_hidden', t.offer_message_flagged_hidden, 'decline_reason', t.decline_reason, 'poster_viewed_at', t.poster_viewed_at, 'closed_reason', t.closed_reason, 'created_at', t.created_at, 'updated_at', t.updated_at) END",
    );
    // As its policy: never an application from someone blocked with the poster.
    expect(apps).toContain("OR (t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid) AND NOT public.are_users_blocked(t.helper_id, v_uid))");
    expect(flat("group_job_helpers")).toContain(
      "ELSE jsonb_build_object('id', t.id, 'job_id', t.job_id, 'helper_id', t.helper_id, 'slot_no', t.slot_no, 'status', t.status, 'share_cents', t.share_cents, 'poster_confirmed_arrival_at', t.poster_confirmed_arrival_at, 'poster_confirmed_working_at', t.poster_confirmed_working_at, 'poster_confirmed_completion_at', t.poster_confirmed_completion_at) END",
    );
  });

  it("columns the inventory says are stripped are removed from the rows", () => {
    const kept: string[] = [];
    for (const [k, v] of Object.entries(EXEMPT)) {
      if (!v.stripped) continue;
      const [t, c] = k.split(".");
      const s = sections.find((x) => x.table === t);
      if (!s || !new RegExp(`-\\s*'${esc(c)}'`).test(s.text)) kept.push(k);
    }
    expect(kept).toEqual([]);
    // Secrets and moderation internals the migration header promises to drop.
    // Q2262 / spec B42: the price-drop stop is private even from the seller whose item it is.
    for (const [t, c] of [["push_tokens", "token"], ["gift_cards", "claim_token"], ["messages", "flag_reason"], ["applications", "flag_reason"], ["applications", "offer_message_withheld"], ["jobs", "offered_to_helper_id"], ["rental_tenancies", "invite_token_sha256"], ["declutter_item_private", "ai_flag_reason"], ["declutter_item_private", "drop_stop_cents"]]) {
      expect(sections.find((x) => x.table === t)?.text, `${t}.${c} must be stripped`).toMatch(new RegExp(`-\\s*'${c}'`));
    }
  });

  it("never wider than the app's own SELECT rules (lh-authz-rls review)", () => {
    const flat = (name: string) => (sections.find((x) => x.name === name)?.text ?? "").replace(/\s+/g, " ");
    // A review ABOUT the caller only once published and past the double-blind
    // reveal ("Published reviews visible after reveal", 20260824210000).
    expect(flat("reviews")).toContain(
      "t.reviewer_id = v_uid OR (t.reviewee_id = v_uid AND t.status = 'published' AND t.feedback_visible_at IS NOT NULL AND t.feedback_visible_at <= now())",
    );
    // A full jobs row only to the poster or whoever user_may_see_job_address
    // admits; every other tie gets the limited row.
    expect(flat("jobs")).toMatch(
      /CASE WHEN t\.customer_id = v_uid OR public\.user_may_see_job_address\(t\.id, v_uid\) THEN CASE .*? ELSE jsonb_build_object\( 'id', t\.id, .*'row_limited', true/,
    );
  });

  it("Q408: only service_role can execute it, and the no-argument door is dropped", () => {
    const file = defs.get("export_my_data")?.file ?? "";
    const mig = blankSqlComments(read(`supabase/migrations/${file}`)).replace(/\s+/g, " ");
    expect(mig).toMatch(/DROP FUNCTION IF EXISTS public\.export_my_data\(\);/);
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.export_my_data(uuid) FROM PUBLIC, anon, authenticated;");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.export_my_data(uuid) TO service_role;");
    // Nothing after it grants the function back to a signed-in or anonymous role.
    const later = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && f > file);
    for (const f of later) {
      expect(blankSqlComments(read(`supabase/migrations/${f}`)), f).not.toMatch(/GRANT[^;]*export_my_data[^;]*\b(authenticated|anon|PUBLIC)\b/i);
    }
  });

  it("Q409: rows matched by email count only from this account's creation on (gift cards excepted)", () => {
    expect(body).toMatch(/SELECT lower\(u\.email\), u\.created_at INTO v_email, v_created FROM auth\.users u/);
    for (const name of ["email_send_log", "suppressed_emails", "notification_logs"]) {
      const text = (sections.find((x) => x.name === name)?.text ?? "").replace(/\s+/g, " ");
      expect(text, name).toMatch(/\(?lower\(t\.\w+\) = v_email (?:AND t\.user_id IS NULL )?AND t\.created_at >= v_created\)?/);
    }
    // A gift is sent to an address before its owner has an account.
    expect((sections.find((x) => x.name === "gift_cards")?.text ?? "")).not.toMatch(/v_created/);
    // An address match never exports a row another account owns (#1838 review).
    const flat = (name: string) => (sections.find((x) => x.name === name)?.text ?? "").replace(/\s+/g, " ");
    expect(flat("notification_logs")).toContain("(lower(t.recipient_email) = v_email AND t.user_id IS NULL AND t.created_at >= v_created)");
    expect(flat("gift_cards")).toContain("(lower(t.recipient_email) = v_email AND t.recipient_id IS NULL)");
  });

  it("anon cannot execute it", () => {
    expect(anonExecuteRevoked("export_my_data", MIGRATIONS)).toBe(true);
  });

  it("every table purge_user_data touches that still exists is in the inventory", () => {
    const purge = defs.get("purge_user_data")?.body ?? "";
    const touched = new Set([...purge.matchAll(/\b(?:DELETE\s+FROM|UPDATE)\s+public\.(\w+)/gi)].map((m) => m[1]));
    expect(touched.size).toBeGreaterThan(20);
    const exemptTables = new Set(Object.keys(EXEMPT).map((k) => k.split(".")[0]));
    const missing = [...touched].filter((t) => tables.has(t) && !EXPORTED[t] && !exemptTables.has(t)).sort();
    expect(missing).toEqual([]);
  });

  it("the edge function, the card and the privacy journey agree on the sections", () => {
    const fn = blankComments(read("supabase/functions/export-my-data/index.ts"));
    // Q408: the service-role client, with the id getUser() verified.
    expect(fn).toMatch(/await admin\.rpc\("export_my_data", \{ p_user_id: user\.id \}\)/);
    expect(fn).toMatch(/storage_objects: storageObjects,/);
    const card = blankComments(read("src/hooks/useDataExport.ts")); // the export moved here from DataExportCard (A3-I4)
    expect(card).toMatch(/functions\.invoke\("export-my-data"/);
    // Q2805: the header object is v_t's first value in the one-pass shape (v_out's in the old one).
    const head = /(?:v_out|v_t)\s*:=\s*jsonb_build_object\(('exported_at'[^;]*)\);/.exec(body)?.[1] ?? "";
    const headKeys = [...head.matchAll(/'(\w+)',/g)].map((m) => m[1]);
    expect(headKeys).toContain("exported_at");
    const expected = [...headKeys, ...sections.map((s) => s.name), "storage_objects"].sort();
    expect([...EXPORT_SECTIONS].sort()).toEqual(expected);
    expect(KNOWN_NOT_EXPORTED).toEqual([]);
  });
});
