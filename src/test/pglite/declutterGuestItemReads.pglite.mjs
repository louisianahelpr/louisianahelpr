#!/usr/bin/env node
/**
 * PGlite proof for 20261204054627_declutter_guest_item_hours_and_questions (V-213, fix queue 1203 Q4-17): a guest
 * (anon) on a Declutter item page reads the pickup cities and hours and the public questions and answers, and never
 * a place's label, its street address, the asker or a removed question; only for an item a guest may already open.
 *
 *   node src/test/pglite/declutterGuestItemReads.pglite.mjs                    # GREEN (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterGuestItemReads.pglite.mjs # RED: the chain without it
 *   MIGRATION_PATH=<planted copy> node ...                                     # RED on a planted defect
 *
 * World: scripts/declutter/handoverPhotoWorld.mjs plus the porch-places chain of
 * src/test/pglite/declutterPlacesCityOnly.pglite.mjs (newest member reads, 20261101054401) and the guest read
 * (20261031060656: declutter_open_to_guests, the anon item policy). Places are saved through the real RPC.
 */
import { readFileSync } from "node:fs";
import { buildHandoverWorld, MIG_DIR } from "../../../scripts/declutter/handoverPhotoWorld.mjs";

const NEW_FILE = "20261204054627_declutter_guest_item_hours_and_questions.sql";
const BASES = [
  "20261027211754_declutter_bundle_discount.sql",
  "20261028195840_declutter_pickup_window_reads.sql",
  "20261028200440_declutter_audit3_notices_and_empty_cart.sql",
  "20261028235247_declutter_handover_choices.sql",
  "20261028235709_declutter_handover_photos_at_the_address.sql",
  "20261029002010_declutter_handover_photos_live_only.sql",
  "20261029161347_declutter_porch_weekdays.sql",
  "20261029201542_declutter_porch_photo_not_before_the_day.sql",
  "20261030164712_declutter_porch_places.sql",
  "20261031145652_declutter_place_hours.sql",
  "20261101054401_declutter_places_city_only_for_buyers.sql",
];
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { svc, run, one, me, liveItemSql, USERS } = await buildHandoverWorld();
const { SELLER2, BUYER } = USERS;

let pass = 0;
let fail = 0;
let guarded = 0;
const ok = (cond, label, expectRedWithoutFix = false) => {
  if (cond) pass++; else fail++;
  if (expectRedWithoutFix) guarded++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
};
const short = (r) => JSON.stringify(r)?.slice(0, 240);
const LABELS = ["Mom's house", "Camp"];
const ADDRESSES = ["12 Home Street", "99 Camp Road", "1234 Example St"];
const leaks = (rows) => {
  const s = JSON.stringify(rows);
  return LABELS.some((l) => s.includes(l)) || ADDRESSES.some((a) => s.includes(a)) || s.includes(BUYER);
};

