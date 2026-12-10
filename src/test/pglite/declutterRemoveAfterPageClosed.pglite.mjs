#!/usr/bin/env node
/**
 * PGlite proof for 20261209140000_declutter_remove_after_page_closed (DEC-129, fix queue 1203 packet Q4-10): "Remove"
 * on a cart line reads the PAGE's own open window, and the declutter-checkout action remove_line can end that window
 * once Stripe closed the page.
 *
 *   node src/test/pglite/declutterRemoveAfterPageClosed.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterRemoveAfterPageClosed.pglite.mjs # RED: the 20261108195151 RPC (2026-12-09)
 *
 * The RPC runs verbatim on prod-shaped stubs (require_feature, declutter_seller_out, declutter_notify,
 * declutter_end_swap, the item, order, cart and swap tables). pglite is not a dependency (CLAUDE.md): loaded from
 * ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIG + "20261209140000_declutter_remove_after_page_closed.sql", "utf8");
const OLD_FILE = readFileSync(MIG + "20261108195151_declutter_trades_fixes.sql", "utf8");
const OLD = OLD_FILE.slice(OLD_FILE.indexOf("CREATE OR REPLACE FUNCTION public.declutter_remove_cart_item(p_line_id uuid)"),
  OLD_FILE.indexOf("GRANT EXECUTE ON FUNCTION public.declutter_remove_cart_item(uuid) TO authenticated, service_role;"));
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: the 20261108195151 RPC (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const BUYER = "00000000-0000-4000-8000-0000000000b1";
const SELLER = "00000000-0000-4000-8000-0000000000a1";
const I = (n) => `00000000-0000-4000-8000-00000000010${n}`;
const L = (n) => `00000000-0000-4000-8000-00000000020${n}`;
const O = (n) => `00000000-0000-4000-8000-00000000030${n}`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE TABLE auth.caller (uid uuid);
  INSERT INTO auth.caller VALUES (NULL);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.caller $$;
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
  CREATE FUNCTION public.declutter_seller_out(p_seller uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ SELECT NULL $$;
  CREATE FUNCTION public.declutter_end_swap(p_swap uuid, p_uid uuid) RETURNS void LANGUAGE sql AS $$ SELECT NULL $$;
  CREATE TABLE public.declutter_swap_offers (id uuid PRIMARY KEY, item_id uuid, offered_item_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, title text,
    updated_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid,
    status text NOT NULL DEFAULT 'awaiting_payment', close_reason text, stripe_checkout_session_id text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, item_id uuid NOT NULL, buyer_id uuid NOT NULL, seller_id uuid NOT NULL,
    price_cents int NOT NULL, order_id uuid, swap_id uuid, status text NOT NULL DEFAULT 'in_cart',
    checkout_by timestamptz NOT NULL DEFAULT now() + interval '40 hours', created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
`);

if (SKIP) await db.exec(OLD);
else for (let i = 0; i < 3; i++) await db.exec(NEW);

// o1: made 2 hours ago (its first try made no page), a page attached just now. o2: made and attached 5 minutes ago.
// o3: legacy, attached 5 minutes ago before the migration (no window). o4: legacy, 2 hours old.
await db.exec(`
  INSERT INTO public.declutter_items (id, seller_id, status, title) VALUES
    ('${I(1)}', '${SELLER}', 'reserved', 'Lamp'), ('${I(2)}', '${SELLER}', 'reserved', 'Chair'),
    ('${I(3)}', '${SELLER}', 'reserved', 'Rug'), ('${I(4)}', '${SELLER}', 'reserved', 'Desk');
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, created_at) VALUES
    ('${O(1)}', '${BUYER}', '${SELLER}', now() - interval '2 hours'),
    ('${O(2)}', '${BUYER}', '${SELLER}', now() - interval '5 minutes');
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, stripe_checkout_session_id, created_at) VALUES
    ('${O(3)}', '${BUYER}', '${SELLER}', 'cs_test_legacy_open', now() - interval '5 minutes'),
    ('${O(4)}', '${BUYER}', '${SELLER}', 'cs_test_legacy_dead', now() - interval '2 hours');
  UPDATE public.declutter_orders SET stripe_checkout_session_id = 'cs_test_late' WHERE id = '${O(1)}';
  UPDATE public.declutter_orders SET stripe_checkout_session_id = 'cs_test_fresh' WHERE id = '${O(2)}';
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, order_id) VALUES
    ('${L(1)}', '${I(1)}', '${BUYER}', '${SELLER}', 2500, '${O(1)}'),
    ('${L(2)}', '${I(2)}', '${BUYER}', '${SELLER}', 3000, '${O(2)}'),
    ('${L(3)}', '${I(3)}', '${BUYER}', '${SELLER}', 1500, '${O(3)}'),
    ('${L(4)}', '${I(4)}', '${BUYER}', '${SELLER}', 4000, '${O(4)}');
`);
if (!SKIP) await db.exec(`UPDATE public.declutter_orders SET checkout_page_open_until = NULL WHERE id IN ('${O(3)}', '${O(4)}')`);

await db.query("UPDATE auth.caller SET uid = $1", [BUYER]);
async function remove(line) {
  try {
    return { ok: (await db.query("SELECT public.declutter_remove_cart_item($1) AS s", [line])).rows[0].s };
  } catch (e) {
    return { err: e.message };
  }
}
async function closePage(order, session) {
  try {
    await db.query("SELECT public.declutter_checkout_page_closed($1, $2)", [order, session]);
    return true;
  } catch (e) {
    return e.message;
  }
}
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];

let r = await remove(L(1));
check("a page attached late to an old order is still open: refused (checkout_open)", r.err === "checkout_open", JSON.stringify(r));
check("  its order is not superseded", (await one("SELECT status FROM public.declutter_orders WHERE id = $1", [O(1)])).status === "awaiting_payment");

r = await remove(L(2));
check("a fresh page that is still open: refused (checkout_open)", r.err === "checkout_open", JSON.stringify(r));
let c = await closePage(O(2), "cs_test_other");
r = await remove(L(2));
check("closing with another page's id changes nothing: still refused", c === true && r.err === "checkout_open", `${c} ${JSON.stringify(r)}`);
c = await closePage(O(2), "cs_test_fresh");
r = await remove(L(2));
check("once declutter-checkout closed the page, Remove goes through at once", c === true && r.ok === "removed", `${c} ${JSON.stringify(r)}`);
const o2 = await one("SELECT status FROM public.declutter_orders WHERE id = $1", [O(2)]);
check("  its order is superseded and the item is back on sale",
  o2.status === "superseded" && (await one("SELECT status FROM public.declutter_items WHERE id = $1", [I(2)])).status === "live");

r = await remove(L(3));
check("legacy order (no window) under 35 minutes old: refused, the old rule", r.err === "checkout_open", JSON.stringify(r));
r = await remove(L(4));
check("legacy order 2 hours old: removed, the old rule", r.ok === "removed", JSON.stringify(r));

const acl = (await one("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_checkout_page_closed'"))?.a ?? "";
check("declutter_checkout_page_closed: service_role only", acl.includes("service_role=X") && !acl.includes("authenticated=X")
  && !acl.includes("anon=X") && !/(^|[{,])=X/.test(acl), acl);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
