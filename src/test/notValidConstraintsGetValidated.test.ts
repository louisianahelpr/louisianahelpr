// @mutate supabase/migrations/20261225045636_validate_tips_payment_status.sql | VALIDATE CONSTRAINT tips_payment_status_valid | ALTER CONSTRAINT tips_payment_status_valid
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { stripSqlComments } from "../../scripts/check-migration-rls.mjs";

/**
 * A migration that adds a constraint NOT VALID leaves db-deploy red ("Verify
 * every public constraint is validated") until something validates it. That
 * check reads prod, so it only speaks AFTER the merge. This is the same rule
 * read from the migration files, before it.
 *
 * Original bug: 20261222200101 dropped the already validated
 * tips_payment_status_valid and re-added it NOT VALID.
 */
const ROOT = resolve(__dirname, "../..");
const DIR = join(ROOT, "supabase/migrations");

type Migration = { name: string; sql: string };

/** constraint name -> the migration that last left it NOT VALID. */
function leftNotValid(files: Migration[]): Map<string, string> {
  const open = new Map<string, string>();
  for (const f of files) {
    const sql = stripSqlComments(f.sql);
    // By name, or by a loop over a list of names (20260902054140): the statement
    // takes its name from a variable and the list holds this one as a quoted
    // 'name'. A `conname = 'name'` test is not a list, and another constraint's
    // VALIDATE never counts.
    const validates = (name: string, from: number) => {
      const rest = sql.slice(from);
      if (new RegExp(`VALIDATE\\s+CONSTRAINT\\s+"?${name}\\b`, "i").test(rest)) return true;
      return /VALIDATE\s+CONSTRAINT\s+(%|'\s*\|\|)/i.test(rest) && new RegExp(`(?<!conname\\s*=\\s*)'${name}'`, "i").test(sql);
    };
    for (const name of [...open.keys()]) {
      if (validates(name, 0)) open.delete(name);
      else if (new RegExp(`DROP\\s+CONSTRAINT\\s+(IF\\s+EXISTS\\s+)?"?${name}\\b`, "i").test(sql)) open.delete(name);
    }
    for (const m of sql.matchAll(/ADD\s+CONSTRAINT\s+"?(\w+)"?((?:(?!ADD\s+CONSTRAINT)[^;])*)/gi)) {
      const end = m.index + m[0].length;
      if (!/NOT\s+VALID/i.test(m[2])) open.delete(m[1]);
      else if (!validates(m[1], end)) open.set(m[1], f.name);
    }
    // A name built at run time (20260923042014) cannot be followed to another
    // file, so the same file has to validate after it.
    for (const m of sql.matchAll(/ADD\s+CONSTRAINT\s+(?:%|"?'\s*\|\|)[^;]*?NOT\s+VALID/gi)) {
      const rest = sql.slice(m.index + m[0].length);
      if (!/VALIDATE\s+CONSTRAINT\s+(?:%|"?'\s*\|\|)/i.test(rest)) open.set(`a run-time name in ${f.name}`, f.name);
    }
  }
  return open;
}

/** The live check's own list of deliberate ones, so there is one list. */
function known(): string[] {
  const src = readFileSync(join(ROOT, "scripts/check-unvalidated-constraints.mjs"), "utf8");
  // @two-way src/test/notValidConstraintsGetValidated.test.ts:expect([...leftNotValid(files).keys()].sort()).toEqual(known().sort())
  const block = src.slice(src.indexOf("const KNOWN_UNVALIDATED = {"), src.indexOf("\n};"));
  return [...block.matchAll(/^ {2}"\w+\.(\w+)":/gm)].map((m) => m[1]);
}

const files: Migration[] = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(DIR, name), "utf8") }));

describe("a constraint added NOT VALID is validated by a migration", () => {
  it("leaves only the ones the live check lists as deliberate, both ways", () => {
    expect(files.length).toBeGreaterThan(2000);
    expect([...leftNotValid(files).keys()].sort()).toEqual(known().sort());
  });

  it("goes red on the original bug: the tips rule without its validating migration", () => {
    const bug = "20261222200101_tip_waits_for_the_bank.sql";
    // Only up to the bug, so a later migration may redo this constraint.
    const upTo = files.filter((f) => f.name <= bug);
    expect(upTo[upTo.length - 1]?.name).toBe(bug);
    expect(leftNotValid(upTo).get("tips_payment_status_valid")).toBe(bug);
  });

  it("reads each shape: same-file validate, plain re-add, drop, and a comment", () => {
    const add = "ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID;";
    const run = (...sql: string[]) => [...leftNotValid(sql.map((s, i) => ({ name: `${i}`, sql: s }))).keys()];
    expect(run(add)).toEqual(["c"]);
    expect(run(`${add} ALTER TABLE t VALIDATE CONSTRAINT c;`)).toEqual([]);
    expect(run(add, "ALTER TABLE t DROP CONSTRAINT c; ALTER TABLE t ADD CONSTRAINT c CHECK (a > 1);")).toEqual([]);
    expect(run(add, "ALTER TABLE t DROP CONSTRAINT IF EXISTS c;")).toEqual([]);
    expect(run(add, "-- ALTER TABLE t VALIDATE CONSTRAINT c;")).toEqual(["c"]);
    expect(run(`ALTER TABLE t VALIDATE CONSTRAINT c; ${add}`)).toEqual(["c"]);
    expect(run(`${add} ALTER TABLE t VALIDATE CONSTRAINT other;`)).toEqual(["c"]);
    expect(run(add, "COMMENT ON CONSTRAINT c ON t IS 'x'; ALTER TABLE t VALIDATE CONSTRAINT other;")).toEqual(["c"]);
    expect(run("ALTER TABLE t ADD CONSTRAINT a CHECK (a > 0) NOT VALID, ADD CONSTRAINT b CHECK (b > 0) NOT VALID;")).toEqual(["a", "b"]);
  });

  it("reads loops: only a listed name is validated, and a run-time add needs a run-time validate", () => {
    const add = "ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID;";
    const loop = (names: string) =>
      `FOR r IN SELECT * FROM (VALUES ${names}) v(tbl, con) LOOP EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', r.tbl, r.con); END LOOP;`;
    const addLoop = "EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%s) NOT VALID', r.tbl, r.con, r.expr);";
    const run = (...sql: string[]) => [...leftNotValid(sql.map((s, i) => ({ name: `${i}`, sql: s }))).keys()];
    expect(run(`${add} ${loop("('t', 'c')")}`)).toEqual([]);
    expect(run(`${add} ${loop("('t', 'other')")}`)).toEqual(["c"]);
    expect(run(`IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'c') THEN ${add} END IF; ${loop("('t', 'other')")}`)).toEqual(["c"]);
    expect(run(addLoop)).toEqual(["a run-time name in 0"]);
    expect(run(`${addLoop} ${loop("('t', 'c')")}`)).toEqual([]);
  });
});
