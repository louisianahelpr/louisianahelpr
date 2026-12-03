#!/usr/bin/env node
/**
 * PGlite proof for 20261203155736_haul_away_puts_back_with_one_photo (fix queue 12-03, DEC-518): a listing posted
 * with 1 or 2 photos (publish takes 1-12) comes back on sale when its haul-away is undone (declutter_cancel_haul_away)
 * or the haul-away job is refunded in full (declutter_haul_away_job_refunded). A listing with no photo stays off sale
 * and the notice says only "until it has a photo". The sweep's part C carries the same one-line change; the vitest
 * guard (src/test/fixQueue1203/q1-03.test.tsx) proves all three bodies are the old ones with only these changes.
 *
 *   node src/test/pglite/haulAwayPutsBackWithOnePhoto.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/haulAwayPutsBackWithOnePhoto.pglite.mjs # RED: the bodies before it
 *
 * Stubbed, and said so: require_feature, is_caller_banned (false), declutter_haul_job_hold ('none'), declutter_notify
 * (a bell-row insert), log_cron_defect (a row insert). pglite is loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203155736_haul_away_puts_back_with_one_photo.sql";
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
const SELLER = id(1);
const ONE = id(11), TWO = id(12), NONE = id(13), R_ONE = id(21), R_NONE = id(22), JOB = id(31);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_haul_job_hold(j uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'none'::text $$;
CREATE TABLE public.bell (user_id uuid, title text, body text);
CREATE FUNCTION public.declutter_notify(u uuid, kind text, title text, body text, link text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (u, title, body) $$;
CREATE TABLE public.defects (src text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(s text, r text, m text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (s, r, m) $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text);
CREATE TABLE public.declutter_haul_aways (item_id uuid PRIMARY KEY, job_id uuid, prior_status text);
CREATE TABLE public.jobs (id uuid PRIMARY KEY, payment_status text, is_seed boolean DEFAULT false);
INSERT INTO public.declutter_items VALUES
  ('${ONE}', '${SELLER}', 'One-photo chair', 'ended', now()), ('${TWO}', '${SELLER}', 'Two-photo lamp', 'ended', now()),
  ('${NONE}', '${SELLER}', 'No-photo rug', 'ended', now()),
  ('${R_ONE}', '${SELLER}', 'One-photo desk', 'ended', now()), ('${R_NONE}', '${SELLER}', 'No-photo shelf', 'ended', now());
INSERT INTO public.declutter_item_photos VALUES ('${ONE}', 'a'), ('${TWO}', 'a'), ('${TWO}', 'b'), ('${R_ONE}', 'a');
INSERT INTO public.declutter_haul_aways VALUES ('${ONE}', NULL, 'live'), ('${TWO}', NULL, 'live'), ('${NONE}', NULL, 'live'),
  ('${R_ONE}', '${JOB}', 'live'), ('${R_NONE}', '${JOB}', 'live');
INSERT INTO public.jobs VALUES ('${JOB}', 'held', false);
GRANT USAGE ON SCHEMA public TO authenticated;
`);
if (MODE) {
  await db.exec(bodyBefore("declutter_cancel_haul_away"));
  await db.exec(bodyBefore("declutter_haul_away_job_refunded"));
} else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));
// The real trigger fires on a refund in full; here, on any update of the job (its WHEN clause is not under test).
await db.exec(`CREATE TRIGGER trg_test_refunded AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.declutter_haul_away_job_refunded();`);

const status = async (item) => { await db.exec("RESET ROLE"); return (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [item])).rows[0].status; };
await db.exec(`SELECT set_config('request.jwt.claim.sub', '${SELLER}', false);`);
const cancel = async (item) => { await db.exec("SET ROLE authenticated"); const s = (await db.query(`SELECT public.declutter_cancel_haul_away($1::uuid) AS s`, [item])).rows[0].s; await db.exec("RESET ROLE"); return s; };

check("undo: a one-photo listing comes back on sale", (await cancel(ONE)) === "live" && (await status(ONE)) === "live");
check("undo: a two-photo listing comes back on sale", (await cancel(TWO)) === "live" && (await status(TWO)) === "live");
check("undo: a listing with no photo stays off sale", (await cancel(NONE)) === "ended");
await db.exec(`RESET ROLE; UPDATE public.jobs SET payment_status = 'refunded' WHERE id = '${JOB}';`);
check("refund in full: a one-photo listing comes back on sale", (await status(R_ONE)) === "live");
check("refund in full: a no-photo listing stays off sale", (await status(R_NONE)) === "ended");
const bell = (await db.query(`SELECT title, body FROM public.bell ORDER BY title`)).rows;
const offSale = bell.find((b) => b.title === "Haul-away refunded");
check("its notice says only what is true: until it has a photo", !!offSale && /stays off sale until it has a photo\.$/.test(offSale.body), offSale?.body);
check("nothing failed inside the trigger", (await db.query(`SELECT count(*)::int AS n FROM public.defects`)).rows[0].n === 0);

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
