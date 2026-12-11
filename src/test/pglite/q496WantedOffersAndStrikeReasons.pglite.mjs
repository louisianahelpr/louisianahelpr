#!/usr/bin/env node
/**
 * PGlite proof for 20261211000500_q4_96_wanted_offers_switch_and_strike_reasons (fix queue 1203 Q4-96).
 *
 *   node src/test/pglite/q496WantedOffersAndStrikeReasons.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q496WantedOffersAndStrikeReasons.pglite.mjs # RED: the previous definitions
 *
 * DEC-421: a seller's answer to a Wanted post goes under the Offers switch (declutter_offers), no second email through
 * declutter_wanted_email, and the 6th answer in 24 hours sends one "More offers" notice instead of nothing.
 * DEC-237: an admin-decided strike carries the reason of the problem it was decided on.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). Real bodies: declutter_wanted_reply
 * (20261209120008, then this migration), declutter_notice_type (20261209120008), declutter_buyer_fee_cents,
 * member_display_name, declutter_notice_ref (as q337WantedReplySaysOffer.pglite.mjs), declutter_admin_decide_problem
 * (20261110202142, then this migration), the declutter_strikes reason CHECK (20261029000048, then this migration).
 * Stubbed, said so: feature, member, block, seed and distance gates answer "allowed"; declutter_notify records the row
 * with its real kind; declutter_wanted_email records; on the admin side has_role, declutter_lock_order, the refund,
 * handover and close helpers record what they were asked; declutter_give_strike inserts into declutter_strikes (so the
 * CHECK decides whether the reason is allowed); notices are not recorded.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
const NEW = read(`${MIGDIR}20261211000500_q4_96_wanted_offers_switch_and_strike_reasons.sql`);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definitions (expect FAILs)`);

function cut(file, name) {
  const sql = read(MIGDIR + file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const STRIKES = `
create table public.declutter_strikes(id uuid primary key default gen_random_uuid(), user_id uuid, offender_side text, reason text,
  item_id uuid, why text, cart_line_id uuid);
alter table public.declutter_strikes add constraint declutter_strikes_reason_check check (reason in (
  'missed_checkout', 'not_picked_up', 'seller_no_show', 'item_gone_after_sale', 'cancelled_after_offers',
  'not_as_described', 'fake_offer', 'false_report'));`;

// ---------------------------------------------------------------- DEC-421: the Wanted reply notice
{
  const P = "11111111-1111-4111-8111-111111111111";
  const S = (n) => `22222222-2222-4222-8222-00000000000${n}`;
  const ITEM = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
  const W1 = "b0000000-0000-4000-8000-000000000001", W2 = "b0000000-0000-4000-8000-000000000002";
  const db = new PGlite();
  await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.require_feature(k text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql as $$ select false $$;
create function public.declutter_assert_member(p boolean) returns uuid language sql as $$ select auth.uid() $$;
create function public.declutter_seller_out(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_member_out(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_seller_hidden(u uuid) returns boolean language sql as $$ select false $$;
create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create function public.member_under_18(u uuid) returns boolean language sql as $$ select false $$;
create function public.seed_hidden_from_caller() returns boolean language sql as $$ select false $$;
create function public.seed_hidden_for(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_miles(a numeric, b numeric, c numeric, d numeric) returns double precision language sql as $$ select 1::double precision $$;
create table public.profiles(user_id uuid primary key, full_name text, is_seed boolean default false);
insert into public.profiles values ('${P}', 'Pat Thibodeaux');
create table public.declutter_items(id uuid primary key, seller_id uuid, status text, sale_mode text, current_price_cents int, title text,
  is_seed boolean default false, area_lat numeric default 30, area_lng numeric default -92);
create table public.declutter_wanted(id uuid primary key, user_id uuid, public boolean default true, status text default 'open',
  expires_at timestamptz default now() + interval '30 days', max_price_cents int, radius_miles int default 10,
  area_lat numeric default 30, area_lng numeric default -92, is_seed boolean default false);
insert into public.declutter_wanted (id, user_id, max_price_cents) values ('${W1}', '${P}', 3000), ('${W2}', '${P}', 3000);
create table public.declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid, amount_cents int,
  awaiting text, status text default 'open', respond_by timestamptz, counter_count int default 0, wanted_id uuid, created_at timestamptz default now());
create table public.declutter_offer_events(offer_id uuid, actor_side text, action text, amount_cents int);
create table public.notes(user_id uuid, kind text, title text, message text, link text, ref text);
create table public.emails(user_id uuid, title text, message text);
create function public.declutter_wanted_email(u uuid, t text, m text, l text) returns void language sql as $$ insert into public.emails values (u, t, m) $$;
-- the row types declutter_admin_decide_problem declares (the same migration creates it here too; not called on this side)
create table public.declutter_problems(id uuid); create table public.declutter_orders(id uuid); create table public.helpr_tasks(id uuid);
${STRIKES}
`);
  for (let n = 1; n <= 7; n++) {
    await db.exec(`insert into public.profiles values ('${S(n)}', 'Sam Guidry${n}');
      insert into public.declutter_items (id, seller_id, status, sale_mode, current_price_cents, title) values ('${ITEM(n)}', '${S(n)}', 'live', 'offers', 3000, 'Kids bike ${n}');`);
  }
  await db.exec(cut("20261015023613_declutter_buyer_fee_f1.sql", "declutter_buyer_fee_cents"));
  await db.exec(cut("20261121233442_member_display_name_skips_suffixes.sql", "member_display_name"));
  await db.exec(cut("20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql", "declutter_notice_ref"));
  await db.exec(cut("20261209120008_wanted_reply_notice_says_offer.sql", "declutter_notice_type"));
  await db.exec(`
create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid) returns void language sql as $$
  insert into public.notes values (u, public.declutter_notice_type(k, t, l), t, m, l, nullif(current_setting('declutter.notice_ref', true), ''));
  select set_config('declutter.notice_ref', '', true);
$$;`);
  await db.exec(cut("20261209120008_wanted_reply_notice_says_offer.sql", "declutter_wanted_reply"));
  if (!MODE) for (let i = 0; i < 3; i++) await db.exec(NEW);

  const reply = async (n) => {
    await db.exec(`select set_config('t.uid', '${S(n)}', false)`);
    return (await db.query(`select public.declutter_wanted_reply('${n <= 5 ? W1 : W2}', '${ITEM(n)}', 2500) id`)).rows[0].id;
  };
  await reply(1);
  let notes = (await db.query(`select * from public.notes where user_id = '${P}'`)).rows;
  check("DEC-421: the reply notice is filed under the Offers switch (declutter_offers)", notes[0]?.kind === "declutter_offers", JSON.stringify(notes[0]));
  check("DEC-421: the title and words are unchanged (FTU-1310)", notes[0]?.title === "Offer on your Wanted post" && /offers "Kids bike 1" for \$26\.95 with the fee/.test(notes[0]?.message ?? ""), JSON.stringify(notes[0]));
  const emails = (await db.query(`select * from public.emails`)).rows;
  check("DEC-421: no separate Wanted email (trg_email_declutter_notice emails declutter_offers)", emails.length === 0, JSON.stringify(emails));
  for (let n = 2; n <= 7; n++) await reply(n);
  notes = (await db.query(`select * from public.notes where user_id = '${P}'`)).rows;
  const offerNotes = notes.filter((x) => x.title === "Offer on your Wanted post");
  const more = notes.filter((x) => x.title === "More offers on your Wanted posts");
  check("the first 5 answers each get their own notice", offerNotes.length === 5, String(offerNotes.length));
  check("DEC-421: the 6th answer sends ONE 'More offers' notice (the 7th none)", more.length === 1 && notes.length === 6, JSON.stringify(notes.map((x) => x.title)));
  check("DEC-421: the 'More offers' notice is an offer notice that opens Buying",
    more[0]?.kind === "declutter_offers" && more[0]?.link === "/declutter?tab=buying"
      && more[0]?.message === "More sellers answered your Wanted posts today. See every offer in Buying. Each one has 48 hours to answer.", JSON.stringify(more[0]));
  check("every answer is still an offer the poster can see", Number((await db.query(`select count(*) c from public.declutter_offers where buyer_id = '${P}'`)).rows[0].c) === 7);
  if (!MODE) {
    const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_wanted_reply'`)).rows[0].a ?? "";
    check("grants: declutter_wanted_reply to authenticated and service_role, not anon", /authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/anon=/.test(acl), acl);
  }
}

// ---------------------------------------------------------------- DEC-237: the admin-decided strike's reason
{
  const ADMIN = "99999999-0000-4000-8000-000000000009", BUYER = "11111111-0000-4000-8000-000000000001", SELLER = "22222222-0000-4000-8000-000000000002";
  const db = new PGlite();
  await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.has_role(u uuid, r text) returns boolean language sql as $$ select u = '${ADMIN}'::uuid $$;
create function public.is_caller_banned() returns boolean language sql as $$ select false $$;
create table public.declutter_orders(id uuid primary key, buyer_id uuid, seller_id uuid, status text, paid_with text default 'card', items_cents int default 3000);
create table public.declutter_problems(id uuid primary key default gen_random_uuid(), order_id uuid, status text default 'open', reason text,
  reporter_side text, reporter_id uuid, decision text, fault text, strike_given boolean, admin_note text, decided_by uuid, decided_at timestamptz);
create table public.declutter_order_deliveries(order_id uuid, task_id uuid);
create table public.helpr_tasks(id uuid primary key, helpr_id uuid, released_helpr_id uuid, status text, stuck_at timestamptz, title text,
  closed_at timestamptz, close_note text, updated_at timestamptz);
create table public.declutter_cart_items(id uuid primary key default gen_random_uuid(), order_id uuid, item_id uuid);
create table public.declutter_refund_requests(order_id uuid, problem_id uuid, status text, refund_id uuid, settled_at timestamptz, declined_at timestamptz);
create table public.admin_audit_log(admin_id uuid, action text, target_type text, target_id text, details jsonb);
create table public.declutter_wanted(id uuid); -- the row type declutter_wanted_reply declares (not called on this side)
${STRIKES}
create function public.declutter_lock_order(p uuid) returns public.declutter_orders language sql as $$ select * from public.declutter_orders where id = p $$;
create function public.declutter_order_items_named(p uuid) returns text language sql as $$ select 'the item' $$;
create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid default null) returns void language sql as $$ select $$;
create function public.declutter_give_strike(u uuid, side text, reason text, item uuid, why text, line uuid) returns void language sql as $$
  insert into public.declutter_strikes (user_id, offender_side, reason, item_id, why, cart_line_id) values (u, side, reason, item, why, line) $$;
create function public.declutter_refund_after_handover(o uuid, r text, c int) returns jsonb language sql as $$ select jsonb_build_object('result', 'refunded') $$;
create function public.declutter_complete_handover(o uuid, b text) returns jsonb language sql as $$ select jsonb_build_object('result', 'handed_over') $$;
create function public.declutter_close_paid_order(o uuid, r text, side text, sreason text, why text) returns jsonb language plpgsql as $$
BEGIN
  IF side IS NOT NULL THEN
    PERFORM public.declutter_give_strike(CASE WHEN side = 'seller' THEN (SELECT seller_id FROM public.declutter_orders WHERE id = o)
      ELSE (SELECT buyer_id FROM public.declutter_orders WHERE id = o) END, side, sreason, NULL, why, NULL);
  END IF;
  RETURN jsonb_build_object('result', 'refunded');
END $$;
create function public.helpr_task_log(t uuid, s text, u uuid, n text) returns void language sql as $$ select $$;
create function public.helpr_task_give_job_strike(u uuid, r text, t uuid, w text) returns void language sql as $$ select $$;
`);
  await db.exec(cut("20261110202142_notice_titles_by_outcome_plain_words.sql", "declutter_admin_decide_problem"));
  if (!MODE) for (let i = 0; i < 3; i++) await db.exec(NEW);
  await db.exec(`select set_config('t.uid', '${ADMIN}', false)`);

  let n = 0;
  /** One order + one open problem; the admin decides it with a strike; returns the strike's reason (or the error). */
  const decide = async ({ status, reason, reporter, decision, fault }) => {
    n++;
    const order = `33333333-0000-4000-8000-${String(n).padStart(12, "0")}`;
    await db.exec(`insert into public.declutter_orders (id, buyer_id, seller_id, status) values ('${order}', '${BUYER}', '${SELLER}', '${status}');
      insert into public.declutter_cart_items (order_id, item_id) values ('${order}', gen_random_uuid());`);
    const pid = (await db.query(`insert into public.declutter_problems (order_id, reason, reporter_side, reporter_id)
      values ('${order}', '${reason}', '${reporter}', '${reporter === "buyer" ? BUYER : SELLER}') returning id`)).rows[0].id;
    try {
      await db.query(`select public.declutter_admin_decide_problem('${pid}', '${decision}', '${fault}', true, 'note')`);
    } catch (e) {
      return `error: ${e.message}`;
    }
    const s = (await db.query(`select reason, user_id from public.declutter_strikes order by ctid desc limit 1`)).rows[0];
    return `${s.reason}:${s.user_id === BUYER ? "buyer" : "seller"}`;
  };
  const cases = [
    ["a buyer struck after a handover (not as described, Pay the seller) is not told they didn't pick it up",
      { status: "handed_over", reason: "not_as_described", reporter: "buyer", decision: "pay_seller", fault: "buyer" }, "problem_decided:buyer"],
    ["a buyer struck on a seller's safety report before the handover reads our team decided it",
      { status: "paid", reason: "safety", reporter: "seller", decision: "pay_seller", fault: "buyer" }, "problem_decided:buyer"],
    ["a seller struck on a buyer's no-show report missed a pickup (seller_no_show)",
      { status: "paid", reason: "no_show", reporter: "buyer", decision: "refund_buyer", fault: "seller" }, "seller_no_show:seller"],
    ["a seller struck when the buyer never got it before the handover missed a pickup",
      { status: "paid", reason: "not_received", reporter: "buyer", decision: "refund_buyer", fault: "seller" }, "seller_no_show:seller"],
    ["a buyer struck on a seller's no-show report didn't pick it up (not_picked_up)",
      { status: "paid", reason: "no_show", reporter: "seller", decision: "pay_seller", fault: "buyer" }, "not_picked_up:buyer"],
    ["a seller struck on a damaged item after the handover: not as described",
      { status: "handed_over", reason: "damaged", reporter: "buyer", decision: "refund_buyer", fault: "seller" }, "not_as_described:seller"],
    ["a seller struck on a buyer's 'something else' report reads our team decided it",
      { status: "paid", reason: "other", reporter: "buyer", decision: "refund_buyer", fault: "seller" }, "problem_decided:seller"],
  ];
  for (const [name, c, want] of cases) {
    const got = await decide(c);
    check(`DEC-237: ${name}`, got === want, `${got} (want ${want})`);
  }
  if (!MODE) {
    const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_admin_decide_problem'`)).rows[0].a ?? "";
    check("grants: declutter_admin_decide_problem to authenticated and service_role, not anon", /authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/anon=/.test(acl), acl);
  }
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
