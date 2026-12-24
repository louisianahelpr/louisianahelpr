/**
 * JOB-014 (owner rule F268a, 2026-11-12: what a guest sees of a job has "No poster, no address, no coordinates, no
 * photos"). The guest lists asked for `photos` and `scope_video_url` and the server answered anyone holding the
 * publishable key. Held here: the newest server definitions give a reader with no session neither, no guest list asks
 * for them, and the link preview asks only whether there is a photo. Behavior: pglite/guestsReadNoJobPhotos.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text[] ELSE photos END AS photos, |     photos,
 * @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text ELSE scope_video_url END AS scope_video_url, |     scope_video_url,
 * @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN (SELECT auth.uid()) IS NULL THEN NULL::text[] ELSE photos END AS photos, |     photos,
 * @mutate src/lib/guestJobsQuery.ts | materials_note, boosted_at | materials_note, photos, boosted_at
 * @mutate src/boot/guestJobsPrefetch.ts | description,category | description,scope_video_url,category
 * @mutate api/share.ts | pricing_mode,expires_at,parish | pricing_mode,expires_at,photos,parish
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GUEST_JOBS_SELECT } from "@/lib/guestJobsQuery";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";

const ROOT = resolve(__dirname, "../..");
const MIG = resolve(ROOT, "supabase/migrations");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

/** The newest statement that starts with `head`, up to the end of its body. */
function newest(head: RegExp, end: RegExp): string {
  let found = "";
  const files = readdirSync(MIG).filter((x) => x.endsWith(".sql")).sort();
  expect(files.length).toBeGreaterThan(2443);
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(resolve(MIG, f), "utf8"));
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      found = rest.slice(0, rest.slice(1).search(end) + 1);
    }
  }
  return found;
}
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("JOB-014: with no account, no job photos and no walkthrough video", () => {
  it("the newest open_jobs_browse gives anon neither", () => {
    const view = flat(newest(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+public\.open_jobs_browse\b/gi, /;/));
    expect(view).toContain("CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text[] ELSE photos END AS photos,");
    expect(view).toContain("CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text ELSE scope_video_url END AS scope_video_url,");
  });

  it("the newest get_ranked_open_jobs gives a caller with no session no photos", () => {
    const fn = flat(newest(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.get_ranked_open_jobs\s*\(/gi, /\$function\$;|\$\$;/));
    expect(fn).toContain("CASE WHEN (SELECT auth.uid()) IS NULL THEN NULL::text[] ELSE photos END AS photos,");
  });

  it("no guest list asks for them", () => {
    expect(GUEST_JOBS_SELECT).toMatch(/\bdescription\b/);
    expect(GUEST_JOBS_SELECT).not.toMatch(/\bphotos\b|\bscope_video_url\b/);
    expect(blankComments(read("src/boot/guestJobsPrefetch.ts"))).not.toMatch(/\bphotos\b|\bscope_video_url\b/);
  });

  it("the link preview asks whether there is a photo, never for its address", () => {
    const share = blankComments(read("api/share.ts"));
    const columns = share.match(/"(id,title,category,budget,[^"]*)"/)?.[1] ?? "";
    expect(columns).toContain("parish");
    expect(columns).not.toMatch(/\bphotos\b|\bscope_video_url\b/);
    expect(share).toContain("rpc/open_job_has_photo");
  });
});
