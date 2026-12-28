// @mutate scripts/lib/functionRewrites.mjs | replacement: r[6], flags: "g", index | replacement: r[6], flags: "", index
// @mutate supabase/migrations/20261225050704_restate_my_badge_reads.sql | CREATE OR REPLACE FUNCTION public.my_badge_reads( | CREATE OR REPLACE FUNCTION public.my_badge_reads_x(
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, type FnDef } from "./helpers/effectiveFunctionDefs";
import { readdirSync } from "./helpers/trackedFiles";
import { REWRITE_TUPLE, parseRewriteTuples, pgRegexpReplace } from "../../scripts/lib/functionRewrites.mjs";

/**
 * A migration that reads pg_get_functiondef() and EXECUTEs an edited copy leaves
 * a body no migration file holds. The rewrite-tuple shape
 * (scripts/lib/functionRewrites.mjs) is replayed by the nightly function-body
 * drift check; any other shape is invisible to it, so the check goes red after
 * the merge. Such a patch needs a later CREATE that restates the whole body.
 *
 * Original bug (nightly-red #5338): 20261221210906 patched my_badge_reads by
 * EXECUTE, and the newest CREATE was the older 20261221210810.
 */
const DIR = resolve(__dirname, "../../supabase/migrations");

type Patch = { file: string; fns: string[] };

/**
 * EXECUTEs that cannot carry an edited function: trigger wording, and a literal
 * (plain or in format()) that opens with another statement's verb.
 */
