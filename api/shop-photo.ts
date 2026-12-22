/**
 * SHO-178 (Q2208): shop, item and Declutter photos through the CDN edge.
 *
 *   GET /api/shop-photo?id=<photo uuid>&kind=shop|item|declutter&w=<px>[&sq=1]
 *   GET /api/shop-photo?r=<signed ref>&w=<px>&sq=1|&wide=1
 *
 * The shop-photo edge function costs two database calls (the rate limit, then the photo's visibility rule) before any
 * bytes, and a full shop page asks for about 114 photos. This route is the same photo, kept at the edge for five
 * minutes per URL, so those calls run once per photo per five minutes instead of once per visitor.
 *
 * WHO MAY SEE IT is still decided only by the edge function. Its answer is kept for CDN_SECONDS and no longer: there is
 * no stale-while-revalidate, so a hidden or paused shop stops at the edge within five minutes, and in a browser that
 * already had the photo within five more.
 *
 * WHEN THE EDGE FUNCTION WILL NOT ANSWER (429, 5xx, a slow answer) the visitor is sent straight to it, uncached. Its
 * rate limit is per address and every miss here arrives from Vercel's addresses, so a busy hour must not turn into
 * broken photos: past the limit each visitor is counted on their own address, exactly as before this route existed.
 */
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");

export const SHOP_PHOTO_CDN_SECONDS = 300;
const UPSTREAM_TIMEOUT_MS = 9000;
/** The longest real query (a signed ref, a width and a shape) is under 130 characters. */
const MAX_QUERY = 200;

const ALLOWED: Record<string, RegExp> = {
  id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  kind: /^(shop|item|declutter)$/,
  r: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9]{10}\.[0-9a-f]{32}$/,
  w: /^(160|320|640|1200)$/,
  sq: /^1$/,
  wide: /^1$/,
};

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "public, max-age=60", "Vercel-CDN-Cache-Control": "public, s-maxage=60" },
  });
}

/** The edge function's own query, rebuilt from checked values only, or null when the request is not one we make. */
export function shopPhotoQuery(params: URLSearchParams): string | null {
  const seen = new Set<string>();
  for (const [key, value] of params) {
    if (seen.has(key) || !ALLOWED[key]?.test(value)) return null;
    seen.add(key);
  }
  // Exactly one way to name the photo, and always a width: anything else would only split the cache.
  if (seen.has("r") === seen.has("id") || seen.has("id") !== seen.has("kind") || !seen.has("w")) return null;
  return params.toString();
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const url = new URL(request.url);
    const query = url.search.length > MAX_QUERY ? null : shopPhotoQuery(url.searchParams);
    if (!query || !SUPABASE_URL) return notFound();
    const direct = `${SUPABASE_URL}/functions/v1/shop-photo?${query}`;
    const toDirect = () => new Response(null, { status: 302, headers: { Location: direct, "Cache-Control": "no-store" } });
    try {
      const accept = request.headers.get("Accept");
      const upstream = await fetch(direct, {
        headers: accept ? { Accept: accept } : undefined,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (upstream.status === 404) return notFound();
      const type = upstream.headers.get("Content-Type") ?? "";
      if (upstream.status !== 200 || !type.startsWith("image/")) return toDirect();
      // Read whole before answering, so a broken read is a redirect and never half a photo kept for five minutes.
      const bytes = await upstream.arrayBuffer();
      const vary = upstream.headers.get("Vary");
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": type,
          "Cache-Control": "public, max-age=300",
          "Vercel-CDN-Cache-Control": `public, s-maxage=${SHOP_PHOTO_CDN_SECONDS}`,
          "Access-Control-Allow-Origin": "*",
          "X-Robots-Tag": "noindex",
          // A cropped photo is WebP or JPEG by what the browser accepts.
          ...(vary ? { Vary: vary } : {}),
        },
      });
    } catch {
      // Not silent: the visitor is sent to the edge function itself, which logs and alerts on its own failures.
      return toDirect();
    }
  },
};
