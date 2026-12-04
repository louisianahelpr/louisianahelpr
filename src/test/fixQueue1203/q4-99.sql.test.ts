/**
 * Fix queue 1203, packet Q4-99, DEC-472: declutter_deadline_sweep's checkout and pickup reminders stayed unread after
 * the buyer acted (paid, chose a pickup), because none stamped declutter_notice_ref. Migration
 * 20261204055633_declutter_deadline_reminders_retire restates the sweep verbatim plus one ref line before each of the
 * six reminders; the existing cart line trigger retires them. PGlite proof (green 3x, red with NEW_MIGRATION=skip):
 * src/test/pglite/declutterDeadlineRemindersRetire.pglite.mjs.
 *
 * @mutate supabase/migrations/20261204055633_declutter_deadline_reminders_retire.sql |       PERFORM public.declutter_notice_ref(r.id); -- DEC-472\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out', |       PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out',
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "../helpers/blankNonCode";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW = "20261204055633_declutter_deadline_reminders_retire.sql";
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** Every CREATE FUNCTION public.<name> in `sql`, as raw text up to its closing dollar tag (any tag). */
function definitions(sql: string, name: string): string[] {
  const out: string[] = [];
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  for (const m of sql.matchAll(head)) {
    const rest = sql.slice(m.index);
    const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
    if (!tag) continue;
    const end = rest.indexOf(tag[1], tag.index + tag[0].length);
    out.push(rest.slice(0, end + tag[1].length));
  }
  return out;
}
const newest = (name: string, files: string[]) => {
  let last: string | null = null;
  for (const f of files) for (const d of definitions(readFileSync(join(DIR, f), "utf8"), name)) last = d;
  return last;
};
const REMINDERS = ["'Check out within 24 hours'", "'2 hours left to check out'", "'Choose a pickup within 24 hours'", "'2 hours left to choose a pickup'"];

describe("DEC-472: the deadline sweep's reminders retire once the cart line moves on", () => {
  it("DEC-472: the newest declutter_deadline_sweep is this migration's, the earlier one plus only the six ref lines", () => {
    const mine = newest("declutter_deadline_sweep", FILES)!;
    expect(mine).toBe(definitions(readFileSync(join(DIR, NEW), "utf8"), "declutter_deadline_sweep")[0]);
    const prev = newest("declutter_deadline_sweep", FILES.filter((f) => f < NEW))!;
    const back = mine.replace(/\n[ \t]*PERFORM public\.declutter_notice_ref\(r\.id\); -- DEC-472(?=\n)/g, "");
    expect(back).not.toBe(mine);
    expect(back).toBe(prev);
  });

  it("DEC-472: each of the six reminder calls is preceded by declutter_notice_ref(r.id)", () => {
    const body = blankSqlComments(newest("declutter_deadline_sweep", FILES)!);
    let seen = 0;
    const bad: string[] = [];
    for (const m of body.matchAll(/PERFORM public\.declutter_notify_strict\(r\.buyer_id, '[a-z_]+', ('[^']+')/g)) {
      if (!REMINDERS.includes(m[1])) continue;
      seen++;
      if (!/PERFORM public\.declutter_notice_ref\(r\.id\);$/.test(body.slice(0, m.index).trimEnd())) bad.push(m[1]);
    }
    expect(seen).toBe(6);
    expect(bad).toEqual([]);
  });
});
