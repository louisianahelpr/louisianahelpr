#!/usr/bin/env node
/**
 * PGlite proof for 20261211190300_q5_05_item_card_pickup_and_blocked_sold (Q5-05: DEC-070, FTU-1081, DEC-064).
 *
 *   node src/test/pglite/q505ItemCardPickupBlockedSold.pglite.mjs                      # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q505ItemCardPickupBlockedSold.pglite.mjs   # RED: the migration absent
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { setupStatements, liveItemSql, USERS } from "../../../scripts/declutter/slice3Harness.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE_FILES = ["20261027194426_declutter_share_card.sql", "20261109194234_declutter_sold_item_card.sql"];
const NEW_FILE = "20261211190300_q5_05_item_card_pickup_and_blocked_sold.sql";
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
for (const n of [1, 2, 3, 4, 5, 6, 7]) {
  await db.exec(liveItemSql({ id: I(n), seller: SELLER, title: `Q505 item ${n}`, price: 2500, floor: 100 }));
}
await db.exec(`
  UPDATE public.declutter_items SET handovers = NULL WHERE id = '${I(1)}';
  UPDATE public.declutter_items SET handovers = ARRAY['porch'] WHERE id = '${I(2)}';
  UPDATE public.declutter_items SET handovers = ARRAY['meetup','delivery'] WHERE id = '${I(3)}';
  UPDATE public.declutter_items SET handovers = ARRAY['delivery'] WHERE id = '${I(4)}';
  UPDATE public.declutter_items SET handovers = ARRAY['seller_delivery'] WHERE id = '${I(7)}';
  UPDATE public.declutter_items SET status = 'sold' WHERE id = '${I(5)}';
  UPDATE public.declutter_items SET status = 'sold' WHERE id = '${I(6)}';
  INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${BUYER}', '${SELLER}');
  INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${SELLER}', '${OUTSIDER}');`);

const card = async (n) => {
  const r = await as("anon", `SELECT public.declutter_public_item_card('${I(n)}') AS c`);
  return Array.isArray(r) ? r[0]?.c ?? null : r;
};
const sold = async (role, uid, n) => {
  const r = await as(role, `SELECT public.declutter_sold_item_card('${I(n)}') AS c`, uid);
  return Array.isArray(r) ? r[0]?.c ?? null : r;
};

// DEC-070 / FTU-1081: the card says whether the item can be picked up.
ok((await card(1))?.pickup === true, "DEC-070: an older item (no ways ticked) is pickup: true");
ok((await card(2))?.pickup === true, "DEC-070: porch ticked is pickup: true");
ok((await card(3))?.pickup === true, "DEC-070: meetup plus delivery is pickup: true");
ok((await card(4))?.pickup === false, "DEC-070: delivery only is pickup: false");
ok((await card(7))?.pickup === false, "DEC-070: seller_delivery only is pickup: false");
{
  const c = await card(1);
  ok(c && Object.keys(c).sort().join(",") === "area_label,photo_id,pickup,price_cents,title", "the card carries exactly title, price_cents, area_label, pickup, photo_id");
}
// DEC-064: a sold item's card for a member blocked with the seller.
ok((await sold("anon", "", 5))?.title === "Q505 item 5", "DEC-064: signed out still sees the sold card");
ok((await sold("authenticated", USERS.BUYER2, 5))?.title === "Q505 item 5", "DEC-064: an unblocked member sees the sold card");
ok((await sold("authenticated", BUYER, 5)) === null, "DEC-064: a member who blocked the seller gets NULL");
ok((await sold("authenticated", OUTSIDER, 5)) === null, "DEC-064: a member the seller blocked gets NULL");
ok((await sold("authenticated", SELLER, 5))?.title === "Q505 item 5", "DEC-064: the seller (not blocked with self) still sees their own sold card");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
