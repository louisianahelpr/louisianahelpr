/**
 * BDQ-05: EVERY TITLE A NOTICE EMAIL CAN CARRY, read off the code that writes it, so a guard can ask whether
 * public.email_queue_rule knows how long it stays worth sending.
 *
 *   jobs      the exact titles and LIKE patterns of jobs_notice_email_type (noticeEmailList.ts)
 *   triggers  the title lists in the newest trg_email_* triggers on notifications (continued days, trades, shops, listings)
 *   SQL       the title argument of every call to a helper that writes or emails a Declutter, quote or Homes notice, the
 *             'title' of every direct call to send-notification-email, and Declutter and shop rows inserted directly
 *   edge      `title:` of every object with a message in an edge function that calls send-notification-email, and
 *             notification-templates.ts
 *
 * A part only known at run time (a name, a time, an item) reads "…". It lists more than is really emailed (a Declutter
 * notice that stays in the bell is here too): a title too many costs a line, a title too few costs an email.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { blankSqlComments } from "./blankNonCode";
import { effectiveDefs } from "./effectiveFunctionDefs";
import { noticeEmailBranches, sqlLits } from "./noticeEmailList";
import { walkSource } from "./walkSource";

const HOLE = "\u2026";
const LIT = /\u27E6(\d+)\u27E7/;

/** The body with every '...' literal swapped for \u27E6n\u27E7, so a comma or a bracket inside words can't break the reading. */
function hollow(stmt: string): { code: string; lits: string[] } {
  const lits: string[] = [];
  const code = blankSqlComments(stmt).replace(/'((?:[^']|'')*)'/g, (_, s: string) => `\u27E6${lits.push(s.replace(/''/g, "'")) - 1}\u27E7`);
  return { code, lits };
}

/** `s` split at top level (outside brackets and CASE ... END) wherever `sep` starts. */
function split(s: string, sep: "," | "||"): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(" || s[i] === "[") depth++;
    else if (s[i] === ")" || s[i] === "]") depth--;
    else if (/\W/.test(s[i - 1] ?? " ") && /^case\b/i.test(s.slice(i, i + 5))) depth++;
    else if (/\W/.test(s[i - 1] ?? " ") && /^end\b/i.test(s.slice(i, i + 4))) depth--;
    else if (depth === 0 && s.startsWith(sep, i)) { out.push(s.slice(from, i)); from = i + sep.length; i = from - 1; }
  }
  return [...out, s.slice(from)].map((p) => p.trim());
}

/** The text between the bracket at `open` and its partner. */
function inside(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return s.slice(open + 1, i);
  }
  return s.slice(open + 1);
}

/** The results of a CASE: what follows each THEN and the ELSE, at its own level. */
function caseResults(s: string): string[] {
  const out: string[] = [];
  let depth = 0, from = -1;
  for (const m of s.matchAll(/\b(case|when|then|else|end)\b|[()]/gi)) {
    const w = m[0].toLowerCase();
    if (w === "(" ) depth++;
    else if (w === ")") depth--;
    else if (w === "case") depth++;
    if (depth === 1 && from >= 0 && (w === "when" || w === "else" || w === "end")) { out.push(s.slice(from, m.index)); from = -1; }
    if (depth === 1 && (w === "then" || w === "else")) from = m.index! + w.length;
    if (w === "end") depth--;
  }
  return out;
}

/** Every string the expression can be, a value worked out at run time as "…". */
function raw(expr: string, whole: string, lits: string[], depth: number): string[] {
  const parts = split(expr, "||").map((term): string[] => {
    const t = term.replace(/::\w+$/, "").trim();
    const only = new RegExp(`^${LIT.source}$`).exec(t);
    if (only) return [lits[Number(only[1])]];
    if (/^null$/i.test(t)) return [];
    if (/^case\b/i.test(t)) return caseResults(t).flatMap((r) => raw(r, whole, lits, depth));
    if (t.startsWith("(") && inside(t, 0).length === t.length - 2) return raw(inside(t, 0), whole, lits, depth);
    const call = /^(?:public\.)?(\w+)\s*\(/.exec(t);
    if (call) {
      const args = split(inside(t, t.indexOf("(")), ",");
      if (/^(coalesce)$/i.test(call[1])) return args.flatMap((a) => raw(a, whole, lits, depth));
      if (/^format$/i.test(call[1])) return raw(args[0], whole, lits, depth).map((f) => f.replace(/%(?:\d\$)?[sIL]/g, HOLE));
      if (/^(left|btrim|rtrim|nullif|declutter_price_words)$/i.test(call[1])) return raw(args[0], whole, lits, depth);
      return [HOLE];
    }
    if (depth > 0 && /^v_\w+$/.test(t)) {
      const set = [...whole.matchAll(new RegExp(`\\b${t}\\b(?:\\s+text)?\\s*:=\\s*([^;]*);`, "g"))].map((m) => m[1])
        .map((e) => e.replace(new RegExp(`\\b${t}\\b`, "g"), "itself")); // v_title := v_title || ': ' || ...
      return set.length ? set.flatMap((e) => raw(e, whole, lits, depth - 1)) : [HOLE];
    }
    return [HOLE];
  });
  return parts.reduce<string[]>((acc, p) => acc.flatMap((a) => (p.length ? p : [""]).map((b) => a + b)), [""]);
}
const variants = (expr: string, whole: string, lits: string[]) =>
  raw(expr, whole, lits, 3).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => /[A-Za-z]{2}/.test(s));

/** Helper -> which argument is the title. */
const TITLE_ARG: Record<string, number> = {
  declutter_notify: 2, declutter_notify_strict: 2, declutter_pickup_remind: 1, declutter_wanted_email: 1, declutter_wanted_notify: 1,
  quote_notify_to: 1, rentals_notify: 1, send_backout_email: 1, send_notice_email: 1,
};

