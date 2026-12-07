#!/usr/bin/env node
/**
 * PGlite proof for 20261206180247_shops_items_q2_01.sql and 20261206185508_shops_item_held_notice.sql (fix queue
 * 12-03, packet Q2-01: SHO-042, SHO-110, SHO-111, SHO-112, SHO-113).
 *
 *   node src/test/pglite/shopsItemsQ201.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsItemsQ201.pglite.mjs  # RED: the newest CREATEs before it
 *
 * The OLD bodies come verbatim from their newest CREATE before this migration (cutFn), so NEW_MIGRATION=skip runs
 * what prod runs today. Real bodies loaded for the filters the FAQ checks call: shop_text_clean and
 * shop_contact_leak_reason (20261019072541), contact_leak_reason (20261030150556), shop_item_option_words
 * (20261106194243). Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature,
 * is_caller_banned, shops_assert_owner_eligible, shops_lock_own_item (the caller's own row, FOR UPDATE).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261206180247_shops_items_q2_01.sql"), "utf8");
// SHO-112 round 2: the held-item bell notice (shops_publish_item, shops_update_item), applied after it.
const MIGRATION_NOTICE = readFileSync(process.env.NOTICE_MIGRATION_PATH ?? url("20261206185508_shops_item_held_notice.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /\nAS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(`\n${tag[1]}`, bodyStart) + 1 + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [OWNER, OTHER, SHOP, MADE, RENTAL, RENTAL_OPTS, OPTS, HELD] = [11, 12, 13, 21, 22, 23, 24, 25].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT auth.uid() $$;
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text NOT NULL);
INSERT INTO public.shop_item_subtypes VALUES ('candles', 'made'), ('crafts', 'made'), ('party_rentals', 'rental'),
  ('baked_goods', 'home_food'), ('lawn_care', 'service');
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, owner_id uuid, shop_id uuid, kind text NOT NULL, subtype text,
  title text NOT NULL DEFAULT 'Thing', description text NOT NULL DEFAULT '', price_cents integer NOT NULL DEFAULT 1000,
  status text NOT NULL DEFAULT 'live', stock_count integer, lead_time_days integer NOT NULL DEFAULT 1,
  option_names text[] NOT NULL DEFAULT '{}', admin_approved_at timestamptz, submitted_at timestamptz,
  live_at timestamptz, updated_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_item_private (item_id uuid PRIMARY KEY, owner_id uuid, review_note text, ai_checked_at timestamptz,
  ai_flag_reason text, text_flag_reason text, updated_at timestamptz, admin_rejected_at timestamptz);
CREATE TABLE public.shop_item_attestations (item_id uuid, owner_id uuid, statements text[]);
-- shops_publish_item's reads (SHO-112 notice), cut to the columns it reads.
CREATE TABLE public.shops (id uuid PRIMARY KEY, name text, offers_selling boolean NOT NULL DEFAULT true, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_hours (shop_id uuid);
CREATE TABLE public.shop_item_photos (item_id uuid, position integer, storage_path text);
CREATE TABLE public.shop_item_files (item_id uuid, checked_at timestamptz);
CREATE TABLE public.shop_cottage_confirmations (owner_id uuid, limit_year integer);
CREATE FUNCTION public.shop_item_required_statements(p_kind text, p_subtype text) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY['made_by_me'] $$;
CREATE FUNCTION public.shop_cottage_year() RETURNS integer LANGUAGE sql AS $$ SELECT 2026 $$;
CREATE FUNCTION public.shop_cottage_cap_reached(p_uid uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.test_subjects (id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p_uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_subjects WHERE id = p_uid) $$;
CREATE TABLE public.notices (user_id uuid, type text, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message, p_link) $$;
CREATE TABLE public.admin_audit_log (action text, details jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, option_values text[],
  price_cents integer, stock_count integer, active boolean, position integer, updated_at timestamptz,
  UNIQUE (item_id, option_values));
CREATE TABLE public.shop_order_lines (variant_id uuid);
CREATE FUNCTION public.shops_lock_own_item(p_item_id uuid, p_uid uuid) RETURNS public.shop_items LANGUAGE sql AS
  $$ SELECT * FROM public.shop_items WHERE id = p_item_id AND owner_id = p_uid FOR UPDATE $$;
CREATE TABLE public.shop_faqs (shop_id uuid NOT NULL, position smallint NOT NULL, question text NOT NULL, answer text NOT NULL,
  UNIQUE (shop_id, position));
`;

const OLD = [
  cutFn("20261019072541_shops_faqs.sql", "shop_text_clean"),
  cutFn("20261030150556_contact_leak_call_me_spanish.sql", "contact_leak_reason"),
  cutFn("20261019072541_shops_faqs.sql", "shop_contact_leak_reason"),
  cutFn("20261106194243_shops_option_words_checked.sql", "shop_item_option_words"),
  cutFn("20261203192627_shops_social_pages.sql", "shop_faq_clean_and_check"),
  cutFn("20261203192627_shops_social_pages.sql", "shop_faqs_check_joined"),
  cutFn("20261203154500_shops_service_has_no_stock.sql", "shops_check_item_fields"),
  cutFn("20261203154500_shops_service_has_no_stock.sql", "shops_set_item_stock"),
  cutFn("20261105173912_shops_items_live_at_once.sql", "shops_update_item"),
  cutFn("20261106201659_shops_option_words_hold_like_edits.sql", "shops_set_item_variants"),
  cutFn("20261103044329_declutter_shops_rentals_reads_not_found_is_404.sql", "shops_my_item_review"),
  cutFn("20261108182917_shops_digital_downloads.sql", "shop_item_text_flag"),
  cutFn("20261108182917_shops_digital_downloads.sql", "shops_publish_item"),
].join("\n");

const TRIGGERS = `
CREATE TRIGGER trg_shop_faq_clean_and_check BEFORE INSERT OR UPDATE OF question, answer ON public.shop_faqs
  FOR EACH ROW EXECUTE FUNCTION public.shop_faq_clean_and_check();
CREATE TRIGGER trg_shop_faqs_check_joined_ins AFTER INSERT ON public.shop_faqs REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.shop_faqs_check_joined();
`;

let pass = 0;
let fail = 0;
const ok = (cond, msg, detail = "") => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}${detail ? `  (${detail})` : ""}`); }
};

const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(OLD);
await db.exec(TRIGGERS);
// Prod-shaped rows from before the migration: rentals that carry counts (one with option lists), a made item.
await db.exec(`
INSERT INTO public.shop_items (id, owner_id, shop_id, kind, subtype, stock_count, option_names) VALUES
  ('${MADE}', '${OWNER}', '${SHOP}', 'made', 'candles', 6, '{}'),
  ('${RENTAL}', '${OWNER}', '${SHOP}', 'rental', 'party_rentals', 2, '{}'),
  ('${RENTAL_OPTS}', '${OWNER}', '${SHOP}', 'rental', 'party_rentals', 3, '{Size}'),
  ('${OPTS}', '${OWNER}', '${SHOP}', 'made', 'candles', 5, '{Size}'),
  ('${HELD}', '${OWNER}', '${SHOP}', 'made', 'candles', NULL, '{}');
INSERT INTO public.shop_item_variants (item_id, option_values, price_cents, stock_count, active, position) VALUES
  ('${RENTAL_OPTS}', '{Big}', 1000, 3, true, 0), ('${OPTS}', '{Small}', 1000, 5, true, 0);
INSERT INTO public.shop_item_private (item_id, owner_id, text_flag_reason, ai_flag_reason) VALUES
  ('${HELD}', '${OWNER}', 'Mentions alcohol (not allowed in Shops).', 'Photo shows a bottle of wine'),
  ('${MADE}', '${OWNER}', NULL, NULL);
INSERT INTO public.admin_audit_log (action, details, created_at) VALUES
  ('shop_item_rejected', '{"owner_id": "${OWNER}"}', now() - interval '10 days');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION_NOTICE);
}

const as = async (uid, sql) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e }; } finally {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
};
const svc = async (sql) => (await db.query(sql)).rows;
const stockOf = async (item) => (await svc(`SELECT stock_count FROM public.shop_items WHERE id = '${item}'`))[0].stock_count;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ---------- SHO-042: FAQs
const faqs = async (pairs) => {
  await svc(`DELETE FROM public.shop_faqs WHERE shop_id = '${SHOP}'`);
  const values = pairs.map(([qq, a], i) => `('${SHOP}', ${i}, ${q(qq)}, ${q(a)})`).join(", ");
  try { await db.query(`INSERT INTO public.shop_faqs (shop_id, position, question, answer) VALUES ${values}`); return null; } catch (e) { return e; }
};
let e = await faqs([["Do you deliver?", "Yes, we deliver in Lafayette."], ["When are you open?", "Shop hours are 9 to 5."]]);
ok(!e, "SHO-042: 'Lafayette.' + 'Shop hours are 9 to 5.' is accepted", e?.message);
e = await faqs([["Can I pick up?", "Store pickup only."], ["Online ordering?", "Yes, through the app."]]);
ok(!e, "SHO-042: 'Store pickup only.' + 'Online ordering?' is accepted", e?.message);
e = await faqs([["How do I reach you?", "Call 337-555-"], ["Anything else?", "1234 any time."]]);
ok(e && /Phone number detected/.test(e.message), "SHO-042: a phone number split across two answers is still refused", e?.message);
e = await faqs([["Email?", "Write to sweetbayou@gmail"], ["Which mail?", ".com is the end of it."]]);
ok(e && /(Email address|Website link) detected/.test(e.message), "SHO-042: an email split across two answers is still refused", e?.message);
e = await faqs([["Email?", "Write to sweetbayou"], ["Which mail?", "@gmail.com"]]);
ok(e !== null, "SHO-042: 'name' + '@gmail.com' across two answers is still refused", e?.message);
e = await faqs([["Website?", "Yes"], ["Where?", "Visit sweetbayou.com today."]]);
ok(e && /Website link detected/.test(e.message), "SHO-042: a website in one box is still refused", e?.message);

// ---------- SHO-110: rentals have no stock count
ok((await stockOf(RENTAL)) === null, "SHO-110: the clean-up drops a rental's stock count");
const rv = (await svc(`SELECT stock_count FROM public.shop_item_variants WHERE item_id = '${RENTAL_OPTS}'`))[0].stock_count;
ok(rv === null, "SHO-110: the clean-up drops a rental combination's stock count");
ok((await stockOf(MADE)) === 6, "SHO-110: a made item keeps its stock count");
let r = await as(OWNER, `SELECT public.shops_check_item_fields('rental', 'party_rentals', 'Party tent', '', 5000, 2, 2)`);
ok(r.error && /rental_no_stock/.test(r.error.message), "SHO-110: a rental saved with a stock count is refused (rental_no_stock)", r.error?.message);
r = await as(OWNER, `SELECT public.shops_check_item_fields('rental', 'party_rentals', 'Party tent', '', 5000, 2, NULL)`);
ok(!r.error, "SHO-110: a rental with no stock count saves", r.error?.message);
r = await as(OWNER, `SELECT public.shops_set_item_stock('${RENTAL}', 2, 1)`);
ok(r.error && /rental_no_stock/.test(r.error.message), "SHO-110: Save stock on a rental with a count is refused", r.error?.message);
r = await as(OWNER, `SELECT public.shops_set_item_variants('${RENTAL_OPTS}', ARRAY['Size'], '[{"values":["Big"],"price_cents":1000,"stock_count":2,"active":true}]'::jsonb)`);
ok(r.error && /rental_no_stock/.test(r.error.message), "SHO-110: a rental combination with a count is refused", r.error?.message);

// ---------- SHO-111: a save never writes back a count an order moved
// The form opened at 6; an order took 2 (stock 4).
await svc(`UPDATE public.shop_items SET stock_count = 4 WHERE id = '${MADE}'`);
r = await as(OWNER, `SELECT public.shops_update_item('${MADE}', 'made', 'candles', 'Thing', 'typo fixed', 1000, 1, 6, 6)`);
ok(!r.error && (await stockOf(MADE)) === 4, "SHO-111: a typo fix with the count as loaded keeps the stored 4 (not 6)", r.error?.message ?? String(await stockOf(MADE)));
r = await as(OWNER, `SELECT public.shops_update_item('${MADE}', 'made', 'candles', 'Thing', 'typo fixed', 1000, 1, 9, 6)`);
ok(r.error && /stock_changed/.test(r.error.message), "SHO-111: changing the count after an order moved it is refused (stock_changed)", r.error?.message);
ok(r.error && /An order changed your stock since you opened this/.test(r.error.hint ?? ""), "SHO-111: the refusal says why in plain words", r.error?.hint);
r = await as(OWNER, `SELECT public.shops_update_item('${MADE}', 'made', 'candles', 'Thing', 'typo fixed', 1000, 1, 9, 4)`);
ok(!r.error && (await stockOf(MADE)) === 9, "SHO-111: with the current count loaded, a new count saves", r.error?.message);
// The stock form opened at 9; an order took 2 (stock 7).
await svc(`UPDATE public.shop_items SET stock_count = 7 WHERE id = '${MADE}'`);
r = await as(OWNER, `SELECT public.shops_set_item_stock('${MADE}', 9, 2, 9)`);
ok(!r.error && (await stockOf(MADE)) === 7, "SHO-111: Save stock and ready time with the count as loaded keeps the stored 7", r.error?.message ?? String(await stockOf(MADE)));
r = await as(OWNER, `SELECT public.shops_set_item_stock('${MADE}', 3, 1, 9)`);
ok(r.error && /stock_changed/.test(r.error.message), "SHO-111: Save stock with a changed count after an order is refused", r.error?.message);
await svc(`UPDATE public.shop_item_variants SET stock_count = 3 WHERE item_id = '${OPTS}'`);
r = await as(OWNER, `SELECT public.shops_set_item_variants('${OPTS}', ARRAY['Size'], '[{"values":["Small"],"price_cents":1200,"stock_count":5,"expected_stock":5,"active":true}]'::jsonb)`);
const ov = (await svc(`SELECT stock_count, price_cents FROM public.shop_item_variants WHERE item_id = '${OPTS}'`))[0];
ok(!r.error && ov.stock_count === 3 && ov.price_cents === 1200, "SHO-111: an options save keeps a combination's count an order moved", r.error?.message ?? JSON.stringify(ov));
r = await as(OWNER, `SELECT public.shops_set_item_variants('${OPTS}', ARRAY['Size'], '[{"values":["Small"],"price_cents":1200,"stock_count":8,"expected_stock":5,"active":true}]'::jsonb)`);
ok(r.error && /stock_changed/.test(r.error.message), "SHO-111: an options save changing a moved count is refused", r.error?.message);

// ---------- SHO-112: the owner sees why the item waits
r = await as(OWNER, `SELECT * FROM public.shops_my_item_review('${HELD}')`);
const row = r.rows?.[0] ?? {};
ok(row.text_flag_reason === "Mentions alcohol (not allowed in Shops).", "SHO-112: the review names the word check's reason", r.error?.message ?? JSON.stringify(row));
ok(row.photo_flagged === true, "SHO-112: the review says a photo is waiting (yes/no only)", JSON.stringify(row));
ok(!("ai_flag_reason" in row), "SHO-112: the photo check's own words stay with our team", JSON.stringify(row));
ok(row.hold_until instanceof Date && row.hold_until > new Date(), "SHO-112: hold_until is 30 days after the last rejection", JSON.stringify(row));
r = await as(OTHER, `SELECT * FROM public.shops_my_item_review('${HELD}')`);
ok(r.error && /item_not_found/.test(r.error.message), "SHO-112: another member is refused", r.error?.message);

// ---------- SHO-113: the word check
const flag = async (kind, title, desc = "") => (await svc(`SELECT public.shop_item_text_flag(${q(kind)}, ${q(title)}, ${q(desc)}) AS f`))[0].f;
for (const [kind, title, desc] of [
  ["made", "Bourbon Street print", "Hand-drawn art of the French Quarter."],
  ["made", "Hand-painted wine glasses", "Set of 4."],
  ["made", "Soy candle", "I used soy wax and cotton wicks."],
  ["made", "Vintage-style sign", "Painted on cypress."],
  ["made", "Centerpiece", "It can be used as a centerpiece."],
  ["home_food", "Crab apple jelly", "Made in small batches."],
  ["home_food", "Turkey-shaped sugar cookies", "A dozen for Thanksgiving."],
  ["home_food", "Swedish Fish candy jar", "Filled to the top."],
  ["home_food", "Plant-based cookies", "No eggs or butter."],
  ["made", "Wreath", "Hot glue gun finish, sealed."],
  ["home_food", "Pralines", "Kids love these pralines."],
  ["made", "Baby shower banner", "Pink and gold."],
  ["made", "Bourbon-scented candle", "Smells like a fall evening."],
  ["made", "Soy candle", "I used soy wax."],
  ["made", "Wood sign", "Can be used as a door hanger."],
  ["made", "Candle tin", "This tin is used to hold the wax."],
]) {
  const f = await flag(kind, title, desc);
  ok(f === null, `SHO-113: "${title}" (${kind}) is not held`, String(f));
}
for (const [kind, title, desc, want] of [
  ["home_food", "Rum cake", "Soaked overnight.", /alcohol/],
  ["home_food", "Boudin", "Pork and rice.", /meat or fish/],
  ["made", "Used dresser", "Solid oak.", /Sounds used/],
  ["made", "Hand-painted wine bottle", "Filled with homemade wine.", /alcohol/],
  ["made", "Gently used tote", "Like new.", /Sounds used/],
  ["made", "Tote bag", "Only used once.", /Sounds used/],
  ["made", "Tote bag", "Used once.", /Sounds used/],
  ["made", "Dresser", "This dresser is used but in great shape.", /Sounds used/],
  ["made", "Dresser", "It was used for 2 years, no scratches.", /Sounds used/],
  ["made", "Lamp", "I've used it a few times.", /Sounds used/],
  ["made", "Lamp", "Has been used, works fine.", /Sounds used/],
]) {
  const f = await flag(kind, title, desc);
  ok(f !== null && want.test(f), `SHO-113: "${title}" (${kind}) is still held`, String(f));
}

// ---------- SHO-112 round 2: a held publish or a held live edit sends the owner a bell notice saying why
const [OWNER2, TESTER, SHOP2, SHOP_SEED] = [41, 42, 43, 44].map(id);
const [P_WORD, P_CLEAN, P_PHOTO, P_SEED, P_SEEDSHOP, P_TESTER, P_LIVE] = [51, 52, 53, 54, 55, 56, 57].map(id);
await db.exec(`
INSERT INTO public.shops (id, name, is_seed) VALUES ('${SHOP2}', 'Bayou Candles', false), ('${SHOP_SEED}', 'Seed shop', true);
INSERT INTO public.shop_hours VALUES ('${SHOP2}'), ('${SHOP_SEED}');
INSERT INTO public.test_subjects VALUES ('${TESTER}');
INSERT INTO public.shop_items (id, owner_id, shop_id, kind, subtype, title, description, status, is_seed) VALUES
  ('${P_WORD}', '${OWNER2}', '${SHOP2}', 'made', 'candles', 'Bourbon candle', 'Smells like bourbon.', 'draft', false),
  ('${P_CLEAN}', '${OWNER2}', '${SHOP2}', 'made', 'candles', 'Soy candle', 'Hand poured.', 'draft', false),
  ('${P_PHOTO}', '${OWNER2}', '${SHOP2}', 'made', 'candles', 'Pine candle', 'Hand poured.', 'draft', false),
  ('${P_SEED}', '${OWNER2}', '${SHOP2}', 'made', 'candles', 'Bourbon candle', 'Smells like bourbon.', 'draft', true),
  ('${P_SEEDSHOP}', '${OWNER2}', '${SHOP_SEED}', 'made', 'candles', 'Bourbon candle', 'Smells like bourbon.', 'draft', false),
  ('${P_TESTER}', '${TESTER}', '${SHOP2}', 'made', 'candles', 'Bourbon candle', 'Smells like bourbon.', 'draft', false),
  ('${P_LIVE}', '${OWNER2}', '${SHOP2}', 'made', 'candles', 'Cedar candle', 'Hand poured.', 'live', false);
INSERT INTO public.shop_item_private (item_id, owner_id, ai_checked_at, ai_flag_reason)
  SELECT id, owner_id, CASE WHEN id = '${P_PHOTO}' THEN now() END, CASE WHEN id = '${P_PHOTO}' THEN 'Photo shows a pistol' END
    FROM public.shop_items WHERE id IN ('${P_WORD}', '${P_CLEAN}', '${P_PHOTO}', '${P_SEED}', '${P_SEEDSHOP}', '${P_TESTER}', '${P_LIVE}');
INSERT INTO public.shop_item_photos (item_id, position, storage_path)
  SELECT i.id, n, 'p' || n FROM public.shop_items i, generate_series(1, 3) n WHERE i.shop_id IN ('${SHOP2}', '${SHOP_SEED}');
INSERT INTO public.shop_item_attestations (item_id, owner_id, statements)
  SELECT id, owner_id, ARRAY['made_by_me'] FROM public.shop_items WHERE shop_id IN ('${SHOP2}', '${SHOP_SEED}');
`);
const noticesFor = async (uid) => svc(`SELECT * FROM public.notices WHERE user_id = '${uid}' ORDER BY message`);
const publish = async (uid, item) => as(uid, `SELECT public.shops_publish_item('${item}') AS s`);

r = await publish(OWNER2, P_WORD);
ok(r.rows?.[0]?.s === "pending_review", "SHO-112: a flagged publish answers pending_review", r.error?.message ?? JSON.stringify(r.rows));
let n = await noticesFor(OWNER2);
ok(n.length === 1 && n[0].title === "Your item is waiting for a check" && n[0].link === "/shops/mine" && n[0].type === "warning",
  "SHO-112: a held publish sends its owner one bell notice", JSON.stringify(n));
ok(n[0]?.message === '"Bourbon candle" is waiting for a check. Mentions alcohol (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.',
  "SHO-112: the notice names the word check's own sentence", n[0]?.message);
r = await publish(OWNER2, P_CLEAN);
ok(r.rows?.[0]?.s === "live" && (await noticesFor(OWNER2)).length === 1, "SHO-112: a clean publish goes live with no notice", r.error?.message ?? JSON.stringify(r.rows));
r = await publish(OWNER2, P_PHOTO);
n = (await noticesFor(OWNER2)).filter((x) => x.message.startsWith('"Pine candle"'));
ok(r.rows?.[0]?.s === "pending_review" && n.length === 1 && /Our photo check wants a person to look at a photo\./.test(n[0].message),
  "SHO-112: a photo-held publish says a photo waits", r.error?.message ?? JSON.stringify(n));
ok(n.length === 1 && !/pistol/.test(n[0].message), "SHO-112: the photo check's own words stay with our team", n[0]?.message);
for (const [uid, item, label] of [[OWNER2, P_SEED, "a seed item"], [OWNER2, P_SEEDSHOP, "an item of a seed shop"], [TESTER, P_TESTER, "a test subject's item"]]) {
  const before = (await svc(`SELECT count(*)::int AS c FROM public.notices`))[0].c;
  r = await publish(uid, item);
  const after = (await svc(`SELECT count(*)::int AS c FROM public.notices`))[0].c;
  ok(r.rows?.[0]?.s === "pending_review" && after === before, `SHO-112: ${label} is held but gets no notice (test data)`, r.error?.message ?? `${before} -> ${after}`);
}
r = await as(OWNER2, `SELECT public.shops_update_item('${P_LIVE}', 'made', 'candles', 'Cedar candle', 'Smells like whiskey.', 1000, 1, NULL) AS s`);
n = (await noticesFor(OWNER2)).filter((x) => x.message.startsWith('"Cedar candle"'));
ok(r.rows?.[0]?.s === "pending_review" && n.length === 1 && /Mentions alcohol/.test(n[0].message),
  "SHO-112: a held live edit sends its owner a notice with the reason", r.error?.message ?? JSON.stringify(n));
r = await as(OWNER2, `SELECT public.shops_update_item('${P_CLEAN}', 'made', 'candles', 'Soy candle', 'Hand poured, cotton wick.', 1000, 1, NULL) AS s`);
n = (await noticesFor(OWNER2)).filter((x) => x.message.startsWith('"Soy candle"'));
ok(r.rows?.[0]?.s === "live" && n.length === 0, "SHO-112: a clean live edit stays live with no notice", r.error?.message ?? JSON.stringify(n));
const grants = await svc(`SELECT to_regprocedure('public.shops_notify_item_held(uuid)') IS NOT NULL AS made,
  CASE WHEN to_regprocedure('public.shops_notify_item_held(uuid)') IS NOT NULL THEN
    has_function_privilege('authenticated', 'public.shops_notify_item_held(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.shops_notify_item_held(uuid)', 'EXECUTE') END AS open`);
ok(grants[0]?.made === true && grants[0]?.open === false, "SHO-112: members and anon cannot call the notice helper", JSON.stringify(grants));

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
