/**
 * Keyset paging for the Browse feed (JOB-025). The feed is ordered boosted_at desc (nulls last), created_at desc,
 * id desc, and the next page starts after the LAST ROW READ, not at a row number: with an offset, a job filled or
 * cancelled between two page reads shifted every later row up one, and the next page skipped one.
 */
export type FeedCursor = { boosted_at: string | null; created_at: string; id: string };

/** The last row of a page, as the start of the next one. The strings go back exactly as the server sent them. */
export function feedCursorOf(row: { boosted_at?: string | null; created_at: string; id: string }): FeedCursor {
  return { boosted_at: row.boosted_at ?? null, created_at: row.created_at, id: row.id };
}

/** The PostgREST `or` filter for "every row after this one" in the feed's order. */
export function afterFeedCursor({ boosted_at, created_at, id }: FeedCursor): string {
  const boost = boosted_at === null ? "boosted_at.is.null" : `boosted_at.eq."${boosted_at}"`;
  const after = [
    `and(${boost},created_at.lt."${created_at}")`,
    `and(${boost},created_at.eq."${created_at}",id.lt."${id}")`,
  ];
  // Unboosted rows come after every boosted one.
  if (boosted_at !== null) after.unshift(`boosted_at.lt."${boosted_at}"`, "boosted_at.is.null");
  return after.join(",");
}
