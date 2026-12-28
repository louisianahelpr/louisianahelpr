import { JOB_CATEGORY_LABELS, skillChipLabel, type JobCategory } from "@/lib/jobCategories";
import { jobSearchPatterns } from "@/lib/jobSearchWords";

/** A category's shown names, the words a search may find it by ("yard" finds Yard work, A2-C22). */
const CATEGORY_WORDS = (Object.keys(JOB_CATEGORY_LABELS) as JobCategory[]).map((c) => ({ c, words: `${JOB_CATEGORY_LABELS[c]} ${skillChipLabel(c)}` }));
const categoryWords = (category: string): string => CATEGORY_WORDS.find((x) => x.c === category)?.words ?? category.replace(/_/g, " ");

let last: { query: string; tests: RegExp[] } | null = null;
/** The query's expressions, built once for the whole list. */
function testsFor(query: string): RegExp[] {
  if (last?.query !== query) last = { query, tests: jobSearchPatterns(query).map((p) => new RegExp(p, "i")) };
  return last.tests;
}

/**
 * Does a job match what someone typed in "Search jobs"? The ONE rule the Browse list (useDashboardFilters) and the map
 * (mapFilter) share: every word (src/lib/jobSearchWords.ts), each in the title, the description, the category's name, or
 * the town and parish printed on every card (JOB-002: "Houma"). The server reads (useDashboardJobsCount, /search) send
 * the same expressions over the same fields through jobSearchOr. `location` here is the masked "City, State" the browse
 * view and the map RPC return, never a street address.
 * Guards: src/test/fixQueue1203/q3-27.test.tsx, src/test/jobSearchWords1227.test.ts.
 */
export function browseSearchMatches(
  job: { title: string; description?: string | null; category: string; location?: string | null; parish?: string | null },
  query: string,
): boolean {
  if (!query.trim()) return true;
  const tests = testsFor(query);
  // Only marks typed ("!!"): there is no word to look for, so nothing matches.
  if (tests.length === 0) return false;
  const fields = [job.title, job.description ?? "", categoryWords(job.category), job.location ?? "", job.parish ?? ""];
  return tests.every((t) => fields.some((f) => t.test(f)));
}

/**
 * The same rule as one PostgREST `or=` value, for Browse's count and /search (JOB-006, FTU-0195). `imatch` is Postgres's
 * case-insensitive regular expression; each value is quoted, and the expressions hold only letters, digits and
 * ( ) [ ] ^ $ | ?, so nothing typed can break the list (Q2350). Null for an empty search.
 */
export function jobSearchOr(raw: string): string | null {
  if (!raw.trim()) return null;
  const patterns = jobSearchPatterns(raw);
  if (patterns.length === 0) return "id.is.null";
  const word = (p: string) => {
    const cats = CATEGORY_WORDS.filter((x) => new RegExp(p, "i").test(x.words)).map((x) => x.c);
    const fields = ["title", "description", "location", "parish"].map((f) => `${f}.imatch."${p}"`);
    return `or(${[...fields, ...(cats.length ? [`category.in.(${cats.join(",")})`] : [])].join(",")})`;
  };
  return `and(${patterns.map(word).join(",")})`;
}
