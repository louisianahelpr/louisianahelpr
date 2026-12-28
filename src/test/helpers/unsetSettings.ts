/**
 * Reads what a function does with a setting nobody set. `current_setting('app.x', true)` is NULL then, so
 * `= '1'` is NULL too. In `IF ... THEN allow` that is harmless (NULL does not allow). It is not when the answer is negated
 * (`NOT (x = '1' AND ...)` is NULL, so a refusal never fires), kept (`flag := a OR x = '1'`), or compared with <>
 * (`IF x <> '1' THEN refuse`).
 */
import { blankSqlComments } from "./blankNonCode";

export interface SettingRead {
  setting: string;
  /** "safe" with why, or the reason it can go wrong. */
  verdict: "coalesced" | "distinct" | "value" | "allows" | "negated" | "kept" | "not-equal";
  text: string;
}
export const UNSAFE = new Set<SettingRead["verdict"]>(["negated", "kept", "not-equal"]);

/** String literals become spaces of the same length, so a word inside one is never read as code. */
const blankStrings = (sql: string) => sql.replace(/'(?:[^']|'')*'/g, (s) => `'${" ".repeat(Math.max(0, s.length - 2))}'`);

/** A finished CASE ... END expression, blanked innermost first: its THEN and ELSE start no branch of the statement. */
function blankFinishedCases(code: string): string {
  for (;;) {
    const next = code.replace(/\bCASE\b(?:(?!\bCASE\b|\bEND\b)[\s\S])*\bEND\b(?!\s+(?:IF|LOOP|CASE)\b)/i, (s) => " ".repeat(s.length));
    if (next === code) return code;
    code = next;
  }
}

/** The start of the statement or branch the offset sits in. */
function clauseStart(code: string, at: number): number {
  let start = 0;
  for (const m of blankFinishedCases(code.slice(0, at)).matchAll(/;|\$\w*\$|\b(?:THEN|LOOP|BEGIN|ELSE|DECLARE)\b/gi)) start = m.index! + m[0].length;
  return start;
}

/** How a comparison that may be NULL is used. */
function verdictOf(code: string, at: number, op: string): SettingRead["verdict"] {
  if (op !== "=") return "not-equal";
  const from = clauseStart(code, at);
  const before = code.slice(from, at);
  // NOT right in front, or in front of any bracket still open around the comparison.
  const open: number[] = [];
  for (let i = 0; i < before.length; i++) {
    if (before[i] === "(") open.push(i);
    else if (before[i] === ")") open.pop();
  }
  if (/\bNOT\s*$/i.test(before) || open.some((i) => /\bNOT\s*$/i.test(before.slice(0, i)))) return "negated";
  // Only a condition may be NULL: IF / ELSIF / WHEN (CASE, CONTINUE WHEN, EXIT WHEN) / WHERE.
  const head = before.trimStart();
  if (/^(?:IF|ELSIF|ELSEIF|CONTINUE\s+WHEN|EXIT\s+WHEN|WHEN)\b/i.test(head) || /\bWHEN\b[^;]*$/i.test(before) || /\bWHERE\b[^;]*$/i.test(before)) return "allows";
  return "kept";
}

/** Every reading of a missing_ok setting in one function's statement, and what an unset one does there. */
export function settingReads(stmt: string): SettingRead[] {
  const raw = blankSqlComments(stmt);
  const code = blankStrings(raw);
  const out: SettingRead[] = [];
  const kept: { name: string; setting: string }[] = [];
  const say = (at: number) => raw.slice(Math.max(0, at - 60), at + 90).replace(/\s+/g, " ").trim();
  for (const m of code.matchAll(/\b(?:pg_catalog\.)?current_setting\s*\(\s*'[^']*'\s*,\s*true\s*\)/gi)) {
    const setting = /'([^']*)'/.exec(raw.slice(m.index!, m.index! + m[0].length))![1];
    let a = m.index!, b = a + m[0].length;
    let coalesced = false;
    // Outwards through NULLIF(x, ''), casts, btrim() and plain brackets; COALESCE ends it.
    for (;;) {
      const cast = /^\s*::\s*\w+/.exec(code.slice(b));
      if (cast) { b += cast[0].length; continue; }
      const wrap = /\b(COALESCE|NULLIF|btrim|lower|length)?\s*\(\s*$/i.exec(code.slice(0, a));
      const end = /^\s*(?:,\s*(?:'[^']*'|NULL)\s*)?\)/i.exec(code.slice(b));
      if (!wrap || !end) break;
      if (/^coalesce$/i.test(wrap[1] ?? "")) { coalesced = true; break; }
      a = wrap.index; b += end[0].length;
    }
    const after = code.slice(b), text = say(m.index!);
    if (coalesced) { out.push({ setting, verdict: "coalesced", text }); continue; }
    if (/^\s*IS\s+(?:NOT\s+)?(?:DISTINCT|NULL)\b/i.test(after)) { out.push({ setting, verdict: "distinct", text }); continue; }
    const op = /^\s*(=|<>|!=|!?~\*?|(?:NOT\s+)?(?:LIKE|ILIKE|IN)\b)/i.exec(after)?.[1] ?? (/(?:[^:<>!]|^)(=|<>|!=)\s*$/.exec(code.slice(0, a))?.[1]);
    if (op) { out.push({ setting, verdict: verdictOf(code, a, op), text }); continue; }
    out.push({ setting, verdict: "value", text });
    // `v := ...` or, declared, `v text := ...`: the name is the statement's first word.
    const name = /^\s*(\w+)(?:\s+[\w ]+)?\s*:=\s*$/.exec(code.slice(clauseStart(code, a), a))?.[1];
    if (name) kept.push({ name, setting });
  }
  // A value kept in a variable is read where the variable is compared.
  for (const { name, setting } of kept) {
    for (const m of code.matchAll(new RegExp(`\\b${name}\\b\\s*(=|<>|!=)(?!=)`, "gi"))) out.push({ setting, verdict: verdictOf(code, m.index!, m[1]), text: say(m.index!) });
  }
  return out;
}
