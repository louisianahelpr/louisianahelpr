/**
 * PERF-SHELL footer (lead decision 11-01): /browse's raw HTML draws the site Footer exactly as the app does, because
 * while few jobs are open the footer's H emblem is on the first screen and is the page's LCP element.
 *
 * Pins, each against the app's own code:
 *   1. SHELL_FOOTER_HTML is React's static render of the real Footer (signed out) byte for byte, with only the
 *      emblem's src/srcset and the year left as slots; editing Footer.tsx without updating the copy turns this red;
 *   2. SHELL_LAYOUT_CLASS is PublicLayout's root class, and the shell wraps its body in PublicLayout's `flex-1`, so
 *      the footer stands where the app's does (pinned to the bottom of a short page);
 *   3. the drawn copy carries the page's own emblem file, this year, and is inert + aria-hidden (a picture only).
 *
 * @mutate src/lib/browseShellCards.mjs |     (emblem ? `<div class="${SHELL_DESKTOP_ONLY}">${shellFooterHtml(emblem, now)}</div>` : "") + |     "" +
 * @mutate src/lib/browseShellCards.mjs | <p class="text-ds-13 text-[hsl(var(--olivewood))]/80 max-w-xs leading-relaxed">Jobs and Declutter | <p class="text-ds-13 text-[hsl(var(--olivewood))]/80 max-w-sm leading-relaxed">Jobs and Declutter
 * @mutate src/lib/browseShellCards.mjs |   "min-h-screen page-warmth pb-[calc(var(--safe-area-bottom,0px)_+_var(--bottom-nav-h,96px))] relative flex flex-col overflow-x-clip"; |   "min-h-screen page-warmth relative flex flex-col overflow-x-clip";
 * @mutate src/lib/browseShellCards.mjs | " style="--bottom-nav-h:0px"><div aria-hidden | "><div aria-hidden
 * @mutate src/lib/browseShellCards.mjs |     `<div class="flex-1 outline-none"><div class="${SHELL_PUBLIC_CONTAINER}"><div class="mx-auto page-measure | `<div><div class="${SHELL_PUBLIC_CONTAINER}"><div class="mx-auto page-measure
 * @mutate src/lib/browseShellCards.mjs |     .replace("© __YEAR__ ", `© <!-- -->${year}<!-- --> `) |     .replace("© __YEAR__ ", `© ${year} `)
 * @mutate src/lib/browseShellCards.mjs |     .replace("<footer ", '<footer aria-hidden="true" inert="" '); |     .replace("<footer ", "<footer ");
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { LucideProvider } from "lucide-react";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import fs from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, ready: true }) }));

import Footer from "@/components/Footer";
import helprLogoSm from "@/assets/helpr-logo-96.webp";
import helprLogoMd from "@/assets/helpr-logo-256.webp";
import { browseShellHtml, SHELL_FOOTER_25DAYS_HTML, SHELL_FOOTER_HTML, SHELL_LAYOUT_CLASS, shellFooterHtml } from "@/lib/browseShellCards.mjs";
import { GIVEAWAY_LINK_UNTIL } from "@/lib/giveawayFooterLink.mjs";

const EMBLEM = { src: "/assets/helpr-logo-256-abc.webp", srcset: "/assets/helpr-logo-96-abc.webp 96w, /assets/helpr-logo-256-abc.webp 256w" };
const NOW = Date.parse("2026-11-01T12:00:00Z");
const ROW = { title: "Mow the front yard", category: "yard_work", budget: 85, location: "Lafayette, LA", status: "open", created_at: "2026-10-31T12:00:00Z" };

describe("/browse's raw HTML draws the app's own Footer", () => {
  it("SHELL_FOOTER_HTML is the real signed-out Footer's render, byte for byte", () => {
    // Inside App.tsx's LucideProvider, as the app draws it (Q2027: one icon weight). FTU-0064: drawn on a day the
    // footer's dated "25 Days of Giveaways" row shows, so the slot below always has a row to stand for.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const real = renderToStaticMarkup(<LucideProvider strokeWidth={ICON_STROKE_PX} nonScalingStroke><MemoryRouter><Footer /></MemoryRouter></LucideProvider>);
    vi.useRealTimers();
    expect(real.split(SHELL_FOOTER_25DAYS_HTML).length).toBe(2);
    const slotted = real
      .replace(SHELL_FOOTER_25DAYS_HTML, "__25DAYS__")
      // The app's emblem names its files by density (emblemSourcesAreDensityDescribed.test.tsx); the drawn copy
      // is parsed straight into the page and carries the preload's own `w` list with sizes="40px". Same two files.
      .replace(`src="${helprLogoMd}" srcSet="${helprLogoSm} 1x, ${helprLogoSm} ${96 / 40}x, ${helprLogoMd} ${256 / 40}x"`, 'src="__EMBLEM_SRC__" srcset="__EMBLEM_SRCSET__" sizes="40px"')
      .replace(`© ${new Date(NOW).getFullYear()} `, "© __YEAR__ ");
    expect(slotted, "Footer.tsx changed: paste this string into SHELL_FOOTER_HTML").toBe(SHELL_FOOTER_HTML);
    expect(SHELL_FOOTER_HTML.length).toBeGreaterThan(3000);
    expect(SHELL_FOOTER_HTML).toContain('alt="Helpr" class="helpr-emblem h-10');
  });

  it("the shell sits in PublicLayout's frame, footer last", () => {
    const layout = blankComments(fs.readFileSync("src/components/marketing/PublicLayout.tsx", "utf8"));
    expect(layout).toContain(`<div className={\`${SHELL_LAYOUT_CLASS}\${landing ? " landing-page" : ""}\`}>`);
    // Walk 12-1 #59: Skip to content lands on the content wrapper (focusable, no ring); the shell mirrors its class.
    expect(layout).toMatch(/<div ref=\{contentRef\} tabIndex=\{-1\} className="flex-1 outline-none" data-public-content="">\{children\}<\/div>\s*\{footer && <Footer landing=\{landing\} \/>\}/);
    const html = browseShellHtml([ROW], NOW, EMBLEM);
    expect(html).toContain(`<div class="${SHELL_LAYOUT_CLASS}" style="--bottom-nav-h:0px"><div aria-hidden="true" class="mesh-gradient-global"></div>`);
    // The body (header + cards) is one flex-1 block, and the footer follows it as the frame's last child.
    // F017: inside the one public container (max-w-[78rem] mx-auto), as PublicHeaderPage holds the app's.
    expect(html).toMatch(/<div class="flex-1 outline-none"><div class="max-w-\[78rem\] mx-auto"><div class="mx-auto page-measure[\s\S]*data-feed-card[\s\S]*<\/div><\/div><\/div><\/div><\/div><div class="hidden min-\[900px\]:block"><footer /);
    expect(html.endsWith("</footer></div></div></div>")).toBe(true); // footer, its from-900px wrapper (browseShellPhoneLook1201), the frame
  });

  it("the drawn copy wears the page's emblem file and this year, as a picture only", () => {
    const html = shellFooterHtml(EMBLEM, NOW);
    expect(html).toContain(`src="${EMBLEM.src}" srcset="${EMBLEM.srcset}" sizes="40px"`);
    expect(html).toContain("© <!-- -->2026<!-- --> Louisiana Helpr");
    expect(html).not.toContain("__");
    expect(html.startsWith('<footer aria-hidden="true" inert="" data-site-footer="" class="px-5')).toBe(true); // #18: the site footer's marker
    expect(shellFooterHtml(EMBLEM, Date.parse("2027-01-01T03:00:00Z"))).toContain("© <!-- -->2026<!-- --> "); // still Dec 31 in Louisiana
    // FTU-0064: the 25 Days row is drawn exactly while the app's Footer shows it, and not after.
    expect(html).toContain(SHELL_FOOTER_25DAYS_HTML);
    expect(shellFooterHtml(EMBLEM, GIVEAWAY_LINK_UNTIL - 1)).toContain(SHELL_FOOTER_25DAYS_HTML);
    expect(shellFooterHtml(EMBLEM, GIVEAWAY_LINK_UNTIL)).not.toContain("25days");
    // No emblem file known (no preload tag): neither the nav mark nor the footer is drawn.
    expect(browseShellHtml([ROW], NOW, null)).not.toContain("<footer");
  });
});
