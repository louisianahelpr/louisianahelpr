#!/usr/bin/env node
/**
 * PGlite proof for 20261208031747_declutter_add_item_photos_one_call (fix queue 1203 Q4-33, DEC-319): Post attaches
 * every early-uploaded photo of a new listing in ONE call, in order, all or none, never twice.
 *
 *   node src/test/pglite/declutterAddItemPhotosOneCall.pglite.mjs                  # after (3x replay)
 *   MUTANT=<name> node src/test/pglite/declutterAddItemPhotosOneCall.pglite.mjs    # a planted defect: must FAIL
 *
 * World: the REAL declutter_add_item_photo (its newest definition before this file) and this migration run verbatim.
 * Stubbed, and said so: require_feature (no-op unless switched off), is_caller_banned (profiles.ban_status),
 * declutter_assert_member (signed in), declutter_notify (records). pglite is loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261208031747_declutter_add_item_photos_one_call.sql";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}

const MUTANTS = {
  // A retry after a lost answer attaches every photo a second time.
  twice: ["    IF v_id IS NULL THEN\n      v_id := public.declutter_add_item_photo(p_item_id, v_path);\n    END IF;", "    v_id := public.declutter_add_item_photo(p_item_id, v_path);"],
  // A live listing takes a batch (it must keep the one-photo path: one re-check, buyers told once).
  live: ["  IF v_status <> 'draft' THEN", "  IF v_status NOT IN ('draft', 'live') THEN"],
  // The seller and ban gates are not mutated here: the inner declutter_add_item_photo makes both checks again, so
  // dropping the batch's own copy is an equivalent mutant (T6 and T8 still hold); measured 2026-12-07.
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m) throw new Error(`mutant ${MUTANT} unknown`);
  if (!mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const SELLER = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const BANNED = "00000000-0000-4000-8000-0000000000a3";
const I = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE TABLE auth.caller (uid uuid);
  INSERT INTO auth.caller VALUES (NULL);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.caller $$;
  CREATE TABLE public.switch_off (key text);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql AS $$
  BEGIN
    IF EXISTS (SELECT 1 FROM public.switch_off s WHERE s.key = k) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  END $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, ban_status text);
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.ban_status = 'banned') $$;
  CREATE FUNCTION public.declutter_assert_member(p_selling boolean) RETURNS uuid LANGUAGE plpgsql AS $$
  BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
    RETURN auth.uid();
  END $$;
  CREATE TABLE public.notices (user_id uuid, type text, title text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title) $$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, title text, live_at timestamptz,
    submitted_at timestamptz, updated_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, seller_id uuid, storage_path text, position int,
    UNIQUE (item_id, position));
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, status text);
  CREATE SCHEMA storage;
  CREATE TABLE storage.objects (bucket_id text, name text, owner uuid, owner_id text, metadata jsonb);
  INSERT INTO public.profiles VALUES ('${SELLER}', NULL), ('${OTHER}', NULL), ('${BANNED}', 'banned');
`);
await db.exec(newest("declutter_add_item_photo"));
for (let i = 0; i < 3; i++) await db.exec(mig);

const as = (uid) => db.query("UPDATE auth.caller SET uid = $1", [uid]);
async function call(uid, item, paths) {
  await as(uid);
  try {
    return { ok: (await db.query("SELECT public.declutter_add_item_photos($1, $2::text[]) AS ids", [item, paths])).rows[0].ids };
  } catch (e) {
    return { err: e.message };
  }
}
async function item(n, seller, status) {
  await db.query("INSERT INTO public.declutter_items (id, seller_id, status, title, live_at) VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'live' THEN now() END)", [I(n), seller, status, `Item ${n}`]);
}
async function uploaded(seller, n, name) {
  const path = `${seller}/declutter/${I(n)}/${name}.jpg`;
  await db.query(`INSERT INTO storage.objects VALUES ('job-photos', $1, $2, $3, '{"mimetype":"image/jpeg","size":"1000"}')`, [path, seller, seller]);
  return path;
}
const rows = async (n) => (await db.query("SELECT id, storage_path, position FROM public.declutter_item_photos WHERE item_id = $1 ORDER BY position", [I(n)])).rows;

// 1. A new listing's draft: three early uploads attached in one call, in order, cover first.
await item(1, SELLER, "draft");
const paths = [await uploaded(SELLER, 1, "cover"), await uploaded(SELLER, 1, "second"), await uploaded(SELLER, 1, "third")];
let r = await call(SELLER, I(1), paths);
let got = await rows(1);
check(Array.isArray(r.ok) && r.ok.length === 3, "T1 one call attaches all three photos", r);
check(JSON.stringify(got.map((x) => [x.storage_path, x.position])) === JSON.stringify(paths.map((p, i) => [p, i])), "T2 in the order given, the cover at position 0", got);
check(JSON.stringify(r.ok) === JSON.stringify(got.map((x) => x.id)), "T3 the ids come back in that order", { r, got });

// 2. The answer was lost on the wire and Post asks again: nothing is attached twice; the same ids come back.
const again = await call(SELLER, I(1), paths);
check((await rows(1)).length === 3 && JSON.stringify(again.ok) === JSON.stringify(r.ok), "T4 a retry attaches nothing twice and answers the same ids", { again, n: (await rows(1)).length });

// 3. All or none: one path that was never uploaded refuses the whole call and attaches nothing.
await item(2, SELLER, "draft");
const good = await uploaded(SELLER, 2, "good");
r = await call(SELLER, I(2), [good, `${SELLER}/declutter/${I(2)}/missing.jpg`]);
check(/photo_not_uploaded/.test(r.err ?? "") && (await rows(2)).length === 0, "T5 one photo not uploaded: refused, and none attached", { r, n: (await rows(2)).length });

// 4. Another seller's draft.
await item(3, OTHER, "draft");
const theirs = await uploaded(OTHER, 3, "x");
r = await call(SELLER, I(3), [theirs]);
check(/item_not_found/.test(r.err ?? "") && (await rows(3)).length === 0, "T6 another seller's draft is not found", r);

// 5. A live listing keeps the one-photo path.
await item(4, SELLER, "live");
r = await call(SELLER, I(4), [await uploaded(SELLER, 4, "y")]);
check(/item_not_editable/.test(r.err ?? "") && (await rows(4)).length === 0, "T7 a live listing is refused (one-photo path only)", r);

// 6. Gates: signed out, banned, switch off.
await item(5, BANNED, "draft");
r = await call(BANNED, I(5), [await uploaded(BANNED, 5, "z")]);
check(/account_restricted/.test(r.err ?? ""), "T8 a banned account is refused", r);
r = await call(null, I(1), paths);
check(/not_authenticated/.test(r.err ?? ""), "T9 signed out is refused", r);
await db.query("INSERT INTO public.switch_off VALUES ('declutter')");
r = await call(SELLER, I(1), paths);
check(/feature_disabled/.test(r.err ?? ""), "T10 with the Declutter switch off it is refused", r);
await db.query("DELETE FROM public.switch_off");

// 7. Nothing to attach (null or empty): nothing happens.
r = await call(SELLER, I(1), null);
check(Array.isArray(r.ok) && r.ok.length === 0 && (await rows(1)).length === 3, "T11 null paths attach nothing", r);

// 8. Grants: anon cannot execute it.
const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_add_item_photos'")).rows[0].a;
check(!/(^|[{,])anon=/.test(acl) && /authenticated=X/.test(acl) && !/(^|[{,])=X/.test(acl), "T12 EXECUTE to authenticated only (not anon, not PUBLIC)", acl);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
