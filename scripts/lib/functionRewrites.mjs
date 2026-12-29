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

const REGEX_CALL = /regexp_replace\s*\(/i;
const TEXT_CALL = /\breplace\s*\(\s*\w+\s*,\s*r\.old_text\s*,\s*r\.new_text\s*\)/i;
/** What a rewrite row opens with, in any shape: (ord, 'fn', or with no number, ('fn', $tag$. */
const ROW_START = /\(\s*(?:(\d+)\s*,\s*'([^'\n]*)'\s*,|'([^'\n]*)'\s*,\s*\$\w*\$)/g;

/**
 * 2026-12-29: a row in a shape neither pattern reads was left out in silence, so the nightly check expected the body before
 * it and called prod hand-patched. Every row of a DO block that edits live definitions is read, or named here.
 */
function stopAtUnreadRows(code, file) {
  for (const b of code.matchAll(/\bDO\s+(?:LANGUAGE\s+\w+\s+)?(\$\w*\$)([\s\S]*?)\1/gi)) {
    const block = b[2];
    if (!/pg_get_functiondef\s*\(/i.test(block) || !/\bEXECUTE\b/i.test(block)) continue;
    const read = [];
    if (REGEX_CALL.test(block)) read.push(...block.matchAll(REWRITE_TUPLE));
    if (TEXT_CALL.test(block)) read.push(...block.matchAll(TEXT_TUPLE));
    for (const m of block.matchAll(ROW_START)) {
      if (read.some((r) => m.index >= r.index && m.index < r.index + r[0].length)) continue;
      throw new Error(`${file}: rewrite row ${m[1] ?? "(no number)"} (${m[2] ?? m[3]}) is in a shape this reader does not know; write it as (ord, 'fn', $p$pattern$p$, $q$replacement$q$, 'flags') beside regexp_replace, or as plain text beside replace(v_def, r.old_text, r.new_text)`);
    }
  }
}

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
  stopAtUnreadRows(code, file);
  if (REGEX_CALL.test(code)) {
    for (const m of code.matchAll(REWRITE_TUPLE)) {
      const raw = sql.slice(m.index, m.index + m[0].length);
      const r = new RegExp(REWRITE_TUPLE.source).exec(raw);
      if (!r) throw new Error(`${file}: a comment inside rewrite row ${m[1]} (${m[2]}) hides it; put it above the row`);
      out.push({ file, ord: Number(r[1]), fn: r[2].toLowerCase(), pattern: r[3], replacement: r[4], flags: r[5], index: m.index });
    }
  }
  if (TEXT_CALL.test(code)) {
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
