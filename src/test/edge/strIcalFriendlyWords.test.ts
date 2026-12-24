/**
 * Audit ml lane ftu-06 (2026-12-16): FTU-0638 (a refused calendar link gets one plain sentence, no network jargon,
 * and the link field shows an example) and FTU-0639 (the "ready to post" notice reads "Fri, Dec 5").
 *
 * @mutate supabase/functions/str-ical-sync/index.ts | on ${checkoutDayLabel(checkoutDate)}. Tap | on ${checkoutDateStr}. Tap
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BlockedUrlError, FeedTooLargeError } from "../../../supabase/functions/str-ical-sync/safeFetch";
import { BLOCKED_URL_MESSAGE, sanitizeSyncError } from "../../../supabase/functions/str-ical-sync/syncError";
import { checkoutDayLabel, parseIcalDate } from "../../../supabase/functions/str-ical-sync/dates";

describe("FTU-0638: refused calendar links", () => {
  it("every refused link reads the same plain sentence, never the raw reason", () => {
    for (const reason of ["address is not publicly routable", "unsupported port"]) {
      const msg = sanitizeSyncError(new BlockedUrlError(reason));
      expect(msg).toBe(BLOCKED_URL_MESSAGE);
      expect(msg).not.toContain(reason);
    }
    expect(BLOCKED_URL_MESSAGE).not.toMatch(/routable|\bport\b|rejected/i);
  });

  it("too-large and transport failures keep their own sentences", () => {
    expect(sanitizeSyncError(new FeedTooLargeError(1024))).toMatch(/too large/);
    expect(sanitizeSyncError(new Error("Connection refused"))).toMatch(/^We couldn't load that calendar feed/);
  });

  it("the link field shows an example link", () => {
    const form = readFileSync("src/pages/profile/strSettings/AddCalendarForm.tsx", "utf8");
    expect(form).toMatch(/placeholder="https:\/\/www\.airbnb\.com\/calendar\/ical\/….ics"/);
  });
});

describe("FTU-0639: the checkout day in the notice", () => {
  it("formats the calendar day the host's way, the same day in every time zone", () => {
    expect(checkoutDayLabel(parseIcalDate("20261205"))).toBe("Sat, Dec 5");
    expect(checkoutDayLabel(parseIcalDate("20261231T170000Z"))).toBe("Thu, Dec 31");
  });

  it("the notice uses it, not the ISO date", () => {
    const src = readFileSync("supabase/functions/str-ical-sync/index.ts", "utf8");
    expect(src).toContain("Guests check out of ${propName} on ${checkoutDayLabel(checkoutDate)}.");
    expect(src).not.toContain("on ${checkoutDateStr}.");
  });
});
