/**
 * The two admin forms the sweep can no longer reach by address alone (#2353).
 *
 * Owner rule (seedRows.ts): an admin screen never shows a test row. Every row
 * these queues hold for the sweep IS a test row, so the credential Reject form
 * and the dispute Decide form never drew. The product keeps its rule; the sweep
 * changes what its OWN browser is told instead, by editing the reply to the
 * queue's read. Nothing on the server changes.
 *
 * Only our test rows are kept: a real member's row is dropped before the page
 * sees it, so the sweep can never type into a real member's record.
 */
import type { Page, Route } from "@playwright/test";

type Row = Record<string, unknown>;

/** The credential queue as the sweep sees it: the test helper's rows, nobody else's. */
export function onlyTestHelperRows(rows: Row[], helperId: string | undefined): Row[] {
  return helperId ? rows.filter((r) => r.user_id === helperId) : [];
}

/** The dispute queue as the sweep sees it: test jobs only, no longer marked as test so the screen draws them. */
export function onlySeedJobsUnmarked(rows: Row[]): Row[] {
  return rows.filter((r) => r.is_seed === true).map((r) => ({ ...r, is_seed: false }));
}

/** The open-disputes read, and not the resolved one, the stranded one, or a write. */
export function isOpenDisputesRead(method: string, url: string): boolean {
  const u = new URL(url);
  return method === "GET" && u.pathname.endsWith("/rest/v1/jobs") && u.searchParams.get("status") === "eq.disputed";
}

/** Pass a reply through `keep`; a failed read reaches the page exactly as it came. */
async function editRows(route: Route, keep: (rows: Row[]) => Row[]): Promise<void> {
  const res = await route.fetch();
  const body: unknown = res.ok() ? await res.json() : null;
  if (!Array.isArray(body)) return route.fulfill({ response: res });
  return route.fulfill({ response: res, json: keep(body as Row[]) });
}

/** `helperId` is asked for when a reply lands, not at setup. Passed in so this file stays free of the harness (src/test imports it). */
export async function showCredentialRowsOf(page: Page, helperId: () => string | undefined): Promise<void> {
  await page.route("**/rest/v1/rpc/get_pending_credentials*", (route) =>
    editRows(route, (rows) => onlyTestHelperRows(rows, helperId())));
  // The screen then asks which of those people are test accounts; "none" is what draws the row.
  await page.route("**/rest/v1/rpc/admin_test_user_ids*", (route) => editRows(route, () => []));
}

export async function showTestDisputes(page: Page): Promise<void> {
  await page.route("**/rest/v1/jobs?*", (route) => {
    const req = route.request();
    return isOpenDisputesRead(req.method(), req.url()) ? editRows(route, onlySeedJobsUnmarked) : route.fallback();
  });
}
