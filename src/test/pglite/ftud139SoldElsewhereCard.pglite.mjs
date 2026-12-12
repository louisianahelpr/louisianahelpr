#!/usr/bin/env node
/**
 * PGlite proof for 20261212020643_ftud_139_sold_elsewhere_card_and_category (FTUD-139).
 *
 *   node src/test/pglite/ftud139SoldElsewhereCard.pglite.mjs                      # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/ftud139SoldElsewhereCard.pglite.mjs   # RED: the migration absent
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { setupStatements, liveItemSql, USERS } from "../../../scripts/declutter/slice3Harness.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE_FILES = ["20261027194426_declutter_share_card.sql", "20261109194234_declutter_sold_item_card.sql", "20261211190300_q5_05_item_card_pickup_and_blocked_sold.sql"];
const NEW_FILE = "20261212020643_ftud_139_sold_elsewhere_card_and_category.sql";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const { SELLER, BUYER, OUTSIDER } = USERS;
const skip = process.env.NEW_MIGRATION === "skip";

const db = new PGlite();
for (const sql of setupStatements({ times: 1 })) await db.exec(sql);
await db.exec(`
  ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS seller_hidden boolean NOT NULL DEFAULT false;
  ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS handovers text[];
  CREATE TABLE IF NOT EXISTS public.proof_seed_switch (hidden boolean NOT NULL);
  INSERT INTO public.proof_seed_switch VALUES (false);
  CREATE OR REPLACE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public' AS $$ SELECT hidden FROM public.proof_seed_switch LIMIT 1 $$;
  GRANT EXECUTE ON FUNCTION public.seed_hidden_in_discovery() TO anon, authenticated, service_role;
  DO $$ DECLARE c text; BEGIN
    FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.declutter_items'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
      EXECUTE format('ALTER TABLE public.declutter_items DROP CONSTRAINT %I', c);
    END LOOP;
  END $$;
  CREATE TABLE IF NOT EXISTS public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid,
    reported_type text NOT NULL, reported_id uuid, reason text, description text, status text DEFAULT 'pending',
    created_at timestamptz DEFAULT now());`);
for (const f of BASE_FILES) await db.exec(readFileSync(`${MIG_DIR}${f}`, "utf8"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const run = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return { error: String(e.message ?? e) }; } };
async function as(role, sql, uid = "") {
  try {
    await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e) };
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`);
  }
}

if (!skip) {
  const sql = readFileSync(`${MIG_DIR}${NEW_FILE}`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
}

const I = (n) => `99999999-0000-0000-0000-${String(n).padStart(12, "0")}`;
// seed-policy: not prod (throwaway PGlite only)
for (const n of [1, 2, 3, 4, 5]) {
  await db.exec(liveItemSql({ id: I(n), seller: SELLER, title: `F139 item ${n}`, price: 2500, floor: 100 }));
}
await db.exec(`
  UPDATE public.declutter_items SET status = 'sold', category = 'furniture' WHERE id = '${I(1)}';
  UPDATE public.declutter_items SET status = 'sold_elsewhere', category = 'kitchen' WHERE id = '${I(2)}';
  UPDATE public.declutter_items SET status = 'withdrawn' WHERE id = '${I(3)}';
  UPDATE public.declutter_items SET status = 'sold_elsewhere', seller_hidden = true WHERE id = '${I(5)}';
  INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${BUYER}', '${SELLER}');`);

const sold = async (role, uid, n) => {
  const r = await as(role, `SELECT public.declutter_sold_item_card('${I(n)}') AS c`, uid);
  return Array.isArray(r) ? r[0]?.c ?? null : r;
};

ok((await sold("anon", "", 2))?.title === "F139 item 2", "FTUD-139: a sold_elsewhere item gets the greyed Sold card");
ok((await sold("anon", "", 2))?.category === "kitchen", "FTUD-139: the card carries the category for Similar items");
{
  const c = await sold("anon", "", 1);
  ok(c && Object.keys(c).sort().join(",") === "category,photo_id,title", "the card carries exactly title, category, photo_id");
  ok(c?.category === "furniture", "a sold item still gets its card, with its category");
}
ok((await sold("anon", "", 3)) === null, "a withdrawn item still gets NULL (taken down, not sold)");
ok((await sold("anon", "", 4)) === null, "a live item gets NULL");
ok((await sold("anon", "", 5)) === null, "a hidden seller's sold_elsewhere item gets NULL");
ok((await sold("authenticated", BUYER, 2)) === null, "DEC-064 kept: a member blocked with the seller gets NULL");
{
  const r = await as("anon", `SELECT public.declutter_item_sold_visible('${I(2)}') AS v`);
  ok(!Array.isArray(r) && /permission denied/i.test(r.error), "the rule stays service_role only (anon refused)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
