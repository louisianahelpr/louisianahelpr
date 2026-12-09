#!/usr/bin/env node
/**
 * PGlite proof for 20261208035019_declutter_both_reviewed.sql (fix queue 12-03, packet Q4-34, DEC-505 follow-up).
 *
 *   node src/test/pglite/q434DeclutterBothReviewed.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q434DeclutterBothReviewed.pglite.mjs # RED: the function does not exist
 *
 * declutter_both_reviewed(order) is TRUE only when the caller's side reviewed (not removed) AND the other side did too.
 * FALSE: NULL order, unknown order, not a party, only the other side reviewed (the blind rule: nobody learns the other
 * side went first), only the caller reviewed, the caller's own review removed. Signed out raises not_authenticated.
 * Real: declutter_order_side (20261015042253). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261208035019_declutter_both_reviewed.sql", "utf8");
const SLICE4 = readFileSync(MIGDIR + "20261015042253_declutter_slice4_handover_payout.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const SELLER = "b0000000-0000-4000-8000-000000000001";
const BUYER = "b0000000-0000-4000-8000-000000000002";
const STRANGER = "b0000000-0000-4000-8000-000000000003";
const O_BOTH = "c0000000-0000-4000-8000-000000000001";
const O_BUYER_ONLY = "c0000000-0000-4000-8000-000000000002";
const O_NONE = "c0000000-0000-4000-8000-000000000003";
const O_MINE_REMOVED = "c0000000-0000-4000-8000-000000000004";

const sideStart = SLICE4.indexOf("CREATE OR REPLACE FUNCTION public.declutter_order_side");
const sideFn = SLICE4.slice(sideStart, SLICE4.indexOf("$fn$;", sideStart) + 5);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text DEFAULT 'handed_over');
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_side text,
  reviewer_id uuid, reviewee_id uuid, stars smallint, removed_at timestamptz);
${sideFn}
INSERT INTO public.declutter_orders (id, buyer_id, seller_id) VALUES
  ('${O_BOTH}', '${BUYER}', '${SELLER}'), ('${O_BUYER_ONLY}', '${BUYER}', '${SELLER}'),
  ('${O_NONE}', '${BUYER}', '${SELLER}'), ('${O_MINE_REMOVED}', '${BUYER}', '${SELLER}');
INSERT INTO public.declutter_reviews (order_id, reviewer_side, reviewer_id, reviewee_id, stars, removed_at) VALUES
  ('${O_BOTH}', 'buyer', '${BUYER}', '${SELLER}', 5, NULL), ('${O_BOTH}', 'seller', '${SELLER}', '${BUYER}', 4, NULL),
  ('${O_BUYER_ONLY}', 'buyer', '${BUYER}', '${SELLER}', 5, NULL),
  ('${O_MINE_REMOVED}', 'buyer', '${BUYER}', '${SELLER}', 1, now()), ('${O_MINE_REMOVED}', 'seller', '${SELLER}', '${BUYER}', 4, NULL);
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

async function ask(uid, order) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    const r = await db.query(`SELECT public.declutter_both_reviewed(${order ? `'${order}'::uuid` : "NULL::uuid"}) AS v`);
    return r.rows[0].v;
  } catch (e) {
    return `error: ${e.message}`;
  }
}

check("both reviewed: the buyer hears TRUE", (await ask(BUYER, O_BOTH)) === true, String(await ask(BUYER, O_BOTH)));
check("both reviewed: the seller hears TRUE", (await ask(SELLER, O_BOTH)) === true);
check("only the buyer reviewed: the buyer hears FALSE", (await ask(BUYER, O_BUYER_ONLY)) === false);
check("only the buyer reviewed: the seller (not reviewed yet) hears FALSE, the blind rule", (await ask(SELLER, O_BUYER_ONLY)) === false);
check("nobody reviewed: FALSE", (await ask(BUYER, O_NONE)) === false);
check("the caller's own review was removed: FALSE", (await ask(BUYER, O_MINE_REMOVED)) === false);
check("not a party: FALSE", (await ask(STRANGER, O_BOTH)) === false);
check("unknown order: FALSE", (await ask(BUYER, "c0000000-0000-4000-8000-0000000000ff")) === false);
check("NULL order: exactly FALSE", (await ask(BUYER, null)) === false);
check("signed out: not_authenticated", String(await ask(null, O_BOTH)).includes("not_authenticated"));
if (!skip) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_both_reviewed'`)).rows[0]?.a ?? "";
  check("anon cannot call it, authenticated can", !/(^|[{,])anon=/.test(acl) && /authenticated=X/.test(acl) && !/(^|[{,])=X/.test(acl), acl);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
