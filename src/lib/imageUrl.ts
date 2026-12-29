// Image URL helpers.
//
// Two complementary transforms layer here:
//
// 1. `transformedImageUrl` — rewrites a Supabase Storage public-object URL
//    to its `/render/image/public/` equivalent with `width`/`height`/`quality`
//    query params. This resizes at the *source*, so we never push a multi-MB
//    phone photo through the wire just to render a 44px avatar.
//
// 2. `buildImageUrl` — additionally routes the final URL through Vercel's
//    `/_vercel/image` edge transform on the web build. That adds AVIF/WebP
//    re-encoding, browser-aware format negotiation, and long-lived edge
//    caching in front of Supabase egress. On native (Capacitor iOS/Android)
//    there is no Vercel server in front of the wrapped `dist/`, so we pass
//    the source URL through untouched.
//
// Uploaded job photos and avatars come from
// `supabase.storage.from(...).getPublicUrl()`:
//   https://<ref>.supabase.co/storage/v1/object/public/<bucket>/<path>
// becomes, after `transformedImageUrl`:
//   https://<ref>.supabase.co/storage/v1/render/image/public/<bucket>/<path>?width=88&height=88&resize=cover&quality=75
// and after `buildImageUrl` on web:
//   /_vercel/image?url=<encoded>&w=88&q=75
//
// See:
//   https://supabase.com/docs/guides/storage/serving/image-transformations
//   https://vercel.com/docs/image-optimization

import { Capacitor } from "@capacitor/core";

type ImageResizeMode = "cover" | "contain" | "fill";

export interface ImageTransformOptions {
  /** Target CSS width of the rendered box, in px. */
  width?: number;
  /** Target CSS height of the rendered box, in px. */
  height?: number;
  /** How the source is fit into width/height. Defaults to "cover". */
  resize?: ImageResizeMode;
  /** JPEG/WebP quality, 20-100. Defaults to 75 — visually fine for thumbnails. */
  quality?: number;
  /** The most the screen's pixel ratio may multiply the size by. Defaults to MAX_DPR. */
  maxDpr?: number;
}

// Supabase clamps width/height to 1-2500 and quality to 20-100. We mirror
// those bounds so a bad caller value can never produce a URL the render
// service rejects (which would break the image entirely).
const MAX_DIMENSION = 2500;
const MIN_QUALITY = 20;
const MAX_QUALITY = 100;

// Cap the devicePixelRatio multiplier: a 3x phone screen rendering a 1000px
// box would otherwise request a 3000px image, defeating the optimization.
const MAX_DPR = 2;

/**
 * A profile photo is a small box, so on a 3x iPhone it can have every pixel the screen draws: 72 px asks for 216, not 144.
 * UserAvatar and the top bar's warm-up pass it (the same address, or the warm-up warms nothing).
 */
export const AVATAR_MAX_DPR = 3;

const PUBLIC_OBJECT_SEGMENT = "/storage/v1/object/public/";
const RENDER_IMAGE_SEGMENT = "/storage/v1/render/image/public/";

function dpr(max = MAX_DPR): number {
  const ratio =
    typeof globalThis !== "undefined" &&
    typeof globalThis.devicePixelRatio === "number" &&
    globalThis.devicePixelRatio > 0
      ? globalThis.devicePixelRatio
      : 1;
  return Math.min(ratio, max);
}

function clampDimension(value: number, maxDpr?: number): number {
  // Scale by DPR so the image stays crisp on retina screens, then clamp.
  const scaled = Math.round(value * dpr(maxDpr));
  return Math.max(1, Math.min(scaled, MAX_DIMENSION));
}

/**
 * Rewrites a Supabase Storage public object URL to its transformed (resized)
 * equivalent. Non-Supabase URLs — and anything that isn't a parseable public
 * object URL — are returned unchanged, so this is always safe to wrap around
 * an arbitrary `src`.
 */
export function transformedImageUrl(
  publicUrl: string | null | undefined,
  options: ImageTransformOptions = {},
): string {
  if (!publicUrl) return publicUrl ?? "";

  // Only Supabase Storage public object URLs can be transformed. Anything
  // else (already-transformed URLs, blob:/data: previews, third-party CDNs)
  // passes through untouched.
  if (!publicUrl.includes(PUBLIC_OBJECT_SEGMENT)) return publicUrl;

  // Supabase's image-transform endpoint is a PAID add-on and is not enabled on
  // this project. Every /render/image/public/ request returns
  //   403 {"error":"FeatureNotEnabled","message":"feature not enabled for this tenant"}
  // and Vercel's optimizer in front of it then answers 502
  // OPTIMIZED_EXTERNAL_IMAGE_REQUEST_UNAUTHORIZED — so EVERY transformed image
  // in the app was a broken placeholder in production. Verified against
  // www.louisianahelpr.com on 2026-08-31: the transform URL 403s, the plain
  // /object/public/ URL returns 200.
  //
  // No prior audit caught it because no seeded job had a photo.
  //
  // Until the add-on is enabled, return the original object URL. The cost is
  // that full-size originals are served (a 4 MB avatar into a 44px box), which
  // is a bandwidth problem — a visible broken image is a correctness one.
  // Flip this back by setting VITE_SUPABASE_IMAGE_TRANSFORM=1 once the add-on
  // is on; the sizing logic below is left intact for that day.
  if (import.meta.env.VITE_SUPABASE_IMAGE_TRANSFORM !== "1") return publicUrl;
  return renderCopyUrl(publicUrl, options);
}

