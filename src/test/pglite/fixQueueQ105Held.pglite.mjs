#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q1-05: 20261203191654_declutter_held_listings_reach_the_admin.sql (DEC-568).
 *   - A live listing the check flags (status -> pending_review, flag set) gives every admin one notice
 *     "Declutter listings waiting for you", linked to /admin?view=declutter.
 *   - A second held listing while the admin has not read it adds no new notice; once read, the next hold adds one.
 *   - A big edit waiting for its re-check (pending_review, no flag, fewer than 3 tries) raises nothing; the same listing
 *     flagged on its re-check (status unchanged) does; a check that fails a 3rd time says "Photo checks are failing".
 *   - A seed listing and a test account's listing raise nothing.
 *   - admin_alert_close_rule names 'declutter-held-listings'; admin_queue_still_pending answers true while a real
 *     listing is held, false once none is (a test or seed listing never holds it open).
 *   - The notice function is service_role only; the triggers never fail the seller's write.
 *
 *   node src/test/pglite/fixQueueQ105Held.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ105Held.pglite.mjs  # RED: before the fix
 *
 * World: ops_alert_normalise VERBATIM from 20260923050059; tables cut to the columns these functions read; stubbed, and
 * said so: is_test_subject reads public.test_accounts; admin_alert_subjects / ops_alert_condition are never reached.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const FIX = find("_declutter_held_listings_reach_the_admin.sql");
/** The LAST definition of `head` in `file`, any dollar-quote tag. */
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const ADMIN = U(1), SELLER = U(2), TESTER = U(3), ADMIN2 = U(4);
const TITLE = "Declutter listings waiting for you";

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.user_roles (user_id uuid, role text);
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text,
    is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text,
    ai_check_attempts integer NOT NULL DEFAULT 0);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text,
    type text, link text, read boolean NOT NULL DEFAULT false);
  -- Stub: the real is_test_subject also reads profiles.is_seed and the test-account list.
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p) $f$;
`);
await db.exec(fnFrom("20260923050059_ops_alert_ledger_never_blocks_and_keeps_status_codes.sql", "CREATE OR REPLACE FUNCTION public.ops_alert_normalise("));
await db.exec(`INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin'), ('${SELLER}', 'user');
  INSERT INTO public.test_accounts VALUES ('${TESTER}');`);

const skip = process.env.NEW_MIGRATION === "skip";
if (!skip) {
  const sql = readFileSync(MIG_DIR + FIX, "utf8");
  let ok = true;
  for (let n = 0; n < 3; n++) {
    try { await db.exec(sql); } catch (e) { ok = false; console.log(String(e.message)); }
  }
  check(ok, `applied ${FIX} x3`, ok ? "ok" : "error");
}

const q = async (sql) => {
  try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message) }; }
};
const notices = async (user) => q(`SELECT title, message, type, link, read FROM public.notifications WHERE user_id = '${user}' AND title = '${TITLE}' ORDER BY message`);
const listing = async (n, seller, opts = {}) => {
  await db.exec(`INSERT INTO public.declutter_items (id, seller_id, title, status, is_seed) VALUES ('${I(n)}', '${seller}', '${opts.title ?? `Item ${n}`}', 'live', ${opts.seed ? "true" : "false"});
    INSERT INTO public.declutter_item_private (item_id, ai_checked_at) VALUES ('${I(n)}', now());`);
};
// declutter_record_ai_check's flagged branch: the private row first, then the item comes down.
const flag = async (n) => {
  await db.exec(`UPDATE public.declutter_item_private SET ai_flag_reason = 'Looks like a weapon', ai_checked_at = now() WHERE item_id = '${I(n)}';
    UPDATE public.declutter_items SET status = 'pending_review' WHERE id = '${I(n)}' AND status = 'live';`);
};

// 1. A live listing flagged after Post.
await listing(1, SELLER, { title: "Lamp" });
await flag(1);
let a = await notices(ADMIN);
check(Array.isArray(a) && a.length === 1 && a[0].type === "admin_alert" && a[0].link === "/admin?view=declutter"
  && a[0].message === `1 listing is waiting for you in Admin > Declutter: "Lamp". Buyers can't see a held listing until you approve it or turn it down.`,
  "DEC-568 flagged listing: one admin notice", a);
const b = await notices(ADMIN2);
check(Array.isArray(b) && b.length === 1, "DEC-568 every admin is told", b);
const s = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = '${SELLER}' AND title = '${TITLE}'`);
check(Array.isArray(s) && s[0].n === 0, "DEC-568 the seller gets no admin notice", s);

// 2. While unread, a second hold adds nothing.
await listing(2, SELLER, { title: "Rug" });
await flag(2);
a = await notices(ADMIN);
check(Array.isArray(a) && a.length === 1, "DEC-568 unread: no second notice", a);
// Read: the next hold adds one, naming both.
await db.exec(`UPDATE public.notifications SET read = true WHERE user_id = '${ADMIN}'`);
await listing(3, SELLER, { title: "Desk" });
await flag(3);
a = await q(`SELECT message FROM public.notifications WHERE user_id = '${ADMIN}' AND title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a.length === 1 && a[0].message.startsWith("3 listings are waiting for you in Admin > Declutter: ")
  && a[0].message.includes('"Desk"'), "DEC-568 read: the next hold adds one, with the count", a);

