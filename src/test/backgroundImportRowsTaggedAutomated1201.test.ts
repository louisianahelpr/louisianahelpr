/**
 * A crawler's "background import failed" row is tagged automated, like every other row its renderer writes.
 *
 * MEASURED 2026-12-01 (read-only SQL on prod error_logs, ~/.lh-shots/prod-errors-1201/TRIAGE.md): meta-webindexer's
 * renderer fails lazy chunks all day, and report() tags its rows automated since 11-29 (crawlerErrorsTaggedAutomated1129),
 * but the rows noteBackgroundImportFailure writes ("background import failed: <module>") build their own tags and
 * carried none, so each one counted as a real visitor's error.
 *
 * @mutate src/lib/errorLogger.ts |     tags: isAutomatedBrowser() \|\| isKnownCrawler() ? { source: "backgroundImport", module: name, automated: true } : { source: "backgroundImport", module: name }, |     tags: { source: "backgroundImport", module: name },
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchSpy = vi.hoisted(() => vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 })));
vi.stubGlobal("fetch", fetchSpy);
// The chunk that went dark: a throwing factory makes the dynamic import reject, as a failed chunk fetch does.
vi.mock("@/lib/posthog", () => {
  throw new Error("Failed to fetch dynamically imported module: /assets/posthog-x.js");
});
vi.mock("@/lib/sentry", () => ({ captureException: vi.fn() }));

import { report, _resetBackgroundFailureReportsForTests } from "@/lib/errorLogger";
import { __resetChunkReloadForTests } from "@/lib/chunkReload";

/** As prod error_logs stored it (2026-11-26..12-01). */
const META_WEBINDEXER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))";
const PERSON = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.3 Mobile/15E148 Safari/604.1";

type Row = { message: string; tags: Record<string, unknown> };
const setUA = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
const realUA = window.navigator.userAgent;
const backgroundRow = async (): Promise<Row> => {
  const find = () => fetchSpy.mock.calls.flatMap((c) => JSON.parse(String(c[1].body)) as Row[]).filter((r) => r.message === "background import failed: posthog");
  await vi.waitFor(() => expect(find()).toHaveLength(1), { timeout: 3000 });
  return find()[0];
};

beforeEach(() => {
  Object.defineProperty(window, "location", { value: new URL("https://www.louisianahelpr.com/gift-guides/her"), writable: true });
  fetchSpy.mockClear();
  __resetChunkReloadForTests();
  _resetBackgroundFailureReportsForTests();
});
afterEach(() => setUA(realUA));

describe("background import failed rows", () => {
  it("a crawler's row is tagged automated, and still names its module", async () => {
    setUA(META_WEBINDEXER);
    report(new Error("anything that fans out to posthog"));
    const row = await backgroundRow();
    expect(row.tags).toEqual({ source: "backgroundImport", module: "posthog", automated: true });
  });

  it("a person's row is not tagged (the floor)", async () => {
    setUA(PERSON);
    report(new Error("anything that fans out to posthog"));
    const row = await backgroundRow();
    expect(row.tags).toEqual({ source: "backgroundImport", module: "posthog" });
  });
});
