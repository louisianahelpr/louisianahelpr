import type { APIRequestContext } from "@playwright/test";

/** Who to ask as: the public (the anon key's own headers), then the shared test account (journeys fixtures `rest`). */
export type JobReaders = { url: string; publicHeaders: Record<string, string>; accountHeaders: Record<string, string> };

/**
 * One open job for the signed-in sweeps to open at /jobs/<id>.
 *
 * What the public sees first; when no member has an open job, what the TEST account sees: test jobs are hidden from
 * everyone else, and scripts/e2e/browseFixture.mjs keeps one open for good (never hired, never paid). Until 2026-12-27
 * only the public list was asked, so a day with no real open job (12-25, and 12-27: none) left the job page unswept in
 * six places, and the sweep red for it.
 *
 * null only when the test account sees none either. A read that fails throws: "could not ask" is not "there is none".
 */
export async function openJobToSweep(request: Pick<APIRequestContext, "get">, { url, publicHeaders, accountHeaders }: JobReaders): Promise<string | null> {
  for (const headers of [publicHeaders, accountHeaders]) {
    const r = await request.get(`${url}/rest/v1/open_jobs_browse?select=id&limit=1`, { headers });
    if (!r.ok()) throw new Error(`reading open_jobs_browse: HTTP ${r.status()}`);
    const id = ((await r.json()) as { id: string }[])[0]?.id;
    if (id) return id;
  }
  return null;
}
