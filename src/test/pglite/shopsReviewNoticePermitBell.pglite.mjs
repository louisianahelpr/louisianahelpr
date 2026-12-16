#!/usr/bin/env node
/**
 * PGlite proof for 20261216043142_shops_review_notice_and_permit_admin_bell.sql (deep audit Shops 12-03).
 *
 * SHO-419: a review notifies the reviewee once ("You got a review", the day it shows while they have not reviewed;
 * "See it on your order." once they have), the shop's owner at /shops/dashboard and the buyer at /shops/orders; a
 * seed review and a test reviewee send nothing.
 * SHO-423: a new pending permit, a renewal (new document) and a new or changed SoS number ring the admin bell
 * (admin_activity_notice); a pending row's other edits, a verified row, a seed permit and an unchanged number do not.
 *
 *   node src/test/pglite/shopsReviewNoticePermitBell.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReviewNoticePermitBell.pglite.mjs # RED (no triggers)
 *
 * Stubs: is_test_subject (public.test_ids), declutter_notify (one row), admin_activity_notice (one log row).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261216043142_shops_review_notice_and_permit_admin_bell.sql`, "utf8");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), OWNER = U(2), TESTER = U(3), SHOP = U(10), ORDER = U(20), ORDER2 = U(21);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.test_ids (id uuid PRIMARY KEY);
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_ids WHERE id = p) $$;
  CREATE TABLE public.notes (user_id uuid, title text, message text, link text, other uuid);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES (p_user, p_title, p_message, p_link, p_other) $$;
  CREATE TABLE public.bell (actor uuid, kind text, title text, message text, link text);
  CREATE FUNCTION public.admin_activity_notice(p_actor uuid, p_other uuid, p_kind text, p_title text, p_message text, p_link text, p_bulk text DEFAULT NULL)
    RETURNS text LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (p_actor, p_kind, p_title, p_message, p_link) RETURNING 'sent' $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, sos_number text, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, handed_over_at timestamptz);
  CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, shop_id uuid NOT NULL,
    reviewer_id uuid, reviewee_id uuid, reviewer_side text NOT NULL, stars smallint NOT NULL, comment text,
    is_seed boolean NOT NULL DEFAULT false, removed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT shop_reviews_once UNIQUE (order_id, reviewer_side));
  CREATE TABLE public.shop_permits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL, owner_id uuid NOT NULL,
    kind text NOT NULL, document_path text NOT NULL, expires_on date NOT NULL, status text NOT NULL DEFAULT 'pending',
    review_note text, reviewed_by uuid, reviewed_at timestamptz, is_seed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
  INSERT INTO public.test_ids VALUES ('${TESTER}');
  INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${OWNER}', 'Mae''s Bakery');
  INSERT INTO public.shop_orders VALUES ('${ORDER}', '${SHOP}', '${BUYER}', '2026-12-01T18:00:00Z'),
    ('${ORDER2}', '${SHOP}', '${TESTER}', '2026-12-01T18:00:00Z');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const notes = async (uid) => (await db.query(`SELECT title, message, link FROM public.notes WHERE user_id = $1`, [uid])).rows;
const bell = async () => (await db.query(`SELECT kind, title, message FROM public.bell`)).rows;

// SHO-419
await db.exec(`INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars)
  VALUES ('${ORDER}', '${SHOP}', '${BUYER}', '${OWNER}', 'buyer', 5)`);
let n = await notes(OWNER);
ok("SHO-419 the buyer's review tells the shop's owner once", n.length === 1, JSON.stringify(n));
ok("SHO-419 it names the day it shows and goes to the dashboard",
  n[0]?.title === "You got a review" && n[0]?.message === "Leave yours to see it now, or it shows on Dec 15." && n[0]?.link === "/shops/dashboard",
  JSON.stringify(n[0]));
await db.exec(`INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars)
  VALUES ('${ORDER}', '${SHOP}', '${OWNER}', '${BUYER}', 'shop', 5)`);
n = await notes(BUYER);
ok("SHO-419 the shop's review back tells the buyer, who already reviewed: 'See it on your order.' at /shops/orders",
  n.length === 1 && n[0].message === "See it on your order." && n[0].link === "/shops/orders", JSON.stringify(n));
await db.exec(`INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars)
  VALUES ('${ORDER2}', '${SHOP}', '${OWNER}', '${TESTER}', 'shop', 4)`);
ok("SHO-419 a test reviewee is never notified", (await notes(TESTER)).length === 0);
await db.exec(`DELETE FROM public.notes`);
await db.exec(`INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars, is_seed)
  VALUES ('${ORDER2}', '${SHOP}', '${TESTER}', '${OWNER}', 'buyer', 4, true)`);
ok("SHO-419 a seed review sends nothing", (await db.query(`SELECT count(*)::int AS c FROM public.notes`)).rows[0].c === 0);

// SHO-423
await db.exec(`INSERT INTO public.shop_permits (id, shop_id, owner_id, kind, document_path, expires_on)
  VALUES ('${U(40)}', '${SHOP}', '${OWNER}', 'food_permit', 'a.pdf', '2027-06-01')`);
let b = await bell();
ok("SHO-423 a sent permit rings the admin bell", b.length === 1 && b[0].message === "Mae's Bakery sent a food permit to check." && b[0].kind === "shop_permit", JSON.stringify(b));
await db.exec(`UPDATE public.shop_permits SET expires_on = '2027-07-01' WHERE id = '${U(40)}'`);
await db.exec(`UPDATE public.shop_permits SET status = 'verified', reviewed_at = now() WHERE id = '${U(40)}'`);
ok("SHO-423 another edit of a pending row, and the admin's verify, ring nothing", (await bell()).length === 1, JSON.stringify(await bell()));
await db.exec(`UPDATE public.shop_permits SET status = 'pending', document_path = 'b.pdf', reviewed_at = NULL WHERE id = '${U(40)}'`);
ok("SHO-423 a renewal (new copy, back to pending) rings again", (await bell()).length === 2);
await db.exec(`INSERT INTO public.shop_permits (shop_id, owner_id, kind, document_path, expires_on, is_seed)
  VALUES ('${SHOP}', '${OWNER}', 'inflatable_registration', 's.pdf', '2027-06-01', true)`);
ok("SHO-423 a seed permit rings nothing", (await bell()).length === 2);
await db.exec(`UPDATE public.shops SET sos_number = 'ABC-123' WHERE id = '${SHOP}'`);
b = await bell();
ok("SHO-423 a new SoS number rings the admin bell", b.length === 3 && b[2].kind === "shop_sos", JSON.stringify(b));
await db.exec(`UPDATE public.shops SET sos_number = 'ABC-123', name = 'Mae''s' WHERE id = '${SHOP}'`);
ok("SHO-423 the same number again rings nothing", (await bell()).length === 3);
await db.exec(`INSERT INTO public.shops (id, owner_id, name, sos_number) VALUES ('${U(11)}', '${OWNER}', 'New shop', 'XYZ-9')`);
ok("SHO-423 a shop opened with a number rings the admin bell", (await bell()).length === 4);

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);
