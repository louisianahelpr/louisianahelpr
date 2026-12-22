/**
 * Every Browse list ends on the same friendly card (owner, 2026-10-19), short
 * lists included, and it never promises what we don't do (lead, 2026-10-19):
 * "Widen distance" only where a distance filter exists and is not already at
 * "Any distance". Jobs has its own quieter end (jobsEndCardAlertsAlreadyOn.test.tsx, owner 12-22).
 *
 * @mutate src/components/sections/BrowseEndCard.tsx | {title ?? (onWiden ? wordInLang("jh.end.everythingNear", "That's everything nearby.") : wordInLang("jh.end.everything", "That's everything for now."))} | {title ?? wordInLang("jh.end.everythingNear", "That's everything nearby.")}
 * Owner 2026-11-17 (signed-in tweaks, item 3): no round check-mark disc (it read as a stray button).
 * @mutate src/components/sections/BrowseEndCard.tsx |     <div data-testid="browse-end-card" className="flex flex-col items-center gap-1 px-4 pt-4 pb-6 text-center"> |     <div data-testid="browse-end-card" className="flex flex-col items-center gap-1 px-4 pt-4 pb-6 text-center"><svg className="lucide-circle-check" />
 * @mutate src/components/shops/ShopsHomeView.tsx | && <ShopsBrowseEnd hasShop={!noShop} />} | && null}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |           onWiden={from && maxMiles !== null ? | onWiden={from ?
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BrowseEndCard } from "@/components/sections/BrowseEndCard";
import { blankComments } from "./helpers/blankNonCode";

afterEach(cleanup);
const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

describe("BrowseEndCard", () => {
  it("with a widen: nearby copy and the one button", () => {
    render(<BrowseEndCard onWiden={() => {}} widenLabel="Widen to 25 mi" />);
    expect(screen.getByText("That's everything nearby.")).toBeTruthy();
    expect(screen.getByText("Widen your distance to see more.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Widen to 25 mi" })).toBeTruthy();
  });
  it("with no widen (any distance / no distance filter): check back soon, no widen button", () => {
    render(<BrowseEndCard />);
    expect(screen.getByText("That's everything for now.")).toBeTruthy();
    expect(screen.getByText("Check back soon.")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(document.body.textContent).not.toMatch(/soon\b.*alerts|coming soon/i);
  });
});

describe("owner 2026-11-17: plain text, no icon disc", () => {
  it("draws no icon, and takes the section's own line", () => {
    const { container } = render(<BrowseEndCard onWiden={() => {}} title="That's all the plants." />);
    expect(screen.getByText("That's all the plants.")).toBeTruthy();
    expect(container.querySelectorAll("svg").length).toBe(0);
  });
});

describe("each Browse list renders it", () => {
  const FILES: [string, RegExp][] = [
    ["src/components/dashboard/BrowseTasksFeed.tsx", /<JobsEndCard[\s\S]*?onAlerts=/],
    ["src/components/declutter/DeclutterBrowseView.tsx", /<BrowseEndCard[\s\S]*?onWiden=\{from && maxMiles !== null \?/],
    ["src/components/shops/ShopsHomeView.tsx", /<ShopsBrowseEnd hasShop=\{!noShop\} \/>/], // V-441 (Q4-94): renders BrowseEndCard with the Shops words
    ["src/components/rentals/listings/RentBrowse.tsx", /<BrowseEndCard \/>/],
  ];
  // Vacuity floor (#2894): the four Browse lists (Jobs, Declutter, Shops, Homes), never an empty list.
  it("checks all four Browse lists", () => expect(FILES.length).toBe(4));
  for (const [f, re] of FILES) it(f, () => expect(src(f)).toMatch(re));
  it("only Jobs offers alerts", () => {
    for (const [f] of FILES.slice(1)) expect(src(f)).not.toMatch(/<BrowseEndCard[^>]*onAlerts/);
  });
});