await svc(`ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS seller_hidden boolean NOT NULL DEFAULT false`);
await svc(`ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false`);
for (const f of BASES) {
  const r = await run(readFileSync(`${MIG_DIR}${f}`, "utf8"));
  ok(!r?.error, `base ${f} applies${r?.error ? `: ${r.error}` : ""}`);
}
{
  // The guest read's helper and anon policy (20261031060656). Its column GRANT lists columns this older world's
  // declutter_items lacks, so only the helper and the policy are applied.
  const t = readFileSync(`${MIG_DIR}20261031060656_declutter_guest_read.sql`, "utf8");
  const fnStart = t.indexOf("CREATE OR REPLACE FUNCTION public.declutter_open_to_guests()");
  const fnEnd = t.indexOf("GRANT SELECT (id, seller_id");
  const pol = t.slice(t.indexOf(`DROP POLICY IF EXISTS "declutter items: guests read live"`), t.indexOf("GRANT SELECT (id, item_id, storage_path"));
  const r = await run(t.slice(fnStart, fnEnd) + pol);
  ok(!r?.error, `declutter_open_to_guests + guest item policy (20261031060656) apply${r?.error ? `: ${r.error}` : ""}`);
}
await svc(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter'`);

const save = (label, addr, p, windows) => me(SELLER2,
  `SELECT public.declutter_save_porch_place(NULL, '${label.replace(/'/g, "''")}', '${addr}', 'New Iberia', ${p.lat}, ${p.lng}, NULL, '${JSON.stringify(windows)}'::jsonb) AS id`);
const home = one(await save("Mom's house", "12 Home Street, New Iberia", { lat: 30.2, lng: -92.0 }, [{ weekday: 1, starts: "09:00", ends: "17:00" }]));
const camp = one(await save("Camp", "99 Camp Road, New Iberia", { lat: 29.95, lng: -90.07 }, [{ weekday: 6, starts: "09:00", ends: "12:00" }]));
ok(typeof home === "string" && typeof camp === "string", `fixture: the seller saves two labelled places (${short([home, camp])})`);
await svc(`INSERT INTO public.declutter_pickup_windows (seller_id, weekday, starts_local, ends_local) VALUES
  ('${SELLER2}', 2, '08:00', '11:00'), ('${SELLER2}', 4, '17:00', '19:00') ON CONFLICT DO NOTHING`);

const I = "dddddddd-0000-0000-0000-000000000213";
await run(liveItemSql({ id: I, seller: SELLER2, title: "Guest reads item", price: 1500, floor: 100 }));
const qs = await svc(`INSERT INTO public.declutter_questions (item_id, asker_id, question, answer, answered_at, removed_at, created_at) VALUES
  ('${I}', '${BUYER}', 'Does it fold flat?', 'Yes, it folds.', now(), NULL, now() - interval '2 days'),
  ('${I}', '${BUYER}', 'Still have it?', NULL, NULL, NULL, now() - interval '1 day'),
  ('${I}', '${BUYER}', 'Removed one here', NULL, NULL, now(), now()) RETURNING id`);
ok(Array.isArray(qs) && qs.length === 3, `fixture: three questions, one removed (${short(qs)})`);

if (!skip) {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}${NEW_FILE}`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
}

const places = (id) => me(null, `SELECT * FROM public.declutter_guest_item_pickup_places('${id}')`);
const windows = (id) => me(null, `SELECT * FROM public.declutter_guest_item_pickup_windows('${id}')`);
const questions = (id) => me(null, `SELECT * FROM public.declutter_guest_item_questions('${id}')`);

// G1 places: the city, days and hours; label NULL; no street address anywhere in the reply.
const p = await places(I);
ok(Array.isArray(p) && p.length === 2 && p.every((r) => r.label === null && r.area === "New Iberia" && Array.isArray(r.weekdays) && r.windows != null) && !leaks(p),
  `G1 guest places: city, days and hours only, no label or address (${short(p)})`, true);
ok(Array.isArray(p) && Object.keys(p[0] ?? {}).sort().join(",") === "area,label,weekdays,windows", `G1b guest places: exactly area, label, weekdays, windows (${short(Object.keys(p?.[0] ?? {}))})`, true);

// G2 the usual times: weekday, start, end only.
const w = await windows(I);
ok(Array.isArray(w) && w.length === 2 && Object.keys(w[0]).sort().join(",") === "ends,starts,weekday" && w[0].weekday === 2,
  `G2 guest usual times: weekday, start and end only (${short(w)})`, true);

// G3 questions: the two live ones, oldest first, never asker_id, never the removed one.
const q = await questions(I);
ok(Array.isArray(q) && q.length === 2 && q[0].question === "Does it fold flat?" && q[0].answer === "Yes, it folds." && q[1].answer === null,
  `G3 guest questions: the two live ones, oldest first, with the answer (${short(q)})`, true);
ok(Array.isArray(q) && q.every((r) => !("asker_id" in r)) && !leaks(q) && !JSON.stringify(q).includes("Removed one"),
  `G3b guest questions: no asker_id, no asker uuid, no removed question (${short(q)})`, true);

// G4 an item a guest may not open answers nothing, from all three: paused, hidden seller, test data.
const empty = async (label) => {
  const [a, b, c] = [await places(I), await windows(I), await questions(I)];
  ok([a, b, c].every((r) => Array.isArray(r) && r.length === 0), `G4 ${label}: zero rows from all three (${short([a, b, c])})`, true);
};
await svc(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${I}'`);
await empty("a paused item");
await svc(`UPDATE public.declutter_items SET status = 'reserved' WHERE id = '${I}'`);
const reserved = await questions(I);
ok(Array.isArray(reserved) && reserved.length === 2, `G4b a reserved item still shows its questions (${short(reserved)})`, true);
await svc(`UPDATE public.declutter_items SET seller_hidden = true WHERE id = '${I}'`);
await empty("a hidden seller");
await svc(`UPDATE public.declutter_items SET seller_hidden = false, is_seed = true WHERE id = '${I}'`);
await empty("test data (is_seed)");
await svc(`UPDATE public.declutter_items SET is_seed = false WHERE id = '${I}'`);

// G5 Declutter not open to everyone: guests get nothing.
await svc(`UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter'`);
await empty("Declutter set to testers");
await svc(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter'`);

// G6 anon only: a signed-in caller cannot call them (members keep the member reads with the block check).
const priv = async (role, fn) => one(await svc(`SELECT has_function_privilege('${role}', 'public.${fn}(uuid)', 'EXECUTE')`));
const fns = ["declutter_guest_item_pickup_places", "declutter_guest_item_pickup_windows", "declutter_guest_item_questions"];
const grants = [];
for (const fn of fns) grants.push([await priv("anon", fn), await priv("authenticated", fn)]);
ok(grants.every(([a, m]) => a === true && m === false), `G6 anon may call all three, authenticated none (${short(grants)})`, true);
const asMember = await me(BUYER, `SELECT * FROM public.declutter_guest_item_questions('${I}')`);
ok(!Array.isArray(asMember) && /permission denied/i.test(asMember?.error ?? ""), `G6b a member's call is refused (${short(asMember)})`, true);

// G7 the tables stay closed to anon (no table grant was added).
const direct = await me(null, `SELECT asker_id FROM public.declutter_questions LIMIT 1`);
const directPl = await me(null, `SELECT address FROM public.declutter_porch_places LIMIT 1`);
ok(!Array.isArray(direct) && !Array.isArray(directPl), `G7 anon still cannot read declutter_questions or declutter_porch_places directly (${short([direct, directPl])})`);

// G8 the member reads are untouched: a buyer still gets places (no label) and questions through them.
const memberPl = await me(BUYER, `SELECT label, area FROM public.declutter_item_pickup_places('${I}')`);
ok(Array.isArray(memberPl) && memberPl.length === 2 && memberPl.every((r) => r.label === null), `G8 member places read unchanged (${short(memberPl)})`);

console.log(`\n${pass} passed, ${fail} failed`);
if (skip) {
  console.log(fail === guarded ? `RED as expected (${fail}/${guarded})` : `NOT the expected red: ${fail} failed, ${guarded} guarded`);
  process.exit(fail === guarded ? 0 : 1);
}
process.exit(fail > 0 ? 1 : 0);
