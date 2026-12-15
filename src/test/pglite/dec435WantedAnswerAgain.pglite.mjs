#!/usr/bin/env node
/**
 * PGlite proof for 20261215194728_dec435_wanted_answer_again.sql (Declutter deep audit 12-03, DEC-435; owner pick
 * Q25a, 12-15: a seller may answer the same Wanted again after a no or a timeout).
 *
 *   node src/test/pglite/dec435WantedAnswerAgain.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/dec435WantedAnswerAgain.pglite.mjs  # RED: one answer ever, no outcome
 *
 * Real bodies: the migration's index swap, declutter_wanted_reply, declutter_wanted_browse and
 * declutter_wanted_for_answer. Before it, the stub world holds the OLD unique index and the old reply's
 * already_replied rule (any offer), as prod has them. The member checks, distance, names and notices are stubbed.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261215194728_dec435_wanted_answer_again.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the old one-answer-ever rule (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const db = new PGlite();
const tryq = async (sql, params) => {
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const P = "11111111-1111-4111-8111-111111111111"; // poster
const S = "22222222-2222-4222-8222-222222222222"; // seller
const O = "33333333-3333-4333-8333-333333333333"; // another seller
const W = "44444444-4444-4444-8444-444444444444"; // the post
const I1 = "a0000000-0000-4000-8000-000000000001", I2 = "a0000000-0000-4000-8000-000000000002", I3 = "a0000000-0000-4000-8000-000000000003";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function require_feature(k text) returns void language sql as $$ select $$;
create function is_caller_banned() returns boolean language sql as $$ select false $$;
create function declutter_assert_member(b boolean) returns uuid language plpgsql as $$
begin if auth.uid() is null then raise exception 'not_authenticated'; end if; return auth.uid(); end $$;
create function declutter_seller_out(u uuid) returns boolean language sql as $$ select false $$;
create function declutter_member_out(u uuid) returns boolean language sql as $$ select false $$;
create function declutter_seller_hidden(u uuid) returns boolean language sql as $$ select false $$;
create function member_under_18(u uuid) returns boolean language sql as $$ select false $$;
create function are_users_blocked(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create function seed_hidden_from_caller() returns boolean language sql as $$ select true $$;
create function seed_hidden_for(u uuid) returns boolean language sql as $$ select true $$;
create function declutter_miles(a numeric, b numeric, c numeric, d numeric) returns double precision language sql as $$ select 1::double precision $$;
create function declutter_wanted_snap_miles(a numeric, b numeric, c numeric, d numeric) returns integer language sql as $$ select 1 $$;
create function member_display_name(n text, f text default 'A neighbor') returns text language sql as $$ select coalesce(n, f) $$;
create function declutter_buyer_fee_cents(c int) returns int language sql as $$ select 0 $$;
create function declutter_notice_ref(o uuid) returns void language sql as $$ select $$;
create table notes(user_id uuid, type text, title text);
create function declutter_notify(u uuid, ty text, t text, m text, l text, a uuid default null) returns void language sql as $$ insert into notes values (u, ty, t) $$;
create table profiles(user_id uuid primary key, full_name text, anonymized_at timestamptz);
insert into profiles values ('${P}', 'Pat T.'), ('${S}', 'Sam G.'), ('${O}', 'Oli B.');
create table declutter_items(id uuid primary key, seller_id uuid, status text, sale_mode text default 'offers', current_price_cents int,
  title text, is_seed boolean default false, area_lat numeric default 30.2, area_lng numeric default -92.0);
insert into declutter_items (id, seller_id, status, current_price_cents, title) values
  ('${I1}', '${S}', 'live', 3000, 'Crib'), ('${I2}', '${S}', 'live', 2500, 'Other crib'), ('${I3}', '${O}', 'live', 2000, 'Crib 3');
create table declutter_wanted(id uuid primary key, user_id uuid, what text, category text, max_price_cents int, radius_miles smallint default 10,
  area_lat numeric default 30.2, area_lng numeric default -92.0, status text default 'open', public boolean default true,
  expires_at timestamptz default now() + interval '30 days', is_seed boolean default false, created_at timestamptz default now(),
  photo_paths text[] default '{}', photos_cleared text[] default '{}');
insert into declutter_wanted (id, user_id, what, category, max_price_cents) values ('${W}', '${P}', 'crib', 'kids', 3000);
create table declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid, amount_cents int,
  awaiting text, status text not null default 'open', respond_by timestamptz, counter_count int default 0, wanted_id uuid,
  created_at timestamptz default clock_timestamp(), updated_at timestamptz default now());
-- prod's index before this migration (20261021031757)
create unique index declutter_offers_one_reply_per_wanted on declutter_offers (wanted_id, seller_id) where wanted_id is not null;
create table declutter_offer_events(offer_id uuid, actor_side text, action text, amount_cents int);
-- prod's reply rule before this migration, cut to what this proof needs: any answer, whatever its status, refuses.
create function declutter_wanted_reply(p_wanted_id uuid, p_item_id uuid, p_amount_cents integer) returns uuid language plpgsql as $$
declare v_id uuid; w declutter_wanted;
begin
  select * into w from declutter_wanted where id = p_wanted_id;
  if exists (select 1 from declutter_offers o where o.wanted_id = w.id and o.seller_id = auth.uid()) then raise exception 'already_replied'; end if;
  insert into declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, wanted_id)
  values (p_item_id, w.user_id, auth.uid(), p_amount_cents, 'buyer', now() + interval '48 hours', 1, w.id) returning id into v_id;
  return v_id;
end $$;
create function declutter_wanted_browse(p_lat numeric, p_lng numeric) returns table(id uuid, replied boolean) language sql as $$
  select w.id, exists (select 1 from declutter_offers o where o.wanted_id = w.id and o.seller_id = auth.uid()) from declutter_wanted w $$;
`);
if (!skip) for (let k = 0; k < 3; k++) await db.exec(NEW);

const as = (uid) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
const reply = (item, cents) => tryq("select public.declutter_wanted_reply($1, $2, $3) as id", [W, item, cents]);
const browse = async () => {
  const r = await tryq("select * from public.declutter_wanted_browse(30.2, -92.0)");
  return r.rows?.[0] ?? { error: r.error };
};

await as(S);
const first = await reply(I1, 2800);
check("the first answer is sent", !first.error, first.error);
let b = await browse();
check("while it waits: replied (no I have this) and reply_status 'open'", b.replied === true && b.reply_status === "open", JSON.stringify(b));
const again = await reply(I2, 2400);
check("a second answer while the first is open is refused (already_replied)", /already_replied/.test(again.error ?? ""), again.error);

await db.query("update declutter_offers set status = 'declined' where seller_id = $1", [S]);
b = await browse();
check("after a no: not replied, and reply_status says declined", b.replied === false && b.reply_status === "declined", JSON.stringify(b));
const afterNo = await reply(I2, 2400);
check("after a no the seller can answer again with another listing", !afterNo.error, afterNo.error);
b = await browse();
check("the latest answer's status shows (open again)", b.replied === true && b.reply_status === "open", JSON.stringify(b));

await db.query("update declutter_offers set status = 'expired' where seller_id = $1 and status = 'open'", [S]);
b = await browse();
check("after a timeout: reply_status expired, not replied", b.replied === false && b.reply_status === "expired", JSON.stringify(b));
const afterExpiry = await reply(I1, 2000);
check("after a timeout the seller can answer again", !afterExpiry.error, afterExpiry.error);

await db.query("update declutter_offers set status = 'accepted' where seller_id = $1 and status = 'open'", [S]);
const afterAccept = await reply(I2, 2000);
check("an accepted answer still blocks another (one live answer)", /already_replied/.test(afterAccept.error ?? ""), afterAccept.error);
const dup = await tryq(`insert into declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, status, wanted_id)
  values ('${I2}', '${P}', '${S}', 2000, 'buyer', 'open', '${W}')`);
check("the index refuses a second open answer even past the function", /duplicate key|unique/.test(dup.error ?? ""), dup.error);
const oldIdx = (await db.query("select count(*)::int as n from pg_indexes where indexname = 'declutter_offers_one_reply_per_wanted'")).rows[0].n;
check("the one-answer-ever index is gone", oldIdx === 0);

await as(O);
b = await browse();
check("another seller sees no status from someone else's answers", b.replied === false && (b.reply_status ?? null) === null, JSON.stringify(b));
const fa = await tryq("select * from public.declutter_wanted_for_answer($1, $2)", [W, I3]);
check("for_answer carries the same columns (reply_status) for the alert link", !fa.error && fa.rows.length === 1 && "reply_status" in fa.rows[0], fa.error ?? JSON.stringify(fa.rows));

if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("all PASS");
