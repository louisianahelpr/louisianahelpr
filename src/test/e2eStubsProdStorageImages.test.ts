/**
 * Test browsers never pull real photos from PROD Storage (prod errors 2026-12-01).
 *
 * 2026-11-30 17:50-20:40Z: CI HeadlessChrome on local builds (127.0.0.1:4173)
 * that read prod made 23,565 prod image renders; each burst matched a pgbouncer
 * max_client_conn burst (6,281 refusals) and Storage 429'd 103 photo requests
 * from a real signed-out Declutter visitor. e2e/storageImageStub.ts answers
 * image requests to /storage/v1/render/image/ and /storage/v1/object/public/
 * with a 1x1 PNG in every context a metered spec's browser creates
 * (e2e/prodTest.ts); a spec opts back in with test.use({ realStorageImages: true }).
 */
// @mutate e2e/prodTest.ts |       stubStorageImagesOnBrowser(browser, { real: realStorageImagesFromEnv() });\n |
// @mutate e2e/storageImageStub.ts |   for (const glob of STORAGE_IMAGE_GLOBS) await context.route(glob, answer); |   void answer;
// @mutate e2e/storageImageStub.ts |   await route.fulfill({ status: 200, contentType: "image/png", body: PLACEHOLDER_PNG }); |   await route.continue();
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  STORAGE_IMAGE_GLOBS,
  isStorageImageUrl,
  realStorageImagesFromEnv,
  stubStorageImagesOnBrowser,
  unstubStorageImages,
} from "../../e2e/storageImageStub";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const SUPA = "https://fncmgoasalhdgfwzhsqa.supabase.co";

type Handler = (route: unknown) => Promise<void>;

function fakeContext() {
  const routes = new Map<string, Handler>();
  return {
    routes,
    route: async (glob: string, h: Handler) => void routes.set(glob, h),
    unroute: async (glob: string) => void routes.delete(glob),
  };
}

function fakeBrowser() {
  const made: ReturnType<typeof fakeContext>[] = [];
  const browser = {
    newContext: async () => {
      const c = fakeContext();
      made.push(c);
      return c;
    },
    newPage: async () => {
      const c = fakeContext();
      made.push(c);
      return { context: () => c };
    },
  };
  return { browser, made };
}

function fakeRoute(resourceType: string) {
  const calls: string[] = [];
  let body: Buffer | undefined;
  return {
    calls,
    body: () => body,
    route: {
      request: () => ({ resourceType: () => resourceType }),
      fulfill: async (o: { body: Buffer; contentType: string }) => {
        calls.push(`fulfill ${o.contentType}`);
        body = o.body;
      },
      fallback: async () => void calls.push("fallback"),
      continue: async () => void calls.push("continue"),
    },
  };
}

describe("e2e browsers answer PROD Storage photos themselves (2026-11-30 pooler 429s)", () => {
  it("every context and page the browser creates gets both Storage image routes", async () => {
    const { browser, made } = fakeBrowser();
    stubStorageImagesOnBrowser(browser as never);
    await browser.newContext();
    await browser.newPage();
    expect(made.length).toBe(2);
    for (const c of made) expect([...c.routes.keys()].sort()).toEqual([...STORAGE_IMAGE_GLOBS].sort());
  });

  it("an image request is answered with a PNG and never reaches prod; a non-image one goes through", async () => {
    const { browser, made } = fakeBrowser();
    stubStorageImagesOnBrowser(browser as never);
    await browser.newContext();
    for (const handler of made[0].routes.values()) {
      const img = fakeRoute("image");
      await handler(img.route);
      expect(img.calls).toEqual(["fulfill image/png"]);
      expect(img.body()?.subarray(1, 4).toString()).toBe("PNG");
      const json = fakeRoute("fetch");
      await handler(json.route);
      expect(json.calls).toEqual(["fallback"]);
    }
  });

  it("opting in (E2E_REAL_STORAGE_IMAGES=1, or the realStorageImages option) leaves real photos", async () => {
    expect(realStorageImagesFromEnv({ E2E_REAL_STORAGE_IMAGES: "1" })).toBe(true);
    expect(realStorageImagesFromEnv({})).toBe(false);
    const { browser, made } = fakeBrowser();
    stubStorageImagesOnBrowser(browser as never, { real: true });
    await browser.newContext();
    expect(made[0].routes.size).toBe(0);

    const stubbed = fakeBrowser();
    stubStorageImagesOnBrowser(stubbed.browser as never);
    const ctx = await stubbed.browser.newContext();
    await unstubStorageImages(ctx as never);
    expect(ctx.routes.size).toBe(0);
  });

  it("matches the two photo paths the app loads, and nothing else on Storage", () => {
    expect(isStorageImageUrl(`${SUPA}/storage/v1/render/image/public/declutter-photos/a/b.jpg?width=400`)).toBe(true);
    expect(isStorageImageUrl(`${SUPA}/storage/v1/object/public/avatars/u/1.png`)).toBe(true);
    expect(isStorageImageUrl(`${SUPA}/storage/v1/object/sign/user-documents/x.pdf`)).toBe(false);
    expect(isStorageImageUrl(`${SUPA}/rest/v1/declutter_items?select=*`)).toBe(false);
    expect(isStorageImageUrl("not a url")).toBe(false);
  });

  it("e2e/prodTest.ts installs it on the worker's browser, and the metered specs import that test", () => {
    const src = blankComments(readFileSync(join(ROOT, "e2e/prodTest.ts"), "utf8"));
    expect(src).toMatch(/stubStorageImagesOnBrowser\(\s*browser\s*,\s*\{\s*real:\s*realStorageImagesFromEnv\(\)\s*\}\s*\)/);
    expect(src).toMatch(/if \(realStorageImages\) await unstubStorageImages\(context\)/);

    // Inventory: the specs this protects (every prod-reading spec imports
    // `test` from prodTest; src/test/requestBudget.test.ts enforces that).
    const specs: string[] = [];
    const walk = (dir: string) => {
      // One listing with file types, no stat before the read (CodeQL js/file-system-race).
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const name = entry.name;
        const p = join(dir, name);
        if (entry.isDirectory()) walk(p);
        else if (/\.spec\.ts$/.test(name) && /from "(\.\.?\/)+prodTest"/.test(readFileSync(p, "utf8"))) specs.push(p);
      }
    };
    walk(join(ROOT, "e2e"));
    expect(specs.length).toBeGreaterThan(20);
    expect(specs.some((p) => p.endsWith("e2e/mobile-viewports.spec.ts"))).toBe(true);
  });
});
