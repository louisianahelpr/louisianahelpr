#!/usr/bin/env node
/**
 * PGlite proof for 20261203201500_declutter_problems_decide_by_on_every_problem (FTU-0820, audit 12-03).
 *
 *   node src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs                     # after: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs  # RED: before it
 *   NEW_MIGRATION=skip-join node src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs  # RED: without JOIN
 *
 * Also proves JOIN, 20261203211000_declutter_refund_joins_problem_decide_by_from_now (FTU-0820 review): a refund
 * request that goes to Louisiana Helpr and joins a problem opened 3 days earlier gets reached + 48 h (lead 11-01), not
 * the problem's own time that is already past; a later time already on the problem is never moved back.
 *
 * World: declutter_problems with the columns the trigger touches, declutter_refund_requests (the columns read), and the
 * real BEFORE INSERT trigger declutter_problem_refund_side (its newest CREATE before this file). Not read against prod.
 * [fix] checks FAIL on skip; [keep] pass in both.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261203201500_declutter_problems_decide_by_on_every_problem.sql";
const JOIN = "20261203211000_declutter_refund_joins_problem_decide_by_from_now.sql";
const MODE = process.env.NEW_MIGRATION ?? "";

function newest(name) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= THIS) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    const end = src.indexOf(tag, open + tag.length) + tag.length;
    return { file: FILES[i], sql: `${src.slice(start, end)};` };
  }
  throw new Error(`${name}: no definition before ${THIS}`);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const db = new PGlite();
const trg = newest("declutter_problem_refund_side");
const joinFn = newest("declutter_refund_seller_side_to_problem");
await db.exec(`
  CREATE ROLE authenticated; CREATE ROLE anon;
  CREATE TABLE public.declutter_refund_requests (order_id uuid PRIMARY KEY, seller_side_at timestamptz, seller_note text,
    seller_photo_paths text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'open', problem_id uuid);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL,
    reporter_side text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    other_side_note text, other_side_photo_paths text[] NOT NULL DEFAULT '{}', other_side_at timestamptz, decide_by timestamptz,
    status text NOT NULL DEFAULT 'open');
  ${trg.sql}
  ${joinFn.sql}
  CREATE TRIGGER trg_declutter_refund_seller_side_to_problem AFTER UPDATE OF status, problem_id ON public.declutter_refund_requests
    FOR EACH ROW WHEN (NEW.status = 'to_admin' AND NEW.problem_id IS NOT NULL
      AND (OLD.status IS DISTINCT FROM 'to_admin' OR OLD.problem_id IS DISTINCT FROM NEW.problem_id))
    EXECUTE FUNCTION public.declutter_refund_seller_side_to_problem();
  CREATE TRIGGER trg_declutter_problem_refund_side BEFORE INSERT ON public.declutter_problems
    FOR EACH ROW EXECUTE FUNCTION public.declutter_problem_refund_side();
`);
console.log(`trigger: ${trg.file}; join: ${joinFn.file}`);
if (MODE !== "skip") {
  const sql = readFileSync(MIG_DIR + THIS, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  console.log(`after: ${THIS}, applied 3x`);
} else console.log("RED: without the new migration");
if (MODE !== "skip" && MODE !== "skip-join") {
  const sql = readFileSync(MIG_DIR + JOIN, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  console.log(`after: ${JOIN}, applied 3x`);
} else console.log(`RED: without ${JOIN}`);

const A = "a0000000-0000-0000-0000-000000000001"; // a no-show, no refund request
const B = "a0000000-0000-0000-0000-000000000002"; // a sale with a refund request
await db.exec(`INSERT INTO public.declutter_refund_requests (order_id) VALUES ('${B}');
  INSERT INTO public.declutter_problems (order_id, reporter_side, reason) VALUES ('${A}', 'helpr', 'no_show'), ('${B}', 'buyer', 'damaged');
  INSERT INTO public.declutter_problems (order_id, reporter_side, reason, decide_by) VALUES ('${A}', 'system', 'other', '2030-01-01T00:00:00Z');`);
const hours = async (order, reason) => {
  const r = await db.query(`SELECT extract(epoch FROM decide_by - created_at) / 3600 AS h FROM public.declutter_problems WHERE order_id = $1 AND reason = $2`, [order, reason]);
  return r.rows[0]?.h == null ? null : Math.round(Number(r.rows[0].h));
};
const a = await hours(A, "no_show");
check(a === 48, `[fix] a problem with no refund request gets decide_by 48 h after it opens (got ${a})`);
const b = await hours(B, "damaged");
check(b === 48, `[keep] a problem on a sale with a refund request still gets 48 h (got ${b})`);
const given = await db.query(`SELECT decide_by FROM public.declutter_problems WHERE reason = 'other'`);
check(new Date(given.rows[0].decide_by).toISOString() === "2030-01-01T00:00:00.000Z", "[keep] a decide_by given on insert is kept");

// JOIN: a problem opened 3 days ago (its default time, open + 48 h, is a day past), then a refund request on the same
// sale goes to Louisiana Helpr and joins it; and one whose problem already has a later time.
const C = "a0000000-0000-0000-0000-000000000003", D = "a0000000-0000-0000-0000-000000000004";
await db.exec(`INSERT INTO public.declutter_problems (order_id, reporter_side, reason, created_at, decide_by) VALUES
    ('${C}', 'buyer', 'damaged', now() - interval '3 days', now() - interval '1 day'),
    ('${D}', 'buyer', 'damaged', now(), '2030-01-01T00:00:00Z');
  INSERT INTO public.declutter_refund_requests (order_id) VALUES ('${C}'), ('${D}');
  UPDATE public.declutter_refund_requests r SET status = 'to_admin', problem_id = p.id FROM public.declutter_problems p
   WHERE p.order_id = r.order_id AND r.order_id IN ('${C}', '${D}');`);
const fromNow = async (order) => {
  const r = await db.query(`SELECT extract(epoch FROM decide_by - now()) / 3600 AS h, decide_by FROM public.declutter_problems WHERE order_id = $1`, [order]);
  return { h: r.rows[0]?.h == null ? null : Math.round(Number(r.rows[0].h)), at: r.rows[0]?.decide_by };
};
const c = await fromNow(C);
check(c.h === 48, `[fix] a refund request joining a problem opened 3 days ago gets reached + 48 h, not a past time (got ${c.h} h from now)`);
const d = await fromNow(D);
check(new Date(d.at).toISOString() === "2030-01-01T00:00:00.000Z", "[keep] a later decide_by already on the problem is not moved back");

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
