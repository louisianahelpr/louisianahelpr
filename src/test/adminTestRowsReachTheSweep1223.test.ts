/**
 * #2353: the prod messy-input sweep's two admin forms (credential Reject,
 * dispute Decide) open from a queue row, and every row it owns there is a test
 * row the admin screens hide on purpose. e2e/prod-audit/adminTestRows.ts edits
 * the reply inside the sweep's own browser. This pins the two things that make
 * that safe: a real member's row never reaches the page, and only the queue's
 * own read is touched. The rest is the wiring, without which both forms go back
 * to never drawing.
 *
 * @mutate e2e/prod-audit/adminTestRows.ts | rows.filter((r) => r.user_id === helperId) : [] | rows : []
 * @mutate e2e/prod-audit/adminTestRows.ts | rows.filter((r) => r.user_id === helperId) : [] | rows.filter((r) => r.user_id === helperId) : rows
 * @mutate e2e/prod-audit/adminTestRows.ts | rows.filter((r) => r.is_seed === true).map | rows.map
 * @mutate e2e/prod-audit/adminTestRows.ts | ({ ...r, is_seed: false }) | ({ ...r })
 * @mutate e2e/prod-audit/adminTestRows.ts | method === "GET" && u.pathname | u.pathname
 * @mutate e2e/prod-audit/adminTestRows.ts | && u.searchParams.get("status") === "eq.disputed" | && true
 * @mutate e2e/prod-audit/adminTestRows.ts | res.ok() ? await res.json() : null | await res.json()
 * @mutate e2e/prod-audit/messyInputForms.ts |     beforeOpen: showTestCredentialRows, |
 * @mutate e2e/prod-audit/messyInputForms.ts |     beforeOpen: showTestDisputes, |
 * @mutate e2e/prod-audit/messy-input.spec.ts |   if (f.beforeOpen) await f.beforeOpen(page); |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Page, Route } from "@playwright/test";
import { isOpenDisputesRead, onlySeedJobsUnmarked, onlyTestHelperRows, showTestDisputes } from "../../e2e/prod-audit/adminTestRows";
import { blankComments } from "./helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));
const API = "https://db.example/rest/v1";

/** Install the dispute routes on a stand-in page and hand back the handler. */
async function disputeHandler() {
  let handler: ((r: Route) => unknown) | undefined;
  await showTestDisputes({ route: async (_: string, h: (r: Route) => unknown) => { handler = h; } } as unknown as Page);
  return handler!;
}
function routeFor(method: string, url: string, ok: boolean, body: unknown) {
  const fulfill = vi.fn();
  const fallback = vi.fn();
  const response = { ok: () => ok, json: async () => body };
  const route = { request: () => ({ method: () => method, url: () => url }), fetch: async () => response, fulfill, fallback } as unknown as Route;
  return { route, fulfill, fallback, response };
}

describe("the sweep's admin queues hold our test rows and no real member's", () => {
  it("keeps only the test helper's credentials", () => {
    const rows = [{ user_id: "helper" }, { user_id: "real-member" }];
    expect(onlyTestHelperRows(rows, "helper")).toEqual([{ user_id: "helper" }]);
    expect(onlyTestHelperRows(rows, undefined), "no known test helper: show nobody").toHaveLength(0);
  });

  it("keeps only test disputes, unmarked so the screen draws them", () => {
    expect(onlySeedJobsUnmarked([{ id: "a", is_seed: true }, { id: "b", is_seed: false }, { id: "c", is_seed: null }]))
      .toEqual([{ id: "a", is_seed: false }]);
  });

  it("touches the open-disputes read and nothing else", async () => {
    expect(isOpenDisputesRead("GET", `${API}/jobs?select=id&status=eq.disputed`)).toBe(true);
    expect(isOpenDisputesRead("PATCH", `${API}/jobs?id=eq.1&status=eq.disputed`)).toBe(false);
    expect(isOpenDisputesRead("GET", `${API}/jobs?select=id&dispute_resolved_at=not.is.null`)).toBe(false);
    const other = routeFor("GET", `${API}/jobs?select=id&id=in.(1)`, true, []);
    await (await disputeHandler())(other.route);
    expect(other.fallback).toHaveBeenCalledOnce();
    expect(other.fulfill).not.toHaveBeenCalled();
  });

  it("a failed read reaches the page as it came, never as an empty queue", async () => {
    const url = `${API}/jobs?select=id&status=eq.disputed`;
    const failed = routeFor("GET", url, false, [{ id: "a", is_seed: true }]);
    await (await disputeHandler())(failed.route);
    expect(failed.fulfill).toHaveBeenCalledWith({ response: failed.response });
    const good = routeFor("GET", url, true, [{ id: "a", is_seed: true }, { id: "b", is_seed: false }]);
    await (await disputeHandler())(good.route);
    expect(good.fulfill).toHaveBeenCalledWith({ response: good.response, json: [{ id: "a", is_seed: false }] });
  });
});

describe("the wiring", () => {
  const forms = code("e2e/prod-audit/messyInputForms.ts");
  /** The setup function a form's own entry names, or undefined when the entry or the field is gone. */
  const setupOf = (name: string) => {
    const at = forms.indexOf(`name: "${name}"`);
    return at < 0 ? undefined : /beforeOpen: (\w+),/.exec(forms.slice(at, forms.indexOf("covers:", at)))?.[1];
  };
  it("both forms set their rows up", () => {
    expect(setupOf("admin-credential-reject")).toBe("showTestCredentialRows");
    expect(setupOf("admin-dispute-decide")).toBe("showTestDisputes");
  });
  it("before the page's first request", () => {
    const spec = code("e2e/prod-audit/messy-input.spec.ts");
    const at = spec.indexOf("await f.beforeOpen(page)");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(spec.indexOf("await page.goto(f.url)"));
  });
});
