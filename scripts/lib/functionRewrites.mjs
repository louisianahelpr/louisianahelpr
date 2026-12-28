/**
 * In-place function rewrites: the ONE parser for migrations that change a
 * function by reading pg_get_functiondef(), running regexp_replace over it and
 * EXECUTE-ing the result (20260831232514, 20260901021929, 20260925143327).
 *
 * Such a migration contains no CREATE FUNCTION text, so anything that replays
 * the migrations by their CREATE statements alone believes the pre-rewrite body
 * is what runs. Two readers need the post-rewrite body, and they used to hold
 * two different models of it:
 *   - src/test/helpers/effectiveFunctionDefs.ts (the repo-side guards) parsed
 *     the rewrite tuples and applied them;
 *   - scripts/audit/function-body-drift.mjs (the nightly check that prod runs
 *     the body the repo says) did not, and only tolerated differences in
 *     notification-link literals.
 * On 2026-09-25 20260925143327 rewrote notification COPY in 11 functions the
 * same way, prod applied it exactly as written, and the nightly check went red
 * on all 11 as "patched by dynamic SQL or by hand" (issue #1802). Both readers
 * now parse and apply the tuples here.
 *
 * The tuple shape, inside a DO block that calls pg_get_functiondef and
 * regexp_replace:
 *   (ord, 'fn', $p$pattern$p$, $q$replacement$q$, 'flags')
 * Postgres runs them in `ord` order, over every overload of public.fn; a
 * pattern that does not match changes nothing.
 *
 * The second shape (2026-12-28) is plain text for plain text, in a block that runs
 * replace(v_def, r.old_text, r.new_text), under any two dollar tags and with no flags:
 *   (ord, 'fn' or 'public.fn(argument types)', $p$old text$p$, $q$new text$q$)
 * It is read as the same tuple, its old text escaped and 'g' set (replace() changes every match).
 */

export const REWRITE_TUPLE =
  /\(\s*(\d+)\s*,\s*'(\w+)'\s*,\s*\$p\$([\s\S]*?)\$p\$\s*,\s*\$q\$([\s\S]*?)\$q\$\s*,\s*'(\w*)'\s*\)/g;

/** (ord, 'fn' or 'public.fn(types)', $a$old$a$, $b$new$b$): the closing bracket, not a flags string, ends it. */
export const TEXT_TUPLE =
  /\(\s*(\d+)\s*,\s*'(?:public\.)?(\w+)(?:\s*\([^')]*\))?'\s*,\s*(\$\w*\$)([\s\S]*?)\3\s*,\s*(\$\w*\$)([\s\S]*?)\5\s*\)/g;

/**
 * Rewrite tuples of one migration, sorted by `ord`. `code` is the migration
 * with comments BLANKED (same length, same offsets); `sql` is the raw text.
 * Tuples are located on `code` (a commented-out tuple changes nothing) and read
 * from `sql` at the same offsets. `index` is where the tuple sits, so a caller
 * can order the rewrites against CREATE statements in the same file.
 * @returns {{file: string, ord: number, fn: string, pattern: string, replacement: string, flags: string, index: number}[]}
 */
export function parseRewriteTuples(sql, code = sql, file = "") {
  if (!/pg_get_functiondef\s*\(/i.test(code)) return [];
  const out = [];
  if (/regexp_replace\s*\(/i.test(code)) {
    for (const m of code.matchAll(REWRITE_TUPLE)) {
      const raw = sql.slice(m.index, m.index + m[0].length);
      const r = new RegExp(REWRITE_TUPLE.source).exec(raw);
      if (!r) throw new Error(`${file}: a comment inside rewrite row ${m[1]} (${m[2]}) hides it; put it above the row`);
      out.push({ file, ord: Number(r[1]), fn: r[2].toLowerCase(), pattern: r[3], replacement: r[4], flags: r[5], index: m.index });
    }
  }
  if (/\breplace\s*\(\s*\w+\s*,\s*r\.old_text\s*,\s*r\.new_text\s*\)/i.test(code)) {
    for (const m of code.matchAll(TEXT_TUPLE)) {
      const raw = sql.slice(m.index, m.index + m[0].length);
      const r = new RegExp(TEXT_TUPLE.source).exec(raw);
      if (!r) throw new Error(`${file}: a comment inside rewrite row ${m[1]} (${m[2]}) hides it; put it above the row`);
      // regexp_replace would read these as a group; replace() writes them as they are.
      if (/\\[\d&]/.test(r[6])) throw new Error(`${file} #${r[1]}: a backslash before a digit or & in plain replacement text is not read here`);
      out.push({ file, ord: Number(r[1]), fn: r[2].toLowerCase(), pattern: r[4].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), replacement: r[6], flags: "g", index: m.index });
    }
  }
  return out.sort((a, b) => a.ord - b.ord);
}

/** Postgres regexp_replace, in JS. ARE `.` spans newlines unless flag `n`. */
export function pgRegexpReplace(src, pattern, replacement, flags) {
  const jsFlags = (flags.includes("g") ? "g" : "") + (flags.includes("n") ? "" : "s") + (flags.includes("i") ? "i" : "");
  const rep = replacement
    .replace(/\$/g, "$$$$")
    .replace(/\\&/g, "$$&")
    .replace(/\\(\d)/g, "$$$1");
  return src.replace(new RegExp(pattern, jsFlags), rep);
}
