/**
 * The RPCs the prod a11y sweep may call: every public function whose NEWEST
 * effective definition (src/test/helpers/effectiveFunctionDefs.ts replays
 * every migration in order, rewrites and DROPs included) is declared STABLE or
 * IMMUTABLE. Postgres refuses INSERT/UPDATE/DELETE inside a non-volatile
 * plpgsql or SQL function ("... is not allowed in a non-volatile function"),
 * so a STABLE/IMMUTABLE RPC reads only. Everything else (VOLATILE, which is
 * also the default when no keyword is given) is aborted by
 * e2e/a11y-prod/abortProdWrites.ts.
 *
 * Derived at run time from supabase/migrations, so a function redefined as
 * VOLATILE drops out of the list on the next run with nothing to update by
 * hand. Guard: src/test/a11yProdSweepAbortsWrites.test.ts.
 *
 * `ALTER FUNCTION name(args) STABLE|IMMUTABLE|VOLATILE;` after that definition
 * counts too (the first was 20261229040413); the guard fails on an ALTER that
 * changes volatility in any other shape, because this parser would not see it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defArgCount, effectiveDefs, migrationFiles, signatureArgCount } from "../../src/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../../src/test/helpers/blankNonCode";

export type Volatility = "stable" | "immutable" | "volatile";

/**
 * Volatility declared by one CREATE FUNCTION statement. The body (the first
 * dollar-quoted block, any tag) and single-quoted strings are removed first,
 * so a word inside the code ("-- stable order", 'volatile') never counts.
 */
export function volatilityOf(stmt: string): Volatility {
  let s = blankSqlComments(stmt);
  const open = /\$([A-Za-z_]\w*)?\$/.exec(s);
  if (open) {
    const tag = open[0];
    const close = s.indexOf(tag, open.index + tag.length);
    s = s.slice(0, open.index) + " " + (close >= 0 ? s.slice(close + tag.length) : "");
  }
  s = s.replace(/'(?:[^']|'')*'/g, "''");
  const m = /\b(stable|immutable|volatile)\b/i.exec(s);
  return m ? (m[1].toLowerCase() as Volatility) : "volatile";
}

/** Every `ALTER FUNCTION name(args) <volatility>;` in one migration, with its offset. Comments never count. */
export function volatilityAlters(sql: string): { name: string; argCount: number; volatility: Volatility; index: number }[] {
  return [...blankSqlComments(sql).matchAll(/\balter\s+function\s+(?:public\.)?"?(\w+)"?\s*\(([^()]*)\)\s+(stable|immutable|volatile)\s*;/gi)]
    .map((m) => ({ name: m[1].toLowerCase(), argCount: signatureArgCount(m[2]), volatility: m[3].toLowerCase() as Volatility, index: m.index! }));
}

/** The real tree's answer, worked out once per process: replaying every migration takes seconds. */
let realTree: ReadonlyMap<string, Volatility> | undefined;

/**
 * name -> volatility, for every function the migrations leave defined. Only the
 * default (the real tree) is remembered; a directory passed in is read each time.
 */
export function rpcVolatility(dir?: string): ReadonlyMap<string, Volatility> {
  if (dir === undefined && realTree) return realTree;
  const out = new Map<string, Volatility>();
  const from = dir ?? join(process.cwd(), "supabase", "migrations");
  const defs = effectiveDefs(from);
  for (const [name, def] of defs) out.set(name, volatilityOf(def.stmt));
  for (const file of migrationFiles(from)) {
    for (const a of volatilityAlters(readFileSync(join(from, file), "utf8"))) {
      const def = defs.get(a.name);
      // An ALTER before the newest CREATE is undone by it (a CREATE OR REPLACE with no keyword is VOLATILE again).
      if (!def || file < def.file || (file === def.file && a.index < def.index)) continue;
      // Another overload's ALTER never opens this one; one that says VOLATILE always closes it.
      if (a.volatility !== "volatile" && defArgCount(def.stmt) !== a.argCount) continue;
      out.set(a.name, a.volatility);
    }
  }
  if (dir === undefined) realTree = out;
  return out;
}

/** The RPC names the sweep lets through: STABLE or IMMUTABLE only. */
export function readOnlyRpcNames(dir?: string): Set<string> {
  const out = new Set<string>();
  for (const [name, v] of rpcVolatility(dir)) if (v !== "volatile") out.add(name);
  return out;
}
