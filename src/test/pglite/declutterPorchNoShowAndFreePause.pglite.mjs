#!/usr/bin/env node
/**
 * PGlite proof for 20261203175522_declutter_porch_no_show_and_free_pause.sql (fix queue 12-03 Q1-06: DEC-155,
 * DEC-156, DEC-381).
 *
 *   node src/test/pglite/declutterPorchNoShowAndFreePause.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPorchNoShowAndFreePause.pglite.mjs  # RED: the old bodies
 *
 * The OLD bodies come verbatim from their newest CREATE before this migration (cutFn), so NEW_MIGRATION=skip runs
 * what prod runs today. The helpers they call (lock, notify, strike, the no-show answer) are stubs that record.
 *   DEC-156: a porch seller with no porch photo can't report the buyer (porch_photo_first); with the photo they can.
 *   DEC-155: the seller's report clears set_out_* (so confirm_handover's porch_photo_not_in, the buyer's own no-show
 *            and book_porch_day's seller_set_out all read "not out", and the sweep's porch auto-pay, which needs
 *            set_out_photo_path, has nothing to pay on), keeps the old photo as missed_set_out_photo_path, and
 *            declutter_handover_photo_unattached counts that path as attached (the seller can't delete it).
 *   DEC-381: a free asker's second miss writes the 30-day pause row (declutter_my_free_pause is non-null), keeps the
 *            strike, and the notices speak of the free pickup; a paid order's miss writes no pause.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261203175522_declutter_porch_no_show_and_free_pause.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD bodies (expect FAILs)");

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ASKER, GIVER] = [1, 2, 3, 4].map(id);

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text NOT NULL DEFAULT 'paid', handover text NOT NULL,
  paid_with text NOT NULL DEFAULT 'card', buyer_id uuid, seller_id uuid, paid_at timestamptz NOT NULL DEFAULT now(),
  close_reason text, closed_at timestamptz, stripe_payment_intent_id text, gift_cents integer DEFAULT 0, is_seed boolean DEFAULT false,
  CONSTRAINT declutter_orders_close_reason CHECK (close_reason IS NULL OR close_reason IN ('superseded', 'session_expired',
    'missed_checkout', 'seller_cancelled', 'seller_blocked', 'seller_out', 'not_payable', 'refunded', 'handed_over')));
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz,
  slot_end timestamptz, pickup_day date, porch_mode text, porch_until timestamptz, buyer_missed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, set_out_photo_path text,
  set_out_note text, set_out_distance_m integer, picked_up_at timestamptz, picked_up_photo_path text,
  seller_confirmed_at timestamptz, no_show_reported_at timestamptz,
  CONSTRAINT declutter_handovers_set_out CHECK ((set_out_at IS NULL) = (set_out_photo_path IS NULL)));
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid,
  status text, closed_at timestamptz);
CREATE TABLE public.declutter_free_pauses (user_id uuid PRIMARY KEY, free_blocked_until timestamptz NOT NULL, order_id uuid,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_order_talk_messages (photo_path text);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text);
CREATE TABLE public.notices (user_id uuid, type text, title text, message text);
CREATE TABLE public.strikes (user_id uuid, side text, reason text, why text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS
  $$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $$;
CREATE FUNCTION public.declutter_order_side(p_buyer uuid, p_seller uuid, p_uid uuid) RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT CASE WHEN p_uid IS NULL THEN NULL WHEN p_buyer = p_uid THEN 'buyer' WHEN p_seller = p_uid THEN 'seller' END $$;
CREATE FUNCTION public.declutter_pickup_anchor(p_slot_start timestamptz, p_pickup_day date) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN p_pickup_day IS NOT NULL THEN ((p_pickup_day + 1)::timestamp AT TIME ZONE 'America/Chicago') ELSE p_slot_start END $$;
CREATE FUNCTION public.declutter_start_no_show_answer(p uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('result', 'seller_told') $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message) $$;
CREATE FUNCTION public.declutter_give_strike(p_user uuid, p_side text, p_reason text, p_item uuid, p_why text, p_line uuid)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.strikes VALUES (p_user, p_side, p_reason, p_why) $$;
`;

const OLD = [
  cutFn("20261103221614_q2390_review_refund_withdraw_no_show_cancel_book_not_found_is_404.sql", "declutter_report_no_show"),
  cutFn("20261112060000_declutter_order_talk_photos.sql", "declutter_handover_photo_unattached"),
  cutFn("20261118002340_declutter_gift_only_close_and_refund.sql", "declutter_close_paid_order"),
  cutFn("20261030064021_declutter_free_requests.sql", "declutter_my_free_pause"),
  // The dead trigger as prod has it, so NEW_MIGRATION=skip shows it still there.
  cutFn("20261030064021_declutter_free_requests.sql", "declutter_free_pause_on_no_show"),
  `CREATE TRIGGER trg_declutter_orders_free_pause_on_no_show AFTER UPDATE OF close_reason ON public.declutter_orders
     FOR EACH ROW EXECUTE FUNCTION public.declutter_free_pause_on_no_show();`,
].join("\n");

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(OLD);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
const as = async (uid, sql) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message, hint: e.hint }; } finally {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
};
let n = 100;
/** A paid order whose booked time was `agoHours` ago; porch orders may already have the porch photo. */
async function order({ handover = "porch", paidWith = "card", buyer = BUYER, seller = SELLER, agoHours = 30, photo = false, title = "Oak dresser" }) {
  const oid = id(++n);
  const iid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, handover, paid_with, buyer_id, seller_id, paid_at, stripe_payment_intent_id)
           VALUES ($1, $2, $3, $4, $5, now() - interval '2 days', 'pi_x')`, [oid, handover, paidWith, buyer, seller]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, $2, 'sold', now())`, [iid, title]);
  await q(`INSERT INTO public.declutter_cart_items (order_id, item_id, status) VALUES ($1, $2, 'paid')`, [oid, iid]);
  await q(`INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
           VALUES ($1, $2, $3, now() - make_interval(hours => $4), now() - make_interval(hours => $4) + interval '30 minutes')`, [oid, buyer, seller, agoHours]);
  await q(`INSERT INTO public.declutter_handovers (order_id, set_out_at, set_out_photo_path, set_out_note, set_out_distance_m)
           VALUES ($1, $2, $3, $4, $5)`, photo
    ? [oid, new Date(Date.now() - (agoHours + 1) * 3600_000).toISOString(), `${seller}/declutter/handover/${oid}/out.jpg`, "By the door", 12]
    : [oid, null, null, null, null]);
  return oid;
}
const h = async (oid) => (await q(`SELECT * FROM public.declutter_handovers WHERE order_id = $1`, [oid]))[0] ?? {};

