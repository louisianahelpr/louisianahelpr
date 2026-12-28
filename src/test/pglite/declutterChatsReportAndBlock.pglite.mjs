#!/usr/bin/env node
/**
 * PGlite proof for *_declutter_chats_report_and_block.sql (MNO-16, messages audit 12-27): in each of the three Declutter
 * chats a side can report the other's message and block who wrote it; nobody else can do either, and never on their own.
 *
 *   node src/test/pglite/declutterChatsReportAndBlock.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterChatsReportAndBlock.pglite.mjs # RED: neither exists
 *   MUTANT=<name> node src/test/pglite/declutterChatsReportAndBlock.pglite.mjs      # each must FAIL
 *
 * Real: the migration, admin_activity_on_report (newest text). Stubbed: block_user_and_settle (records the block; its
 * own proof is elsewhere), has_role, the two notice helpers. Tables hold only the columns these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_declutter_chats_report_and_block.sql"));
if (!FILE) throw new Error("migration *_declutter_chats_report_and_block.sql not found");
let FIX = readMigration(FILE);
const MUTANTS = {
  strangerReports: ["OR NEW.reporter_id = ANY (m.sides) IS NOT TRUE THEN", "THEN"],
  ownReport: ["  IF m.writer IS NOT DISTINCT FROM NEW.reporter_id THEN", "  IF false THEN"],
  strangerBlocks: ["OR v_uid = ANY (m.sides) IS NOT TRUE OR", "OR"],
  sharedJob: ["  IF jsonb_array_length(COALESCE(v_result -> 'settled', '[]'::jsonb)) > 0 THEN", "  IF false THEN"],
  viewSilent: ["AND public.are_users_blocked(v_uid, other.id)", "AND false"],
  anyAdmin: ["  IF NOT COALESCE(public.has_role(", "  IF false AND NOT COALESCE(public.has_role("],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
const { check, failures } = checker();

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const [BUYER, SELLER, HELPR, STRANGER, ADMIN] = [1, 2, 3, 4, 5].map(id);
const [ORDER, TALK, HTALK, TASK] = [11, 12, 13, 14].map(id);
const MSG = { orderSeller: id(21), orderBuyer: id(22), pickupBuyer: id(23), deliveryHelpr: id(24) };

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${ADMIN}' $$;
CREATE TABLE public.declutter_orders (id uuid, buyer_id uuid, seller_id uuid);
CREATE TABLE public.declutter_order_talks (id uuid, order_id uuid);
CREATE TABLE public.declutter_order_talk_messages (id uuid, talk_id uuid, sender_id uuid, sender_side text, body text, photo_path text);
CREATE TABLE public.declutter_handover_talks (id uuid, buyer_id uuid, seller_id uuid);
CREATE TABLE public.declutter_handover_talk_messages (id uuid, talk_id uuid, sender_id uuid, body text);
CREATE TABLE public.helpr_tasks (id uuid, customer_id uuid, pickup_contact_id uuid, helpr_id uuid, status text DEFAULT 'accepted', source_kind text DEFAULT 'declutter_delivery', accepted_at timestamptz DEFAULT now() - interval '1 day');
CREATE TABLE public.helpr_task_talk_messages (id uuid, task_id uuid, sender_id uuid, sender_side text, body text, created_at timestamptz DEFAULT now());
CREATE TABLE public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, reported_type text, reported_id uuid, reason text, reported_content text,
  CONSTRAINT reports_reported_type_check CHECK (reported_type IN ('job', 'shop_talk_message')));
CREATE TABLE public.blocks (blocker uuid, blocked uuid);
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (blocker, blocked) IN ((a, b), (b, a))) $$;
CREATE FUNCTION public.helpr_task_source_require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.shared_jobs (a uuid, b uuid);
CREATE FUNCTION public.block_user_and_settle(p_target uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.blocks VALUES (auth.uid(), p_target);
  RETURN jsonb_build_object('settled', CASE WHEN EXISTS (SELECT 1 FROM public.shared_jobs WHERE a = auth.uid() AND b = p_target) THEN '[1]'::jsonb ELSE '[]'::jsonb END);
END $$;
CREATE TABLE public.told (words text);
CREATE FUNCTION public.admin_activity_name(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Someone'::text $$;
CREATE FUNCTION public.admin_activity_notice(a uuid, b uuid, c text, d text, e text, f text, g text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.told VALUES (e) $$;
${newestFunctionSql("admin_activity_on_report", FILE).sql}
${newestFunctionSql("helpr_task_talk_view", FILE).sql}
CREATE TRIGGER trg_admin_activity_report AFTER INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_report();
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}');
INSERT INTO public.declutter_order_talks VALUES ('${TALK}', '${ORDER}');
INSERT INTO public.declutter_order_talk_messages VALUES ('${MSG.orderSeller}', '${TALK}', '${SELLER}', 'seller', 'pay me in cash', 'u/p.jpg'), ('${MSG.orderBuyer}', '${TALK}', '${BUYER}', 'buyer', 'no', NULL);
INSERT INTO public.declutter_handover_talks VALUES ('${HTALK}', '${BUYER}', '${SELLER}');
INSERT INTO public.declutter_handover_talk_messages VALUES ('${MSG.pickupBuyer}', '${HTALK}', '${BUYER}', 'rude words');
INSERT INTO public.helpr_tasks VALUES ('${TASK}', '${BUYER}', '${SELLER}', '${HELPR}');
INSERT INTO public.helpr_task_talk_messages VALUES ('${MSG.deliveryHelpr}', '${TASK}', '${HELPR}', 'helpr', 'tip me first');
`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const as = async (uid, sql, args) => {
  await db.exec(`SET request.uid = '${uid ?? ""}'`);
  try { return { rows: await q(sql, args) }; } catch (e) { return { error: e.message }; } finally { await db.exec("RESET request.uid"); }
};
const file = (uid, msg) => as(uid, `INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason) VALUES ($1, 'declutter_talk_message', $2, 'Harassment or abuse') RETURNING reported_content`, [uid, msg]);
const block = (uid, msg) => as(uid, `SELECT public.declutter_block_talk_writer($1) AS r`, [msg]);
const blocks = async () => (await q(`SELECT blocker, blocked FROM public.blocks`)).map((b) => `${b.blocker}>${b.blocked}`);

for (const [name, who, msg, words] of [
  ["order", BUYER, MSG.orderSeller, "Declutter order chat\nFrom the seller: pay me in cash\n(with a photo)"],
  ["pickup", SELLER, MSG.pickupBuyer, "Declutter pickup chat\nFrom the buyer: rude words"],
  ["delivery", SELLER, MSG.deliveryHelpr, "Declutter delivery chat\nFrom the helpr: tip me first"],
]) {
  const r = await file(who, msg);
  check(`${name} chat: the other side's message is reported, with a copy that names no one`, r.rows?.[0]?.reported_content === words, JSON.stringify(r));
}
const told = (await q(`SELECT words FROM public.told`)).map((t) => t.words);
check("the admin's notice calls it a message", told.length === 3 && told.every((w) => w.includes("reported a message")), JSON.stringify(told));
for (const [name, who, msg, why] of [
  ["your own message can't be reported", SELLER, MSG.orderSeller, /report_own_content/],
  ["a stranger's report reads as not found", STRANGER, MSG.orderSeller, /report_target_not_found/],
  ["the delivery's Helpr can't report the buyer and seller's own chat", HELPR, MSG.orderSeller, /report_target_not_found/],
  ["a message that does not exist reads as not found", BUYER, id(99), /report_target_not_found/],
]) {
  const r = await file(who, msg);
  check(name, why.test(r.error ?? ""), JSON.stringify(r));
}

const shut = async (uid) => (await as(uid, `SELECT public.helpr_task_talk_view($1) AS v`, [TASK])).rows?.[0]?.v?.blocked;
check("the delivery chat is open to all three before any block", (await shut(BUYER)) === false && (await shut(SELLER)) === false && (await shut(HELPR)) === false, String(await shut(HELPR)));
check("the buyer blocks who wrote to them", (await block(BUYER, MSG.orderSeller)).rows?.[0]?.r === "blocked" && (await blocks()).join() === `${BUYER}>${SELLER}`, JSON.stringify(await blocks()));
check("the seller blocks the delivery's Helpr", (await block(SELLER, MSG.deliveryHelpr)).rows?.[0]?.r === "blocked" && (await blocks()).includes(`${SELLER}>${HELPR}`), JSON.stringify(await blocks()));
check("a block shuts both of them out of the delivery chat", (await shut(SELLER)) === true && (await shut(HELPR)) === true, String(await shut(HELPR)));
const before = (await blocks()).length;
for (const [name, who, msg, why] of [
  ["a stranger blocks nobody through a message id", STRANGER, MSG.orderSeller, /talk_not_found/],
  ["nobody blocks themself", SELLER, MSG.orderSeller, /talk_not_found/],
  ["signed out: refused", null, MSG.orderSeller, /not_authenticated/],
]) {
  const r = await block(who, msg);
  check(name, why.test(r.error ?? ""), JSON.stringify(r));
}
await q(`INSERT INTO public.shared_jobs VALUES ($1, $2)`, [SELLER, BUYER]);
const shared = await block(SELLER, MSG.orderBuyer);
check("two people who share a job: refused, and nothing changed", /wanted_block_shared_job/.test(shared.error ?? "") && (await blocks()).length === before, JSON.stringify({ shared, blocks: await blocks() }));

const READ = `SELECT * FROM public.declutter_admin_reported_talk_messages($1)`;
const seen = await as(ADMIN, READ, [[MSG.orderSeller, MSG.deliveryHelpr, id(99)]]);
check("an admin reads who wrote each reported message", seen.rows?.map((r) => `${r.writer} ${r.chat}`).sort().join() === [`${SELLER} order chat`, `${HELPR} delivery chat`].sort().join(), JSON.stringify(seen));
const notAdmin = await as(BUYER, READ, [[MSG.orderSeller]]);
check("a member can't", /not_admin/.test(notAdmin.error ?? ""), JSON.stringify(notAdmin));

const acl = await q(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN ('declutter_talk_message', 'report_declutter_talk_message_copy', 'declutter_block_talk_writer', 'declutter_admin_reported_talk_messages')`);
const members = acl.filter((r) => /authenticated=X/.test(r.a ?? "")).map((r) => r.proname).sort();
check("members may call only the block and the admin-checked read; anon nothing", acl.length === 4 && members.join() === "declutter_admin_reported_talk_messages,declutter_block_talk_writer"
  && acl.every((r) => !/anon=X|(^|[{,])=X/.test(r.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
