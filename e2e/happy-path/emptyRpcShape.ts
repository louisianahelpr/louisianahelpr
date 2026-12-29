/**
 * What an RPC answers when there is nothing to answer with, in the shape production sends.
 *
 * The mock answered every RPC it has no rows for with `null`. PostgREST never does that for a function that returns
 * rows: it sends `[]`. So the empty-state sweep reported crashes no member can meet (`null.length` on a new member's
 * Home, `null.lines` in admin Analytics), and stayed red from 2026-12-26 (nightly-red #4733) hiding any real one.
 * Which functions return rows is read from the generated types, so a new one is right the day it lands.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** RPCs that always return one object: production's answer with no data in it. */
const EMPTY_OBJECTS: Record<string, unknown> = {
  // admin_declutter_money (20261228101748) builds both lists with COALESCE(..., '[]').
  admin_declutter_money: { lines: [], active: [] },
};

/** Names of the functions whose generated `Returns` is a list of rows. */
export function rowReturningRpcs(types: string): Set<string> {
  const from = types.indexOf("\n    Functions: {", types.indexOf("\n  public: {"));
  if (from < 0) throw new Error("the generated types hold no public Functions block");
  const out = new Set<string>();
  const block = types.slice(from, types.indexOf("\n    Enums: {", from));
  const starts = [...block.matchAll(/\n {6}(\w+):/g)];
  starts.forEach((m, i) => {
    if (/Returns: \{[^{}]*\}\[\]/.test(block.slice(m.index, starts[i + 1]?.index))) out.add(m[1]);
  });
  return out;
}

let rows: Set<string> | null = null;

export function emptyRpcAnswer(name: string): unknown {
  if (name in EMPTY_OBJECTS) return EMPTY_OBJECTS[name];
  rows ??= rowReturningRpcs(readFileSync(resolve(process.cwd(), "src/integrations/supabase/types.ts"), "utf8"));
  return rows.has(name) ? [] : null;
}