function sqlTitles(root: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const add = (title: string, by: string) => { const s = found.get(title) ?? new Set<string>(); s.add(by); found.set(title, s); };
  const calls = new RegExp(`\\b(${Object.keys(TITLE_ARG).join("|")})\\s*\\(`, "g");
  for (const [name, def] of effectiveDefs(join(root, "supabase", "migrations"))) {
    const { code, lits } = hollow(def.stmt);
    for (const m of code.matchAll(calls)) {
      if (/function\s+(public\.)?$/i.test(code.slice(0, m.index!))) continue;
      const args = split(inside(code, m.index! + m[0].length - 1), ",");
      const at = m[1] === "declutter_wanted_notify" ? args.findIndex((a) => LIT.test(a)) : TITLE_ARG[m[1]];
      if (args[at]) for (const t of variants(args[at], code, lits)) add(t, name);
    }
    if (lits.some((l) => l.includes("send-notification-email"))) {
      for (const m of code.matchAll(/jsonb_build_object\s*\(/g)) {
        const args = split(inside(code, m.index! + m[0].length - 1), ",");
        const at = args.findIndex((a, i) => i % 2 === 0 && lits[Number(LIT.exec(a)?.[1] ?? -1)] === "title");
        if (at >= 0) for (const t of variants(args[at + 1], code, lits)) add(t, name);
      }
    }
    for (const m of code.matchAll(/insert\s+into\s+(?:public\.)?notifications\s*\(([^)]*)\)\s*(values\s*\(|select\b)/gi)) {
      const cols = m[1].split(",").map((c) => c.trim());
      const start = m.index! + m[0].length;
      const row = /^values/i.test(m[2]) ? inside(code, start - 1) : code.slice(start, start + Math.max(0, code.slice(start).search(/\bfrom\b|;/i)));
      const args = split(row, ",");
      const type = lits[Number(LIT.exec(args[cols.indexOf("type")] ?? "")?.[1] ?? -1)] ?? "";
      if (/^(declutter|shops)_/.test(type) && args[cols.indexOf("title")]) for (const t of variants(args[cols.indexOf("title")], code, lits)) add(t, name);
    }
  }
  return found;
}

/** The titles named by the newest `CREATE TRIGGER trg_email_*` of each name. */
function triggerTitles(root: string): Map<string, string> {
  const dir = join(root, "supabase", "migrations");
  const newest = new Map<string, string>();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8");
    if (!sql.includes("trg_email_")) continue;
    for (const m of blankSqlComments(sql).matchAll(/create\s+trigger\s+(trg_email_\w+)[\s\S]*?execute\s+(?:function|procedure)/gi)) newest.set(m[1], m[0]);
  }
  const out = new Map<string, string>();
  for (const [name, stmt] of newest) {
    for (const m of stmt.matchAll(/new\.title\s+(?:in\s*\(((?:[^()']|'[^']*')*)\)|=\s*('(?:[^']|'')*'))/gi)) for (const t of sqlLits(m[1] ?? m[2])) out.set(t, name);
  }
  return out;
}

function edgeTitles(root: string): Map<string, string> {
  const base = join(root, "supabase", "functions");
  const out = new Map<string, string>();
  for (const file of walkSource([base])) {
    const rel = relative(base, file).replace(/\\/g, "/");
    if (/\.test\.tsx?$/.test(rel)) continue;
    const text = readFileSync(file, "utf8");
    if (!text.includes("send-notification-email`") && !rel.endsWith("notification-templates.ts")) continue;
    const src = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    const consts = new Map<string, ts.Expression[]>();
    const collect = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) consts.set(n.name.text, [...(consts.get(n.name.text) ?? []), n.initializer]);
      ts.forEachChild(n, collect);
    };
    collect(src);
    const say = (n: ts.Expression, depth: number): string[] => {
      if (ts.isStringLiteralLike(n)) return [n.text];
      if (ts.isTemplateExpression(n)) return [n.head.text + n.templateSpans.map((s) => HOLE + s.literal.text).join("")];
      if (ts.isConditionalExpression(n)) return [...say(n.whenTrue, depth), ...say(n.whenFalse, depth)];
      if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return say(n.expression, depth);
      if (ts.isIdentifier(n) && depth > 0) return (consts.get(n.text) ?? []).flatMap((c) => say(c, depth - 1));
      return [];
    };
    const visit = (n: ts.Node): void => {
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (k: string) => n.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === k);
        const title = prop("title");
        if (title && prop("message") && !prop("severity") && !prop("kind")) {
          const e = ts.isPropertyAssignment(title) ? title.initializer : ts.isShorthandPropertyAssignment(title) ? title.name : null;
          if (e) for (const t of say(e, 2)) if (/[A-Za-z]{2}/.test(t)) out.set(t.replace(/\s+/g, " ").trim(), rel);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

/** title -> one place that writes it. */
export function emailTitles(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of noticeEmailBranches(effectiveDefs(join(root, "supabase", "migrations")))) {
    for (const t of b.titles) out.set(t, "jobs_notice_email_type");
    for (const re of b.likes) out.set(re.source.slice(1, -1).replace(/\.\*/g, HOLE).replace(/\\(.)/g, "$1"), "jobs_notice_email_type");
  }
  for (const [t, by] of triggerTitles(root)) out.set(t, by);
  for (const [t, by] of sqlTitles(root)) if (!out.has(t)) out.set(t, [...by][0]);
  for (const [t, by] of edgeTitles(root)) if (!out.has(t)) out.set(t, by);
  return out;
}
