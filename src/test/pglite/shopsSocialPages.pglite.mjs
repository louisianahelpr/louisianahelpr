#!/usr/bin/env node
/**
 * PGlite proof for 20261203192627_shops_social_pages.sql (Social pages on shops, build spec slice L1, owner 12-03;
 * no website box: owner Q3 no).
 *
 *   node src/test/pglite/shopsSocialPages.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsSocialPages.pglite.mjs  # RED: the newest CREATEs before it
 *
 * Proves: the owner saves links and reads back canonical https links; every case in
 * src/test/fixtures/shopLinkCases.json gets the same answer from shop_link_normalize as from src/lib/shops/links.ts
 * (links.test.ts runs the same file); a member with no shop, anon and a hidden shop are refused; clients have NO
 * grant on the link columns (review 12-03: the real shops SELECT policy lets members read paused rows, so a column
 * grant would leak a paused shop's links), so a direct SELECT or UPDATE of one is refused, and a member cannot read
 * a paused shop's links from the table even though the policy shows them its row; a paused or hidden shop shows no
 * links through the RPCs; shops_get_shop keeps SHO-038's takes_orders;
 * shops_admin_reported returns the links; shops_admin_clear_links writes shop_link_removals, the audit row and the
 * owner notice, and a non-admin is refused; shop_contact_leak_reason still refuses handles and links in the shop
 * name, about, area, FAQs and items; the shop and FAQ refusals carry the new Social pages wording. Chat keeps its
 * own filter (contact_leak_reason), unchanged and pinned here: a phone is refused, a bare handle and 'linktr.ee/x'
 * are allowed today; link/hub refusal in chat is a separate follow-up.
 *
 * Real bodies loaded from their newest migrations before this one: shop_text_clean, shop_contact_leak_reason,
 * reject_contact_leak_in_shop(_item), shop_faq_clean_and_check, shop_faqs_check_joined (20261019072541),
 * contact_leak_reason (20261030150556), reject_contact_leak_in_shop_talk (20261105185006), shops_get_shop
 * (20261203182427), shops_public_shop (20261112210500), shops_admin_reported (20261105225245).
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature,
 * is_caller_banned, shops_assert_owner_eligible (refuses a NULL caller), has_role (a user_roles table),
 * shop_visible_to / shop_link_visible / shop_state_ok (hidden and paused rules), shop_publicly_visible (switch on +
 * shop_state_ok, which like prod never checks paused), shop_owner_rating, shop_badges, shop_takes_custom,
 * shop_pickup_addresses (cut to shop_id), shop_review_rating, attach_unconfirmed_email_gate and declutter_notify (records the notice).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261203192627_shops_social_pages.sql";
const CASES = JSON.parse(readFileSync(new URL("../fixtures/shopLinkCases.json", import.meta.url), "utf8"));
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5c1a1000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), OTHER = U(2), ADMIN = U(3), PAUSED_OWNER = U(4), HIDDEN_OWNER = U(5);
const SHOP = U(11), PAUSED = U(12), HIDDEN = U(13), ITEM = U(21), TALK = U(31), MSG = U(32);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(uuid, public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = $1 AND r.role = $2) $f$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false);
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text);
INSERT INTO public.feature_switches VALUES ('shops', 'testers');
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.notices (user_id uuid, kind text, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(uuid, text, text, text, text, uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES ($1, $2, $3, $4, $5) $f$;
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE plpgsql AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  RETURN auth.uid();
END $f$;
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, label text, group_label text);
INSERT INTO public.shop_categories VALUES ('baked', 'Baked goods', 'Food');
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, about text DEFAULT '',
  category text DEFAULT 'baked', parishes_served text[] DEFAULT '{}', area_label text DEFAULT 'Lafayette',
  storefront boolean DEFAULT false, pin_lat numeric DEFAULT 30.2, pin_lng numeric DEFAULT -92.0,
  offers_selling boolean DEFAULT true, offers_quotes boolean DEFAULT false, paused boolean DEFAULT false,
  hidden_at timestamptz, hidden_by uuid, hidden_reason text, sos_number text, is_seed boolean DEFAULT false,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
-- The client grants as 20261017061155 left them: no table grant, SELECT on named columns only.
REVOKE ALL ON TABLE public.shops FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, owner_id, name, about, category, parishes_served, area_label, storefront, pin_lat, pin_lng,
              offers_selling, offers_quotes, paused, hidden_at, is_seed, created_at, updated_at)
  ON TABLE public.shops TO authenticated;
-- The real SELECT policy (20261017061155), with shop_publicly_visible as its newest body (20261019042744) reads:
-- the switch, then shop_state_ok. Neither checks paused, so members read a paused shop's row.
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.shop_pickup_addresses (shop_id uuid);
CREATE TABLE public.shop_follows (shop_id uuid, user_id uuid);
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time, closes_local time);
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text, position integer);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text DEFAULT 'made',
  subtype text, status text DEFAULT 'draft', title text, description text, price_cents integer DEFAULT 1000,
  lead_time_days integer DEFAULT 0, stock_count integer, option_names text[] DEFAULT '{}', live_at timestamptz,
  is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_photos (id uuid, item_id uuid, position integer);
CREATE TABLE public.shop_item_private (item_id uuid PRIMARY KEY, owner_id uuid, text_flag_reason text, updated_at timestamptz);
CREATE TABLE public.shop_faqs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL, position smallint NOT NULL,
  question text NOT NULL, answer text NOT NULL, UNIQUE (shop_id, position));
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid, sender_id uuid,
  sender_side text, body text);
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = $1 AND (s.owner_id = $2 OR s.hidden_at IS NULL)) $f$;
CREATE FUNCTION public.shop_link_visible(uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = $1 AND s.hidden_at IS NULL AND NOT s.paused) $f$;
CREATE FUNCTION public.shop_state_ok(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = $1 AND s.hidden_at IS NULL) $f$;
CREATE FUNCTION public.feature_enabled_for(text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
CREATE FUNCTION public.shop_publicly_visible(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $f$ SELECT public.feature_enabled_for('shops') AND public.shop_state_ok(p_shop_id) $f$;
CREATE POLICY "shops: owner or switched-on members read visible" ON public.shops
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR public.shop_publicly_visible(id));
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
CREATE FUNCTION public.shop_review_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '[]'::jsonb $f$;
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
INSERT INTO auth.users VALUES ('${OWNER}'), ('${OTHER}'), ('${ADMIN}'), ('${PAUSED_OWNER}'), ('${HIDDEN_OWNER}');
INSERT INTO public.profiles (user_id) VALUES ('${OWNER}'), ('${OTHER}'), ('${ADMIN}'), ('${PAUSED_OWNER}'), ('${HIDDEN_OWNER}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
`);
const FAQS = "20261019072541_shops_faqs.sql";
for (const [file, name] of [[FAQS, "shop_text_clean"], ["20261030150556_contact_leak_call_me_spanish.sql", "contact_leak_reason"],
  [FAQS, "shop_contact_leak_reason"], [FAQS, "reject_contact_leak_in_shop"], [FAQS, "reject_contact_leak_in_shop_item"],
  [FAQS, "shop_faq_clean_and_check"], [FAQS, "shop_faqs_check_joined"], ["20261105185006_shops_talk.sql", "reject_contact_leak_in_shop_talk"],
  ["20261203182427_shops_get_shop_takes_orders.sql", "shops_get_shop"], ["20261112210500_shops_public_items_from_price.sql", "shops_public_shop"],
  ["20261105225245_shops_talk_inbox_and_reports.sql", "shops_admin_reported"]]) {
  await db.exec(fnFrom(file, name));
}
await db.exec(`
CREATE TRIGGER trg_reject_contact_leak_in_shop BEFORE INSERT OR UPDATE OF name, about, area_label ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.reject_contact_leak_in_shop();
CREATE TRIGGER trg_reject_contact_leak_in_shop_item BEFORE INSERT OR UPDATE OF title, description, status ON public.shop_items
  FOR EACH ROW EXECUTE FUNCTION public.reject_contact_leak_in_shop_item();
CREATE TRIGGER trg_shop_faq_clean_and_check BEFORE INSERT OR UPDATE OF question, answer ON public.shop_faqs
  FOR EACH ROW EXECUTE FUNCTION public.shop_faq_clean_and_check();
CREATE TRIGGER trg_shop_faqs_check_joined_ins AFTER INSERT ON public.shop_faqs REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.shop_faqs_check_joined();
CREATE TRIGGER trg_reject_contact_leak_in_shop_talk BEFORE INSERT OR UPDATE ON public.shop_talk_messages
  FOR EACH ROW EXECUTE FUNCTION public.reject_contact_leak_in_shop_talk();
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${OWNER}', 'Sweet Bayou Bakes');
INSERT INTO public.shops (id, owner_id, name, paused) VALUES ('${PAUSED}', '${PAUSED_OWNER}', 'Paused Pralines', true);
INSERT INTO public.shops (id, owner_id, name, hidden_at, hidden_reason) VALUES ('${HIDDEN}', '${HIDDEN_OWNER}', 'Hidden Gumbo', now(), 'Review');
INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}');
INSERT INTO public.shop_items (id, shop_id, owner_id, title, description) VALUES ('${ITEM}', '${SHOP}', '${OWNER}', 'King cake', 'Fresh daily');
INSERT INTO public.shop_talks VALUES ('${TALK}', '${SHOP}', '${OTHER}');
INSERT INTO public.shop_talk_messages (id, talk_id, sender_id, sender_side, body) VALUES ('${MSG}', '${TALK}', '${OTHER}', 'buyer', 'Is it ready?');
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

const q = async (s, p) => (await db.query(s, p)).rows;
const as = async (u, role = "authenticated") => {
  await db.exec(`RESET ROLE; SELECT set_config('test.uid', '${u ?? ""}', false)`);
  if (role) await db.exec(`SET ROLE ${role}`);
};
const tryQ = async (s, p) => { try { return { rows: await q(s, p) }; } catch (e) { return { error: e.message, detail: e.detail }; } };
const su = () => db.exec("RESET ROLE");
const NEW_SHOP_WORDS = "Keep phone numbers, emails, websites and social accounts out of your shop's text. Add your social pages under Social pages instead.";
const NEW_FAQ_WORDS = "Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.";

// Each section runs on its own, so a red run (NEW_MIGRATION=skip) reports every section, not only the first.
const sec = async (fn) => { try { await fn(); } catch (e) { check(false, `threw: ${e.message}`); } finally { await su(); } };
await sec(async () => {
  // 1. Every shared case: the SQL answers exactly what the fixtures (and so links.ts) say.
  let agreeFail = [];
  for (const c of CASES.pass) {
    const r = await tryQ("SELECT public.shop_link_normalize($1, $2) AS u", [c.kind, c.input]);
    if (r.error || r.rows[0].u !== c.url) agreeFail.push(`${c.kind} ${JSON.stringify(c.input)} -> ${r.error ?? r.rows[0].u}`);
  }
  check(agreeFail.length === 0, `every pass fixture (${CASES.pass.length}) normalizes to its canonical https link`, agreeFail.join("; "));
  const codes = new Set();
  agreeFail = [];
  for (const c of CASES.refused) {
    const r = await tryQ("SELECT public.shop_link_normalize($1, $2) AS u", [c.kind, c.input]);
    if (r.error !== c.error || r.detail !== c.kind) agreeFail.push(`${c.kind} ${JSON.stringify(c.input).slice(0, 60)} -> ${r.error ?? r.rows[0].u} (detail ${r.detail})`);
    else codes.add(c.error);
  }
  check(agreeFail.length === 0, `every refused fixture (${CASES.refused.length}) raises its code, the box named in DETAIL`, agreeFail.join("; "));
  for (const code of ["link_https_only", "link_shortener", "link_hub", "link_has_phone", "link_has_email", "link_bad_instagram",
    "link_bad_facebook", "link_bad_tiktok", "link_too_long"]) {
    check(codes.has(code), `refusal code ${code} fires on its fixture`);
  }
  const web = await tryQ("SELECT public.shop_link_normalize('website', 'https://yourshop.com') AS u");
  check(web.error === "invalid_link_kind", "no website box (owner Q3 no): kind 'website' is refused", web.error ?? web.rows?.[0]?.u);

});
await sec(async () => {
  // 2. The owner saves, and reads back canonical links (as the authenticated role, through the grant).
  await as(OWNER);
  const saved = await tryQ("SELECT public.shops_set_my_links('@sweetbayou', 'facebook.com/sweetbayoubakes', 'sweetbayou') AS r");
  check(!saved.error && saved.rows[0].r.instagram === "https://www.instagram.com/sweetbayou"
    && saved.rows[0].r.facebook === "https://www.facebook.com/sweetbayoubakes" && saved.rows[0].r.tiktok === "https://www.tiktok.com/@sweetbayou",
    "shops_set_my_links stores and returns the canonical https links", saved.error ?? JSON.stringify(saved.rows?.[0]?.r));
  // No SELECT grant on the link columns (review 12-03): even the owner reads them only through shops_get_shop.
  const read = await tryQ(`SELECT instagram_url FROM public.shops WHERE id = '${SHOP}'`);
  check(/permission denied/.test(read.error ?? ""), "no client grant: SELECT instagram_url FROM shops is refused, even for the owner", read.error ?? JSON.stringify(read.rows));
  const mine = await tryQ(`SELECT public.shops_get_shop('${SHOP}') AS s`);
  check(mine.rows?.[0]?.s?.links?.tiktok === "https://www.tiktok.com/@sweetbayou", "shops_get_shop gives the owner their links", mine.error ?? JSON.stringify(mine.rows?.[0]?.s?.links));
  check(mine.rows?.[0]?.s?.links && !("website" in mine.rows[0].s.links), "shops_get_shop links carry no website key (Q3 no)");
  check(mine.rows?.[0]?.s?.takes_orders === true, "shops_get_shop keeps SHO-038's takes_orders (true with a pickup address)", JSON.stringify(mine.rows?.[0]?.s?.takes_orders));
  // A refused box saves nothing (all three in one write).
  const badSave = await tryQ("SELECT public.shops_set_my_links('@newname', 'https://linktr.ee/x', NULL) AS r");
  await su();
  const after = (await q(`SELECT instagram_url, tiktok_url FROM public.shops WHERE id = '${SHOP}'`))[0];
  check(badSave.error === "link_hub" && badSave.detail === "facebook" && after?.instagram_url === "https://www.instagram.com/sweetbayou",
    "a refused box names itself (DETAIL facebook) and nothing is saved", `${badSave.error} ${badSave.detail} ${after?.instagram_url}`);

});
await sec(async () => {
  // 3. Who may not.
  await as(OTHER);
  const notOwner = await tryQ("SELECT public.shops_set_my_links('@hijack', NULL, NULL) AS r");
  await su();
  const untouched = (await q(`SELECT instagram_url FROM public.shops WHERE id = '${SHOP}'`))[0];
  check(notOwner.error === "shop_not_found" && untouched?.instagram_url === "https://www.instagram.com/sweetbayou",
    "a member who owns no shop is refused and no shop changes", `${notOwner.error} ${untouched?.instagram_url}`);
  await as(null);
  const noUid = await tryQ("SELECT public.shops_set_my_links('@x', NULL, NULL) AS r");
  check(/not_authenticated/.test(noUid.error ?? ""), "a signed-out caller is refused", noUid.error ?? "saved");
  await as(null, "anon");
  const anon = await tryQ("SELECT public.shops_set_my_links('@x', NULL, NULL) AS r");
  check(/permission denied/.test(anon.error ?? ""), "anon cannot execute shops_set_my_links", anon.error ?? "ran");
  await as(HIDDEN_OWNER);
  const hid = await tryQ("SELECT public.shops_set_my_links('@x', NULL, NULL) AS r");
  check(hid.error === "shop_hidden", "a hidden shop's owner is refused (shop_hidden)", hid.error ?? "saved");
  await as(OWNER);
  const direct = await tryQ(`UPDATE public.shops SET instagram_url = 'https://www.instagram.com/direct' WHERE id = '${SHOP}'`);
  check(/permission denied/.test(direct.error ?? ""), "a direct UPDATE of a link column as the owner is refused", direct.error ?? "updated");
  await su();

});
await sec(async () => {
  // 4. Paused and hidden shops show no links.
  await q(`UPDATE public.shops SET instagram_url = 'https://www.instagram.com/pralines' WHERE id IN ('${PAUSED}', '${HIDDEN}')`);
  await as(OTHER);
  const open = (await tryQ(`SELECT public.shops_get_shop('${SHOP}') AS s`)).rows?.[0]?.s;
  check(open?.links?.instagram === "https://www.instagram.com/sweetbayou", "shops_get_shop shows an open shop's links to a member", JSON.stringify(open?.links));
  const pausedMember = (await tryQ(`SELECT public.shops_get_shop('${PAUSED}') AS s`)).rows?.[0]?.s;
  check(pausedMember && pausedMember.links === null, "shops_get_shop: a paused shop shows a member no links", JSON.stringify(pausedMember?.links));
  check(pausedMember?.takes_orders === false, "shops_get_shop: takes_orders is false with no pickup address (SHO-038)", JSON.stringify(pausedMember?.takes_orders));
  // Straight from the table, under the real policy: the member sees the paused shop's row (the policy never checks
  // paused), but not its links, because no client grant covers those columns.
  const pausedRow = await tryQ(`SELECT name FROM public.shops WHERE id = '${PAUSED}'`);
  check(pausedRow.rows?.length === 1, "control: the shops SELECT policy shows a member a paused shop's row", pausedRow.error ?? JSON.stringify(pausedRow.rows));
  const pausedLinks = await tryQ(`SELECT instagram_url, facebook_url, tiktok_url FROM public.shops WHERE paused`);
  check(/permission denied/.test(pausedLinks.error ?? ""), "a member cannot read a paused shop's link columns from the table", pausedLinks.error ?? JSON.stringify(pausedLinks.rows));
  const pubOpen = (await tryQ(`SELECT public.shops_public_shop('${SHOP}') AS s`)).rows?.[0]?.s;
  check(pubOpen?.links?.facebook === "https://www.facebook.com/sweetbayoubakes", "shops_public_shop shows an open shop's links", JSON.stringify(pubOpen?.links));
  const pubPaused = (await tryQ(`SELECT public.shops_public_shop('${PAUSED}') AS s`)).rows?.[0]?.s;
  check(pubPaused?.paused === true && !("links" in pubPaused), "shops_public_shop: a paused shop returns no links", JSON.stringify(pubPaused));
  const pubHidden = await tryQ(`SELECT public.shops_public_shop('${HIDDEN}') AS s`);
  check(pubHidden.rows?.[0]?.s === null, "shops_public_shop: a hidden shop returns nothing, so no links", JSON.stringify(pubHidden.rows?.[0]?.s));
  await as(PAUSED_OWNER);
  const pausedMine = (await tryQ(`SELECT public.shops_get_shop('${PAUSED}') AS s`)).rows?.[0]?.s;
  check(pausedMine?.links?.instagram === "https://www.instagram.com/pralines", "a paused shop's owner still sees their own links (to edit them)", JSON.stringify(pausedMine?.links));

});
await sec(async () => {
  // 5. Admin read and removal.
  await as(ADMIN);
  const rep = await tryQ(`SELECT kind, instagram_url, facebook_url, tiktok_url FROM public.shops_admin_reported(ARRAY['${SHOP}', '${ITEM}', '${MSG}']::uuid[]) ORDER BY kind`);
  check(!rep.error && rep.rows.length === 3 && rep.rows.every((r) => r.instagram_url === "https://www.instagram.com/sweetbayou" && r.tiktok_url === "https://www.tiktok.com/@sweetbayou"),
    "shops_admin_reported returns the shop's links on shop, item and chat rows", rep.error ?? JSON.stringify(rep.rows));
  await as(OTHER);
  const repNo = await tryQ(`SELECT * FROM public.shops_admin_reported(ARRAY['${SHOP}']::uuid[])`);
  check(repNo.error === "not_admin", "shops_admin_reported refuses a non-admin", repNo.error ?? "read");
  const clrNo = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'all', 'Not their page') AS n`);
  check(clrNo.error === "not_admin", "shops_admin_clear_links refuses a non-admin", clrNo.error ?? "cleared");
  await as(ADMIN);
  const short = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'instagram', 'no') AS n`);
  check(short.error === "link_reason_required", "a reason under 3 characters is refused", short.error ?? "cleared");
  const webKind = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'website', 'Not allowed') AS n`);
  check(webKind.error === "invalid_link_kind", "no website kind to clear (Q3 no)", webKind.error ?? "cleared");
  const one = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'instagram', 'That page is someone else''s') AS n`);
  await su();
  const s1 = (await q(`SELECT instagram_url, facebook_url, tiktok_url FROM public.shops WHERE id = '${SHOP}'`))[0];
  const rm1 = await q(`SELECT kind, url, reason, removed_by FROM public.shop_link_removals WHERE shop_id = '${SHOP}'`);
  const n1 = await q(`SELECT * FROM public.notices WHERE user_id = '${OWNER}'`);
  const a1 = await q(`SELECT * FROM public.admin_audit_log WHERE target_id = '${SHOP}'`);
  check(one.rows?.[0]?.n === 1 && s1.instagram_url === null && s1.facebook_url !== null, "an admin takes one link off; the others stay", one.error ?? JSON.stringify(s1));
  check(rm1.length === 1 && rm1[0].kind === "instagram" && rm1[0].url === "https://www.instagram.com/sweetbayou" && rm1[0].removed_by === ADMIN,
    "shop_link_removals records the link, the reason and the admin", JSON.stringify(rm1));
  check(n1.length === 1 && n1[0].kind === "shops_updates" && n1[0].title === "We took a link off your shop"
    && n1[0].message === "That page is someone else's. You can add a different one in Edit shop." && n1[0].link === "/shops/mine",
    "the owner is told (shops_updates notice, reason + Edit shop)", JSON.stringify(n1));
  check(a1.length === 1 && a1[0].action === "shop_links_removed" && a1[0].admin_id === ADMIN, "the admin audit row is written", JSON.stringify(a1));
  await as(ADMIN);
  const all = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'all', 'Links point off the app') AS n`);
  const again = await tryQ(`SELECT public.shops_admin_clear_links('${SHOP}', 'all', 'Links point off the app') AS n`);
  await su();
  const s2 = (await q(`SELECT instagram_url, facebook_url, tiktok_url FROM public.shops WHERE id = '${SHOP}'`))[0];
  const n2 = await q(`SELECT title FROM public.notices WHERE user_id = '${OWNER}' ORDER BY title`);
  check(all.rows?.[0]?.n === 2 && s2.facebook_url === null && s2.tiktok_url === null, "'all' takes the rest off", all.error ?? JSON.stringify(s2));
  check(again.rows?.[0]?.n === 0 && n2.length === 2 && n2.some((r) => r.title === "We took links off your shop"),
    "a second tap finds nothing and sends no second notice", `${again.error ?? again.rows?.[0]?.n} ${JSON.stringify(n2)}`);
  check((await q(`SELECT count(*)::int AS n FROM public.shop_link_removals`))[0].n === 3, "one removal row per link taken off (3)");

});
await sec(async () => {
  // 6. The free-text filter is unchanged, and the shop and FAQ refusals use the new wording.
  for (const [col, val, why] of [["name", "Sweet Bayou @sweetbayou", "a handle in the name"], ["about", "Find us on instagram", "a platform in the about"],
    ["about", "Order at sweetbayou.com", "a link in the about"], ["area_label", "Lafayette https://x.co/y", "a link in the area"]]) {
    const r = await tryQ(`UPDATE public.shops SET ${col} = $1 WHERE id = '${SHOP}'`, [val]);
    check(!!r.error, `shop_contact_leak_reason still refuses ${why}`, "saved");
    check((r.error ?? "").endsWith(NEW_SHOP_WORDS), `the shop refusal for ${why} uses the Social pages wording`, r.error);
  }
  const faqOne = await tryQ(`INSERT INTO public.shop_faqs (shop_id, position, question, answer) VALUES ('${SHOP}', 0, 'Where else?', 'Follow us on TikTok @sweetbayou')`);
  check((faqOne.error ?? "").includes(" in a question or answer. ") && faqOne.error.endsWith(NEW_FAQ_WORDS), "an FAQ handle is refused with the Social pages wording", faqOne.error ?? "saved");
  const faqJoined = await tryQ(`INSERT INTO public.shop_faqs (shop_id, position, question, answer) VALUES
    ('${SHOP}', 0, 'How to reach?', 'call 337 555'), ('${SHOP}', 1, 'Anything else?', '1234 anytime')`);
  check((faqJoined.error ?? "").includes(" across your questions and answers. ") && faqJoined.error.endsWith(NEW_FAQ_WORDS),
    "a phone split across FAQs is refused with the Social pages wording", faqJoined.error ?? "saved");
  const item = await tryQ(`UPDATE public.shop_items SET description = 'More at sweetbayou.com or @sweetbayou' WHERE id = '${ITEM}'`);
  check((item.error ?? "").endsWith("off your items; Louisiana Helpr does not allow contact details in Shops."), "items still refuse links, wording unchanged", item.error ?? "saved");
  const chat = await tryQ(`INSERT INTO public.shop_talk_messages (talk_id, sender_id, sender_side, body) VALUES ('${TALK}', '${OTHER}', 'buyer', 'text me 337-555-1234')`);
  check((chat.error ?? "").endsWith("Keep phone numbers, emails and payment out of the chat; Louisiana Helpr does not allow contact details in Shops."),
    "chat keeps its own filter and wording", chat.error ?? "sent");
  for (const s of ["@sweetbayou", "instagram.com/sweetbayou", "https://www.tiktok.com/@sweetbayou", "find us on ig", "linktr.ee/sweetbayou"]) {
    const r = await q("SELECT public.shop_contact_leak_reason($1) AS r", [s]);
    check(r[0].r !== null, `shop_contact_leak_reason still refuses ${JSON.stringify(s)}`, "null");
  }
  // Pinned, not changed here: chat runs contact_leak_reason (20261105185006), its own filter. It refuses a phone
  // (above) and today lets a bare handle and a link-hub link through. Link/hub refusal in chat is a separate follow-up.
  for (const body of ["ig @sweetbayou", "linktr.ee/x"]) {
    const r = await q("SELECT public.contact_leak_reason($1) AS r", [body]);
    check(r[0].r === null, `contact_leak_reason lets ${JSON.stringify(body)} through today (chat filter unchanged)`, r[0].r ?? "");
    const sent = await tryQ(`INSERT INTO public.shop_talk_messages (talk_id, sender_id, sender_side, body) VALUES ('${TALK}', '${OTHER}', 'buyer', $1)`, [body]);
    check(!sent.error, `chat allows ${JSON.stringify(body)} today (chat filter unchanged)`, sent.error ?? "");
  }
  const phoneReason = await q("SELECT public.contact_leak_reason($1) AS r", ["text me 337-555-1234"]);
  check(phoneReason[0].r !== null, "contact_leak_reason refuses a phone in chat", "null");
});
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
