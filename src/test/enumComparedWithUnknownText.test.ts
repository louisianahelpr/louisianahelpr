/**
 * CLASS GUARD (W-SEEN, 2026-12-29): no SQL function compares an enum column
 * with a word the enum does not have.
 *
 * WHY. mark_applications_viewed asked `status IN ('pending', 'countered')`.
 * applications.status is an enum of pending / accepted / rejected, so Postgres
 * could not read 'countered' and the WHOLE call failed with 22P02, every time:
 * 0 of 622 applications were ever marked seen. plpgsql compiles a body only
 * when that line runs, so no deploy and no lint said a word.
 *
 * HOW. Every effective function (effectiveDefs replays the migrations) is read
 * with comments blanked. Each `<column> =|<>|IN|IS DISTINCT FROM 'words'` whose
 * column resolves to an enum is checked: through the table or alias in the
 * nearest enclosing FROM / UPDATE / JOIN, a plpgsql variable declared with the
 * enum or as a row of the table or filled `INTO v FROM table`, or NEW / OLD in
 * a trigger. A cast to text (`status::text = '...'`) compares text and passes.
 * The enum's words and the columns that use them come from types.ts.
 *
 * @mutate supabase/migrations/20261229051030_enum_words_that_exist.sql |     AND status = 'pending'\n |     AND status IN ('pending', 'countered')\n
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Constants } from "@/integrations/supabase/types";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";
import { bodyOf, triggerInventory } from "./helpers/migrationTriggers";

const ROOT = resolve(__dirname, "..", "..");
const DIR = resolve(ROOT, "supabase/migrations");
const TYPES = readFileSync(resolve(ROOT, "src/integrations/supabase/types.ts"), "utf8");

/** enum name -> its words. */
function readEnums(): Map<string, Set<string>> {
  const at = TYPES.indexOf("    Enums: {", TYPES.indexOf("  public: {"));
  const block = TYPES.slice(at, TYPES.indexOf("\n    }", at));
  const out = new Map<string, Set<string>>();
  for (const m of block.matchAll(/\n {6}(\w+):([\s\S]*?)(?=\n {6}\w+:|$)/g)) {
    out.set(m[1], new Set([...m[2].matchAll(/"([^"]+)"/g)].map((w) => w[1])));
  }
  return out;
}

/** table or view -> column -> enum name, or null for a column that is not an enum. */
function readColumns(): Map<string, Map<string, string | null>> {
  const from = TYPES.indexOf("    Tables: {", TYPES.indexOf("  public: {"));
  const block = TYPES.slice(from, TYPES.indexOf("    Functions: {", from));
  const out = new Map<string, Map<string, string | null>>();
  for (const m of block.matchAll(/\n {6}(\w+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/g)) {
    const cols = new Map<string, string | null>();
    for (const c of m[2].matchAll(/(?:^|\n) {10}(\w+)\??:([\s\S]*?)(?=\n {10}\w+\??:|$)/g)) {
      cols.set(c[1], /\["Enums"\]\["(\w+)"\]/.exec(c[2])?.[1] ?? null);
    }
    out.set(m[1], cols);
  }
  return out;
}

const ENUMS = readEnums();
const COLUMNS = readColumns();
const ENUM_COLUMNS = new Set([...COLUMNS.values()].flatMap((c) => [...c].filter(([, e]) => e).map(([n]) => n)));

const NOT_ALIAS = /^(?:set|where|on|join|left|right|inner|outer|full|cross|group|order|limit|for|into|loop|returning|using|union|as|natural|having|values|and|or|then|lateral|except|intersect|offset|window|default)$/i;

/** alias (and table name) -> table, for the FROM/JOIN/UPDATE items of one text. */
function aliasesIn(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const ITEM = /(?:\b(?:from|join|update|using)\s+(?:only\s+)?|,\s*)(?:public\.)?"?(\w+)"?(?:\s+(?:as\s+)?(\w+))?/gi;
  for (const m of text.matchAll(ITEM)) {
    const table = m[1].toLowerCase();
    if (!COLUMNS.has(table)) continue;
    out.set(table, table);
    if (m[2] && !NOT_ALIAS.test(m[2])) out.set(m[2].toLowerCase(), table);
  }
  return out;
}

/** Blank every parenthesised group of `s`, keeping offsets, so only the top level is read. */
function topLevel(s: string): string {
  let depth = 0;
  let out = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    out += depth > 0 ? " " : ch;
    if (ch === ")") depth = Math.max(0, depth - 1);
  }
  return out;
}

/** The statement at `at`, then each enclosing scope from the inside out (each without its own nested groups). */
function scopesAt(body: string, at: number): string[] {
  const start = body.lastIndexOf(";", at) + 1;
  const semi = body.indexOf(";", at);
  const end = semi < 0 ? body.length : semi;
  const out: string[] = [];
  let lo = at;
  let hi = at;
  for (;;) {
    let depth = 0;
    let l = lo - 1;
    for (; l >= start; l--) {
      if (body[l] === ")") depth++;
      else if (body[l] === "(" && depth-- === 0) break;
    }
    depth = 0;
    let h = hi;
    for (; h < end; h++) {
      if (body[h] === "(") depth++;
      else if (body[h] === ")" && depth-- === 0) break;
    }
    out.push(topLevel(body.slice(Math.max(l + 1, start), h)));
    if (l < start) return out;
    lo = l;
    hi = h + 1;
  }
}

export interface Hit {
  column: string;
  enumName: string;
  words: string[];
  unknown: string[];
}

/** Every enum comparison in one function; `triggerTable` is the table NEW/OLD belong to. */
export function enumComparisons(stmt: string, triggerTables: string[] = []): Hit[] {
  const code = blankSqlComments(stmt);
  const body = bodyOf(stmt);
  const out: Hit[] = [];
  const COMPARE =
    /(?:\b(\w+)\.)?\b(\w+)\s*(?:=|<>|!=|\bNOT\s+IN\b|\bIN\b|\bIS\s+(?:NOT\s+)?DISTINCT\s+FROM\b)\s*(\(\s*'[^()]*\)|'[^']*'(?!\s*\|\|))/gi;
  for (const m of body.matchAll(COMPARE)) {
    const owner = m[1]?.toLowerCase();
    const column = m[2].toLowerCase();
    const enumName = resolveEnum(code, body, m.index!, owner, column, triggerTables);
    if (!enumName) continue;
    const words = [...m[3].matchAll(/'([^']*)'(?!\s*::\s*text)/g)].map((w) => w[1]);
    out.push({ column: m[0].split(/\s/)[0], enumName, words, unknown: words.filter((w) => !ENUMS.get(enumName)!.has(w)) });
  }
  return out;
}

function resolveEnum(code: string, body: string, at: number, owner: string | undefined, column: string, triggerTables: string[]): string | null {
  const columnOf = (table: string | undefined) => (table ? COLUMNS.get(table)?.get(column) : undefined);
  if (!owner) {
    // A variable or argument declared with the enum itself.
    const declared = new RegExp(`\\b${column}\\s+(?:constant\\s+)?(?:public\\.)?(\\w+)`, "gi");
    for (const d of code.matchAll(declared)) if (ENUMS.has(d[1].toLowerCase())) return d[1].toLowerCase();
    if (!ENUM_COLUMNS.has(column)) return null;
    for (const scope of scopesAt(body, at)) {
      const kinds = [...new Set(aliasesIn(scope).values())].map(columnOf).filter((k) => k !== undefined);
      if (kinds.length) return kinds.every((k) => k === kinds[0]) ? kinds[0]! : null;
    }
    return null;
  }
  if (!ENUM_COLUMNS.has(column)) return null;
  if (owner === "new" || owner === "old") {
    const kinds = triggerTables.map(columnOf);
    return kinds.find((k) => k) ?? null;
  }
  for (const scope of scopesAt(body, at)) {
    const table = aliasesIn(scope).get(owner);
    if (table) return columnOf(table) ?? null;
  }
  const row = new RegExp(`\\b${owner}\\s+(?:public\\.)?(\\w+)(?:%ROWTYPE)?\\s*[;:,)]`, "i").exec(code)?.[1]?.toLowerCase();
  if (row && COLUMNS.has(row)) return columnOf(row) ?? null;
  // The newest `SELECT ... INTO owner FROM table` or `FOR owner IN SELECT ... FROM table` before this line.
  const before = body.slice(0, at);
  const fills = [...before.matchAll(new RegExp(`(?:\\binto\\s+(?:strict\\s+)?${owner}\\b|\\bfor\\s+${owner}\\s+in\\b)`, "gi"))];
  const fill = fills[fills.length - 1];
  if (!fill) return null;
  const semi = body.indexOf(";", fill.index!);
  const statement = topLevel(body.slice(body.lastIndexOf(";", fill.index!) + 1, semi < 0 ? body.length : semi));
  const kinds = [...new Set(aliasesIn(statement).values())].map(columnOf).filter((k) => k !== undefined);
  return kinds.length && kinds.every((k) => k === kinds[0]) ? kinds[0]! : null;
}

const defs = effectiveDefs(DIR);
const triggers = triggerInventory(migrationFiles(DIR).map((f) => ({ name: f, sql: readFileSync(resolve(DIR, f), "utf8") })));
const tablesOf = (fn: string) => [...triggers.values()].filter((t) => t.fn === fn).map((t) => t.table);

describe("an enum column is only compared with words the enum has", () => {
  const all = [...defs].flatMap(([name, d]) => enumComparisons(d.stmt, tablesOf(name)).map((h) => ({ name, file: d.file, ...h })));

  it("reads the enums, their columns and a real number of comparisons", () => {
    for (const [name, words] of Object.entries(Constants.public.Enums)) expect(ENUMS.get(name), name).toEqual(new Set<string>(words));
    expect(COLUMNS.get("applications")!.get("status")).toBe("application_status");
    expect(COLUMNS.get("jobs")!.get("status")).toBe("job_status");
    expect(all.length).toBeGreaterThan(300);
    expect(all.some((h) => h.name === "mark_applications_viewed")).toBe(true);
  });

  it("no function names a word its enum lacks", () => {
    expect(all.filter((h) => h.unknown.length).map((h) => `${h.name} (${h.file}): ${h.column} vs ${h.unknown.join(", ")}`)).toEqual([]);
  });

  it("sees each way a function reaches the column", () => {
    const fn = (decl: string, body: string) => `CREATE FUNCTION public.f() RETURNS void AS $f$\nDECLARE ${decl}\nBEGIN\n${body}\nEND $f$;`;
    const bad = (stmt: string, tables: string[] = []) => enumComparisons(stmt, tables).flatMap((h) => h.unknown);
    expect(bad(fn("", "UPDATE public.applications SET x = 1 WHERE status IN ('pending', 'countered');"))).toEqual(["countered"]);
    expect(bad(fn("", "PERFORM 1 FROM jobs j JOIN applications a ON a.job_id = j.id WHERE a.status = 'open';"))).toEqual(["open"]);
    expect(bad(fn("v public.jobs%ROWTYPE;", "IF v.status = 'hired' THEN RETURN; END IF;"))).toEqual(["hired"]);
    expect(bad(fn("v record;", "SELECT * INTO v FROM public.jobs WHERE id = p; IF v.status <> 'hired' THEN RETURN; END IF;"))).toEqual(["hired"]);
    expect(bad(fn("", "IF NEW.status = 'hired' THEN RETURN NEW; END IF;"), ["jobs"])).toEqual(["hired"]);
    expect(bad(fn("v_s public.job_status;", "IF v_s = 'hired' THEN RETURN; END IF;"))).toEqual(["hired"]);
    // Text is text, and another table's status is not this enum.
    expect(bad(fn("", "PERFORM 1 FROM applications a WHERE a.status::text = 'countered';"))).toEqual([]);
    expect(bad(fn("", "PERFORM 1 FROM jobs j WHERE EXISTS (SELECT 1 FROM disputes WHERE status = 'withdrawn');"))).toEqual([]);
  });
});
