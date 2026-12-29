// The inventory behind rpcErrorCopyCoverage.test.ts, built from the repo
// itself rather than from any list a person keeps:
//
//   client side   every `<x>.rpc("name", …)` call in non-test source under src/,
//                 found by walking the TypeScript AST (so a call quoted in a
//                 comment is not a call, and a multi-line call still is);
//   server side   the LATEST definition of every public function in
//                 supabase/migrations (filename order = apply order), and the
//                 custom codes its body raises — plus the codes of every
//                 migration-defined function it calls, transitively, because
//                 an exception raised three frames down reaches the client
//                 exactly as if the RPC had raised it itself
//                 (helper_abort_job → rpc_open_dispute → open_dispute_as →
//                 'job_already_completed' is the case this was built for).
//
// A "code" is a RAISE message that is a bare snake_case identifier
// ('not_abortable'), i.e. written for a program to match, not for a person to
// read. Prose messages ('job not found') are a different class and out of
// scope here. BEFORE INSERT / UPDATE row triggers on the tables a function
// writes ARE followed (latestBeforeWriteTriggers): a code such a trigger raises
// aborts the RPC's statement and reaches the client exactly as the RPC's own
// would (refuse_continue_day_while_refund_live → propose_job_continue_day's
// 'continue_day_refund_open' is the case this was added for, 2026-11-08).
// AFTER, DELETE and statement triggers are not followed.
import ts from "typescript";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { walkSource, readSource } from "./walkSource";
import { blankSqlComments } from "./blankNonCode";
import { readdirSync } from "./trackedFiles";

export type RpcCall = { file: string; line: number };

const isTestPath = (rel: string) =>
  /\.(test|spec)\.tsx?$/.test(rel) || rel.endsWith(".d.ts") || /(^|\/)(test|__tests__|tests)\//.test(rel);

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function stringArg(node: ts.Expression | undefined): string | null {
  // `"name" as never` (an RPC the generated types do not know yet) is still a
  // literal name.
  while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node))) {
    node = node.expression;
  }
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

/**
 * Calls in `text` to a function or method named `callee` whose first argument
 * is a string literal, returned as that literal. `dynamic` counts calls whose
 * first argument is not a literal (an RPC name the inventory cannot see).
 */
function literalCalls(file: string, text: string, callee: string): { names: string[]; dynamic: number; lines: number[] } {
  const sf = parse(file, text);
  const names: string[] = [];
  const lines: number[] = [];
  let dynamic = 0;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const e = node.expression;
      const name = ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : null;
      if (name === callee) {
        const lit = stringArg(node.arguments[0]);
        if (lit === null) dynamic += 1;
        else {
          names.push(lit);
          lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { names, dynamic, lines };
}

/** Every client `.rpc("name")` call in non-test source, keyed by RPC name. */
export function clientRpcCalls(root: string): { calls: Map<string, RpcCall[]>; dynamic: RpcCall[] } {
  const calls = new Map<string, RpcCall[]>();
  const dynamic: RpcCall[] = [];
  for (const abs of walkSource([join(root, "src")])) {
    const rel = relative(root, abs);
    if (isTestPath(rel)) continue;
    const text = readSource(abs);
    if (!text || !text.includes("rpc")) continue;
    // Only property calls count as RPCs: `supabase.rpc(…)`, `client.rpc(…)`.
    const sf = parse(abs, text);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "rpc") {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const lit = stringArg(node.arguments[0]);
        if (lit === null) dynamic.push({ file: rel, line });
        else {
          if (!calls.has(lit)) calls.set(lit, []);
          calls.get(lit)!.push({ file: rel, line });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { calls, dynamic };
}

/** SQL with line and block comments removed, so a header that quotes a
 *  definition or a RAISE is not mistaken for one. */
function stripSqlComments(sql: string): string {
  // SQL: `--` to EOL, NESTING block comments, '' quote escaping, and $tag$ bodies
  // that must be recursed into rather than skipped. A naive pair of regexes gets all
  // four wrong and also collapses to a space, shifting every later offset. (2026-09-21)
  return blankSqlComments(sql);
}

export type FunctionDef = { file: string; body: string };

/**
 * The latest definition of every public function, in migration apply order. A
 * function whose most recent event is a DROP with no later CREATE is absent.
 */
export function latestFunctionDefs(migrationsDir: string): Map<string, FunctionDef> {
  const defs = new Map<string, FunctionDef>();
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const event =
    /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:"?public"?\.)?"?(\w+)"?\s*\([\s\S]*?\bAS\s+(\$\w*\$)([\s\S]*?)\2|DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:"?public"?\.)?"?(\w+)"?/gi;
  for (const f of files) {
    const sql = stripSqlComments(readFileSync(join(migrationsDir, f), "utf8"));
    for (const m of sql.matchAll(event)) {
      if (m[1]) defs.set(m[1], { file: f, body: m[3] });
      else if (m[4]) defs.delete(m[4]);
    }
  }
  return defs;
}

const CODE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

/** The snake_case codes a function body raises directly. */
export function raisedCodes(body: string): string[] {
  const out = new Set<string>();
  const src = stripSqlComments(body);
  const patterns = [
    /RAISE\s+(?:EXCEPTION\s+)?'((?:[^']|'')*)'/gi,
    /RAISE\s+(?:EXCEPTION\s+)?USING[^;]*?\bMESSAGE\s*=\s*'((?:[^']|'')*)'/gi,
  ];
  for (const re of patterns) for (const m of src.matchAll(re)) if (CODE.test(m[1])) out.add(m[1]);
  return [...out];
}

