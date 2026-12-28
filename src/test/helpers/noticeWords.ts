/*
 * MNO-14: THE ENGLISH EVERY MEMBER'S NOTICE IS MADE OF, read off the functions that write notification rows.
 *
 * A title or message is written as one or more pieces ('Your job "' || v_title || '" was cancelled.', format('%s ...'),
 * `${name} ...`). Each piece of prose comes back with its producer, so a guard can ask whether noticeEs.ts knows it.
 *
 *   SQL   every INSERT INTO notifications in a function's effective definition: the literals in the statement, and those
 *         ever given to a variable it names. A function that inserts its own p_title / p_message / p_body is a helper:
 *         the literals its callers hand it are read instead.
 *   edge  every object literal with user_id, title and message (parsed, not matched), and the same-file constants it names.
 *
 * Left out: a row for the admins (read off the statement), links, codes and date formats. Not seen: words an edge
 * function imports from another file (refundNotice.ts has its own guard, refundNoticeInSpanish.test.ts), and a
 * definition patched in place by replace() on pg_get_functiondef (effectiveFunctionDefs.ts).
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { blankSqlComments } from "./blankNonCode";
import { effectiveDefs } from "./effectiveFunctionDefs";
import { walkSource } from "./walkSource";

export interface NoticePiece { producer: string; words: string }

const HAS_PROSE = /[A-Za-z][A-Za-z']*[,.:;]* +[A-Za-z][a-z']*/;
const DATE_FORMAT = /\bFM[A-Z]|HH12|\bDy\b|\bMon D/;
const pieces = (literal: string, holes?: RegExp): string[] =>
  (holes ? literal.split(holes) : [literal]).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => HAS_PROSE.test(p) && !DATE_FORMAT.test(p));

// ── SQL ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The body with every '...' literal swapped for \u27E6n\u27E7, so a quote or a ; inside words can't break the reading. */
function hollow(stmt: string): { code: string; literals: string[] } {
  const literals: string[] = [];
  const code = blankSqlComments(stmt).replace(/'((?:[^']|'')*)'/g, (_, s: string) => `\u27E6${literals.push(s.replace(/''/g, "'")) - 1}\u27E7`);
  return { code, literals };
}
const literalsOf = (code: string, literals: string[]) => [...code.matchAll(/\u27E6(\d+)\u27E7/g)].map((m) => literals[Number(m[1])]);
/** From `at` to the end of that statement. */
const statement = (code: string, at: number) => code.slice(at, (code.indexOf(";", at) + 1 || code.length + 1) - 1);

