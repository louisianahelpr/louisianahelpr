#!/usr/bin/env node
/**
 * PGlite proof for 20261203171626_edit_listed_for_me_before_approving (fix queue 12-03, DEC-522 review): the seller
 * takes a listing her Helpr wrote as her own draft before approving it (declutter_edit_listed_for_me), and from then
 * on the Helpr can no longer edit, delete, add photos to or send it, nor read its lowest price.
 *
 *   node src/test/pglite/editListedForMeBeforeApproving.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/editListedForMeBeforeApproving.pglite.mjs # RED: the bodies before it
 *   NEW_MIGRATION=helpr_old node src/test/pglite/editListedForMeBeforeApproving.pglite.mjs
 *     # RED: the new seller function, but the Helpr's three paths as they were (the taken draft is his again)
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203171626_edit_listed_for_me_before_approving.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the bodies before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), HELPR = id(2), OTHER = id(3), ITEM = id(10), ITEM2 = id(11), ITEM3 = id(12), JOB = id(20);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
CREATE FUNCTION public.declutter_list_for_seller_job(j uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT '${SELLER}'::uuid $$;
CREATE FUNCTION public.declutter_notify(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, helper_id uuid, category text, status text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, description text, category text,
  condition_stars smallint, delivery_size text, price_cents integer, area_label text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid);
CREATE TABLE public.declutter_listed_for_seller (item_id uuid PRIMARY KEY, job_id uuid, seller_id uuid, helpr_id uuid,
  sent_at timestamptz, decided_at timestamptz, created_at timestamptz DEFAULT now());
INSERT INTO public.jobs VALUES ('${JOB}', '${HELPR}', 'declutter_help', 'in_progress');
INSERT INTO public.declutter_items (id, seller_id, title, price_cents, status) VALUES
  ('${ITEM}', '${SELLER}', 'Oak dresser', 4000, 'pending_seller_approval'),
  ('${ITEM2}', '${SELLER}', 'Lamp', 1500, 'pending_seller_approval'),
  ('${ITEM3}', '${SELLER}', 'Rug', 2000, 'draft');
INSERT INTO public.declutter_item_private VALUES ('${ITEM}', 2500), ('${ITEM2}', 1000), ('${ITEM3}', 1000);
INSERT INTO public.declutter_item_photos (item_id) VALUES ('${ITEM}'), ('${ITEM2}'), ('${ITEM3}');
INSERT INTO public.declutter_listed_for_seller (item_id, job_id, seller_id, helpr_id, sent_at) VALUES
  ('${ITEM}', '${JOB}', '${SELLER}', '${HELPR}', now()), ('${ITEM2}', '${JOB}', '${SELLER}', '${HELPR}', now()),
  ('${ITEM3}', '${JOB}', '${SELLER}', '${HELPR}', NULL);
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
`);
for (const fn of ["declutter_list_for_seller_draft", "declutter_helpr_send_listings", "declutter_helpr_job_listings"]) await db.exec(bodyBefore(fn));
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));
if (MODE === "helpr_old") for (const fn of ["declutter_list_for_seller_draft", "declutter_helpr_send_listings", "declutter_helpr_job_listings"]) await db.exec(bodyBefore(fn));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const tryQ = async (sql, params = []) => { try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } };
const status = async (item) => { await db.exec("RESET ROLE"); return (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [item])).rows[0].status; };

await as(OTHER);
const other = await tryQ(`SELECT public.declutter_edit_listed_for_me($1) AS s`, [ITEM]);
check("another member cannot take the seller's waiting listing", !!other.err && (await status(ITEM)) === "pending_seller_approval", other.err);
await as(SELLER);
const mine = await tryQ(`SELECT public.declutter_edit_listed_for_me($1) AS s`, [ITEM]);
check("the seller takes a waiting listing as her own draft", mine.rows?.[0]?.s === "draft" && (await status(ITEM)) === "draft", mine.err ?? mine.rows?.[0]?.s);
await db.exec("RESET ROLE");
const link = (await db.query(`SELECT decided_at FROM public.declutter_listed_for_seller WHERE item_id = $1`, [ITEM])).rows[0];
check("its link is marked decided, so it leaves the approval card", link?.decided_at != null);
await as(SELLER);
const again = await tryQ(`SELECT public.declutter_edit_listed_for_me($1) AS s`, [ITEM]);
check("a listing that is no longer waiting is refused", !!again.err, again.err);
const notWaiting = await tryQ(`SELECT public.declutter_edit_listed_for_me($1) AS s`, [ITEM3]);
check("the Helpr's unsent draft is not hers to take", !!notWaiting.err && (await status(ITEM3)) === "draft", notWaiting.err);

// The Helpr: the decided draft is no longer his.
await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${HELPR}', false);`);
const guard = await tryQ(`SELECT (public.declutter_list_for_seller_draft($1)).id`, [ITEM]);
check("the Helpr's draft guard refuses a draft the seller took over", !!guard.err && /item_not_a_draft/.test(guard.err), guard.err ?? "allowed");
const own = await tryQ(`SELECT (public.declutter_list_for_seller_draft($1)).id`, [ITEM3]);
check("his own unsent draft still passes the guard", !own.err, own.err);
await as(HELPR);
const sent = await tryQ(`SELECT public.declutter_helpr_send_listings($1) AS n`, [JOB]);
check("sending the job's drafts sends only his unsent one", sent.rows?.[0]?.n === 1 && (await status(ITEM)) === "draft" && (await status(ITEM3)) === "pending_seller_approval", sent.err ?? String(sent.rows?.[0]?.n));
await as(HELPR);
const list = (await tryQ(`SELECT * FROM public.declutter_helpr_job_listings($1)`, [JOB])).rows ?? [];
const took = list.find((r) => r.item_id === ITEM) ?? {};
check("the Helpr's list reads the taken-over one as approved, with no lowest price", took.status === "approved" && took.floor_price_cents === null, `${took.status} ${took.floor_price_cents}`);
const waiting = list.find((r) => r.item_id === ITEM2) ?? {};
check("a listing still waiting keeps its status and lowest price for him", waiting.status === "pending_seller_approval" && waiting.floor_price_cents === 1000);
if (!MODE) {
  let anonRefused = false;
  try { await as(null, "anon"); await db.query(`SELECT public.declutter_edit_listed_for_me($1)`, [ITEM2]); } catch (e) { anonRefused = /permission denied/.test(e.message); }
  check("anon may not run declutter_edit_listed_for_me", anonRefused);
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
