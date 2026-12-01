/**
 * Audit 12-1 #77: React Router matches /25Days (capital D) to the /25days route, but SponsorPage checked
 * pathname === "/25days" exactly, so /25Days drew the BRAND page ('You're invited!', the sign-up form) instead of the
 * entrant page. It now compares the path in lower case. (The server's 404 for /25Days and /Sponsor, a vercel.json
 * redirect, is left to the static-seo lane's file.)
 *
 * @mutate src/pages/sponsor/SponsorPage.tsx |   if (pathname.toLowerCase() === "/25days") { |   if (pathname === "/25days") {
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const page = blankComments(readFileSync(join(__dirname, "..", "pages/sponsor/SponsorPage.tsx"), "utf8"));

describe("#77: /25Days draws the entrant page", () => {
  it("SponsorPage picks the entrant page by the lower-cased path, and never by the exact one", () => {
    expect(page.length).toBeGreaterThan(1000);
    expect(page).toContain('if (pathname.toLowerCase() === "/25days") {');
    expect(page).not.toMatch(/pathname === "\/25days"/);
  });
});