const HARMLESS_EXECUTE =
  /\bEXECUTE\s+(?:(?:FUNCTION|PROCEDURE|ON)\b|(?:format\s*\(\s*)?(?:'|\$\w*\$)\s*(?:GRANT|REVOKE|ALTER|DROP|COMMENT|SELECT|INSERT|UPDATE|DELETE|CREATE\s+(?:UNIQUE\s+)?(?:INDEX|POLICY|TRIGGER|VIEW))\b)/gi;

/** DO blocks that EXECUTE an edited live definition of a function no rewrite tuple names. */
function untupledPatches(file: string, raw: string): Patch[] {
  const sql = blankSqlComments(raw);
  const out: Patch[] = [];
  for (const m of sql.matchAll(/\bDO\s+(?:LANGUAGE\s+\w+\s+)?(\$\w*\$)([\s\S]*?)\1/gi)) {
    const block = m[2];
    if (!/pg_get_functiondef\s*\(/i.test(block)) continue;
    if (!/\bEXECUTE\b/i.test(block.replace(HARMLESS_EXECUTE, ""))) continue;
    const tupled = new Set(parseRewriteTuples(block).map((t) => t.fn));
    // A tuple's own pattern and replacement text can quote anything.
    const code = block.replace(REWRITE_TUPLE, "");
    const fns = new Set<string>();
    for (const n of code.matchAll(/\bproname\s*=\s*'(\w+)'/gi)) fns.add(n[1].toLowerCase());
    for (const n of code.matchAll(/'(?:public\.)?(\w+)\s*\([^')]*\)'/gi)) fns.add(n[1].toLowerCase());
    const left = [...fns].filter((fn) => !tupled.has(fn));
    if (tupled.size > 0 && left.length === 0) continue;
    out.push({ file, fns: left });
  }
  return out;
}

/** Patches whose function has no newer CREATE, or no CREATE at all (or whose function cannot be read from the block). */
function notRestated(patches: Patch[], defs: Map<string, FnDef>): string[] {
  return patches.flatMap(({ file, fns }) =>
    fns.length === 0
      ? [`${file}: names no function this guard can read`]
      : fns.filter((fn) => !defs.has(fn) || defs.get(fn)!.file <= file).map((fn) => `${file}: ${fn}`),
  );
}

/**
 * Patches that change nothing: the newest CREATE already holds none of the text
 * the patch looks for. Each is proved below, and leaves this list once restated.
 */
const CHANGES_NOTHING: Record<string, { fn: string; looksFor: string[] }> = {
  "20261221210904_shops_notices_name_and_open_the_order.sql: shops_admin_set_hidden": {
    fn: "shops_admin_set_hidden",
    looksFor: ["'/shops/orders', o.seller_id)", "'/shops/orders', c.seller_id)"],
  },
};

const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const patches = files.flatMap((f) => untupledPatches(f, readFileSync(join(DIR, f), "utf8")));
const defs = effectiveDefs(DIR);

describe("a function patched by EXECUTE is restated by a later migration", () => {
  it("reads the repo's own untupled patches (floor)", () => {
    expect(patches.length).toBeGreaterThanOrEqual(4);
    expect(patches.flatMap((p) => p.fns)).toContain("my_badge_reads");
  });

  it("every one is restated, or proved to change nothing (exact, both ways)", () => {
    // FIX: restate the newest body in a new migration (npm run migration:new).
    expect(notRestated(patches, defs).sort()).toEqual(Object.keys(CHANGES_NOTHING).sort());
  });

  it("a listed patch finds none of its text in the newest CREATE", () => {
    for (const { fn, looksFor } of Object.values(CHANGES_NOTHING)) {
      for (const text of looksFor) expect(defs.get(fn)!.stmt).not.toContain(text);
    }
  });

  it("goes red on the original: my_badge_reads before it was restated", () => {
    const before = effectiveDefs(DIR, { before: "20261225050704" });
    expect(notRestated(patches, before).some((p) => /^20261221210906.*: my_badge_reads$/.test(p))).toBe(true);
  });

  it("a block that names no function fails; a tupled or commented one is not a patch", () => {
    const block = (body: string) => `DO $do$ BEGIN SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p; ${body} EXECUTE d; END $do$;`;
    expect(notRestated(untupledPatches("1.sql", block("")), new Map())).toEqual(["1.sql: names no function this guard can read"]);
    expect(untupledPatches("1.sql", block("d := regexp_replace(d, a, b); VALUES (1, 'f', $p$a$p$, $q$b$q$, 'g');"))).toEqual([]);
    expect(untupledPatches("1.sql", block("").replace(/^/gm, "-- "))).toEqual([]);
  });

  it("sees every spelling of the patch, and one hidden beside a rewrite tuple", () => {
    const names = (sql: string) => untupledPatches("1.sql", sql).flatMap((p) => p.fns);
    const read = "SELECT pg_get_functiondef('public.f(uuid)'::regprocedure) INTO d;";
    expect(names(`DO $$ BEGIN ${read} EXECUTE d; END $$;`)).toEqual(["f"]);
    expect(names(`DO $$ BEGIN ${read} EXECUTE format('%s', d); END $$;`)).toEqual(["f"]);
    expect(names(`DO $$ BEGIN ${read} EXECUTE '' || d; END $$;`)).toEqual(["f"]);
    expect(names(`DO LANGUAGE plpgsql $$ BEGIN ${read} EXECUTE d; END $$;`)).toEqual(["f"]);
    const tuple = "d := regexp_replace(d, a, b); VALUES (1, 'g', $p$a$p$, $q$b$q$, 'g');";
    expect(names(`DO $do$ BEGIN ${tuple} ${read} EXECUTE d; END $do$;`)).toEqual(["f"]);
    // Reading a definition and running a grant is not a patch.
    expect(names(`DO $$ BEGIN ${read} EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.sig); END $$;`)).toEqual([]);
  });

  it("a plain-text row is replayed as replace() runs it: every match, nothing in it special, only beside that call", () => {
    const row = "(10, 'public.f(uuid, text)', $p$a.b (x)$p$, $q$cost $1 'y'$q$)";
    const run = "EXECUTE replace(v_def, r.old_text, r.new_text);";
    const [t] = parseRewriteTuples(`pg_get_functiondef(o) VALUES ${row} ${run}`);
    expect(t.fn).toBe("f");
    expect(pgRegexpReplace("a.b (x), aXb (x), a.b (x)", t.pattern, t.replacement, t.flags)).toBe("cost $1 'y', aXb (x), cost $1 'y'");
    expect(parseRewriteTuples(`pg_get_functiondef(o) VALUES ${row} EXECUTE something(v_def);`)).toEqual([]);
    // Unreadable stays loud, never half read.
    expect(() => parseRewriteTuples(`pg_get_functiondef(o) VALUES (1, 'f', $p$a$p$, $q$\\1$q$) ${run}`)).toThrow(/backslash/);
  });

  it("a patched function with no CREATE in any migration is reported", () => {
    expect(notRestated([{ file: "1.sql", fns: ["made_by_hand"] }], new Map())).toEqual(["1.sql: made_by_hand"]);
  });
});
