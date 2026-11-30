/**
 * Q2837: every column the seller's payout read (src/lib/declutter/payoutReads.ts fetchMyPayouts) selects from
 * public.declutter_payouts is one `authenticated` holds column SELECT on, in its FIRST (fullest) form.
 *
 * Members read declutter_payouts through column grants (20261015042253, + attempts 20261031184338, +
 * settled_by_hand_cents 20261130031004). fetchMyPayouts steps down to fewer columns on a 42501, so a select naming an
 * ungranted column never errors: it silently loses the column forever (Money > Earned would leave out every payout
 * settled by hand, the Q2837 defect). The sibling of declutterProblemsSelectsAreGranted.test.ts.
 *
 * Reads: the `cols` constant and each `.select(\`${cols}, ...\`)` in payoutReads.ts, and every GRANT/REVOKE on the
 * table to authenticated across supabase/migrations in version order (the NEWEST state).
 *
 * @mutate supabase/migrations/20261130031004_seller_reads_settled_by_hand_cents.sql | GRANT SELECT (settled_by_hand_cents) ON TABLE public.declutter_payouts TO authenticated; | SELECT 1;
 * @mutate src/lib/declutter/payoutReads.ts | select(`${cols}, attempts, settled_by_hand_cents`) | select(`${cols}, attempts, settled_by_hand_note`)
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const TABLE = "declutter_payouts";
const MIG_DIR = "supabase/migrations";
const READS = "src/lib/declutter/payoutReads.ts";

function grantedColumns(): Set<string> {
  const cols = new Set<string>();
  const files = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
  const t = `(?:TABLE\\s+)?(?:public\\.)?${TABLE}\\b`;
  const stmt = new RegExp(
    `\\b(GRANT|REVOKE)\\s+(ALL(?:\\s+PRIVILEGES)?|SELECT)\\s*(\\(([^)]*)\\))?\\s+ON\\s+${t}\\s+(?:TO|FROM)\\s+([^;]*);`,
    "gi",
  );
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(`${MIG_DIR}/${f}`, "utf8"));
    for (const m of sql.matchAll(stmt)) {
      const [, verb, , , list, roles] = m;
      if (!/(?<![\w])authenticated(?![\w])/i.test(roles)) continue;
      const named = list ? list.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean) : null;
      if (verb.toUpperCase() === "REVOKE") {
        if (named) named.forEach((c) => cols.delete(c));
        else cols.clear();
      } else if (named) named.forEach((c) => cols.add(c));
      else cols.add("*");
    }
  }
  return cols;
}

/** Each select's columns: `cols` expanded, plus the literal extras after it. */
function selects(): string[][] {
  const src = blankComments(readFileSync(READS, "utf8"));
  const base = /const cols = "([^"]*)"/.exec(src)?.[1];
  if (!base) return [];
  const split = (s: string) => s.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
  const out: string[][] = [];
  for (const m of src.matchAll(/\.from\("declutter_payouts"\)\.select\((`\$\{cols\}([^`]*)`|cols)\)/g)) {
    out.push([...split(base), ...split(m[2] ?? "")]);
  }
  return out;
}

describe("declutter_payouts: every column the seller's payout read selects is granted to authenticated", () => {
  const granted = grantedColumns();
  const sites = selects();

  it("reads the real grants and the real selects", () => {
    expect(granted.size).toBeGreaterThan(8);
    expect(sites.length).toBeGreaterThan(2);
    expect(sites[0]).toContain("settled_by_hand_cents");
  });

  it("every column in every step of fetchMyPayouts is granted (the first step is the one that matters)", () => {
    const missing = sites.flatMap((cols, i) => (granted.has("*") ? [] : cols.filter((c) => !granted.has(c)).map((c) => `select #${i + 1}: ${c}`)));
    expect(missing).toEqual([]);
  });

  it("the hand-settle reference and staff note stay hidden from members", () => {
    expect(granted.has("*")).toBe(false);
    expect(granted.has("settled_by_hand_ref")).toBe(false);
    expect(granted.has("settled_by_hand_note")).toBe(false);
  });
});
