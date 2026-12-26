/**
 * Which notices the database emails by itself: public.jobs_notice_email_type, read from its newest definition (the
 * in-place rewrites replayed). trg_email_jobs_notice emails every notifications row whose title is on this list.
 */
import { effectiveDefs } from "./effectiveFunctionDefs";
import { blankSqlComments } from "./blankNonCode";

/** The quoted strings of a piece of SQL. */
export const sqlLits = (s: string) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));

/** Each WHEN: the types, the exact titles and the LIKE patterns. In a list, a doubled quote reads as two strings side by side. */
export function noticeEmailBranches(defs = effectiveDefs("supabase/migrations")) {
  const matcher = blankSqlComments(defs.get("jobs_notice_email_type")?.stmt ?? "");
  return [...matcher.matchAll(/^\s{4}WHEN p_type (?:= ('[^']*')|IN \(([^)]*)\)) AND ([\s\S]*?)\n?\s*THEN/gm)].map((m) => ({
    types: sqlLits(m[1] ?? m[2]),
    titles: [...m[3].matchAll(/p_title (?:IN \(((?:[^()']|'[^']*')*)\)|= ('(?:[^']|'')*'))/g)].flatMap((t) => sqlLits(t[1] ?? t[2])),
    likes: [...m[3].matchAll(/p_title LIKE ('(?:[^']|'')*')/g)].map((t) =>
      new RegExp(`^${sqlLits(t[1])[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`)),
  }));
}