// DEC-156: no porch photo, no "they didn't pick it up".
const P1 = await order({ photo: false });
const r1 = await as(SELLER, `SELECT public.declutter_report_no_show('${P1}') AS r`);
ok(/porch_photo_first/.test(r1.error ?? ""), `DEC-156 a porch seller with no porch photo is refused porch_photo_first (${r1.error ?? JSON.stringify(r1.rows)})`);
ok(/Post the porch photo/.test(r1.hint ?? ""), `DEC-156   with a hint that says to post the porch photo (${r1.hint})`);
const b1 = (await q(`SELECT buyer_missed_at, slot_start FROM public.declutter_bookings WHERE order_id = $1`, [P1]))[0];
ok(b1.buyer_missed_at === null && b1.slot_start !== null, "DEC-156   and the buyer's booking is untouched (no missed mark, one rebook kept)");
ok(Number((await q(`SELECT count(*) AS c FROM public.notices WHERE user_id = $1`, [BUYER]))[0].c) === 0, "DEC-156   and the buyer is told nothing");

// DEC-155: the seller posted the photo and reports the miss: the porch state is archived and cleared.
const P2 = await order({ photo: true });
const oldPath = (await h(P2)).set_out_photo_path;
const r2 = await as(SELLER, `SELECT public.declutter_report_no_show('${P2}') AS r`);
ok(r2.rows?.[0]?.r?.result === "buyer_may_rebook", `DEC-155 with the photo the seller's report goes through (${r2.error ?? JSON.stringify(r2.rows)})`);
const h2 = await h(P2);
ok(h2.set_out_at === null && h2.set_out_photo_path === null, `DEC-155   set_out_at and set_out_photo_path are cleared (${h2.set_out_at}, ${h2.set_out_photo_path})`);
ok(h2.set_out_note === null && h2.set_out_distance_m === null, `DEC-155   the note and distance go with them (${h2.set_out_note}, ${h2.set_out_distance_m})`);
ok(h2.missed_set_out_photo_path === oldPath, `DEC-155   the old photo is kept as evidence (${h2.missed_set_out_photo_path})`);
// The buyer rebooks (declutter_book_pickup sets a new slot and leaves set_out_* alone); the three readers of set_out_at.
await q(`UPDATE public.declutter_bookings SET slot_start = now() - interval '20 minutes', slot_end = now() + interval '10 minutes' WHERE order_id = $1`, [P2]);
const outNow = await h(P2);
ok(outNow.set_out_at === null, "DEC-155   on the rebooked pickup it is not out: confirm_handover's porch_photo_not_in and book_porch_day's seller_set_out read set_out_at");
ok(outNow.set_out_photo_path === null, "DEC-155   and the sweep's porch auto-pay (set_out_photo_path IS NOT NULL) has nothing to pay on");
const buyerReport = await as(BUYER, `SELECT public.declutter_report_no_show('${P2}') AS r`);
ok(buyerReport.rows?.[0]?.r?.result === "seller_told", `DEC-155   the buyer's own "They didn't show" opens (${buyerReport.error ?? JSON.stringify(buyerReport.rows)})`);
// The seller can't delete the archived photo through the uploader's DELETE policy (photo_unattached).
const att = await as(SELLER, `SELECT public.declutter_handover_photo_unattached('${oldPath}') AS u`);
ok(att.rows?.[0]?.u === false, `DEC-155   the archived photo counts as attached, so the seller can't delete it (${att.error ?? att.rows?.[0]?.u})`);
const stray = await as(SELLER, `SELECT public.declutter_handover_photo_unattached('${SELLER}/declutter/handover/${P2}/never-used.jpg') AS u`);
ok(stray.rows?.[0]?.u === true, `DEC-155   a photo nothing holds is still the uploader's to delete (${stray.error ?? stray.rows?.[0]?.u})`);

