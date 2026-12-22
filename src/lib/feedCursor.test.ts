/**
 * JOB-025: the Browse feed reads the next page after the last row it was given, so a job that leaves the feed between
 * two reads cannot make the next page skip one.
 *
 * @mutate src/lib/feedCursor.ts | after.unshift(`boosted_at.lt."${boosted_at}"`, "boosted_at.is.null") | after.unshift(`boosted_at.lt."${boosted_at}"`)
 * @mutate src/lib/feedCursor.ts | created_at.eq."${created_at}",id.lt."${id}" | created_at.eq."${created_at}",id.gt."${id}"
 * @mutate src/hooks/useDashboardData.ts | (cursor ? read.or(afterFeedCursor(cursor)) : read) | read
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { afterFeedCursor, feedCursorOf, type FeedCursor } from "./feedCursor";

type Row = { id: string; boosted_at: string | null; created_at: string };
const PAGE = 25;

/** What the server does with the filter: `or` of terms, each `col.op.value` or `and(...)`. */
const matches = (row: Row, filter: string): boolean => {
  const terms = filter.match(/and\([^)]*\)|[^,]+/g) ?? [];
  const one = (term: string): boolean => {
    if (term.startsWith("and(")) return term.slice(4, -1).split(",").every(one);
    const [, col, op, raw] = /^(\w+)\.(eq|lt|gt|is)\.(.*)$/.exec(term)!;
    const have = row[col as keyof Row];
    if (op === "is") return have === null;
    if (have === null) return false;
    const want = raw.replace(/^"|"$/g, "");
    return op === "eq" ? have === want : op === "lt" ? have < want : have > want;
  };
  return terms.some(one);
};
const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
const read = (table: Row[], cursor: FeedCursor | null) =>
  table
    .filter((r) => !cursor || matches(r, afterFeedCursor(cursor)))
    .sort((a, b) =>
      (a.boosted_at === null ? 1 : 0) - (b.boosted_at === null ? 1 : 0) ||
      desc(a.boosted_at ?? "", b.boosted_at ?? "") || desc(a.created_at, b.created_at) || desc(a.id, b.id))
    .slice(0, PAGE + 1);

/** Two pages of jobs: half boosted (many sharing a boost time) then half not, with shared created_at values so the id breaks ties. */
const jobs = (): Row[] => Array.from({ length: 60 }, (_, i) => ({
  id: String(i).padStart(4, "0"),
  boosted_at: i < 30 ? `2026-12-20T10:00:0${i % 3}.123456+00:00` : null,
  created_at: `2026-12-19T09:00:0${i % 4}.654321+00:00`,
}));

const walk = (table: Row[], between: (page: Row[], table: Row[]) => Row[]) => {
  const seen: string[] = [];
  let cursor: FeedCursor | null = null;
  let live = table;
  for (let n = 0; n < 10; n++) {
    const got = read(live, cursor);
    const page = got.slice(0, PAGE);
    seen.push(...page.map((r) => r.id));
    if (got.length <= PAGE) return seen;
    cursor = feedCursorOf(page[PAGE - 1]);
    live = between(page, live);
  }
  throw new Error("never ended");
};

describe("the Browse feed's cursor", () => {
  it("reads every job once, across the boosted, unboosted and tied rows", () => {
    const seen = walk(jobs(), (_page, t) => t);
    expect(seen).toHaveLength(60);
    expect(new Set(seen).size).toBe(60);
  });

  it("skips no job when jobs already read are filled or cancelled between pages", () => {
    const gone = new Set<string>();
    const seen = walk(jobs(), (page, t) => {
      gone.add(page[0].id).add(page[PAGE - 1].id); // one of them is the cursor row itself
      return t.filter((r) => !gone.has(r.id));
    });
    expect(new Set(seen).size).toBe(60);
  });

  it("the feed orders by the cursor's three columns, in the page and in the entry's prefetch", () => {
    const hook = readFileSync("src/hooks/useDashboardData.ts", "utf8");
    expect(hook).toMatch(/\.order\("boosted_at", \{ ascending: false, nullsFirst: false \}\)\s*\.order\("created_at", \{ ascending: false \}\)\s*\.order\("id", \{ ascending: false \}\)/);
    expect(hook).toContain("(cursor ? read.or(afterFeedCursor(cursor)) : read)");
    expect(hook).not.toMatch(/\.range\(/);
    expect(readFileSync("src/boot/jobsPrefetch.ts", "utf8")).toContain("boosted_at.desc.nullslast,created_at.desc,id.desc");
  });
});