/** The render/image address for a public Storage photo; anything it cannot rewrite comes back unchanged. */
function renderCopyUrl(publicUrl: string, options: ImageTransformOptions): string {
  let url: URL;
  try {
    url = new URL(publicUrl);
  } catch {
    // Not an absolute URL — leave it alone rather than risk a broken src.
    return publicUrl;
  }

  url.pathname = url.pathname.replace(PUBLIC_OBJECT_SEGMENT, RENDER_IMAGE_SEGMENT);

  const { width, height, resize = "cover", quality = 75, maxDpr } = options;
  if (typeof width === "number") {
    url.searchParams.set("width", String(clampDimension(width, maxDpr)));
  }
  if (typeof height === "number") {
    url.searchParams.set("height", String(clampDimension(height, maxDpr)));
  }
  url.searchParams.set("resize", resize);
  url.searchParams.set(
    "quality",
    String(Math.max(MIN_QUALITY, Math.min(Math.round(quality), MAX_QUALITY))),
  );

  return url.toString();
}

// Widths Vercel Image Optimization allows. We snap requested widths to the
// nearest allowed value so we hit a cached variant instead of forcing the
// edge to mint a new one for every off-by-one CSS box. This list mirrors the
// default `images.imageSizes` + `images.deviceSizes` Vercel ships with.
// https://vercel.com/docs/image-optimization#image-sizes
const VERCEL_ALLOWED_WIDTHS = [
  16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048,
  3840,
];

const VERCEL_TRANSFORM_PATH = "/_vercel/image";

/**
 * Hostnames that are serving `dist/` themselves, with no Vercel edge in front.
 *
 * `/_vercel/image` is not part of this app — it is an endpoint Vercel's edge
 * adds in front of the deployment. Ask any other host for it and you get
 * whatever that host does with an unknown path; this SPA's own preview answers
 * unknown paths with index.html, so an `<img>` pointed there receives
 * `200 text/html`, fails to decode, and paints its ALT TEXT instead of the
 * photo. Measured against this repo's `vite preview`, 2026-09-21:
 *
 *   GET /_vercel/image?url=…&w=96&q=75  ->  200  content-type: text/html
 *
 * That is the owner's "job photos render as broken images" report: an empty
 * box reading `Photo 1` (JobCardPhotoStrip's alt) on /jobs and on an
 * offered card. It is not a corner case either — since 2026-09-14 EVERY
 * Playwright project serves the HTML from a local `vite preview` and talks to
 * prod Supabase (playwright.config.ts, "REAL BACKEND, LOCAL FRONTEND"), so
 * every photo in every screenshot the audits take has been broken, hiding any
 * real photo regression underneath.
 *
 * Same reasoning as the native guard below, which was already written for the
 * Capacitor wrapper: do not mint a URL for an edge that is not there.
 */
const NO_EDGE_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

/**
 * Whether the page is being served by Vercel — i.e. whether
 * `/_vercel/image` exists on this origin.
 *
 * Exported so the rule is testable as a rule rather than only through a URL
 * string. An EMPTY hostname (a non-browser context: SSR, a worker, a bare
 * unit-test environment) counts as no edge: a passed-through source URL always
 * loads, an invented endpoint may not.
 */
export function servedByVercelEdge(hostname: string): boolean {
  if (!hostname) return false;
  if (NO_EDGE_HOSTNAMES.has(hostname)) return false;
  // Bonjour/LAN names (`lexis-mac.local`, a phone hitting the dev box by name).
  if (hostname.endsWith(".local")) return false;
  return true;
}

function currentHostname(): string {
  return globalThis.location?.hostname ?? "";
}

function snapToAllowedWidth(width: number): number {
  // Pick the smallest allowed width >= request; falls back to the largest
  // if the requester asked for something huge.
  for (const candidate of VERCEL_ALLOWED_WIDTHS) {
    if (candidate >= width) return candidate;
  }
  return VERCEL_ALLOWED_WIDTHS[VERCEL_ALLOWED_WIDTHS.length - 1];
}

