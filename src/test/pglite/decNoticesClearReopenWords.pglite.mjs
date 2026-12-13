#!/usr/bin/env node
/**
 * PGlite proof for 20261213071506_dec_notices_clear_reopen_words_nudge_title.sql (Declutter deep audit 12-03:
 * DEC-108, DEC-460, DEC-482).
 *
 *   node src/test/pglite/decNoticesClearReopenWords.pglite.mjs                  # GREEN (statements applied 3x)
 *   MUTANT=<name> node src/test/pglite/decNoticesClearReopenWords.pglite.mjs    # each mutant must FAIL
 *     reopenWords   the buyer's-turn wording planted out (DEC-108)
 *     reopenOut     the out-buyer close planted out (DEC-108)
 *     reopenRestore the caller's order is not put back (DEC-482 side of the reopen)
 *     swapTrigger   the trade-offer retire trigger never fires (DEC-460)
 *     questionRef   "New question" carries no ref (DEC-460)
 *     talkRead      reading a chat leaves its notices unread (DEC-460)
 *
 * The real statements are cut from the migration: declutter_reopen_voided_offers, declutter_offer_swap's notice call
 * is not run (its world is large) but declutter_question_notice, declutter_mark_talk_read and the four retire triggers
 * are. declutter_notice_ref / declutter_notice_about / declutter_retire_ref_notices are prod's definitions
 * (pg_get_functiondef, read 12-13). declutter_notify is a stub with the strict writer's two settings: it stamps
 * declutter_ref from declutter.notice_ref (then clears it) and appends &order=<id> when declutter.notice_order is set
 * (declutter_notice_order_link). pglite is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql", import.meta.url));
let src = readFileSync(MIG, "utf8");
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  reopenWords: ["CASE WHEN r.awaiting = 'buyer'\n        THEN format('\"%s\" is back on sale, so the seller''s price", "CASE WHEN false\n        THEN format('\"%s\" is back on sale, so the seller''s price"],
  reopenOut: ["       AND public.declutter_member_out(o.buyer_id)\n", "       AND false\n"],
  reopenRestore: ["PERFORM public.declutter_notice_about(NULLIF(v_order, '')::uuid);", "PERFORM public.declutter_notice_about(NULL);"],
  questionRef: ["      PERFORM public.declutter_notice_ref(NEW.id);\n", "\n"],
  talkRead: ["   WHERE n.user_id = v_uid\n     AND n.read = false\n", "   WHERE false\n     AND n.read = false\n"],
  swapTrigger: ["AFTER UPDATE OF status ON public.declutter_swap_offers\n  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)", "AFTER UPDATE OF status ON public.declutter_swap_offers\n  FOR EACH ROW WHEN (false)"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !src.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  src = src.replace(m[0], m[1]);
}
const fn = (name) => {
  const at = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in the migration`);
  const tag = src.slice(at).match(/AS (\$[a-z]*\$)/)[1];
  const open = src.indexOf(tag, at);
  const close = src.indexOf(tag, open + tag.length);
  return src.slice(at, close + tag.length) + ";";
};
const triggers = src.slice(src.indexOf("-- DEC-460: the subjects"), src.indexOf("CREATE OR REPLACE FUNCTION public.declutter_ask_refund("));

let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $f$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $f$;
  CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, type text, title text, message text, link text,
    read boolean NOT NULL DEFAULT false, declutter_ref uuid, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, seller_id uuid, awaiting text,
    status text, closed_at timestamptz, updated_at timestamptz, respond_by timestamptz, voided_by_line uuid);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  CREATE TABLE public.out_members (user_id uuid);
  CREATE FUNCTION public.declutter_member_out(p_user uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.out_members WHERE user_id = p_user) $f$;
  CREATE TABLE public.declutter_swap_offers (id uuid PRIMARY KEY, status text, closed_at timestamptz);
  CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY, status text);
  CREATE TABLE public.declutter_free_requests (id uuid PRIMARY KEY, status text);
  CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY, item_id uuid, asker_id uuid, question text, answer text,
    answered_at timestamptz, removed_at timestamptz);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
  CREATE TABLE public.declutter_order_talks (order_id uuid, buyer_read_at timestamptz, seller_read_at timestamptz);
  CREATE TABLE public.declutter_handover_talks (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, buyer_read_at timestamptz, seller_read_at timestamptz);
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  -- prod's definitions (pg_get_functiondef, 12-13)
  CREATE FUNCTION public.declutter_notice_ref(p_ref uuid) RETURNS void LANGUAGE sql AS $f$ SELECT set_config('declutter.notice_ref', COALESCE(p_ref::text, ''), true); $f$;
  CREATE FUNCTION public.declutter_notice_about(p_order_id uuid) RETURNS void LANGUAGE sql AS $f$ SELECT set_config('declutter.notice_order', COALESCE(p_order_id::text, ''), true); $f$;
  CREATE FUNCTION public.declutter_retire_ref_notices() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF TG_OP = 'DELETE' THEN DELETE FROM public.notifications WHERE declutter_ref = OLD.id; RETURN OLD; END IF;
    UPDATE public.notifications SET read = true WHERE declutter_ref = NEW.id AND read = false AND created_at < now();
    RETURN NEW;
  END $f$;
  -- stub of the strict writer's two settings
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE plpgsql AS $f$
  BEGIN
    INSERT INTO public.notifications (user_id, type, title, message, link, declutter_ref, created_at)
    VALUES (p_user, p_type, p_title, p_message,
      p_link || COALESCE('&order=' || NULLIF(current_setting('declutter.notice_order', true), ''), ''),
      NULLIF(current_setting('declutter.notice_ref', true), '')::uuid, clock_timestamp());
    PERFORM set_config('declutter.notice_ref', '', true);
  END $f$;
`);
const stmts = [fn("declutter_reopen_voided_offers"), fn("declutter_question_notice"), fn("declutter_mark_talk_read"), triggers,
  "CREATE TRIGGER trg_declutter_questions_notice AFTER INSERT OR UPDATE OF answered_at ON public.declutter_questions FOR EACH ROW EXECUTE FUNCTION public.declutter_question_notice();"];
for (let i = 0; i < 3; i++) for (const s of stmts.slice(0, 4)) await db.exec(s);
await db.exec(stmts[4]);

const U = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const [SELLER, BUYER, BUYER2, ITEM, ITEM2, LINE, OTHER_ORDER] = [U(1), U(2), U(3), U(11), U(12), U(21), U(31)];
const tick = () => new Promise((r) => setTimeout(r, 15)); // created_at < now(): the answer comes in a later transaction
const rows = async (sql, p) => (await db.query(sql, p)).rows;
await db.exec(`INSERT INTO public.declutter_items VALUES ('${ITEM}', '${SELLER}', 'Oak chair', 'live'), ('${ITEM2}', '${SELLER}', 'Lamp', 'live')`);

// ── DEC-108: a reopened offer is worded by whose turn it is; an out buyer is closed and told ──
await db.exec(`INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, awaiting, status, voided_by_line) VALUES
  ('${U(41)}', '${ITEM}', '${BUYER}', '${SELLER}', 'buyer', 'voided', '${LINE}'),
  ('${U(42)}', '${ITEM2}', '${BUYER2}', '${SELLER}', 'seller', 'voided', '${LINE}')`);
await db.exec(`BEGIN; SELECT public.declutter_notice_about('${OTHER_ORDER}'); SELECT public.declutter_reopen_voided_offers('${LINE}');
  CREATE TEMP TABLE after_reopen AS SELECT current_setting('declutter.notice_order', true) AS o; COMMIT;`);
const n41 = await rows(`SELECT user_id, title, message, link, declutter_ref FROM public.notifications WHERE declutter_ref = '${U(41)}' ORDER BY id`);
const buyerMsg = n41.find((n) => n.user_id === BUYER)?.message ?? "";
const sellerMsg = n41.find((n) => n.user_id === SELLER)?.message ?? "";
check(buyerMsg.includes("the seller's price is open again. You have 48 hours"), "buyer's turn: the buyer is told they have 48 hours", buyerMsg);
check(sellerMsg.includes("The buyer has 48 hours to answer your price"), "buyer's turn: the seller is told the buyer has 48 hours", sellerMsg);
const n42 = await rows(`SELECT user_id, message FROM public.notifications WHERE declutter_ref = '${U(42)}' ORDER BY id`);
check((n42.find((n) => n.user_id === SELLER)?.message ?? "").includes("You have 48 hours to answer it"), "seller's turn: the seller still has 48 hours", n42);
check(n41.length === 2 && n42.length === 2, "every reopen notice carries its offer (it clears when the offer moves on)", [n41.length, n42.length]);
check(n41.every((n) => !n.link.includes("&order=")), "the reopen notices never take the caller's order", n41.map((n) => n.link));
check((await rows("SELECT o FROM after_reopen"))[0].o === OTHER_ORDER, "the caller's own order is put back for its next notice", await rows("SELECT o FROM after_reopen"));

await db.exec(`INSERT INTO public.out_members VALUES ('${BUYER}');
  INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, awaiting, status, voided_by_line) VALUES
  ('${U(43)}', '${ITEM}', '${BUYER}', '${SELLER}', 'seller', 'voided', '${U(22)}')`);
const reopened = (await rows(`SELECT public.declutter_reopen_voided_offers('${U(22)}') AS n`))[0].n;
const o43 = (await rows(`SELECT status, voided_by_line FROM public.declutter_offers WHERE id = '${U(43)}'`))[0];
check(reopened === 0 && o43.status === "expired" && o43.voided_by_line === null, "an out buyer's offer is not reopened: it closes as expired", [reopened, o43]);
const n43 = await rows(`SELECT user_id, title FROM public.notifications WHERE declutter_ref = '${U(43)}'`);
check(n43.length === 1 && n43[0].user_id === BUYER && n43[0].title === "Your offer closed", "the out buyer is told, the seller is not asked to answer", n43);

// ── DEC-460: answered subjects clear their notices ──
await db.exec(`INSERT INTO public.declutter_swap_offers VALUES ('${U(51)}', 'open', NULL);
  SELECT public.declutter_notice_ref('${U(51)}'); SELECT public.declutter_notify('${SELLER}', 'declutter_offers', 'New trade offer', 'm', '/declutter?tab=selling');`);
await tick();
await db.exec(`UPDATE public.declutter_swap_offers SET status = 'declined', closed_at = now() WHERE id = '${U(51)}'`);
const swapRead = (await rows(`SELECT read FROM public.notifications WHERE title = 'New trade offer'`))[0].read;
check(swapRead === true, "a trade offer answered: its notice turns read", swapRead);

for (const [table, id] of [["declutter_bundle_requests", U(52)], ["declutter_free_requests", U(53)]]) {
  await db.exec(`INSERT INTO public.${table} VALUES ('${id}', 'open');
    SELECT public.declutter_notice_ref('${id}'); SELECT public.declutter_notify('${SELLER}', 'x', 'Ask ${table}', 'm', '/declutter?tab=selling');`);
  await tick();
  await db.exec(`UPDATE public.${table} SET status = 'declined' WHERE id = '${id}'`);
  check((await rows(`SELECT read FROM public.notifications WHERE title = 'Ask ${table}'`))[0].read === true, `${table} answered: its notice turns read`, "unread");
}

await db.exec(`INSERT INTO public.declutter_questions (id, item_id, asker_id, question) VALUES ('${U(54)}', '${ITEM}', '${BUYER2}', 'Is it sturdy?')`);
const q = (await rows(`SELECT read, declutter_ref FROM public.notifications WHERE title = 'New question'`))[0];
check(q?.declutter_ref === U(54), "'New question' carries the question", q);
await tick();
await db.exec(`UPDATE public.declutter_questions SET answer = 'Yes', answered_at = now() WHERE id = '${U(54)}'`);
check((await rows(`SELECT read FROM public.notifications WHERE title = 'New question'`))[0].read === true, "a question answered: 'New question' turns read");
check((await rows(`SELECT read FROM public.notifications WHERE title = 'The seller answered'`))[0]?.read === false, "the asker's 'The seller answered' stays unread");

const ORDER = U(61);
const HANDOVER = U(62);
await db.exec(`INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER2}', '${SELLER}');
  INSERT INTO public.declutter_order_talks VALUES ('${ORDER}', NULL, NULL);
  INSERT INTO public.declutter_handover_talks VALUES ('${HANDOVER}', '${BUYER2}', '${SELLER}', NULL, NULL);
  INSERT INTO public.notifications (user_id, title, link) VALUES
    ('${SELLER}', 'New message about your order', '/declutter?tab=selling&order_talk=${ORDER}'),
    ('${SELLER}', 'Unread message', '/declutter?tab=selling&order_talk=${ORDER}'),
    ('${BUYER2}', 'New message about your order', '/declutter?tab=buying&order_talk=${ORDER}'),
    ('${SELLER}', 'Unread message', '/declutter?tab=selling&talk=${HANDOVER}'),
    ('${SELLER}', 'Unread message', '/declutter?tab=selling&order_talk=${U(63)}');`);
await tick();
await db.exec(`SELECT set_config('test.uid', '${SELLER}', false); SELECT public.declutter_mark_talk_read('order', '${ORDER}');`);
const talk = await rows(`SELECT user_id, link, read FROM public.notifications WHERE title IN ('New message about your order', 'Unread message') ORDER BY id`);
check(talk[0].read && talk[1].read, "the seller reads the order chat: their chat notices about it turn read", talk);
check(!talk[2].read, "the buyer's own notice about that chat stays unread", talk[2]);
check(!talk[3].read && !talk[4].read, "a handover chat and another order's chat stay unread", talk.slice(3));
await db.exec(`SELECT public.declutter_mark_talk_read('handover', '${HANDOVER}');`);
check((await rows(`SELECT read FROM public.notifications WHERE link LIKE '%talk=${HANDOVER}'`))[0].read === true, "reading the handover chat clears its notice");

if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("ALL PASS");
