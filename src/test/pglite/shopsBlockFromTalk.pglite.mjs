#!/usr/bin/env node
/**
 * PGlite proof for 20261206172128_shops_block_from_talk.sql (fix queue 12-03, Q1-25: SHO-386).
 *
 * Each side of a shop chat blocks only the OTHER party of its own chat: the buyer blocks the shop's owner, the shop's
 * owner blocks the buyer. A stranger (and a made-up chat id) gets talk_not_found and blocks nobody. The call returns no
 * id. A shared job refuses with talk_block_shared_job and leaves no block. The shops switch off refuses
 * (feature_disabled), and anon has no EXECUTE.
 *
 *   node src/test/pglite/shopsBlockFromTalk.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsBlockFromTalk.pglite.mjs  # RED: no such function
 *
 * Real: shops_block_talk_other (this migration, verbatim) and shop_talk_side (its newest CREATE, 20261105185006).
 * Stubbed, and said so: auth.uid() from a setting; require_feature raises feature_disabled when test.shops_off is set;
 * block_user_and_settle inserts the user_blocks row as the real one does first, and reports a shared job from a table.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(url("20261206172128_shops_block_from_talk.sql"), "utf8");

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-4386-8000-${String(n).padStart(12, "0")}`;
const [BUYER, OWNER, STRANGER, BUYER2, SHOP, TALK, TALK2] = [1, 2, 3, 4, 50, 70, 71].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid, reason text, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE public.shared_jobs (a uuid, b uuid);
CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF coalesce(current_setting('test.shops_off', true), '') = '1' THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
END $f$;
CREATE FUNCTION public.block_user_and_settle(p_blocked uuid, p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO public.user_blocks VALUES (auth.uid(), p_blocked, p_reason) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('blocked', p_blocked, 'settled',
    CASE WHEN EXISTS (SELECT 1 FROM public.shared_jobs j WHERE (j.a = auth.uid() AND j.b = p_blocked) OR (j.b = auth.uid() AND j.a = p_blocked))
         THEN '[{"job_id":"j1"}]'::jsonb ELSE '[]'::jsonb END);
END $f$;
${cutFn("20261105185006_shops_talk.sql", "shop_talk_side")}
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}');
INSERT INTO public.shop_talks VALUES ('${TALK}', '${SHOP}', '${BUYER}'), ('${TALK2}', '${SHOP}', '${BUYER2}');
INSERT INTO public.shared_jobs VALUES ('${OWNER}', '${BUYER2}');
`);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const q = async (sql) => (await db.query(sql)).rows;
async function as(uid, sql, extra = "") {
  try {
    await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false); SELECT set_config('test.shops_off', '${extra}', false);`);
    return { rows: await q(sql) };
  } catch (e) { return { err: e.message }; }
}
const blocks = async () => (await q(`SELECT blocker_id, blocked_id, reason FROM public.user_blocks ORDER BY blocker_id`));

if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}

let r = await as(STRANGER, `SELECT public.shops_block_talk_other('${TALK}') AS v`);
ok(/talk_not_found/.test(r.err ?? ""), "a stranger to the chat gets talk_not_found");
r = await as(BUYER, `SELECT public.shops_block_talk_other('${id(999)}') AS v`);
ok(/talk_not_found/.test(r.err ?? ""), "a made-up chat id gets talk_not_found");
r = await as(null, `SELECT public.shops_block_talk_other('${TALK}') AS v`);
ok(/not_authenticated/.test(r.err ?? ""), "signed out is refused");
r = await as(BUYER, `SELECT public.shops_block_talk_other('${TALK}') AS v`, "1");
ok(/feature_disabled/.test(r.err ?? ""), "the shops switch off refuses an ordinary account");
ok((await blocks()).length === 0, "no refusal left a block behind");

r = await as(BUYER, `SELECT public.shops_block_talk_other('${TALK}') AS v`);
ok(r.rows?.[0]?.v === "blocked", "the buyer's block answers 'blocked' (no id)");
let b = await blocks();
ok(b.length === 1 && b[0].blocker_id === BUYER && b[0].blocked_id === OWNER && b[0].reason === "Blocked from a shop chat",
  "the buyer blocked the shop's owner, and only them");

await db.exec(`DELETE FROM public.user_blocks`);
r = await as(OWNER, `SELECT public.shops_block_talk_other('${TALK}') AS v`);
b = await blocks();
ok(r.rows?.[0]?.v === "blocked" && b.length === 1 && b[0].blocker_id === OWNER && b[0].blocked_id === BUYER,
  "the shop's owner blocked that chat's buyer, and only them");

await db.exec(`DELETE FROM public.user_blocks`);
r = await as(OWNER, `SELECT public.shops_block_talk_other('${TALK2}') AS v`);
ok(/talk_block_shared_job/.test(r.err ?? ""), "a shared job refuses with talk_block_shared_job");
ok((await blocks()).length === 0, "the shared-job refusal leaves no block (the whole call rolls back)");

if (process.env.NEW_MIGRATION !== "skip") {
  const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'shops_block_talk_other'`))[0]?.a ?? "";
  ok(acl.includes("authenticated=X") && !/(^|[{,])anon=/.test(acl) && !/(^|[{,])=X/.test(acl), `EXECUTE for authenticated only, not anon or PUBLIC (${acl})`);
} else {
  ok(false, "EXECUTE grant (no function without the migration)");
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