/** A BEFORE row trigger on INSERT and/or UPDATE: its events, the UPDATE OF columns (null: any update), its function. */
export type BeforeWriteTrigger = { insert: boolean; update: boolean; columns: string[] | null; fn: string };

/**
 * table → its LATEST BEFORE INSERT / BEFORE UPDATE row triggers, in migration apply order. A trigger whose most recent
 * event is a DROP TRIGGER with no later CREATE is absent; a later CREATE of the same (table, name) replaces it.
 */
export function latestBeforeWriteTriggers(migrationsDir: string): Map<string, BeforeWriteTrigger[]> {
  const byKey = new Map<string, { table: string; t: BeforeWriteTrigger }>();
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const event =
    /CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+"?(\w+)"?\s+(BEFORE|AFTER|INSTEAD\s+OF)\s+([\s\S]*?)\s+ON\s+(?:"?public"?\.)?"?(\w+)"?([\s\S]*?)EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:"?public"?\.)?"?(\w+)"?\s*\(|DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?\s+ON\s+(?:"?public"?\.)?"?(\w+)"?/gi;
  for (const f of files) {
    const sql = stripSqlComments(readFileSync(join(migrationsDir, f), "utf8"));
    for (const m of sql.matchAll(event)) {
      if (m[1]) {
        const key = `${m[4].toLowerCase()}.${m[1].toLowerCase()}`;
        const events = m[3];
        const insert = /\bINSERT\b/i.test(events);
        const update = /\bUPDATE\b/i.test(events);
        const of = /\bUPDATE\s+OF\s+([\w\s,"]+?)(?=\s+OR\b|$)/i.exec(events);
        const columns = of ? of[1].split(",").map((c) => c.replace(/"/g, "").trim().toLowerCase()).filter(Boolean) : null;
        const rowLevel = !/FOR\s+EACH\s+STATEMENT/i.test(m[5]);
        if (/^BEFORE$/i.test(m[2]) && (insert || update) && rowLevel) byKey.set(key, { table: m[4].toLowerCase(), t: { insert, update, columns, fn: m[6] } });
        else byKey.delete(key);
      } else if (m[7]) byKey.delete(`${m[8].toLowerCase()}.${m[7].toLowerCase()}`);
    }
  }
  const out = new Map<string, BeforeWriteTrigger[]>();
  for (const { table, t } of byKey.values()) {
    if (!out.has(table)) out.set(table, []);
    out.get(table)!.push(t);
  }
  return out;
}

/** The writes a function body makes: each INSERT INTO a table, and each UPDATE of a table with the columns it SETs. */
export function bodyWrites(body: string): Array<{ table: string; op: "insert" | "update"; columns: string[] }> {
  const src = stripSqlComments(body);
  const out: Array<{ table: string; op: "insert" | "update"; columns: string[] }> = [];
  for (const m of src.matchAll(/\bINSERT\s+INTO\s+(?:"?public"?\.)?"?(\w+)"?/gi)) out.push({ table: m[1].toLowerCase(), op: "insert", columns: [] });
  for (const m of src.matchAll(/\bUPDATE\s+(?:ONLY\s+)?(?:"?public"?\.)?"?(\w+)"?(?:\s+(?:AS\s+)?\w+)?\s+SET\s+([\s\S]*?)(?:\bWHERE\b|\bFROM\b|\bRETURNING\b|;)/gi)) {
    const columns = [...m[2].matchAll(/(?:^|,)\s*(?:\w+\.)?"?(\w+)"?\s*=/g)].map((c) => c[1].toLowerCase());
    out.push({ table: m[1].toLowerCase(), op: "update", columns });
  }
  return out;
}

/**
 * code → the function that raises it, for `rpc` and everything it calls, transitively. With `triggers`, also the codes
 * of each BEFORE row trigger that fires on a write one of those functions makes: the event matches (INSERT / UPDATE),
 * and an `UPDATE OF` trigger fires only when the UPDATE sets one of its columns. A trigger is a LEAF: its own calls and
 * writes are not followed (that closure named 4,578 (rpc, code) pairs, 2026-11-08, almost all unreachable).
 */
export function codesReachableFrom(rpc: string, defs: Map<string, FunctionDef>, triggers?: Map<string, BeforeWriteTrigger[]>): Map<string, string> {
  const codes = new Map<string, string>();
  const seen = new Set<string>();
  const queue = [rpc];
  const fired = new Set<string>();
  while (queue.length) {
    const fn = queue.shift()!;
    if (seen.has(fn)) continue;
    seen.add(fn);
    const def = defs.get(fn);
    if (!def) continue;
    for (const code of raisedCodes(def.body)) if (!codes.has(code)) codes.set(code, fn);
    for (const m of stripSqlComments(def.body).matchAll(/\b(?:public\.)?(\w+)\s*\(/g)) {
      if (defs.has(m[1]) && !seen.has(m[1])) queue.push(m[1]);
    }
    if (!triggers) continue;
    for (const w of bodyWrites(def.body)) {
      for (const t of triggers.get(w.table) ?? []) {
        const fires = w.op === "insert" ? t.insert : t.update && (t.columns === null || t.columns.some((c) => w.columns.includes(c)));
        if (fires) fired.add(t.fn);
      }
    }
  }
  for (const t of fired) {
    const def = defs.get(t);
    if (def) for (const code of raisedCodes(def.body)) if (!codes.has(code)) codes.set(code, t);
  }
  return codes;
}

/**
 * Whether EXECUTE on `fn` is revoked from anon: the last GRANT/REVOKE on the
 * function that names anon is a REVOKE. A signed-out caller is then refused
 * with 42501 before the body runs, so the body's own `auth.uid() IS NULL`
 * branch ('not_authenticated') cannot be reached through the API.
 */
export function anonExecuteRevoked(fn: string, migrationsDir: string): boolean {
  const stmt = new RegExp(`\\b(GRANT|REVOKE)\\b[^;]*?ON\\s+FUNCTION\\s+(?:public\\.)?${fn}\\s*\\([^;]*;`, "gi");
  let last: "GRANT" | "REVOKE" | null = null;
  for (const { statements, allFunctions } of anonGrants(migrationsDir)) {
    for (const s of statements) for (const m of s.matchAll(stmt)) last = m[1].toUpperCase() as "GRANT" | "REVOKE";
    if (allFunctions) last = "GRANT";
  }
  return last === "REVOKE";
}

/**
 * Each migration's GRANT and REVOKE statements that name anon, in order, read ONCE: asked per function it read and
 * stripped every migration again (24 functions, 19 s here and past 90 s in CI's coverage run, 2026-12-28).
 */
const grantsOf = new Map<string, { statements: string[]; allFunctions: boolean }[]>();
function anonGrants(migrationsDir: string): { statements: string[]; allFunctions: boolean }[] {
  const known = grantsOf.get(migrationsDir);
  if (known) return known;
  const read = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort().map((f) => {
    const sql = stripSqlComments(readFileSync(join(migrationsDir, f), "utf8"));
    return {
      statements: [...sql.matchAll(/\b(?:GRANT|REVOKE)\b[^;]*;/gi)].map((m) => m[0]).filter((s) => /\banon\b/i.test(s)),
      allFunctions: /GRANT[^;]*ON\s+ALL\s+FUNCTIONS\s+IN\s+SCHEMA\s+public[^;]*\banon\b/i.test(sql),
    };
  });
  grantsOf.set(migrationsDir, read);
  return read;
}

export type Allowlist = Record<string, Record<string, { reason: string; anonRevoked?: true }>>;
export type CopyTable = Record<string, Record<string, string>>;

/** Every (rpc, code) the inventory holds that has neither copy nor an allowlist entry. */
export function findUnmapped(
  inventory: Map<string, Map<string, string>>,
  copy: CopyTable,
  allow: Allowlist,
): string[] {
  const out: string[] = [];
  for (const [rpc, codes] of inventory) {
    for (const [code, via] of codes) {
      if (copy[rpc]?.[code] || allow[rpc]?.[code]) continue;
      out.push(`${rpc}: '${code}'${via === rpc ? "" : ` (raised by ${via})`}`);
    }
  }
  return out.sort();
}

/**
 * Call sites that call an RPC with copy but do not read it: each `.rpc("X")`
 * in a file needs its own `rpcErrorMessage("X", …)` or `rpcErrorCode("X", …)`
 * in that file. A second call added beside a wired one fails the count.
 */
export function findUnwired(
  calls: Map<string, RpcCall[]>,
  copy: CopyTable,
  sourceOf: (file: string) => string,
): string[] {
  const out: string[] = [];
  for (const [rpc, sites] of calls) {
    if (!copy[rpc] || Object.keys(copy[rpc]).length === 0) continue;
    const perFile = new Map<string, RpcCall[]>();
    for (const s of sites) perFile.set(s.file, [...(perFile.get(s.file) ?? []), s]);
    for (const [file, fileSites] of perFile) {
      const text = sourceOf(file);
      const reads =
        literalCalls(file, text, "rpcErrorMessage").names.filter((n) => n === rpc).length +
        literalCalls(file, text, "rpcErrorCode").names.filter((n) => n === rpc).length;
      if (reads < fileSites.length) {
        out.push(
          `${file}:${fileSites.map((s) => s.line).join(",")} calls ${rpc} ${fileSites.length}x but reads its copy ${reads}x`,
        );
      }
    }
  }
  return out.sort();
}
