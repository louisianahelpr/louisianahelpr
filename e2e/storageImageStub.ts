/**
 * Test browsers never pull real photos from PROD Storage (prod errors 2026-12-01).
 *
 * On 2026-11-30 17:50-20:40Z, CI's HeadlessChrome on local builds
 * (127.0.0.1:4173) that read prod made 23,565 prod image renders (251 paths,
 * about 94 times each). Each burst matched, to the second, a pgbouncer
 * "no more connections allowed (max_client_conn)" burst (6,281 refusals), and
 * Storage answered 253 requests with 429: 150 to CI and 103 to a real
 * signed-out Declutter visitor in Ruston, whose item photos did not load.
 * Same mechanism as archived Q317.
 *
 * So every context a metered spec's browser creates (e2e/prodTest.ts) answers
 * image requests to `/storage/v1/render/image/` and `/storage/v1/object/public/`
 * itself with a 1x1 PNG. Only `resourceType() === "image"` is stubbed; any
 * other request on those paths (a fetch of a public JSON or PDF) goes through.
 *
 * Opting in to real photos: `test.use({ realStorageImages: true })` in the spec,
 * or E2E_REAL_STORAGE_IMAGES=1 for the whole run. Use it only for a spec that
 * judges the photo itself, and keep it to a handful of page loads.
 */
import type { Browser, BrowserContext, Route } from "@playwright/test";

/** The two Storage paths a page loads photos through. */
export const STORAGE_IMAGE_GLOBS = ["**/storage/v1/render/image/**", "**/storage/v1/object/public/**"] as const;

/** A 1x1 transparent PNG: `complete` and `naturalWidth > 0`, so "broken image" checks stay meaningful. */
export const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** True for a URL the stub answers when the request is an image. */
export function isStorageImageUrl(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    // Not a URL (a data: or malformed string): not a Storage photo, so the stub leaves it alone.
    return false;
  }
  return path.includes("/storage/v1/render/image/") || path.includes("/storage/v1/object/public/");
}

/** Run-wide opt-out of the stub (E2E_REAL_STORAGE_IMAGES=1). */
export function realStorageImagesFromEnv(env: Record<string, string | undefined> = process.env): boolean {
  return env.E2E_REAL_STORAGE_IMAGES === "1";
}

async function answer(route: Route): Promise<void> {
  if (route.request().resourceType() !== "image") {
    await route.fallback();
    return;
  }
  await route.fulfill({ status: 200, contentType: "image/png", body: PLACEHOLDER_PNG });
}

type StubbedContext = BrowserContext & { __storageImageStub?: boolean };

/** Install the stub on one context (idempotent). */
export async function stubStorageImages(context: BrowserContext): Promise<BrowserContext> {
  const ctx = context as StubbedContext;
  if (ctx.__storageImageStub) return context;
  ctx.__storageImageStub = true;
  for (const glob of STORAGE_IMAGE_GLOBS) await context.route(glob, answer);
  return context;
}

/** Remove the stub from one context: a spec that opted in to real photos. */
export async function unstubStorageImages(context: BrowserContext): Promise<void> {
  const ctx = context as StubbedContext;
  if (!ctx.__storageImageStub) return;
  for (const glob of STORAGE_IMAGE_GLOBS) await context.unroute(glob, answer);
  ctx.__storageImageStub = false;
}

/**
 * Stub every context this browser creates from now on (Playwright's own
 * `context` fixture and specs that call `browser.newContext()` / `newPage()`).
 * Does nothing when `real` is true.
 */
export function stubStorageImagesOnBrowser(browser: Browser, { real = false }: { real?: boolean } = {}): Browser {
  const b = browser as Browser & { __storageImageStub?: boolean };
  if (real || b.__storageImageStub) return browser;
  b.__storageImageStub = true;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args: Parameters<Browser["newContext"]>) => stubStorageImages(await newContext(...args));
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args: Parameters<Browser["newPage"]>) => {
    const page = await newPage(...args);
    await stubStorageImages(page.context());
    return page;
  };
  return browser;
}