// DEC-155 + DEC-156 together: a second report on the rebooked pickup needs a new photo.
const P3 = await order({ photo: true });
await as(SELLER, `SELECT public.declutter_report_no_show('${P3}')`);
await q(`UPDATE public.declutter_bookings SET slot_start = now() - interval '30 hours', slot_end = now() - interval '29 hours' WHERE order_id = $1`, [P3]);
const again = await as(SELLER, `SELECT public.declutter_report_no_show('${P3}') AS r`);
ok(/porch_photo_first/.test(again.error ?? ""), `DEC-155/156 a second report without a new porch photo is refused (${again.error ?? JSON.stringify(again.rows)})`);
ok((await q(`SELECT status FROM public.declutter_orders WHERE id = $1`, [P3]))[0].status === "paid", "DEC-155/156   and the sale is not closed on the buyer");

// DEC-381: a free asker's first miss: the free notice; the second: the pause, the strike kept.
const F1 = await order({ handover: "pickup_home", paidWith: "free", buyer: ASKER, seller: GIVER, agoHours: 2, title: "Kids bike" });
const f1 = await as(GIVER, `SELECT public.declutter_report_no_show('${F1}') AS r`);
ok(f1.rows?.[0]?.r?.result === "buyer_may_rebook", `DEC-381 the giver's first report gives the asker one new time (${f1.error ?? JSON.stringify(f1.rows)})`);
const firstNote = (await q(`SELECT title, message FROM public.notices WHERE user_id = $1 ORDER BY ctid DESC LIMIT 1`, [ASKER]))[0] ?? {};
ok(firstNote.title === "You missed your free pickup", `DEC-381   the asker's notice is about the free pickup (${firstNote.title})`);
ok(/giver says you didn't come for "Kids bike"/.test(firstNote.message ?? "") && /can't ask for free items for 30 days/.test(firstNote.message ?? "")
   && !/sale/.test(firstNote.message ?? ""), `DEC-381   names the giver, the item and the 30-day pause, not a sale (${firstNote.message})`);
await q(`UPDATE public.declutter_bookings SET slot_start = now() - interval '2 hours', slot_end = now() - interval '90 minutes' WHERE order_id = $1`, [F1]);
const f2 = await as(GIVER, `SELECT public.declutter_report_no_show('${F1}') AS r`);
ok(f2.rows?.[0]?.r?.free === true, `DEC-381 the second report closes the free pickup (${f2.error ?? JSON.stringify(f2.rows)})`);
const pause = (await q(`SELECT free_blocked_until, order_id FROM public.declutter_free_pauses WHERE user_id = $1`, [ASKER]))[0];
ok(!!pause && pause.order_id === F1, `DEC-381   the asker's 30-day pause row is written (${JSON.stringify(pause)})`);
const days = pause ? (new Date(pause.free_blocked_until).getTime() - Date.now()) / 86_400_000 : 0;
ok(days > 29.9 && days <= 30.01, `DEC-381   for 30 days (${days.toFixed(3)})`);
const mine = await as(ASKER, `SELECT public.declutter_my_free_pause() AS until`);
ok(!!mine.rows?.[0]?.until, `DEC-381   declutter_my_free_pause() answers the date, so the Buying line shows (${mine.error ?? mine.rows?.[0]?.until})`);
ok((await q(`SELECT close_reason FROM public.declutter_orders WHERE id = $1`, [F1]))[0].close_reason === "refunded", "DEC-381   close_reason stays 'refunded' (the CHECK allows no 'buyer_no_show')");
ok(Number((await q(`SELECT count(*) AS c FROM public.strikes WHERE user_id = $1`, [ASKER]))[0].c) === 1, "DEC-381   the strike is kept (the current rule)");
const closeNote = (await q(`SELECT title, message FROM public.notices WHERE user_id = $1 ORDER BY ctid DESC LIMIT 1`, [ASKER]))[0] ?? {};
ok(closeNote.title === "You missed your free pickup" && /"Kids bike": you didn't come at your pickup time/.test(closeNote.message ?? "")
   && /You can ask for free items again on [A-Z][a-z]+ \d{1,2}\.$/.test(closeNote.message ?? ""), `DEC-381   the asker is told the date they can ask again (${closeNote.message})`);
