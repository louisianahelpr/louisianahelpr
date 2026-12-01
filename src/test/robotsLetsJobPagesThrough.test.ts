/**
 * A shared job link (/jobs/<id>) must stay fetchable: api/share.ts's link
 * preview needs the OS to get past robots.txt (see the note in that file).
 * The Jobs tab moved to /jobs on 2026-09-24, and its `Disallow: /jobs` is a
 * prefix of every job page, so this evaluates robots.txt the way RFC 9309
 * says a crawler must (longest matching rule wins, Allow wins a tie) and
 * asserts the answer for real paths, not for the text of one line.
 *
 * Walk 12-1 #172: public/robots.txt is directives only. Its old engineering notes (audit IDs, bug history) were
 * public; they live here now:
 * - The Disallow list covers authenticated-only and account-state screens. None has a server-side noindex or a
 *   real redirect for a crawler that doesn't run JS (ProtectedRoute's bounce and NotFound's noindex are client-side),
 *   so without the list each was a crawlable 200 identical to the homepage (lh-seo-web SW-003, 2026-09-02).
 * - Never Disallow a link-preview path (/jobs/<id>, /shops/<id>, /declutter/item/<id>): a path-level Disallow blocks
 *   the FETCH that api/share.ts's preview card needs. Apple's share-sheet fetcher reads as `User-agent: *` and honors
 *   robots.txt, so `Disallow: /jobs/` once showed a generic icon on every shared job (fixed 2026-09-11). Keep those
 *   out of search with the robots meta api/share.ts writes and vercel.json's X-Robots-Tag instead. /jobs is the
 *   signed-in Jobs tab; `Allow: /jobs/` keeps its job pages fetchable (RFC 9309: the longest rule wins).
 * - /shops is the signed-in browse tab; /shops/<id> stays fetchable (SH2b, 2026-10-19).
 * - /tools/ is an internal utility (client-only Apple JWT signer) that already carries noindex.
 */
// @mutate public/robots.txt | Allow: /jobs/ | Allow: /jobz/
// @mutate public/robots.txt | Disallow: /tools/ | # Internal engineering utility: see the audit notes\nDisallow: /tools/
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const rules = readFileSync(join(__dirname, "..", "..", "public", "robots.txt"), "utf8")
  .split("\n")
  .map((l) => l.replace(/#.*/, "").trim())
  .map((l) => /^(allow|disallow):\s*(\S*)$/i.exec(l))
  .filter((m): m is RegExpExecArray => !!m && m[2] !== "")
  .map((m) => ({ allow: m[1].toLowerCase() === "allow", path: m[2] }));

function allowed(path: string): boolean {
  const hits = rules.filter((r) => path.startsWith(r.path));
  if (hits.length === 0) return true;
  const best = Math.max(...hits.map((r) => r.path.length));
  return hits.some((r) => r.path.length === best && r.allow);
}

describe("robots.txt", () => {
  it("parses real rules", () => {
    expect(rules.length).toBeGreaterThan(5);
  });
  it("lets a shared job page through", () => {
    expect(allowed("/jobs/3f0c9a4e-0000-4000-8000-000000000000")).toBe(true);
  });
  it("still keeps the signed-in tabs out", () => {
    for (const p of ["/home", "/posts", "/jobs", "/messages", "/profile"]) expect(allowed(p), p).toBe(false);
  });
  it("is directives only: no comment lines on the public file (walk 12-1 #172)", () => {
    const text = readFileSync(join(__dirname, "..", "..", "public", "robots.txt"), "utf8");
    expect(text.split("\n").filter((l) => l.trim().startsWith("#"))).toEqual([]);
    expect(text).toContain("Sitemap: https://www.louisianahelpr.com/sitemap.xml");
  });
});
