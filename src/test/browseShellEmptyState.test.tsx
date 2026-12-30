/**
 * Q2705 /browse empty state in the raw HTML (measured 2026-11-06: prod had 0 guest-visible open jobs, so the HTML shell
 * drew nothing and the page's LCP was the empty state's sentence at ~4.6 s live on Slow 4G, painted only by the app).
 *
 * Pins, each against the app's own code:
 *   1. SHELL_EMPTY_HTML is React's static render of DashboardGuest's unfiltered web empty state (its `flex` wrapper,
 *      the quiet EmptyState (owner 12-21: no icon), its title and body, GuestEmptyStateActions unfiltered) byte for byte, made a
 *      picture only (aria-hidden + inert); DashboardGuest still draws exactly that state;
 *   2. it is drawn ONLY when the read succeeded and the feed will draw no job (every row expired, or none), never on
 *      a failed read, never while any live row exists (a crew with spots left is not drawn as a card, but the app
 *      draws it, so the HTML must not say "nothing today");
 *   3. it sits where the cards would (inside the same page-measure body, footer after it) and marks the overlay
 *      data-shell-empty, which adoptBrowseShell drops on a filtered URL (the app's copy differs there).
 *
 * @mutate src/lib/browseShellCards.mjs |   return !rows.some((j) => j && typeof j === "object" && (!j.expires_at \|\| Date.parse(j.expires_at) > now)); |   return true;
 * @mutate src/lib/browseShellCards.mjs |   if (!Array.isArray(rows)) return false; |   if (!Array.isArray(rows)) return true;
 * @mutate src/lib/browseShellCards.mjs |   if (jobs.length === 0 && !empty) return ""; |   if (jobs.length === 0) return "";
 * @mutate src/lib/browseShellCards.mjs |     (empty ? `<div class="${SHELL_EMPTY_ROOM}">${SHELL_EMPTY_HTML}</div>` : | (false ? "" :
 * @mutate src/lib/browseShellCards.mjs | <p class="mt-2 max-w-[26rem] font-sans text-ds-16 | <p class="mt-2 max-w-[26rem] font-sans text-ds-14
 * @mutate src/lib/browseShellCards.mjs | ${empty ? ' data-shell-empty=""' : ""} | ${""}
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LucideProvider } from "lucide-react";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import fs from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { EmptyState } from "@/components/ui/EmptyState";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import { browseShellHtml, SHELL_EMPTY_HTML, SHELL_EMPTY_ROOM, shellFeedIsEmpty, withBrowseShell } from "@/lib/browseShellCards.mjs";

const TITLE = "No open jobs right now.";
const BODY = "New jobs show up here as people post them.";
const NOW = Date.parse("2026-11-06T18:00:00Z");
const EMBLEM = { src: "/assets/helpr-logo-256-abc.webp", srcset: "/assets/helpr-logo-96-abc.webp 96w, /assets/helpr-logo-256-abc.webp 256w" };
const noop = vi.fn();

function realEmptyState(): string {
  // DashboardGuest's web branch (emptyWrapperClass "flex flex-col" since first launch 12-03), inside App.tsx's LucideProvider (Q2027: one icon weight).
  return renderToStaticMarkup(
    <LucideProvider strokeWidth={ICON_STROKE_PX} nonScalingStroke>
      <div className="flex flex-col">
        <EmptyState
          variant="quiet"
          title={TITLE}
          body={BODY}
          action={
            <GuestEmptyStateActions
              hasFilters={false}
              nearbyActive={false}
              nextMiles={10}
              onWiden={noop}
              onShowAllLocations={noop}
              onClearFilters={noop}
              onNotify={noop}
            />
          }
        />
      </div>
    </LucideProvider>,
  );
}

describe("/browse's raw HTML draws the guest feed's empty state when no job is open", () => {
  it("SHELL_EMPTY_HTML is the real empty state's render, byte for byte, as a picture only", () => {
    const real = realEmptyState().replace(/^<div class="flex flex-col">/, '<div aria-hidden="true" inert="" class="flex flex-col">');
    expect(real, "the guest empty state changed: paste this string into SHELL_EMPTY_HTML").toBe(SHELL_EMPTY_HTML);
    expect(SHELL_EMPTY_HTML.length).toBeGreaterThan(1200); // 1,435 with one button (owner 12-21); a floor against an empty picture
    expect(SHELL_EMPTY_HTML).toContain(`>${TITLE}<`);
    expect(SHELL_EMPTY_HTML).toContain("Get job alerts");
  });

  it("DashboardGuest still draws that exact state on the web", () => {
    const src = blankComments(fs.readFileSync("src/pages/home/DashboardGuest.tsx", "utf8"));
    // Polish 12-2: through wordInLang (Spanish for a Spanish reader), with these exact English words.
    expect(src).toContain(`: wordInLang("pub.guest.emptyTitle", "${TITLE}")`);
    expect(src).toContain(`: wordInLang("pub.guest.emptyBody", "${BODY}")`);
    expect(src).toContain('const emptyWrapperClass = appLook ? "flex-1 flex flex-col" : "flex flex-col";');
    // Owner 2026-12-30: in the app look the words sit in the middle of the room between the tabs and the foot row.
    expect(src).toContain('className={onlyEmpty ? "flex-1 min-h-0 pt-0 pb-0 flex flex-col" : "flex-1 min-h-0 pt-0 pb-0"}');
    expect(src).toMatch(/<EmptyState\s+variant="quiet"\s+title=\{\s+filters\.hasFilters/);
    expect(src).toMatch(/<GuestEmptyStateActions\s+hasFilters=\{filters\.hasFilters\}/);
  });

  it("drawn only on a successful read with no live row", () => {
    const expired = { title: "Old", category: "yard_work", budget: 50, location: "Lafayette, LA", status: "open", expires_at: "2026-11-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" };
    const crew = { title: "Crew", category: "moving", budget: 90, location: "Lafayette, LA", status: "accepted", is_group_job: true, created_at: "2026-11-05T00:00:00Z" };
    expect(shellFeedIsEmpty([], NOW)).toBe(true);
    expect(shellFeedIsEmpty([expired], NOW)).toBe(true);
    expect(shellFeedIsEmpty(null, NOW)).toBe(false);
    expect(shellFeedIsEmpty(undefined, NOW)).toBe(false);
    expect(shellFeedIsEmpty([crew], NOW)).toBe(false);
    expect(shellFeedIsEmpty([expired, crew], NOW)).toBe(false);

    for (const rows of [[], [expired]]) {
      const html = browseShellHtml(rows, NOW, EMBLEM);
      expect(html).toContain('<div id="lh-browse-shell" data-shell-empty="" class=');
      expect(html).toContain(SHELL_EMPTY_HTML);
      expect(html).not.toContain("data-feed-card");
    }
    // A live crew the HTML does not draw as a card: no empty state, no shell at all (the page as it was).
    expect(browseShellHtml([crew], NOW, EMBLEM)).toBe("");
    expect(browseShellHtml(null, NOW, EMBLEM)).toBe("");
    const page = '<html><body><div id="root"><div id="boot-loader" role="status"></div></div></body></html>';
    expect(withBrowseShell(page, null, NOW)).toBe(page);
    expect(withBrowseShell(page, [], NOW)).toContain('<div id="boot-loader" role="status"><div id="lh-browse-shell" data-shell-empty=""');
  });

  it("sits where the cards would, in the same body, the footer after it", () => {
    const html = browseShellHtml([], NOW, EMBLEM);
    // F017: the body closes inside the one public container, then flex-1, then the footer. Quiet list 12-21: nothing
    // stands between the title and the words.
    expect(html).toContain(`<div class="px-5 sm:px-8 lg:px-12 pb-4"><div class="mx-auto page-measure"><div class="${SHELL_EMPTY_ROOM}">${SHELL_EMPTY_HTML}</div></div></div></div></div><div class="hidden min-[900px]:block"><footer `);
    // No arrow, and no "Jobs (0)" over "No open jobs right now." (D-145).
    expect(html).not.toContain("lucide-arrow-left");
    expect(html).toContain('<h1 class="text-page-title leading-tight truncate">Jobs</h1>');
    const card = { title: "Mow the front yard", category: "yard_work", budget: 85, location: "Lafayette, LA", status: "open", created_at: "2026-10-31T12:00:00Z" };
    const cards = browseShellHtml([card], NOW, EMBLEM);
    expect(cards).not.toContain("data-shell-empty");
    expect(cards).not.toContain(TITLE);
  });
});
