/**
 * a11y-webkit-prod 51814910379 (2026-12-25): "job-detail-1: keyed to a fixture id that does not exist on prod", six
 * skips in each engine, each one a failure. The sweep asked the PUBLIC list for an open job, and no member had one; the
 * durable test job (scripts/e2e/browseFixture.mjs) is hidden from everyone but the test accounts it signs in as.
 */
// @mutate e2e/a11y-prod/openJobToSweep.ts | for (const headers of [publicHeaders, accountHeaders]) { | for (const headers of [publicHeaders]) {
// @mutate e2e/a11y-prod/openJobToSweep.ts | if (!r.ok()) throw new Error(`reading open_jobs_browse: HTTP ${r.status()}`); | if (!r.ok()) continue;
// @mutate e2e/a11y-prod/reduced-motion.spec.ts | realJobId = await openJobToSweep(request, { | void (request, {
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { openJobToSweep } from "../../e2e/a11y-prod/openJobToSweep";

const member = { url: "https://db.test", publicHeaders: { Authorization: "Bearer anon" }, accountHeaders: { Authorization: "Bearer test-account" } };
/** Answers the public list and the test account's own, by who asks. */
function api(publicIds: string[], ownIds: string[], status = 200) {
  const asked: string[] = [];
  const get = async (_url: string, opts?: { headers?: Record<string, string> }) => {
    const own = opts?.headers?.Authorization === "Bearer test-account";
    asked.push(own ? "test account" : "signed out");
    return { ok: () => status === 200, status: () => status, json: async () => (own ? ownIds : publicIds).map((id) => ({ id })) };
  };
  return { asked, request: { get } as unknown as Parameters<typeof openJobToSweep>[0] };
}

describe("the signed-in sweeps always have an open job to open", () => {
  it("takes the public's open job when there is one", async () => {
    const a = api(["public-job"], ["test-job"]);
    expect(await openJobToSweep(a.request, member)).toBe("public-job");
    expect(a.asked).toEqual(["signed out"]);
  });
  it("takes the test account's own when no member has a job open", async () => {
    expect(await openJobToSweep(api([], ["test-job"]).request, member)).toBe("test-job");
  });
  it("a refused read is an error, not an empty marketplace", async () => {
    await expect(openJobToSweep(api([], [], 500).request, member)).rejects.toThrow(/HTTP 500/);
  });
  it.each(["a11y-prod", "reduced-motion"])("%s.spec.ts gets its job there", (spec) => {
    const code = blankComments(readFileSync(resolve(__dirname, `../../e2e/a11y-prod/${spec}.spec.ts`), "utf8"));
    expect(code.length).toBeGreaterThan(1000);
    expect(code).toMatch(/realJobId = await openJobToSweep\(request, \{ url: SUPABASE_URL, publicHeaders: .*accountHeaders: rest\(\w+\) \}\);/);
    expect(code).not.toContain("open_jobs_browse");
  });
});
