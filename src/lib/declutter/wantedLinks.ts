/**
 * The Wanted quick-list link, with no Supabase import, so a light page (the public profile /u/<handle>) can link a
 * post without loading the Declutter data layer. src/lib/declutter/wanted.ts re-exports it; readWantedAnswer there
 * reads the same three params back.
 */
export function quickListHref(post: { id: string; max_price_cents: number; what: string }): string {
  const q = new URLSearchParams({ answer: post.id, max: String(post.max_price_cents), what: post.what });
  return `/declutter/sell?${q.toString()}`;
}

/**
 * Fix queue 1203 FTU-1325: a signed-in seller answering a post from someone's profile lands on the Wanted tab, where
 * "I have this" can offer a listing they already have (WantedNearSection reads ?answer without ?item). A guest still
 * gets quickListHref, behind sign-up.
 */
export function wantedAnswerHref(post: { id: string }): string {
  return `/declutter?tab=wanted&answer=${encodeURIComponent(post.id)}`;
}