function isAlreadyVercelTransformed(src: string): boolean {
  // The transform endpoint may be referenced as a relative path
  // (`/_vercel/image?...`) or absolute, depending on where the URL was minted.
  return (
    src.startsWith(VERCEL_TRANSFORM_PATH) ||
    src.includes(`${VERCEL_TRANSFORM_PATH}?`)
  );
}

function isUntransformable(src: string): boolean {
  // Anything the Vercel edge can't (or shouldn't) re-fetch:
  // - inline data: URIs (already in memory),
  // - blob: previews (local-only),
  // - relative paths the user-agent will resolve against the current origin
  //   — Vercel's transformer rewrites those for us when needed, but our
  //   wrapper signals intent more clearly by letting them pass through and
  //   relying on the platform default for static assets,
  // - already-`/_vercel/image` URLs (idempotency).
  if (!src) return true;
  if (src.startsWith("data:")) return true;
  if (src.startsWith("blob:")) return true;
  if (isAlreadyVercelTransformed(src)) return true;
  return false;
}

export interface BuildImageUrlOptions {
  /** Rendered CSS width in px. Used to size both the Supabase source and the Vercel edge variant. */
  width?: number;
  /** Rendered CSS height in px. Forwarded to the Supabase transform; Vercel's endpoint only takes width. */
  height?: number;
  /** How the source is fit into width/height at the Supabase layer. Defaults to "cover". */
  resize?: ImageResizeMode;
  /** Encode quality 20-100. Defaults to 75. */
  quality?: number;
  /** The most the screen's pixel ratio may multiply the size by. Defaults to MAX_DPR. */
  maxDpr?: number;
}

/**
 * Build the final `<img src>` to ship to the DOM.
 *
 * - **Native (Capacitor iOS/Android)**: there is no Vercel edge inside the
 *   Capacitor wrapper (a `/_vercel/image` path would 404), so a sized photo
 *   from public Storage is asked for as Supabase's own small copy, the address
 *   Declutter's cards use (SPQ-25: until 2026-12-28 the app downloaded every
 *   profile picture at its original size, up to 5 MB). Anything else is
 *   returned unchanged. Every caller that draws the result falls back to the
 *   original when the copy fails (UserAvatar, OptimizedImage).
 * - **Web (Vercel-served)**: if the URL is a Supabase Storage public-object
 *   URL, applies `transformedImageUrl` first so Supabase renders a
 *   right-sized JPEG, then wraps that through `/_vercel/image` for AVIF/WebP
 *   re-encoding + edge caching. External URLs are passed straight to the
 *   Vercel transform.
 * - Always passes through data: / blob: / already-`/_vercel/image` URLs.
 */
export function buildImageUrl(
  src: string | null | undefined,
  options: BuildImageUrlOptions = {},
): string {
  if (!src) return "";

  // Native: no Vercel edge to route through, so the small copy comes from Supabase itself. With a width alone the photo
  // keeps its own shape ("contain"): "cover" would crop it to its original height.
  if (Capacitor.isNativePlatform()) {
    if (!options.width || !src.includes(PUBLIC_OBJECT_SEGMENT)) return src;
    return renderCopyUrl(src, { ...options, resize: options.resize ?? (options.height ? "cover" : "contain") });
  }

  // Nor on any other host that is serving `dist/` itself — the local preview
  // every Playwright project runs against, a LAN dev box, a self-hosted copy.
  // See NO_EDGE_HOSTNAMES: there the endpoint returns index.html and the image
  // renders as a broken box showing its alt text.
  if (!servedByVercelEdge(currentHostname())) return src;

  if (isUntransformable(src)) return src;

  // Resize at the Supabase source first when applicable. For non-Supabase
  // URLs this is a no-op pass-through.
  const sourceUrl = transformedImageUrl(src, {
    width: options.width,
    height: options.height,
    resize: options.resize,
    quality: options.quality,
    maxDpr: options.maxDpr,
  });

  // Final defence: if the Supabase-side transform somehow produced something
  // that already references the Vercel endpoint (e.g. someone fed us
  // pre-transformed input), bail out before double-wrapping.
  if (isAlreadyVercelTransformed(sourceUrl)) return sourceUrl;

  const width = options.width
    ? snapToAllowedWidth(Math.max(1, Math.round(options.width * dpr(options.maxDpr))))
    : VERCEL_ALLOWED_WIDTHS[VERCEL_ALLOWED_WIDTHS.length - 1];
  const quality = Math.max(
    MIN_QUALITY,
    Math.min(Math.round(options.quality ?? 75), MAX_QUALITY),
  );

  // Vercel's image endpoint only requires `url` and `w`. `q` is optional but
  // we always send it so cached variants are deterministic per quality.
  return `${VERCEL_TRANSFORM_PATH}?url=${encodeURIComponent(sourceUrl)}&w=${width}&q=${quality}`;
}