const INSERT = /\binsert\s+into\s+(?:public\s*\.\s*)?"?notifications"?\s*\(/gi;
const ADMIN = /\buser_roles\b|\badmin_ids?\b|\bv_admin\b/i;
const SQL_HOLES = /%(?:\d\$)?[sIL]/;

/** The literals of `code`, and of everything ever put in a variable it names (two steps is as deep as any producer goes). */
function wordsBehind(whole: string, code: string, literals: string[], depth = 2): string[] {
  const out = literalsOf(code, literals);
  if (depth === 0) return out;
  for (const v of new Set([...code.matchAll(/\bv_\w+\b/g)].map((m) => m[0]))) {
    for (const m of whole.matchAll(new RegExp(`\\b${v}\\b(?:\\s+text)?\\s*:=`, "g"))) out.push(...wordsBehind(whole, statement(whole, m.index! + m[0].length), literals, depth - 1));
    for (const m of whole.matchAll(new RegExp(`\\binto\\s+(?:strict\\s+)?(?:\\w+\\s*,\\s*)*${v}\\b`, "gi"))) {
      out.push(...literalsOf(whole.slice(whole.lastIndexOf(";", m.index!) + 1, m.index!), literals));
    }
  }
  return out;
}

function sqlPieces(root: string): NoticePiece[] {
  const defs = [...effectiveDefs(join(root, "supabase", "migrations"))].map(([name, d]) => ({ name, ...hollow(d.stmt) }));
  const out: NoticePiece[] = [];
  const helpers = new Set<string>();
  const add = (name: string, ls: string[]) => { for (const l of ls) for (const words of pieces(l, SQL_HOLES)) out.push({ producer: `sql:${name}`, words }); };
  for (const { name, code, literals } of defs) {
    for (const m of code.matchAll(INSERT)) {
      const row = statement(code, m.index!);
      const loop = code.slice(0, m.index!).match(/\bfor\s+(\w+)\s+in\b(?:(?!\bfor\s+\w+\s+in\b)[\s\S])*?\bloop\b(?![\s\S]*\bend\s+loop\b)[\s\S]*$/i);
      if (ADMIN.test(row) || (loop && ADMIN.test(loop[0].split(/\bloop\b/i)[0]) && new RegExp(`\\b${loop[1]}\\b`).test(row))) continue;
      if (/\bp_(title|message|body)\b/.test(row)) helpers.add(name);
      add(name, wordsBehind(code, row, literals));
    }
  }
  const calls = new RegExp(`(?<!function\\s+(?:public\\.)?)\\b(${[...helpers].join("|")})\\s*\\(`, "gi");
  if (helpers.size > 0) for (const { name, code, literals } of defs) {
    for (const m of code.matchAll(calls)) {
      const before = code.slice(Math.max(0, m.index! - 40), m.index!);
      const call = statement(code, m.index!);
      if (!/function\s+(public\.)?$/i.test(before) && !ADMIN.test(call)) add(name, wordsBehind(code, call, literals));
    }
  }
  return out;
}

// ── Edge functions ───────────────────────────────────────────────────────────────────────────────────────────────────

function edgePieces(root: string): NoticePiece[] {
  const base = join(root, "supabase", "functions");
  const out: NoticePiece[] = [];
  for (const file of walkSource([base])) {
    const rel = relative(base, file).replace(/\\/g, "/");
    if (/(^|\/)(_test|tests?)\/|\.test\.tsx?$|_test\.tsx?$/.test(rel)) continue;
    const text = readFileSync(file, "utf8");
    if (!/notification/i.test(text)) continue;
    const src = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    const consts = new Map<string, ts.Node[]>();
    const collect = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) consts.set(n.name.text, [...(consts.get(n.name.text) ?? []), n.initializer]);
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) consts.set(n.left.text, [...(consts.get(n.left.text) ?? []), n.right]);
      ts.forEachChild(n, collect);
    };
    collect(src);
    const say = (n: ts.Node, depth: number): void => {
      if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) {
        for (const words of pieces(n.text)) out.push({ producer: `edge:${rel.replace(/(\/index)?\.ts$/, "")}`, words });
      } else if (ts.isIdentifier(n)) {
        if (depth > 0) for (const c of consts.get(n.text) ?? []) say(c, depth - 1);
      } else if (ts.isConditionalExpression(n)) {
        say(n.whenTrue, depth); say(n.whenFalse, depth);
      } else if (ts.isCallExpression(n) || ts.isPropertyAccessExpression(n) || ts.isAwaitExpression(n) || ts.isFunctionLike(n)) {
        return; // a value worked out elsewhere, never the notice's own words
      } else ts.forEachChild(n, (c) => say(c, depth));
    };
    const visit = (n: ts.Node): void => {
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (k: string) => n.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === k);
        const [who, title, message] = [prop("user_id"), prop("title"), prop("message")];
        if (who && title && message && !/admin/i.test(who.getText(src))) {
          for (const p of [title, message]) {
            if (ts.isPropertyAssignment(p)) say(p.initializer, 2);
            else if (ts.isShorthandPropertyAssignment(p)) say(p.name, 2);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

export const noticePieces = (root: string): NoticePiece[] => [...sqlPieces(root), ...edgePieces(root)];
