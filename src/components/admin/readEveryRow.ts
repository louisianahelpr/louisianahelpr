import { unwrap } from "@/lib/supabaseResult";

const PAGE = 1000;

/**
 * ADM-14 (audit 2026-12-27): the database gives at most 1,000 rows for one read and says nothing about the rest, so an
 * accounting file read in one go would lose its oldest rows without a word. This asks page after page until one comes back
 * short, and throws on a failed page: a file with a hole in it is worse than no file. The query must be in a total order
 * (end in `id`), or rows move between pages.
 */
export async function readEveryRow<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const got = (unwrap(await page(from, from + PAGE - 1)) ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) return rows;
  }
}
