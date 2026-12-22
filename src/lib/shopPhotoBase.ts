/** The live project: the one www's own /api/shop-photo reads from (vercel.json proxies to the same host). */
const LIVE_PROJECT = "https://fncmgoasalhdgfwzhsqa.supabase.co";

const CACHED_ROUTE = "https://www.louisianahelpr.com/api/shop-photo";

/**
 * SHO-178: where a shop, item or Declutter photo is asked for. Against the live project it is www's cached route
 * (api/shop-photo.ts), always by its full address so the phone apps use it too. Any other project (staging, a local
 * stack, a test) is asked directly: www could not find its photos.
 */
export function shopPhotoBase(): string {
  const project = String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
  return project === LIVE_PROJECT ? CACHED_ROUTE : `${project}/functions/v1/shop-photo`;
}