// A pause already running longer is never shortened.
await q(`UPDATE public.declutter_free_pauses SET free_blocked_until = now() + interval '40 days' WHERE user_id = $1`, [ASKER]);
const F2 = await order({ handover: "pickup_home", paidWith: "free", buyer: ASKER, seller: GIVER, agoHours: 2, title: "Lamp" });
await q(`UPDATE public.declutter_bookings SET buyer_missed_at = now() - interval '1 day' WHERE order_id = $1`, [F2]);
await as(GIVER, `SELECT public.declutter_report_no_show('${F2}')`);
const longer = (await q(`SELECT free_blocked_until FROM public.declutter_free_pauses WHERE user_id = $1`, [ASKER]))[0];
ok(longer && (new Date(longer.free_blocked_until).getTime() - Date.now()) / 86_400_000 > 39, "DEC-381   a longer pause already running is kept");
// A free claim closed at 7 days with no time ever picked (the sweep's buyer_no_show) was never a missed pickup: no pause.
const ASKER2 = id(8);
const F3 = await order({ handover: "pickup_home", paidWith: "free", buyer: ASKER2, seller: GIVER, agoHours: 2, title: "Rug" });
await q(`UPDATE public.declutter_bookings SET slot_start = NULL, slot_end = NULL WHERE order_id = $1`, [F3]);
const f3 = await q(`SELECT public.declutter_close_paid_order($1, 'buyer_no_show', 'buyer', 'buyer_no_show', 'never booked') AS r`, [F3]);
ok(f3?.[0]?.r?.free === true, `DEC-381 a never-booked free claim still closes (${f3.error ?? JSON.stringify(f3)})`);
ok(Number((await q(`SELECT count(*) AS c FROM public.declutter_free_pauses WHERE user_id = $1`, [ASKER2]))[0].c) === 0, "DEC-381   but writes no free pause (it was never a missed pickup)");
const f3Note = (await q(`SELECT title FROM public.notices WHERE user_id = $1 ORDER BY ctid DESC LIMIT 1`, [ASKER2]))[0] ?? {};
ok(f3Note.title === "Free pickup cancelled", `DEC-381   and keeps the plain notice (${f3Note.title})`);
// A paid door order's second miss: no free pause, the paid notice.
const D1 = await order({ handover: "pickup_home", agoHours: 2 });
await q(`UPDATE public.declutter_bookings SET buyer_missed_at = now() - interval '1 day' WHERE order_id = $1`, [D1]);
const firstPaid = await order({ handover: "pickup_home", agoHours: 2, buyer: id(9) });
await as(SELLER, `SELECT public.declutter_report_no_show('${firstPaid}')`);
const paidNote = (await q(`SELECT title, message FROM public.notices WHERE user_id = $1`, [id(9)]))[0] ?? {};
ok(paidNote.title === "You missed your pickup" && /the sale is cancelled with a strike/.test(paidNote.message ?? ""), `DEC-381   a paid buyer's first-miss notice is unchanged (${paidNote.title})`);
ok(Number((await q(`SELECT count(*) AS c FROM public.declutter_free_pauses WHERE user_id = $1`, [BUYER]))[0].c) === 0, "DEC-381   a paid order never writes a free pause");

// The dead trigger is gone (it watched a close_reason nothing writes).
const trig = await q(`SELECT count(*) AS c FROM pg_trigger WHERE tgname = 'trg_declutter_orders_free_pause_on_no_show'`);
ok(Number(trig[0].c) === 0, "DEC-381 trg_declutter_orders_free_pause_on_no_show is dropped");

// Grants as before.
const acl = await q(`SELECT proname, coalesce(proacl::text, '') a FROM pg_proc WHERE proname IN ('declutter_report_no_show', 'declutter_close_paid_order', 'declutter_handover_photo_unattached') ORDER BY 1`);
ok(Array.isArray(acl) && acl.length === 3 && acl.every((r) => !/(^|[{,])anon=|(^|[{,])=X/.test(r.a)), `no grant to anon or PUBLIC (${JSON.stringify(acl)})`);
ok(acl.find?.((r) => r.proname === "declutter_close_paid_order")?.a.includes("authenticated=") === false, "declutter_close_paid_order stays service_role only");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
