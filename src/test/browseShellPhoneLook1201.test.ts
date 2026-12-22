/**
 * Audit 11-30 round 2 (lead queue, from #5078): /browse's server-drawn first cards (browseShellCards.mjs, PERF-SHELL
 * Q652) drew the DESKTOP page shape at every width: the site bar, its spacer, the big "Jobs" title row and the site
 * footer. Since Q2836 (owner 11-29, "One look for both") a phone's /browse is the app's guest screen, so for the moment
 * before the app took over a phone saw the desktop layout flash. Now every desktop-only piece is drawn only from 900px
 * (useIsWebDesktop's breakpoint), and below it the shell draws the app's own header (the H and its name, no arrow since the quiet list of 12-21) and tab row
 * over the same rows (the rows were already one responsive shape). The cards stay, so the phone LCP the shell exists
 * for (prod-audit 11-14) is unchanged.
 *
 * @mutate src/lib/browseShellCards.mjs | export const SHELL_DESKTOP_ONLY = "hidden min-[900px]:block"; | export const SHELL_DESKTOP_ONLY = "block";
 * @mutate src/lib/browseShellCards.mjs |     shellPhoneTopHtml(emblem, count) +\n | \n
 * @mutate src/lib/browseShellCards.mjs |     (emblem ? `<div class="${SHELL_DESKTOP_ONLY}">${shellFooterHtml(emblem, now)}</div>` : "") + |     (emblem ? shellFooterHtml(emblem, now) : "") +
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { browseShellHtml } from "@/lib/browseShellCards.mjs";

const NOW = Date.parse("2026-11-01T12:00:00Z");
const ROW = { title: "Mow the front yard", category: "yard_work", budget: 85, location: "Lafayette, LA", status: "open", created_at: "2026-10-31T12:00:00Z" };
const html = browseShellHtml([ROW, { ...ROW, title: "Haul a couch" }], NOW, { src: "/e.webp", srcset: "/e.webp 96w" });
const doc = new DOMParser().parseFromString(html, "text/html");
const desktopOnly = (el: Element | null) => {
  const cls = (el?.getAttribute("class") ?? "").split(/\s+/);
  return cls.includes("hidden") && cls.includes("min-[900px]:block");
};

describe("/browse first paint: a phone sees the app look, not the desktop page (audit 11-30 round 2)", () => {
  it("the site bar, its spacer, the big title row and the footer are drawn only from 900px", () => {
    const bar = doc.querySelector(".glass-nav");
    expect(bar).not.toBeNull();
    expect(desktopOnly(bar)).toBe(true);
    const spacer = bar!.nextElementSibling;
    expect(spacer?.getAttribute("style") ?? "").toContain("var(--public-nav-h)");
    expect(desktopOnly(spacer)).toBe(true);
    const h1 = doc.querySelector("h1");
    expect(h1?.textContent).toBe("Jobs (2)");
    expect(desktopOnly(h1!.closest(".page-measure"))).toBe(true);
    const footer = doc.querySelector("footer[data-site-footer]");
    expect(footer).not.toBeNull();
    expect(desktopOnly(footer!.parentElement)).toBe(true);
  });

  it("below 900px the app bar: the H and its name, no arrow and no search, then the tab row, at the 16px gutter", () => {
    const top = doc.querySelector("[data-shell-phone-top]");
    expect(top).not.toBeNull();
    expect((top!.getAttribute("class") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["min-[900px]:hidden", "px-4"]));
    const row = top!.querySelector(".app-top-bar")!;
    expect(row).not.toBeNull();
    expect(top!.querySelector(".lucide-arrow-left")).toBeNull();
    expect(row.querySelector("svg")).toBeNull();
    expect(row.textContent).toBe("LouisianaHelpr");
    expect(top!.textContent).toContain("Jobs (2)");
    expect(top!.textContent).toContain("Declutter");
    expect(row.querySelector("img.helpr-emblem")?.getAttribute("class")).toContain("h-8");
    // The phone row is not inside any desktop-only piece, and comes before the rows.
    for (let el: Element | null = top; el; el = el.parentElement) expect(desktopOnly(el)).toBe(false);
    const firstCard = doc.querySelector("[data-feed-card]")!;
    expect(top!.compareDocumentPosition(firstCard) & 4).toBeTruthy();
    // The cards themselves are drawn at every width (the phone LCP the shell exists for).
    for (let el: Element | null = firstCard; el; el = el.parentElement) expect(desktopOnly(el)).toBe(false);
    expect(doc.querySelectorAll("[data-feed-card]").length).toBeGreaterThan(1);
  });

  it("Tailwind generates both breakpoint classes (the file is in its content globs)", () => {
    const cfg = readFileSync("tailwind.config.ts", "utf8");
    expect(cfg).toContain('"./src/lib/browseShellCards.mjs"');
  });
});
