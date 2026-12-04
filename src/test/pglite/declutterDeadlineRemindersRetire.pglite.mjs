#!/usr/bin/env node
/**
 * PGlite proof for 20261204055633_declutter_deadline_reminders_retire (DEC-472): declutter_deadline_sweep's checkout
 * and pickup reminders carry their cart line (notifications.declutter_ref), so paying (or missing, or removing) the
 * line marks them read; before, a buyer who had paid kept a bold, unread "or you get a strike" warning.
 *
 *   node src/test/pglite/declutterDeadlineRemindersRetire.pglite.mjs                    # applied 3x: all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterDeadlineRemindersRetire.pglite.mjs # RED: the previous sweep
 *
 * Real: declutter_deadline_sweep (this migration verbatim, or its newest earlier CREATE when skipped),
 * declutter_notice_ref, declutter_notify_strict and declutter_retire_ref_notices with its cart line trigger (their
 * newest CREATEs). Stubbed, said so: declutter_notice_type / _link / _order_link / _names_item and
 * declutter_price_words pass their input through; declutter_pair_talking, declutter_pair_needs_talk,
 * declutter_seller_out, declutter_names_hidden are false; declutter_notify writes a plain bell row;
 * declutter_give_strike, declutter_end_swap and log_cron_defect do nothing; declutter_reopen_voided_offers is 0;
 * feature_enabled_for_user is true; the tables hold only the columns the sweep reads. Each step runs as its own
 * transaction (now() moves), as the cron and the payment would.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261204055633_declutter_deadline_reminders_retire.sql";
const skip = process.env.NEW_MIGRATION === "skip";

/** The newest CREATE of public.<name> in the migrations before `before`, any dollar tag. */
function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`);
  if (!ok) failed++;
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
    message text, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), declutter_ref uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, close_reason text, closed_at timestamptz);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, item_id uuid, order_id uuid,
    swap_id uuid, status text, price_cents integer, source text, checkout_by timestamptz, created_at timestamptz,
    reminded_24h_at timestamptz, reminded_2h_at timestamptz, closed_at timestamptz);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, item_id uuid, wanted_id uuid,
    awaiting text, status text, respond_by timestamptz, closed_at timestamptz, updated_at timestamptz);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  CREATE TABLE public.declutter_handover_talks (buyer_id uuid, seller_id uuid, opened_at timestamptz, expires_at timestamptz, closed_at timestamptz);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE FUNCTION public.declutter_notice_type(t text, title text, l text) RETURNS text LANGUAGE sql AS $$ SELECT t $$;
  CREATE FUNCTION public.declutter_notice_link(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
  CREATE FUNCTION public.declutter_notice_order_link(u uuid, o uuid, l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
  CREATE FUNCTION public.declutter_notice_names_item(u uuid, o uuid, l text, m text) RETURNS text LANGUAGE sql AS $$ SELECT m $$;
  CREATE FUNCTION public.declutter_price_words(m text) RETURNS text LANGUAGE sql AS $$ SELECT m $$;
  CREATE FUNCTION public.declutter_pair_talking(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_pair_needs_talk(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_seller_out(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.member_display_name(n text, x text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.declutter_reopen_voided_offers(l uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.declutter_end_swap(s uuid, x uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.declutter_give_strike(u uuid, side text, why text, item uuid, m text, l uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.declutter_notify(u uuid, t text, title text, m text, l text, o uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, t, title, m, l) $$;
`);
for (const fn of ["declutter_notice_ref", "declutter_notify_strict", "declutter_retire_ref_notices"]) await db.exec(definitionBefore(fn, THIS));
await db.exec(`
  CREATE TRIGGER trg_declutter_cart_items_retire_notices AFTER UPDATE OF status ON public.declutter_cart_items
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.declutter_retire_ref_notices();
`);
const sweepSql = skip ? definitionBefore("declutter_deadline_sweep", THIS) : readFileSync(MIG_DIR + THIS, "utf8");
for (let i = 0; i < 3; i++) await db.exec(sweepSql); // replay-safe: applied 3x
check("the migration applies 3 times", true);

const B = "00000000-0000-0000-0000-0000000000b1", S = "00000000-0000-0000-0000-000000000051";
const lines = {
  // [line id, item id, title, price, source, hours left, hold hours]
  pay2h: ["10000000-0000-0000-0000-000000000001", "20000000-0000-0000-0000-000000000001", "Lamp", 2000, "offer", 1.5, 24],
  keep2h: ["10000000-0000-0000-0000-000000000002", "20000000-0000-0000-0000-000000000002", "Rug", 2000, "offer", 1.5, 24],
  free24h: ["10000000-0000-0000-0000-000000000003", "20000000-0000-0000-0000-000000000003", "Chair", 0, "take", 20, 48],
};
for (const [id, item, title, price, source, left, hold] of Object.values(lines)) {
  await q(`INSERT INTO public.declutter_items (id, title, status) VALUES ($1, $2, 'reserved')`, [item, title]);
  await q(`INSERT INTO public.declutter_cart_items (id, buyer_id, seller_id, item_id, status, price_cents, source, checkout_by, created_at)
           VALUES ($1, $2, $3, $4, 'in_cart', $5, $6, now() + make_interval(secs => $7::float8 * 3600), now() + make_interval(secs => ($7::float8 - $8::float8) * 3600))`,
    [id, B, S, item, price, source, left, hold]);
}
await q(`SELECT public.declutter_deadline_sweep()`);
const note = async (title, item) =>
  (await q(`SELECT declutter_ref, read FROM public.notifications WHERE title = $1 AND message LIKE $2`, [title, `%${item}%`]))[0];
const lamp = await note("2 hours left to check out", "Lamp");
const rug = await note("2 hours left to check out", "Rug");
const chair = await note("Choose a pickup within 24 hours", "Chair");
check("the reminders were written", !!lamp && !!rug && !!chair, JSON.stringify({ lamp, rug, chair }));
check("each reminder names its cart line", lamp?.declutter_ref === lines.pay2h[0] && rug?.declutter_ref === lines.keep2h[0] && chair?.declutter_ref === lines.free24h[0],
  JSON.stringify({ lamp, rug, chair }));

// The payment, a later transaction (the reminder is older than its now()).
await q(`UPDATE public.notifications SET created_at = created_at - interval '1 minute'`);
await q(`UPDATE public.declutter_cart_items SET status = 'paid' WHERE id = $1`, [lines.pay2h[0]]);
await q(`UPDATE public.declutter_cart_items SET status = 'picking' WHERE id = $1`, [lines.free24h[0]]);
check("paying the line marks its '2 hours left to check out' read", (await note("2 hours left to check out", "Lamp"))?.read === true);
check("choosing a pickup marks its 'Choose a pickup within 24 hours' read", (await note("Choose a pickup within 24 hours", "Chair"))?.read === true);
check("another line's reminder stays unread", (await note("2 hours left to check out", "Rug"))?.read === false);
const unstamped = await q(`SELECT count(*)::int AS n FROM public.notifications WHERE declutter_ref IS NOT NULL AND title NOT IN
  ('2 hours left to check out', 'Choose a pickup within 24 hours', 'Check out within 24 hours', '2 hours left to choose a pickup')`);
check("no other notice picked up a ref", unstamped[0].n === 0, JSON.stringify(unstamped));

await db.close();
if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log("\nALL PASS");