// 3. A big edit waiting for its re-check raises nothing; flagged on re-check (status unchanged) it does.
await db.exec(`UPDATE public.notifications SET read = true`);
await listing(4, SELLER, { title: "Chair" });
await db.exec(`UPDATE public.declutter_item_private SET ai_checked_at = NULL, ai_flag_reason = NULL WHERE item_id = '${I(4)}';
  UPDATE public.declutter_items SET status = 'pending_review' WHERE id = '${I(4)}';`);
a = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a[0].n === 0, "DEC-568 an edit waiting for its re-check raises nothing", a);
await db.exec(`UPDATE public.declutter_item_private SET ai_flag_reason = 'Not allowed', ai_checked_at = now() WHERE item_id = '${I(4)}'`);
a = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = '${ADMIN}' AND title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a[0].n === 1, "DEC-568 re-check flags a held edit: the admin is told", a);

// 4. The check fails a 3rd time on a held edit: "Photo checks are failing".
await db.exec(`UPDATE public.notifications SET read = true`);
await listing(5, SELLER, { title: "Bike" });
await db.exec(`UPDATE public.declutter_item_private SET ai_checked_at = NULL WHERE item_id = '${I(5)}';
  UPDATE public.declutter_items SET status = 'pending_review' WHERE id = '${I(5)}';
  UPDATE public.declutter_item_private SET ai_check_attempts = 2 WHERE item_id = '${I(5)}';`);
a = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a[0].n === 0, "DEC-568 two failed tries raise nothing yet", a);
await db.exec(`UPDATE public.declutter_item_private SET ai_check_attempts = 3 WHERE item_id = '${I(5)}'`);
a = await q(`SELECT message FROM public.notifications WHERE user_id = '${ADMIN}' AND title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a.length === 1 && a[0].message.startsWith("Photo checks are failing: 1 listing is held with no finished check.")
  && a[0].message.includes("In all, 5 listings are waiting for you in Admin > Declutter: "),
  "DEC-568 3rd failed try: photo checks are failing", a);

// 5. Seed and test listings raise nothing.
await db.exec(`UPDATE public.notifications SET read = true`);
await listing(6, SELLER, { title: "Seed", seed: true });
await flag(6);
await listing(7, TESTER, { title: "Tester" });
await flag(7);
a = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE title = '${TITLE}' AND NOT read`);
check(Array.isArray(a) && a[0].n === 0, "DEC-568 seed and test listings raise nothing", a);

// 6. The alert closes itself.
a = await q(`SELECT public.admin_alert_close_rule('${TITLE}') AS r`);
check(Array.isArray(a) && a[0].r === "declutter-held-listings", "DEC-568 close rule", a);
a = await q(`SELECT public.admin_queue_still_pending('declutter-held-listings', '{}'::jsonb, now()) AS p`);
check(Array.isArray(a) && a[0].p === true, "DEC-568 still pending while a real listing is held", a);
await db.exec(`UPDATE public.declutter_items SET status = 'live' WHERE seller_id = '${SELLER}' AND NOT is_seed`);
a = await q(`SELECT public.admin_queue_still_pending('declutter-held-listings', '{}'::jsonb, now()) AS p`);
check(Array.isArray(a) && a[0].p === false, "DEC-568 closes once only seed / test listings are held", a);
a = await q(`SELECT public.admin_alert_close_rule('new support message') AS r`);
check(Array.isArray(a) && a[0].r === "support-ticket", "close rule keeps its other rows", a);

// 7. Grants, and the triggers never fail a write.
a = await q(`SELECT has_function_privilege('anon', 'public.declutter_alert_held_listing(uuid)', 'EXECUTE') AS a,
  has_function_privilege('authenticated', 'public.declutter_alert_held_listing(uuid)', 'EXECUTE') AS b,
  has_function_privilege('service_role', 'public.declutter_alert_held_listing(uuid)', 'EXECUTE') AS s`);
check(Array.isArray(a) && a[0].a === false && a[0].b === false && a[0].s === true, "DEC-568 notice function is service_role only", a);
await db.exec(`ALTER TABLE public.notifications RENAME TO notifications_gone`);
await listing(8, SELLER, { title: "Lost" });
let wrote;
try { await flag(8); wrote = (await db.query(`SELECT status FROM public.declutter_items WHERE id = '${I(8)}'`)).rows[0].status; }
catch (e) { wrote = { error: String(e.message) }; }
check(wrote === "pending_review", "DEC-568 a failed notice never fails the hold", wrote);

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
