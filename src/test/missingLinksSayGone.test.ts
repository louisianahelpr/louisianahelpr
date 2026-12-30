/**
 * A LINK TO SOMETHING THAT IS GONE SAYS SO, never "couldn't load" with a Try again that can never work.
 *
 * a11y-webkit-prod 52529210361 (2026-12-29): rentals_listing raises PT404 for a home that isn't there, fetchListing
 * threw it, and since HOM-36 told a failed read from a gone home, every old listing link showed the load failure.
 * The shop page had the same bug (SHO-157), and a quote request (nightly-red #2375).
 *
 * THE CHECK. The sweep's "-missing" screens (e2e/happy-path/auditRoutes.ts) and SCREENS below match both ways, so a new
 * one is decided here. For each, the reads its page makes by the link's id are named; when a read's RPC raises PT404 in
 * the migrations' live definition, the read itself answers it, or the entry names the code on the screen that does.
 *
 * @mutate src/lib/rentals/listings.ts |   if (res.error?.code === "PT404") return null; |
 * @mutate src/components/shops/ShopView.tsx |   if (shop.isError && !isShopNotFound(shop.error)) { |   if (shop.isError) {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const src = (f: string) => blankComments(readFileSync(join(process.cwd(), f), "utf8"));

type Read = [file: string, fn: string];
const SCREENS: Record<string, { reads: Read[]; answeredBy?: [file: string, code: string] }> = {
  "book-helpr-missing": { reads: [["src/lib/bookMe.ts", "fetchBookCard"]] },
  "public-profile-missing": { reads: [["src/lib/profileLink/api.ts", "fetchPublicProfile"]] },
  "declutter-item-missing": { reads: [["src/lib/declutter/api.ts", "fetchItem"], ["src/lib/declutter/browseReads.ts", "fetchPhotos"]] },
  // The request is looked for in the member's own list first, so the quotes read's refusal is never what is drawn.
  "quotes-request-missing": { reads: [["src/lib/quotes/api.ts", "fetchQuotesForRequest"]], answeredBy: ["src/pages/quotes/QuoteRequestPage.tsx", "if (!request) {"] },
  "quotes-send-missing": { reads: [["src/lib/quotes/api.ts", "fetchOpenQuoteRequests"]] },
  "tip-missing": { reads: [["src/pages/tips/TipMoment.tsx", "TipMoment"]] },
  "rentals-request-missing": { reads: [["src/lib/rentals/api.ts", "fetchRequest"], ["src/lib/rentals/api.ts", "fetchRequestPhotos"], ["src/lib/rentals/api.ts", "fetchRequestJobState"]] },
  "rentals-listing-missing": { reads: [["src/lib/rentals/listings.ts", "fetchListing"]] },
  "rentals-listing-edit-missing": { reads: [["src/lib/rentals/listings.ts", "fetchMyListing"]] },
  "job-detail-missing": { reads: [["src/pages/jobs/JobDetail.tsx", "JobDetail"]] },
  "user-profile-missing": { reads: [["src/pages/user/useUserProfileData.ts", "useUserProfileData"]] },
  "shop-missing": { reads: [["src/lib/shops/api.ts", "fetchShop"]], answeredBy: ["src/components/shops/ShopView.tsx", "if (shop.isError && !isShopNotFound(shop.error)) {"] },
};

/** A top-level function's text: from its declaration to the closing brace at the margin. */
function bodyOf([file, fn]: Read): string {
  const text = src(file);
  const at = text.search(new RegExp(`^(?:export )?(?:default )?(?:async )?function ${fn}\\b|^(?:export )?const ${fn}\\b|^export default function ${fn}\\b`, "m"));
  expect(at, `${fn} is not in ${file}`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf("\n}", at);
  return text.slice(at, end < 0 ? undefined : end);
}

const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const raisesNotFound = (rpc: string) => /ERRCODE\s*=\s*'PT404'/.test(blankSqlComments(defs.get(rpc)?.stmt ?? ""));
const rpcsIn = (body: string) => [...body.matchAll(/\.rpc\(\s*"(\w+)"/g)].map((m) => m[1]);

describe("a link to something gone says it is gone", () => {
  it("covers exactly the sweep's missing screens", () => {
    const swept = [...src("e2e/happy-path/auditRoutes.ts").matchAll(/name: "([a-z-]+-missing)"/g)].map((m) => m[1]);
    expect(swept.length).toBeGreaterThan(11);
    expect(Object.keys(SCREENS).sort()).toEqual([...new Set(swept)].sort());
  });

  it("no missing screen reads a not-found answer as a failed read", () => {
    const raising: string[] = [];
    for (const [screen, { reads, answeredBy }] of Object.entries(SCREENS)) {
      for (const read of reads) {
        const body = bodyOf(read);
        expect(body, `${read[1]} reads nothing`).toMatch(/supabase|useQuery|readItems|fetch/);
        for (const rpc of rpcsIn(body)) {
          expect(defs.has(rpc), `${rpc} has no definition in the migrations`).toBe(true);
          if (!raisesNotFound(rpc)) continue;
          raising.push(rpc);
          const answered = /code === "PT404"\) return null/.test(body) || (!!answeredBy && src(answeredBy[0]).includes(answeredBy[1]));
          expect(answered, `${screen}: ${rpc} raises PT404 for a missing row and ${read[1]} throws it, so the page says it couldn't load`).toBe(true);
        }
      }
    }
    expect(raising.sort()).toEqual(["get_quotes_for_request", "rentals_listing", "shops_get_shop"]);
  });
});
